#!/usr/bin/env node
/**
 * Запуск студии: сборка и старт production-сервера.
 *
 * Сценарий вызывается из `start.bat` (Windows) и рассчитан на владельца
 * студии: один запуск собирает проект, готовит базу и поднимает сервер.
 *
 * Шаги:
 *
 * 1. проверка версии Node.js и наличие npm;
 * 2. установка зависимостей, если `node_modules` отсутствует;
 * 3. сборка всех workspace (`npm run build`);
 * 4. первичная инициализация базы, если файла базы ещё нет;
 * 5. запуск production-сервера и открытие браузера после health-запроса.
 *
 * Пользовательские данные не удаляются: seed выполняется только когда базы
 * ещё нет, и сам идемпотентен. Storage root берётся из `MIG_STORAGE_ROOT` и
 * приводится к абсолютному пути, чтобы корневые скрипты и backend читали один
 * каталог (backend запускается в `apps/backend`).
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { repoRoot, resolveStorageRoot } from './lib/storage-config.mjs';

/** Минимальная версия Node.js из `package.json` (`engines`). */
const MINIMUM_NODE_VERSION = '24.23.0';

/** Порт backend по умолчанию (`docs/ARCHITECTURE.md` §6.4). */
const DEFAULT_BACKEND_PORT = 3210;

/** Таймаут ожидания готовности сервера, миллисекунды. */
const HEALTH_TIMEOUT_MS = 120_000;

/** Каталог workspace backend'а: тот же, что у `npm run start --workspace`. */
const BACKEND_WORKSPACE = join(repoRoot, 'apps', 'backend');

/** Точка входа backend'а в собранном виде. */
const BACKEND_ENTRY = join(BACKEND_WORKSPACE, 'dist', 'index.js');

/**
 * Сравнивает версии.
 *
 * @returns {number} `-1`, если `left` меньше `right`, `0` — равны, `1` — больше.
 */
function compareVersions(left, right) {
  const leftParts = left.split('.').map((part) => Number.parseInt(part, 10) || 0);
  const rightParts = right.split('.').map((part) => Number.parseInt(part, 10) || 0);

  for (let index = 0; index < 3; index += 1) {
    const difference = (leftParts[index] ?? 0) - (rightParts[index] ?? 0);
    if (difference !== 0) {
      return difference < 0 ? -1 : 1;
    }
  }
  return 0;
}

/**
 * Разбирает порт backend'а.
 *
 * Значение приходит из окружения владельца, поэтому проверяется строго:
 * некорректный порт должен давать понятную ошибку до сборки, а не падать
 * позже внутри backend'а или попадать в команду открытия браузера.
 *
 * @param {string | undefined} raw значение `MIG_BACKEND_PORT`.
 * @returns {number} порт в диапазоне 1..65535.
 */
function resolveBackendPort(raw) {
  const value = raw?.trim();
  if (value === undefined || value === '') {
    return DEFAULT_BACKEND_PORT;
  }
  if (!/^\d{1,5}$/.test(value)) {
    throw new Error(`MIG_BACKEND_PORT должен быть целым числом от 1 до 65535, получено «${value}»`);
  }
  const port = Number.parseInt(value, 10);
  if (port < 1 || port > 65535) {
    throw new Error(`MIG_BACKEND_PORT должен быть целым числом от 1 до 65535, получено «${value}»`);
  }
  return port;
}

/** Определяет способ вызова npm. */
function resolveNpmInvocation() {
  const npmExecPath = process.env['npm_execpath'];
  if (npmExecPath !== undefined && npmExecPath !== '') {
    return { command: process.execPath, args: [npmExecPath], prefix: [] };
  }
  if (process.platform !== 'win32') {
    return { command: 'npm', args: [], prefix: [] };
  }
  // `npm.cmd` нельзя запускать без оболочки: Node запрещает запуск пакетных
  // файлов напрямую. Оболочка вызывается явно, команда собирается из
  // фиксированных флагов npm, пользовательский ввод в неё не попадает.
  return { command: 'cmd.exe', args: ['/d', '/s', '/c'], prefix: ['npm'] };
}

/**
 * Выполняет команду npm в корне репозитория.
 *
 * @param {readonly string[]} args аргументы npm.
 * @returns {Promise<void>} завершение с кодом 0.
 */
