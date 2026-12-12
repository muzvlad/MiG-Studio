/**
 * Lifecycle-тесты backend kernel на реальном listener и реальной SQLite.
 *
 * Проверяют startup с пустой и существующей БД, миграции, bind на loopback,
 * health/version по HTTP, идемпотентный shutdown, сохранность данных после
 * повторного запуска и освобождение ресурсов при ошибке startup.
 */
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { loadModules } from './lib/backend-harness.mjs';

/** Возвращает свободный порт на loopback. */
async function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = typeof address === 'object' && address !== null ? address.port : undefined;
      server.close(() => {
        if (port === undefined) {
          reject(new Error('не удалось определить свободный порт'));
          return;
        }
        resolve(port);
      });
    });
  });
}

/** Создаёт временный storage root. */
function createStorageRoot() {
  return mkdtempSync(join(tmpdir(), 'mig-studio-backend-lifecycle-'));
}

/**
 * Удаляет временный storage root.
 *
 * Windows не сразу отпускает дескрипторы закрытой БД, поэтому удаление
 * повторяется: иначе тест падал бы на `EPERM` из-за гонки с файловой системой,
 * а не из-за поведения backend.
 */
function removeStorageRoot(storageRoot) {
  rmSync(storageRoot, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
}

/** Собирает лог-поток, совместимый с pino. */
function createLogSink() {
  const lines = [];
  return {
    lines,
    destination: {
      write(chunk) {
        for (const line of String(chunk).split('\n')) {
          if (line.trim() !== '') {
            lines.push(JSON.parse(line));
          }
        }
      },
    },
  };
}

/** Выполняет GET и возвращает статус вместе с JSON-телом. */
async function getJson(port, path) {
  const response = await fetch(`http://127.0.0.1:${port}${path}`);
  return { status: response.status, body: await response.json() };
}

test('startup: пустая БД, миграции, health, shutdown и повторный запуск', async (t) => {
  const { bootstrap, shutdown } = (await loadModules()).bootstrap;
  const storageRoot = createStorageRoot();
  const cleanups = [];
  t.after(async () => {
    for (const cleanup of cleanups.reverse()) {
      await cleanup();
    }
    removeStorageRoot(storageRoot);
  });

  const databasePath = join(storageRoot, 'database', 'mig-studio.db');
  assert.equal(existsSync(databasePath), false, 'до старта БД отсутствует');

  const firstPort = await getFreePort();
  const firstSink = createLogSink();
  const first = await bootstrap({
    env: {
      MIG_BACKEND_PORT: String(firstPort),
      MIG_STORAGE_ROOT: storageRoot,
      MIG_LOG_LEVEL: 'info',
    },
    loggerDestination: firstSink.destination,
  });
  cleanups.push(() => first.shutdown());

  assert.equal(existsSync(databasePath), true, 'startup создал файл БД');
  const address = first.app.server.address();
  assert.equal(typeof address, 'object');
  assert.equal(address.address, '127.0.0.1', 'bind только loopback');
  assert.equal(address.port, firstPort);

  const health = await getJson(firstPort, '/api/v1/health');
  assert.equal(health.status, 200);
  assert.equal(health.body.status, 'ok');
  assert.equal(health.body.database.status, 'ok');
  assert.equal(health.body.database.schemaVersion, '0001_character_production_profile');

  const version = await getJson(firstPort, '/api/v1/version');
  assert.equal(version.status, 200);
  assert.equal(version.body.version, '0.1.0');
  assert.equal(version.body.schemaVersion, '0001_character_production_profile');

  first.connection.sqlite
    .prepare(
      'INSERT INTO projects (id, name, description, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
    )
    .run('p-lifecycle', 'Проект жизненного цикла', '', 'active', 1, 1);

  await shutdown(first);
  assert.equal(first.connection.isOpen, false, 'БД закрыта');
  await shutdown(first); // повторный вызов безопасен
  await first.shutdown();

  const secondPort = await getFreePort();
  const secondSink = createLogSink();
  const second = await bootstrap({
    env: {
      MIG_BACKEND_PORT: String(secondPort),
      MIG_STORAGE_ROOT: storageRoot,
      MIG_LOG_LEVEL: 'info',
    },
    loggerDestination: secondSink.destination,
  });
  cleanups.push(() => second.shutdown());

  const persisted = second.connection.sqlite
    .prepare('SELECT COUNT(*) AS count FROM projects WHERE id = ?')
    .get('p-lifecycle');
  assert.equal(persisted.count, 1, 'данные пережили повторный запуск');

  const secondHealth = await getJson(secondPort, '/api/v1/health');
  assert.equal(secondHealth.body.status, 'ok');
  assert.equal(secondHealth.body.database.schemaVersion, '0001_character_production_profile');

  await second.shutdown();
  assert.equal(second.connection.isOpen, false);
});

test('startup: занятый порт освобождает БД и не ломает повторный запуск', async (t) => {
  const { bootstrap } = (await loadModules()).bootstrap;
  const storageRoot = createStorageRoot();
  const cleanups = [];
  t.after(async () => {
    for (const cleanup of cleanups.reverse()) {
      await cleanup();
    }
    removeStorageRoot(storageRoot);
  });

  const occupiedPort = await getFreePort();
  const blocker = createServer();
  await new Promise((resolve, reject) => {
    blocker.once('error', reject);
    blocker.listen(occupiedPort, '127.0.0.1', resolve);
  });
  cleanups.push(() => new Promise((resolve) => blocker.close(resolve)));

  const failingSink = createLogSink();
  await assert.rejects(
    bootstrap({
      env: {
        MIG_BACKEND_PORT: String(occupiedPort),
        MIG_STORAGE_ROOT: storageRoot,
        MIG_LOG_LEVEL: 'silent',
      },
      loggerDestination: failingSink.destination,
    }),
    /EADDRINUSE/,
  );

  const freePort = await getFreePort();
  const recovered = await bootstrap({
    env: {
      MIG_BACKEND_PORT: String(freePort),
      MIG_STORAGE_ROOT: storageRoot,
      MIG_LOG_LEVEL: 'silent',
    },
    loggerDestination: createLogSink().destination,
  });
  cleanups.push(() => recovered.shutdown());

  const health = await getJson(freePort, '/api/v1/health');
  assert.equal(health.body.status, 'ok');
});

test('startup: storage root, занятый файлом, даёт понятную ошибку', async (t) => {
  const { bootstrap } = (await loadModules()).bootstrap;
  const directory = createStorageRoot();
  const storageRoot = join(directory, 'storage-is-a-file');
  writeFileSync(storageRoot, 'not a directory', 'utf8');
  t.after(() => {
    removeStorageRoot(directory);
  });

  const port = await getFreePort();
  await assert.rejects(
    bootstrap({
      env: {
        MIG_BACKEND_PORT: String(port),
        MIG_STORAGE_ROOT: storageRoot,
        MIG_LOG_LEVEL: 'silent',
      },
      loggerDestination: createLogSink().destination,
    }),
  );
});
