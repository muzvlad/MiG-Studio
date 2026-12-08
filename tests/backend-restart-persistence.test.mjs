/**
 * Тест сохранности данных после перезапуска backend.
 *
 * Проверяется процессный сценарий: backend запускается как отдельный процесс,
 * получает задачу, выполняет её встроенным worker'ом, публикует результат;
 * затем процесс завершается и запускается заново на том же storage root.
 *
 * После перезапуска проверяется, что проект, эпизод, сцена, задача, попытка и
 * опубликованный файл сохранились, и что нового дублирующего выполнения не
 * произошло (`docs/IMPLEMENTATION_PLAN.md` §8.5).
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { repoRoot } from './lib/backend-harness.mjs';

/** Порт тестового backend: отдельный от рабочего, чтобы не мешать студии. */
const PORT = Number(process.env['MIG_TEST_RESTART_PORT'] ?? '3231');
const HOST = `127.0.0.1:${PORT}`;
const BASE_URL = `http://${HOST}`;

/** Заголовки perimeter для изменяющих запросов. */
const MUTATION_HEADERS = { 'x-mig-request': '1' };

/**
 * Запускает backend отдельным процессом.
 *
 * Процесс поднимается на указанном storage root и порту и завершается по
 * сигналу: проверяется именно перезапуск процесса, а не пересборка объектов
 * внутри одного процесса.
 */
