/**
 * Stage 11: resource guard и ограничение heavy concurrency.
 *
 * Закрывает acceptance criterion 20 (`docs/ROADMAP.md` §5.3): тяжёлые задачи
 * выполняются по одной одновременно, а запуск при недостатке RAM/disk
 * блокируется проверкой ресурсов (`docs/ARCHITECTURE.md` §10.4).
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  createHarness,
  delay,
  loadModules,
  selectRows,
  waitForJobStatus,
} from './lib/backend-harness.mjs';
import { createFixtureRegistry, FAST_JOB_TIMEOUTS } from './lib/worker-fixtures.mjs';

/**
 * Создаёт harness с fixture-worker'ом для тяжёлых задач.
 *
 * @param {object} t Контекст теста.
 * @param {object} options Переопределения композиции.
 */
async function harnessFor(t, options = {}) {
  const modules = await loadModules();
  const workers = createFixtureRegistry(modules, {
    file: 'heavy-worker.mjs',
    // `generate_audio` — тяжёлый тип без серверного снимка: постановка идёт
    // через общий API задач, а проверка остаётся чисто про heavy concurrency.
    jobTypes: ['generate_audio'],
    ...options.workerOptions,
  });

  const harness = await createHarness({
    workers,
    jobTimeouts: FAST_JOB_TIMEOUTS,
    ...options.composition,
  });

  t.after(async () => {
    await harness.cleanup();
  });

  return harness;
}

/** Ставит тяжёлую задачу в очередь. */
async function enqueueHeavy(harness, payload = { prompt: 'test' }) {
  const response = await harness.app.inject({
    method: 'POST',
    url: '/api/v1/jobs',
    headers: { host: '127.0.0.1:3210', 'x-mig-request': '1' },
    payload: { type: 'generate_audio', payload },
  });
  assert.equal(response.statusCode, 201, response.body);
  return response.json().id;
}

test('Stage 11: тяжёлые задачи выполняются по одной одновременно', async (t) => {
  const harness = await harnessFor(t, {
    composition: {
      // Проверка ресурсов отдельно (второй тест); здесь она не должна влиять.
      resourceGuard: {
        minimumFreeDiskBytes: 0,
        minimumFreeMemoryBytes: 0,
      },
    },
  });
  await harness.startManager();

  const first = await enqueueHeavy(harness);
  const second = await enqueueHeavy(harness);

  // Первая тяжёлая задача занимает единственный слот.
  await waitForJobStatus(harness, first, 'running');
  await delay(300);

  const attempts = selectRows(harness, 'SELECT * FROM job_attempts ORDER BY seq');
  const running = attempts.filter((attempt) => attempt.status === 'running');
  assert.equal(running.length, 1, 'одновременно выполняется ровно одна тяжёлая задача');

  const secondRow = selectRows(harness, 'SELECT * FROM jobs WHERE id = ?', second)[0];
  assert.equal(secondRow.status, 'queued', 'вторая тяжёлая задача остаётся в очереди');

  // У попытки второй задачи не было: слот не выделялся.
  const secondAttempts = selectRows(harness, 'SELECT * FROM job_attempts WHERE job_id = ?', second);
  assert.equal(secondAttempts.length, 0, 'у второй тяжёлой задачи нет попытки');
});

test('Stage 11: нехватка ресурсов блокирует запуск тяжёлой задачи', async (t) => {
  const harness = await harnessFor(t, {
    composition: {
      resourceGuard: {
        minimumFreeDiskBytes: Number.MAX_SAFE_INTEGER,
        minimumFreeMemoryBytes: 0,
      },
    },
  });
  await harness.startManager();

  const jobId = await enqueueHeavy(harness);
  const failed = await waitForJobStatus(harness, jobId, 'failed');

  assert.equal(failed.errorCode, 'RESOURCE_GUARD_FAILED');

  const logs = selectRows(harness, 'SELECT * FROM job_logs WHERE job_id = ?', jobId);
  assert.ok(
    logs.some((log) => String(log.data_json).includes('RESOURCE_GUARD_FAILED')),
    'в журнале задачи есть запись о срабатывании resource guard',
  );
});