function runNpm(args) {
  const { command, args: prefix, prefix: leading } = resolveNpmInvocation();

  return new Promise((resolvePromise, reject) => {
    const child = spawn(command, [...prefix, ...leading, ...args], {
      cwd: repoRoot,
      stdio: 'inherit',
      shell: false,
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code === 0) {
        resolvePromise();
        return;
      }
      reject(new Error(`команда завершилась с кодом ${code ?? 'null'}: npm ${args.join(' ')}`));
    });
  });
}

/**
 * Сообщает версию Node.js.
 *
 * Версия ниже baseline — предупреждение, а не отказ: сборка и запуск на
 * младшей версии обычно работают, а `engines` в `package.json` и сам npm
 * показывают то же расхождение. Если версия действительно несовместима,
 * это станет ясно из ошибки сборки.
 */
function reportNodeVersion() {
  const version = process.versions.node;
  if (compareVersions(version, MINIMUM_NODE_VERSION) < 0) {
    process.stdout.write(
      `  Окружение: Node.js ${version} (ожидается ${MINIMUM_NODE_VERSION} или новее)\n` +
        '  Внимание: сборка может завершиться ошибкой из-за версии Node.js.\n',
    );
    return;
  }
  process.stdout.write(`  Окружение: Node.js ${version}\n`);
}

/**
 * Устанавливает зависимости, если их нет.
 *
 * Проверяется не только каталог `node_modules`, но и ссылка workspace
 * backend'а: прерванная установка оставляет каталог, в котором нет
 * workspace-пакетов.
 */
async function ensureDependencies() {
  if (existsSync(join(repoRoot, 'node_modules', '@mig-studio', 'backend'))) {
    process.stdout.write('  Зависимости: установлены\n');
    return;
  }

  process.stdout.write('  [1/4] Установка зависимостей (npm ci)...\n');
  try {
    await runNpm(['ci']);
  } catch (error) {
    throw new Error(
      `установка зависимостей не удалась: ${error instanceof Error ? error.message : String(error)}. ` +
        'Для офлайн-установки выполните `npm ci --offline`.',
    );
  }
}

/** Собирает все workspace в порядке зависимостей. */
async function buildProject() {
  process.stdout.write('  [2/4] Сборка студии (npm run build)...\n');
  await runNpm(['run', 'build']);
}

/**
 * Готовит базу данных при первом запуске.
 *
 * Если базы ещё нет, применяются миграции и создаются начальные данные
 * (проект «Мирон и Гера», Bible defaults, профили выдачи, реестр интеграций).
 * Seed идемпотентен и пользовательские данные не трогает.
 */
async function initializeDatabaseIfNeeded(storageRoot) {
  const databasePath = join(storageRoot, 'database', 'mig-studio.db');
  if (existsSync(databasePath)) {
    process.stdout.write('  База данных: найдена, инициализация не требуется\n');
    return;
  }

  process.stdout.write('  [3/4] Первичная инициализация базы данных...\n');
  await runNpm(['run', 'migrate']);
  await runNpm(['run', 'db:seed']);
}

/** Задержка в миллисекундах. */
function delay(ms) {
  return new Promise((resolvePromise) => {
    setTimeout(resolvePromise, ms);
  });
}

/**
 * Ждёт готовности сервера.
 *
 * @returns {Promise<boolean>} `true`, если сервер ответил.
 */
async function waitForHealth(url) {
  const deadline = Date.now() + HEALTH_TIMEOUT_MS;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(`${url}/api/v1/health`, {
        signal: AbortSignal.timeout(2_000),
      });
      if (response.ok) {
        return true;
      }
    } catch {
      // Сервер ещё не поднялся: ждём следующего запроса.
    }
    await delay(500);
  }
  return false;
}

/**
 * Открывает адрес в браузере по умолчанию.
 *
 * Ошибка открытия не влияет на работу студии: сервер уже поднят, а
 * невозможность запустить браузер — проблема окружения, а не проекта.
 */
function openBrowser(url) {
  const child =
    process.platform === 'win32'
      ? spawn('cmd.exe', ['/c', 'start', '', url], {
          detached: true,
          stdio: 'ignore',
          windowsHide: true,
        })
      : spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [url], {
          detached: true,
          stdio: 'ignore',
        });

  child.on('error', (error) => {
    process.stderr.write(`  браузер не открылся (${error.message}). Откройте адрес вручную.\n`);
  });
  child.unref();
}

