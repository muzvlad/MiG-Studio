/**
 * Тесты частоты ping-сообщений Job Manager.
 *
 * Контракт §10.5.4 обещает, что `ping` отправляется не чаще интервала
 * heartbeat. Раньше частота ограничивалась только последним heartbeat
 * worker'а: молчащий worker получал ping каждый тик планировщика (до 45
 * сообщений вместо одного за интервал).
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import {
  createHarness,
  delay,
  inject,
  loadModules,
  MUTATION_HEADERS,
  selectRow,
  waitForJobStatus,
} from './lib/backend-harness.mjs';
import { createFixtureRegistry } from './lib/worker-fixtures.mjs';

/** Интервал heartbeat и таймаут worker'а для теста частоты ping. */
const PING_TEST_TIMEOUTS = {
  heartbeatIntervalMs: 300,
  workerTimeoutMs: 30_000,
  cancelWindowMs: 1_000,
  schedulerIntervalMs: 30,
};

/** Окно наблюдения: за это время планировщик делает около 50 тиков. */
const OBSERVATION_WINDOW_MS = 1_500;

/** Создаёт студию с fixture-worker'ом, считающим ping'и. */
async function harnessFor(t) {
  const modules = await loadModules();
  const workers = createFixtureRegistry(modules, { file: 'ping-count-worker.mjs' });
  const harness = await createHarness({ workers, jobTimeouts: PING_TEST_TIMEOUTS });

  t.after(async () => {
    await harness.cleanup();
  });

  return harness;
}

/** Ставит задачу в очередь. */
async function enqueue(harness, body) {
  const response = await inject(harness, {
    method: 'POST',
    url: '/api/v1/jobs',
    headers: MUTATION_HEADERS,
    payload: body,
  });
  assert.equal(response.statusCode, 201, response.body);
  return response.json();
}

/** Читает отметки времени полученных ping'ов. */
function readPings(harness, jobId) {
  const attempt = selectRow(harness, 'SELECT * FROM job_attempts WHERE job_id = ?', jobId);
  assert.ok(attempt, 'попытка задачи не найдена');
  assert.notEqual(attempt.temp_dir, null, 'temp-каталог попытки не назначен');

  const logPath = join(harness.temporary.storageRoot, attempt.temp_dir, 'pings.log');
  if (!existsSync(logPath)) {
    return [];
  }

  return readFileSync(logPath, 'utf8')
    .split('\n')
    .filter((line) => line.trim() !== '')
    .map((line) => Number(line));
}

test('молчащему worker\'у отправляется не больше одного ping за интервал heartbeat', async (t) => {
  const harness = await harnessFor(t);
  await harness.startManager();

  const job = await enqueue(harness, { type: 'diagnostic.demo', maxAttempts: 1 });
  await waitForJobStatus(harness, job.id, 'running');

  const attempt = selectRow(harness, 'SELECT * FROM job_attempts WHERE job_id = ?', job.id);
  const startedAt = attempt.started_at;

  await delay(OBSERVATION_WINDOW_MS);

  const pings = readPings(harness, job.id);
  assert.ok(pings.length >= 2, 'worker не получил ping-сообщений');

  const elapsedMs = Date.now() - startedAt;
  const allowed = Math.ceil(elapsedMs / PING_TEST_TIMEOUTS.heartbeatIntervalMs) + 1;
  assert.ok(
    pings.length <= allowed,
    `worker получил ${pings.length} ping за ${elapsedMs} мс, допустимо не больше ${allowed}`,
  );

  // Интервал между соседними ping'ами не меньше интервала heartbeat.
  for (let index = 1; index < pings.length; index += 1) {
    const gap = pings[index] - pings[index - 1];
    assert.ok(
      gap >= PING_TEST_TIMEOUTS.heartbeatIntervalMs - 50,
      `между ping'ами прошло ${gap} мс, интервал heartbeat — ${PING_TEST_TIMEOUTS.heartbeatIntervalMs} мс`,
    );
  }
});
