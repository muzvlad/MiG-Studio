/**
 * Общий harness тестов backend kernel.
 *
 * Тесты используют собранный backend и реальную временную SQLite: проверяется
 * поведение настоящей сборки, а не отдельно переписанная копия логики.
 * `buildApp` не занимает порт, поэтому matrix-тесты perimeter выполняются через
 * `Fastify.inject`; lifecycle-тесты поднимают настоящий listener отдельно.
 *
 * `inject` не выдаётся за доказательство поведения браузера (архитектура
 * §14.1.2): browser-level сценарии остаются на этапах 6, 10 и 11.
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const repoRoot = fileURLToPath(new URL('../..', import.meta.url));

export const DEFAULT_PORT = 3210;

export const DEFAULT_HOST = `127.0.0.1:${DEFAULT_PORT}`;

export const DEFAULT_DEV_ORIGINS = ['http://127.0.0.1:5173', 'http://localhost:5173'];

const backendDist = join(repoRoot, 'apps', 'backend', 'dist');
const databaseDist = join(repoRoot, 'packages', 'database', 'dist', 'index.js');

/** Импортирует публичные модули backend и database из собранного `dist`. */
export async function loadModules() {
  const entries = {
    bootstrap: join(backendDist, 'bootstrap', 'index.js'),
    infrastructure: join(backendDist, 'infrastructure', 'index.js'),
    audit: join(backendDist, 'modules', 'audit', 'index.js'),
    database: databaseDist,
  };

  for (const [name, entry] of Object.entries(entries)) {
    if (!existsSync(entry)) {
      throw new Error(
        `собранный модуль ${name} не найден: ${entry}. Выполните ` +
          '`npm run build --workspace @mig-studio/backend`.',
      );
    }
  }

  const [bootstrap, infrastructure, audit, database] = await Promise.all([
    import(pathToFileURL(entries.bootstrap).href),
    import(pathToFileURL(entries.infrastructure).href),
    import(pathToFileURL(entries.audit).href),
    import(pathToFileURL(entries.database).href),
  ]);

  return { bootstrap, infrastructure, audit, database };
}

/** Конфигурация приложения для тестов. */
export function createTestConfig(overrides = {}) {
  return {
    host: '127.0.0.1',
    port: overrides.port ?? DEFAULT_PORT,
    storageRoot: overrides.storageRoot,
    devOrigins: overrides.devOrigins ?? DEFAULT_DEV_ORIGINS,
    logLevel: overrides.logLevel ?? 'silent',
  };
}

/**
 * Создаёт приложение с реальной временной БД и собирает JSON-логи в массив.
 */
export async function createHarness(options = {}) {
  const modules = await loadModules();
  const temporary = modules.database.createTemporaryDatabase({
    prefix: 'mig-studio-backend-test-',
  });

  const lines = [];
  const destination = {
    write(chunk) {
      for (const line of String(chunk).split('\n')) {
        if (line.trim() !== '') {
          lines.push(JSON.parse(line));
        }
      }
    },
  };

  const logger = modules.infrastructure.createLogger({
    level: options.logLevel ?? 'info',
    destination,
  });
  const clock = options.clock ?? modules.infrastructure.createClock();
  const config = createTestConfig({
    storageRoot: temporary.storageRoot,
    devOrigins: options.devOrigins,
    port: options.port,
    logLevel: options.logLevel,
  });
  const startedAt = clock.now();

  const build = () =>
    modules.bootstrap.buildApp({
      config,
      connection: temporary.connection,
      logger,
      clock,
      startedAt,
      appVersion: '0.1.0',
    });

  let app = build();
  let closed = false;

  return {
    modules,
    temporary,
    connection: temporary.connection,
    config,
    logger,
    clock,
    lines,
    get app() {
      return app;
    },
    /** Пересобирает приложение с теми же зависимостями: имитация рестарта. */
    async rebuild() {
      await app.close();
      app = build();
      return app;
    },
    async cleanup() {
      if (closed) {
        return;
      }
      closed = true;
      try {
        await app.close();
      } finally {
        temporary.cleanup();
      }
    },
  };
}

/** Выполняет inject-запрос с обязательным корректным Host по умолчанию. */
export function inject(harness, options) {
  const { headers = {}, ...rest } = options;
  return harness.app.inject({
    method: 'GET',
    url: '/api/v1/health',
    ...rest,
    headers: {
      host: DEFAULT_HOST,
      ...headers,
    },
  });
}

/** Разбирает конверт ошибки и проверяет форму §6.3. */
export function parseError(response) {
  const payload = response.json();
  assert.equal(typeof payload.error, 'object');
  assert.equal(typeof payload.error.code, 'string');
  assert.equal(typeof payload.error.message, 'string');
  assert.equal(typeof payload.error.requestId, 'string');
  assert.ok(payload.error.requestId.length > 0);
  return payload.error;
}

/** Считает строки в таблице временной БД. */
export function countRows(harness, table) {
  const row = harness.temporary.connection.sqlite
    .prepare(`SELECT COUNT(*) AS count FROM ${table}`)
    .get();
  return row.count;
}