/**
 * Коды завершения, которыми Windows сообщает о принудительной остановке
 * процесса (Ctrl+C в консоли илиkill из диспетчера задач).
 *
 * Такое завершение — не ошибка студии: сообщение об ошибке только сбивает
 * владельца с толку.
 */
const TERMINATION_EXIT_CODES = new Set([0xc000013a, 0xffffffff]);

/**
 * Проверяет, отвечает ли по адресу уже запущенная студия.
 *
 * @param {string} url адрес студии.
 * @returns {Promise<boolean>} `true`, если health-запрос успешен.
 */
async function isStudioRunning(url) {
  try {
    const response = await fetch(`${url}/api/v1/health`, {
      signal: AbortSignal.timeout(2_000),
    });
    return response.ok;
  } catch {
    return false;
  }
}

/**
 * Поднимает production-сервер и ждёт его завершения.
 *
 * @returns {Promise<number>} код завершения сервера.
 */
function runServer(storageRoot, studioUrl, openBrowserAfterStart) {
  return new Promise((resolvePromise) => {
    let stoppedByUser = false;
    const child = spawn(process.execPath, [BACKEND_ENTRY], {
      cwd: BACKEND_WORKSPACE,
      stdio: 'inherit',
      env: { ...process.env, MIG_STORAGE_ROOT: storageRoot },
    });

    process.stdout.write('  [4/4] Запуск студии...\n');
    process.stdout.write(`\n  Адрес студии:  ${studioUrl}\n`);
    process.stdout.write(`  Storage root:  ${storageRoot}\n`);
    process.stdout.write('  Остановка:     Ctrl+C\n\n');

    if (openBrowserAfterStart) {
      void waitForHealth(studioUrl).then((ready) => {
        if (ready) {
          openBrowser(studioUrl);
        }
      });
    }

    // Ctrl+C в консоли доходит до обоих процессов: сервер завершается сам.
    process.on('SIGINT', () => {
      stoppedByUser = true;
      if (child.exitCode === null) {
        child.kill();
      }
    });

    child.on('error', (error) => {
      process.stderr.write(`  сервер не запустился: ${error.message}\n`);
      resolvePromise(1);
    });

    child.on('close', (code, signal) => {
      if (stoppedByUser || signal !== null || TERMINATION_EXIT_CODES.has(code ?? 0)) {
        process.stdout.write('\n  Студия остановлена.\n');
        resolvePromise(0);
        return;
      }
      resolvePromise(code ?? 1);
    });
  });
}

/** Основной сценарий запуска. */
async function main() {
  process.chdir(repoRoot);

  const openBrowserAfterStart = !process.argv.includes('--no-open');
  const port = resolveBackendPort(process.env['MIG_BACKEND_PORT']);
  const studioUrl = `http://127.0.0.1:${port}`;
  const storageRoot = resolveStorageRoot();

  process.stdout.write('\n  M&G Studio - сборка и запуск\n');
  process.stdout.write('  ============================\n\n');

  reportNodeVersion();

  // Повторный запуск не должен поднимать вторую копию студии на том же порту.
  if (await isStudioRunning(studioUrl)) {
    process.stdout.write(`  Студия уже запущена: ${studioUrl}\n`);
    if (openBrowserAfterStart) {
      openBrowser(studioUrl);
    }
    process.exitCode = 0;
    return;
  }

  await ensureDependencies();
  await buildProject();
  await initializeDatabaseIfNeeded(storageRoot);

  const exitCode = await runServer(storageRoot, studioUrl, openBrowserAfterStart);
  if (exitCode !== 0) {
    process.stderr.write(`\n  Студия завершилась с кодом ${exitCode}.\n`);
    if (await isStudioRunning(studioUrl)) {
      process.stderr.write(`  Похоже, студия уже работает: ${studioUrl}\n`);
    } else {
      process.stderr.write(
        `  Порт ${port} свободен? Если студия запущена в другом окне, закройте его или задайте MIG_BACKEND_PORT.\n`,
      );
    }
  }
  process.exitCode = exitCode;
}

main().catch((error) => {
  process.stderr.write(
    `\n  Запуск не выполнен: ${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.exitCode = 1;
});
