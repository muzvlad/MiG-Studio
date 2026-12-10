#!/usr/bin/env node
/**
 * Стенд браузерных проверок этапа 6.
 *
 * Поднимаются два процесса:
 * - backend на `MIG_BACKEND_PORT`, отдаёт API и собранный frontend;
 * - fixture-сервер «чужего» origin на `MIG_E2E_HOSTILE_PORT`: страница,
 *   с которой выполняются попытки доступа к студии с чужого origin
 *   (TC-16-10, TC-16-11).
 *
 * Storage root очищается перед стартом: состояние браузерных проверок не
 * зависит от локальных данных пользователя. Fixture-сервер не входит в
 * `MIG_DEV_ORIGIN`: его origin для backend'а всегда чужой.
 */
import { spawn } from 'node:child_process';
import { createWriteStream, existsSync, mkdirSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('../', import.meta.url));

const backendPort = Number(process.env['MIG_BACKEND_PORT'] ?? '3210');
const hostilePort = Number(process.env['MIG_E2E_HOSTILE_PORT'] ?? '4321');
const storageRoot = resolve(repoRoot, process.env['MIG_STORAGE_ROOT'] ?? 'tmp/e2e-storage');
/**
 * Файл лога backend для браузерных проверок.
 *
 * Отклонение perimeter должно оставаться в backend log (TC-16-13), а
 * Playwright не отдаёт тесту вывод `webServer`. Поэтому backend пишет
 * структурированный лог ещё и в файл, который проверка читает напрямую.
 */
const backendLogPath = resolve(
  repoRoot,
  process.env['MIG_E2E_BACKEND_LOG'] ?? 'tmp/e2e-backend.log',
);

/** Удаляет storage root предыдущего прогона. */
function resetStorage() {
  if (existsSync(storageRoot)) {
    rmSync(storageRoot, { recursive: true, force: true });
  }
}

/**
 * Страница чужого origin.
 *
 * Страница выполняет запрос к API студии и показывает результат: так
 * browser-level проверка видит настоящий браузерный отказ, а не ответ,
 * списанный вручную.
 *
 * На странице есть sandboxed-iframe: в нём origin документа непрозрачный,
 * поэтому запрос уходит с `Origin: null` (TC-16-11).
 */
const HOSTILE_PAGE = `<!doctype html>
<html lang="ru">
  <head>
    <meta charset="utf-8" />
    <title>Чужой origin</title>
  </head>
  <body>
    <h1>Страница чужого origin</h1>
    <button id="read" type="button">Прочитать проекты</button>
    <button id="write" type="button">Создать проект</button>
    <p id="result" data-state="idle">ожидание</p>
    <iframe data-testid="sandbox" sandbox="allow-scripts" src="/sandbox" title="sandbox"></iframe>
    <script>
      const result = document.getElementById('result');
      const setResult = (state, text) => {
        result.dataset.state = state;
        result.textContent = text;
      };
      document.getElementById('read').addEventListener('click', async () => {
        try {
          const response = await fetch('http://127.0.0.1:${backendPort}/api/v1/projects');
          const body = await response.text();
          setResult('done', 'status=' + response.status + ' body=' + body);
        } catch (error) {
          setResult('failed', String(error));
        }
      });
      document.getElementById('write').addEventListener('click', async () => {
        try {
          const response = await fetch('http://127.0.0.1:${backendPort}/api/v1/projects', {
            method: 'POST',
            headers: { 'content-type': 'application/json', 'x-mig-request': '1' },
            body: JSON.stringify({ name: 'Проект чужого origin' }),
          });
          const body = await response.text();
          setResult('done', 'status=' + response.status + ' body=' + body);
        } catch (error) {
          setResult('failed', String(error));
        }
      });
    </script>
  </body>
</html>
`;

/**
 * Страница внутри sandboxed-iframe.
 *
 * В sandbox без `allow-same-origin` origin документа непрозрачный: запрос к
 * API уходит с `Origin: null`, и backend отклоняет его всегда (§14.1.1).
 */
const SANDBOX_PAGE = `<!doctype html>
<html lang="ru">
  <head>
    <meta charset="utf-8" />
    <title>Sandbox</title>
  </head>
  <body>
    <button id="read" type="button">Прочитать проекты</button>
    <p id="result" data-state="idle">ожидание</p>
    <script>
      const result = document.getElementById('result');
      const setResult = (state, text) => {
        result.dataset.state = state;
        result.textContent = text;
      };
      document.getElementById('read').addEventListener('click', async () => {
        try {
          const response = await fetch('http://127.0.0.1:${backendPort}/api/v1/projects');
          const body = await response.text();
          setResult('done', 'status=' + response.status + ' body=' + body);
        } catch (error) {
          setResult('failed', String(error));
        }
      });
    </script>
  </body>
</html>
`;

/**
 * Запускает fixture-сервер чужого origin.
 *
 * Сервер отдаёт только `/`, `/index.html` и `/sandbox`: никаких других
 * ресурсов он не раздаёт, поэтому проверка не может случайно пройти мимо
 * browser perimeter.
 */
function startHostileServer() {
  const server = createServer((request, response) => {
    const url = request.url ?? '/';
    if (url === '/' || url === '/index.html') {
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      response.end(HOSTILE_PAGE);
      return;
    }
    if (url === '/sandbox') {
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      response.end(SANDBOX_PAGE);
      return;
    }
    response.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    response.end('not found');
  });

  server.listen(hostilePort, '127.0.0.1');
  return server;
}

resetStorage();
startHostileServer();

const backend = spawn(process.execPath, [join(repoRoot, 'apps', 'backend', 'dist', 'index.js')], {
  env: {
    ...process.env,
    MIG_STORAGE_ROOT: storageRoot,
    MIG_BACKEND_PORT: String(backendPort),
    MIG_LOG_LEVEL: 'warn',
    // Пороги resource guard ослаблены: браузерные проверки проверяют
    // поведение интерфейса, а не ресурсы машины. Проверку guard'а отдельно
    // закрывает `tests/stage11-resource-guard.test.mjs`.
    MIG_MIN_FREE_DISK_BYTES: '1',
    MIG_MIN_FREE_MEMORY_BYTES: '1',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
  shell: false,
});

mkdirSync(dirname(backendLogPath), { recursive: true });
const backendLog = createWriteStream(backendLogPath, { flags: 'a' });
backend.stdout.pipe(backendLog);
backend.stderr.pipe(backendLog);
backend.stdout.pipe(process.stdout);
backend.stderr.pipe(process.stderr);

let stopping = false;

/** Останавливает стенд: backend и fixture-сервер. */
function stop() {
  if (stopping) {
    return;
  }
  stopping = true;
  backend.kill('SIGTERM');
  process.exit(0);
}

process.on('SIGINT', stop);
process.on('SIGTERM', stop);

backend.on('exit', (code) => {
  process.exitCode = code ?? 0;
});

console.log(
  `Стенд E2E: backend http://127.0.0.1:${backendPort}, чужой origin http://127.0.0.1:${hostilePort}, storage ${dirname(storageRoot)}`,
);
