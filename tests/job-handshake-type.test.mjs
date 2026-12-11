/**
 * Тесты handshake worker'а: проверка задачи и типа.
 *
 * Раньше backend подставлял тип задачи по умолчанию (`diagnostic.demo`), если
 * задача удалена или её тип не соответствует протоколу: worker получал
 * команду на чужой тип задачи, а расхождение скрывалось утверждением типа.
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import {
  createHarness,
  delay,
  inject,
  loadModules,
  MUTATION_HEADERS,
  selectRow,
  selectRows,
  waitForJobStatus,
} from './lib/backend-harness.mjs';
import { createFixtureRegistry, FAST_JOB_TIMEOUTS } from './lib/worker-fixtures.mjs';

/** Создаёт студию с fixture-worker'ом, откладывающим handshake. */
async function harnessFor(t, file, options = {}) {
  const modules = await loadModules();
  const workers = createFixtureRegistry(modules, { file, ...options });
  const harness = await createHarness({ workers, jobTimeouts: FAST_JOB_TIMEOUTS });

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

/** Ждёт появления попытки задачи. */
async function waitForAttempt(harness, jobId, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    const row = selectRow(harness, 'SELECT * FROM job_attempts WHERE job_id = ?', jobId);
    if (row !== undefined) {
      return row;
    }
    await delay(10);
  }

  throw new Error(`задача ${jobId} не получила попытку за ${timeoutMs} мс`);
}

/** Абсолютный путь temp-каталога попытки. */
function attemptTempPath(harness, attempt) {
  return join(harness.temporary.storageRoot, 'temp', 'jobs', attempt.job_id, `attempt-${attempt.attempt_number}-${attempt.id}`);
}

/** Читает ответ backend'а на handshake. */
function readHelloAck(harness, attempt) {
  const path = join(attemptTempPath(harness, attempt), 'hello-ack.json');
  assert.equal(existsSync(path), true, 'worker не получил ответ на handshake');
  return JSON.parse(readFileSync(path, 'utf8'));
}

test('handshake для удалённой задачи отклоняется', async (t) => {
  const harness = await harnessFor(t, 'delayed-hello-worker.mjs');
  await harness.startManager();

  const job = await enqueue(harness, { type: 'diagnostic.demo', maxAttempts: 1 });
  const attempt = await waitForAttempt(harness, job.id);

  // Задача удалена, пока worker ждёт сигнала на handshake.
  harness.temporary.connection.sqlite.prepare('DELETE FROM jobs WHERE id = ?').run(job.id);

  writeFileSync(join(attemptTempPath(harness, attempt), 'release.txt'), 'release', 'utf8');

  const deadline = Date.now() + 10_000;
  let ack = null;
  while (Date.now() < deadline && ack === null) {
    const path = join(attemptTempPath(harness, attempt), 'hello-ack.json');
    if (existsSync(path)) {
      ack = JSON.parse(readFileSync(path, 'utf8'));
      break;
    }
    await delay(25);
  }

  assert.ok(ack, 'worker не получил ответ на handshake');
  assert.equal(ack.accepted, false);
  assert.equal(ack.errorCode, 'ATTEMPT_NOT_PUBLISHABLE');
});

test('handshake с типом задачи вне протокола отклоняется', async (t) => {
  const harness = await harnessFor(t, 'delayed-hello-worker.mjs', { jobTypes: ['custom.type'] });
  await harness.startManager();

  // Тип задачи вне перечня протокола нельзя поставить через API: строка
  // создаётся напрямую, как будто её добавил внешний процесс.
  const jobId = '33333333-3333-4333-8333-333333333333';
  harness.temporary.connection.sqlite
    .prepare(
      `INSERT INTO jobs (
         id, project_id, episode_id, scene_id, type, status, progress,
         input_json, output_json, error_code, error_message, attempts, max_attempts,
         cancel_requested_at, worker_id, protocol_version, idempotency_key,
         created_at, started_at, finished_at, heartbeat_at
       ) VALUES (?, NULL, NULL, NULL, 'custom.type', 'queued', 0, '{}', NULL, NULL, NULL, 0, 1, NULL, NULL, NULL, NULL, 1, NULL, NULL, NULL)`,
    )
    .run(jobId);

  const attempt = await waitForAttempt(harness, jobId);
  writeFileSync(join(attemptTempPath(harness, attempt), 'release.txt'), 'release', 'utf8');

  const deadline = Date.now() + 10_000;
  let ack = null;
  while (Date.now() < deadline && ack === null) {
    const path = join(attemptTempPath(harness, attempt), 'hello-ack.json');
    if (existsSync(path)) {
      ack = JSON.parse(readFileSync(path, 'utf8'));
      break;
    }
    await delay(25);
  }

  assert.ok(ack, 'worker не получил ответ на handshake');
  assert.equal(ack.accepted, false);
  assert.equal(ack.errorCode, 'WORKER_PROTOCOL_MISMATCH');

  const failed = await waitForJobStatus(harness, jobId, 'failed');
  assert.equal(failed.errorCode, 'WORKER_PROTOCOL_MISMATCH');
});

test('тип задачи в команде run совпадает с типом в БД', async (t) => {
  const harness = await harnessFor(t, 'run-type-dump-worker.mjs');
  await harness.startManager();

  const job = await enqueue(harness, { type: 'diagnostic.demo', maxAttempts: 1 });
  await waitForJobStatus(harness, job.id, 'completed');

  const dumpPath = join(tmpdir(), 'mig-studio-run-dumps', `run-${job.id}.json`);
  t.after(() => {
    rmSync(dumpPath, { force: true });
  });

  assert.equal(existsSync(dumpPath), true, 'worker не получил команду run');

  const run = JSON.parse(readFileSync(dumpPath, 'utf8'));
  const row = selectRow(harness, 'SELECT type FROM jobs WHERE id = ?', job.id);
  assert.equal(run.jobType, row.type);
  assert.equal(run.jobType, 'diagnostic.demo');

  const attempts = selectRows(harness, 'SELECT * FROM job_attempts WHERE job_id = ?', job.id);
  assert.equal(attempts.length, 1);
});