function startBackend(storageRoot) {
  const child = spawn(process.execPath, [join(repoRoot, 'apps', 'backend', 'dist', 'index.js')], {
    env: {
      ...process.env,
      MIG_STORAGE_ROOT: storageRoot,
      MIG_BACKEND_PORT: String(PORT),
      MIG_LOG_LEVEL: 'warn',
      MIG_FRONTEND_DIST: '',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: false,
  });

  const stderr = [];
  child.stderr.on('data', (chunk) => {
    stderr.push(String(chunk));
  });

  return {
    child,
    stop() {
      return new Promise((resolvePromise) => {
        if (child.exitCode !== null || child.signalCode !== null) {
          resolvePromise();
          return;
        }
        child.once('exit', () => resolvePromise());
        child.kill('SIGTERM');
      });
    },
    output() {
      return stderr.join('');
    },
  };
}

/** Ждёт готовности backend: health отвечает 200. */
async function waitForBackend(timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${BASE_URL}/api/v1/health`, { headers: { host: HOST } });
      if (response.status === 200) {
        return;
      }
    } catch {
      // Процесс ещё не поднялся: ожидание продолжается.
    }
    await delay(100);
  }
  throw new Error('backend не ответил на health-запрос');
}

/** Выполняет запрос к API тестового backend. */
async function api(method, path, body) {
  const response = await fetch(`${BASE_URL}${path}`, {
    method,
    headers: {
      host: HOST,
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(method === 'GET' ? {} : MUTATION_HEADERS),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  const payload = text === '' ? null : JSON.parse(text);
  return { status: response.status, payload };
}

/** Ждёт терминального статуса задачи. */
async function waitForJobStatus(jobId, statuses, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  const expected = Array.isArray(statuses) ? statuses : [statuses];

  while (Date.now() < deadline) {
    const response = await api('GET', `/api/v1/jobs/${jobId}`);
    if (response.status === 200 && expected.includes(response.payload.status)) {
      return response.payload;
    }
    await delay(100);
  }

  const last = await api('GET', `/api/v1/jobs/${jobId}`);
  throw new Error(
    `задача ${jobId} не достигла статуса ${expected.join(',')}: ${JSON.stringify(last.payload)}`,
  );
}

/** Пауза. */
function delay(ms) {
  return new Promise((resolvePromise) => {
    setTimeout(resolvePromise, ms);
  });
}

test('данные и результат задачи сохраняются после перезапуска backend', async (t) => {
  const storageRoot = mkdtempSync(join(tmpdir(), 'mig-studio-restart-'));

  let backend = startBackend(storageRoot);
  t.after(async () => {
    await backend.stop();
    rmSync(storageRoot, { recursive: true, force: true });
  });

  await waitForBackend();

  const project = await api('POST', '/api/v1/projects', {
    name: 'Проект после перезапуска',
    description: 'Проверка сохранности',
  });
  assert.equal(project.status, 201, JSON.stringify(project.payload));
  const projectId = project.payload.id;

  const episode = await api('POST', `/api/v1/projects/${projectId}/episodes`, {
    episodeNumber: 1,
    title: 'Эпизод после перезапуска',
  });
  assert.equal(episode.status, 201, JSON.stringify(episode.payload));

  const scene = await api('POST', `/api/v1/episodes/${episode.payload.id}/scenes`, {
    title: 'Сцена после перезапуска',
  });
  assert.equal(scene.status, 201, JSON.stringify(scene.payload));

  const job = await api('POST', '/api/v1/jobs', {
    type: 'diagnostic.publish',
    projectId,
    episodeId: episode.payload.id,
    sceneId: scene.payload.id,
    payload: { label: 'Проверка сохранности', subjectId: scene.payload.id },
    idempotencyKey: `restart-${scene.payload.id}`,
    maxAttempts: 2,
  });
  assert.equal(job.status, 201, JSON.stringify(job.payload));

  const completed = await waitForJobStatus(job.payload.id, 'completed');
  assert.equal(completed.attempts, 1);
  const report = completed.output.files.find((file) =>
    file.path.endsWith('infrastructure-report.json'),
  );
  assert.ok(report !== undefined, 'отчёт не опубликован');

  const reportPath = join(storageRoot, ...report.path.split('/'));
  assert.ok(existsSync(reportPath), 'файл результата не найден до перезапуска');
  const reportContent = readFileSync(reportPath, 'utf8');

  // Перезапуск процесса на том же storage root.
  await backend.stop();
  backend = startBackend(storageRoot);
  await waitForBackend();

  const projectsAfter = await api('GET', '/api/v1/projects');
  assert.equal(projectsAfter.status, 200);
  assert.equal(projectsAfter.payload.length, 1);
  assert.equal(projectsAfter.payload[0].id, projectId);
  assert.equal(projectsAfter.payload[0].name, 'Проект после перезапуска');

  const episodesAfter = await api('GET', `/api/v1/projects/${projectId}/episodes`);
  assert.equal(episodesAfter.payload.length, 1);
  assert.equal(episodesAfter.payload[0].id, episode.payload.id);

  const scenesAfter = await api('GET', `/api/v1/episodes/${episode.payload.id}/scenes`);
  assert.equal(scenesAfter.payload.length, 1);
  assert.equal(scenesAfter.payload[0].id, scene.payload.id);

  const jobAfter = await api('GET', `/api/v1/jobs/${job.payload.id}`);
  assert.equal(jobAfter.status, 200);
  assert.equal(jobAfter.payload.status, 'completed');
  assert.equal(jobAfter.payload.attempts, 1, 'после перезапуска появилась новая попытка');
  assert.equal(jobAfter.payload.output.files.length, 2);

  const attemptsAfter = await api('GET', `/api/v1/jobs/${job.payload.id}/attempts`);
  assert.equal(attemptsAfter.payload.items.length, 1, 'дублирующая попытка после перезапуска');
  assert.equal(attemptsAfter.payload.items[0].status, 'succeeded');

  // Опубликованный файл не изменился и остался доступным.
  assert.equal(readFileSync(reportPath, 'utf8'), reportContent);

  const resultResponse = await fetch(`${BASE_URL}/renders/${job.payload.id}/infrastructure-report.json`, {
    headers: { host: HOST },
  });
  assert.equal(resultResponse.status, 200);
  assert.equal((await resultResponse.json()).jobId, job.payload.id);
});
