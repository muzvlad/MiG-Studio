/**
 * Тесты fencing-модели Worker на уровне Job Manager.
 *
 * Покрывают TC-14-01…TC-14-08 и TC-14-11 (`docs/TEST_SPECIFICATION.md`,
 * раздел 17): попытки, монотонность fencing token, изоляция temp-каталога,
 * отклонение сообщений устаревшей и посторонней попытки, публикация при
 * запрошенной отмене.
 *
 * Сценарии выполняются против настоящего Job Manager и настоящих процессов
 * worker'ов: проверяется наблюдаемое поведение собранного backend.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import {
  createHarness,
  inject,
  insertAttemptFixture,
  insertJobFixture,
  loadModules,
  MUTATION_HEADERS,
  selectRow,
  selectRows,
  waitForJobStatus,
} from './lib/backend-harness.mjs';
import { createFixtureRegistry, FAST_JOB_TIMEOUTS } from './lib/worker-fixtures.mjs';

/**
 * Создаёт harness с fixture-worker'ом и запускает Job Manager.
 */
async function harnessFor(t, file, options = {}) {
  const modules = await loadModules();
  const workers = createFixtureRegistry(modules, { file, ...options });

  const harness = await createHarness({
    workers,
    jobTimeouts: FAST_JOB_TIMEOUTS,
  });

  t.after(async () => {
    await harness.cleanup();
  });

  await harness.startManager();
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

/** Читает журнал задачи. */
async function logs(harness, jobId) {
  const response = await inject(harness, {
    method: 'GET',
    url: `/api/v1/jobs/${jobId}/logs`,
  });
  assert.equal(response.statusCode, 200);
  return response.json().items;
}

/**
 * Создаёт задачу с одной завершённой попыткой.
 *
 * Новая попытка получает `seq` больше, чем у предыдущей: это нужно
 * сценариям с устаревшим и «будущим» fencing token.
 */
function seedPreviousAttempt(harness, jobId) {
  insertJobFixture(harness, {
    id: jobId,
    type: 'diagnostic.demo',
    status: 'queued',
    attempts: 1,
    maxAttempts: 2,
  });
  insertAttemptFixture(harness, {
    id: randomUUID(),
    jobId,
    attemptNumber: 1,
    status: 'superseded',
    workerId: 'fixture-worker',
  });
}

test('TC-14-01: каждая попытка сохраняется в job_attempts с уникальным идентификатором', async (t) => {
  const harness = await harnessFor(t, 'retry-worker.mjs');
  const job = await enqueue(harness, { type: 'diagnostic.demo', maxAttempts: 2 });

  await waitForJobStatus(harness, job.id, 'completed');

  const rows = selectRows(
    harness,
    'SELECT * FROM job_attempts WHERE job_id = ? ORDER BY seq',
    job.id,
  );
  assert.equal(rows.length, 2);

  const ids = rows.map((row) => row.id);
  assert.equal(new Set(ids).size, 2, 'идентификаторы попыток не уникальны');
  for (const id of ids) {
    assert.match(
      id,
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/,
      'идентификатор попытки не является UUID',
    );
  }

  assert.equal(rows[0].attempt_number, 1);
  assert.equal(rows[1].attempt_number, 2);
  assert.equal(rows[0].worker_id, 'fixture-worker');
  assert.ok(rows[0].seq < rows[1].seq);
});

test('TC-14-02: fencing token монотонно возрастает и не переиспользуется', async (t) => {
  const harness = await harnessFor(t, 'stable-worker.mjs');

  const columns = selectRows(harness, 'PRAGMA table_info(job_attempts)');
  const seqColumn = columns.find((column) => column.name === 'seq');
  assert.ok(seqColumn, 'в job_attempts нет колонки seq');
  assert.equal(seqColumn.type, 'INTEGER');
  assert.equal(seqColumn.pk, 1);

  const jobId = randomUUID();
  const attemptId = randomUUID();
  insertJobFixture(harness, {
    id: jobId,
    type: 'diagnostic.demo',
    status: 'queued',
    attempts: 0,
    maxAttempts: 1,
  });
  const deletedSeq = insertAttemptFixture(harness, {
    id: attemptId,
    jobId,
    attemptNumber: 1,
    status: 'superseded',
  });
  assert.ok(deletedSeq > 0);

  const sequence = selectRow(
    harness,
    "SELECT * FROM sqlite_sequence WHERE name = 'job_attempts'",
  );
  assert.ok(sequence, 'sqlite_sequence не содержит записи для job_attempts');
  assert.equal(sequence.seq, deletedSeq);

  harness.temporary.connection.sqlite
    .prepare('DELETE FROM job_attempts WHERE id = ?')
    .run(attemptId);

  await harness.startManager();
  await waitForJobStatus(harness, jobId, 'running');

  const rows = selectRows(
    harness,
    'SELECT * FROM job_attempts WHERE job_id = ? ORDER BY seq',
    jobId,
  );
  assert.equal(rows.length, 1);
  assert.ok(
    rows[0].seq > deletedSeq,
    `fencing token переиспользован: ${rows[0].seq} <= ${deletedSeq}`,
  );
});

test('TC-14-03: worker получает только temp-каталог своей попытки', async (t) => {
  const harness = await harnessFor(t, 'run-dump-worker.mjs');
  const job = await enqueue(harness, { type: 'diagnostic.demo' });

  await waitForJobStatus(harness, job.id, 'completed');

  const dumpPath = join(harness.temporary.storageRoot, 'renders', job.id, 'run-message.json');
  assert.ok(existsSync(dumpPath), 'отчёт worker\'а не опубликован');

  const message = JSON.parse(readFileSync(dumpPath, 'utf8'));
  const attempt = selectRow(
    harness,
    'SELECT * FROM job_attempts WHERE job_id = ?',
    job.id,
  );

  assert.equal(message.attemptTempDir, attempt.temp_dir);
  assert.match(message.attemptTempDir, new RegExp(`^temp/jobs/${job.id}/attempt-1-`));
  assert.equal(
    JSON.stringify(message).includes('renders'),
    false,
    'worker не должен знать финальный путь результата',
  );
});

test('TC-14-04: результат вне temp-каталога попытки не публикуется', async (t) => {
  const harness = await harnessFor(t, 'outside-result-worker.mjs');
  const job = await enqueue(harness, { type: 'diagnostic.demo' });

  await waitForJobStatus(harness, job.id, 'running');

  const entries = await logs(harness, job.id);
  const rejection = entries.find((entry) => entry.data?.code === 'ATTEMPT_NOT_PUBLISHABLE');
  assert.ok(rejection, 'в журнале нет записи об отклонении результата');

  const row = selectRow(harness, 'SELECT * FROM jobs WHERE id = ?', job.id);
  assert.equal(row.status, 'running');
  assert.equal(row.output_json, null);
  assert.equal(row.finished_at, null);

  const attempt = selectRow(harness, 'SELECT * FROM job_attempts WHERE job_id = ?', job.id);
  assert.equal(attempt.status, 'running');
  assert.equal(attempt.finished_at, null);

  assert.equal(
    existsSync(join(harness.temporary.storageRoot, 'renders', job.id)),
    false,
    'финальный файл не должен быть создан',
  );
});

test('TC-14-05: позднее сообщение от устаревшей попытки отклоняется', async (t) => {
  const harness = await harnessFor(t, 'stale-token-worker.mjs');

  const jobId = randomUUID();
  seedPreviousAttempt(harness, jobId);

  await waitForJobStatus(harness, jobId, 'running');

  const entries = await logs(harness, jobId);
  const rejection = entries.find((entry) => entry.data?.code === 'STALE_ATTEMPT_REJECTED');
  assert.ok(rejection, 'в журнале нет записи об отклонении устаревшего сообщения');

  const row = selectRow(harness, 'SELECT * FROM jobs WHERE id = ?', jobId);
  assert.equal(row.status, 'running');
  assert.equal(row.output_json, null);

  const attempts = selectRows(
    harness,
    'SELECT * FROM job_attempts WHERE job_id = ? ORDER BY seq',
    jobId,
  );
  assert.equal(attempts.length, 2);
  assert.equal(attempts[0].status, 'superseded');
  assert.equal(attempts[1].status, 'running');
});

test('TC-14-05: сообщение с fencing token впереди текущего отклоняется', async (t) => {
  const harness = await harnessFor(t, 'future-token-worker.mjs');

  const jobId = randomUUID();
  seedPreviousAttempt(harness, jobId);

  await waitForJobStatus(harness, jobId, 'running');

  const entries = await logs(harness, jobId);
  const rejection = entries.find(
    (entry) => entry.data?.code === 'ATTEMPT_FENCING_VIOLATION',
  );
  assert.ok(rejection, 'в журнале нет записи о нарушении fencing token');

  const row = selectRow(harness, 'SELECT * FROM jobs WHERE id = ?', jobId);
  assert.equal(row.status, 'running');
  assert.equal(row.output_json, null);
});

test('TC-14-06: сообщение с несуществующим attempt id отклоняется', async (t) => {
  const harness = await harnessFor(t, 'unknown-attempt-worker.mjs');
  const job = await enqueue(harness, { type: 'diagnostic.demo' });

  await waitForJobStatus(harness, job.id, 'running');

  const entries = await logs(harness, job.id);
  const rejection = entries.find((entry) => entry.data?.code === 'STALE_ATTEMPT_REJECTED');
  assert.ok(rejection, 'в журнале нет записи об отклонении сообщения');

  const row = selectRow(harness, 'SELECT * FROM jobs WHERE id = ?', job.id);
  assert.equal(row.status, 'running');
  assert.equal(row.output_json, null);

  const attempts = selectRows(harness, 'SELECT * FROM job_attempts WHERE job_id = ?', job.id);
  assert.equal(attempts.length, 1);
});

test('TC-14-07: отмена запрошена — результат не публикуется', async (t) => {
  const harness = await harnessFor(t, 'cancel-then-complete-worker.mjs');
  const job = await enqueue(harness, { type: 'diagnostic.demo' });

  await waitForJobStatus(harness, job.id, 'running');

  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/jobs/${job.id}/cancel`,
    headers: MUTATION_HEADERS,
  });
  assert.equal(response.statusCode, 200, response.body);

  const cancelled = await waitForJobStatus(harness, job.id, 'cancelled');
  assert.equal(cancelled.output, null);

  const row = selectRow(harness, 'SELECT * FROM jobs WHERE id = ?', job.id);
  assert.equal(row.status, 'cancelled');
  assert.equal(row.output_json, null);
  assert.notEqual(row.finished_at, null);

  const attempt = selectRow(harness, 'SELECT * FROM job_attempts WHERE job_id = ?', job.id);
  assert.equal(attempt.status, 'cancelled');
  assert.notEqual(attempt.finished_at, null);

  assert.equal(
    existsSync(join(harness.temporary.storageRoot, 'renders', job.id)),
    false,
    'финальный файл результата не должен быть создан',
  );

  const entries = await logs(harness, job.id);
  assert.ok(entries.some((entry) => entry.data?.code === 'CANCELLED'));
});

test('TC-14-08: позднее сообщение старой попытки не публикует результат повторно', async (t) => {
  const harness = await harnessFor(t, 'stale-token-worker.mjs');

  const jobId = randomUUID();
  seedPreviousAttempt(harness, jobId);

  await waitForJobStatus(harness, jobId, 'running');

  const row = selectRow(harness, 'SELECT * FROM jobs WHERE id = ?', jobId);
  assert.equal(row.status, 'running');
  assert.equal(row.output_json, null);

  const attempts = selectRows(
    harness,
    'SELECT * FROM job_attempts WHERE job_id = ? ORDER BY seq',
    jobId,
  );
  assert.equal(attempts.length, 2);
  assert.equal(attempts[0].status, 'superseded');
  assert.equal(attempts[1].status, 'running');

  assert.equal(
    existsSync(join(harness.temporary.storageRoot, 'renders', jobId)),
    false,
    'финальный результат не должен быть опубликован',
  );
});

test('TC-14-11: пока попытка в publishing, новая попытка не выделяется', async (t) => {
  const harness = await harnessFor(t, 'stable-worker.mjs');

  const jobId = randomUUID();
  const attemptId = randomUUID();
  insertJobFixture(harness, {
    id: jobId,
    type: 'diagnostic.demo',
    status: 'running',
    attempts: 1,
    maxAttempts: 2,
    workerId: 'fixture-worker',
    protocolVersion: '1.0',
  });
  insertAttemptFixture(harness, {
    id: attemptId,
    jobId,
    attemptNumber: 1,
    status: 'publishing',
    workerId: 'fixture-worker',
    tempDir: `temp/jobs/${jobId}/attempt-1-${attemptId}`,
    resultManifestJson: JSON.stringify({
      version: 1,
      jobId,
      attemptId,
      files: [],
    }),
  });

  // Планировщик не должен выделять новую попытку для задачи в `publishing`.
  await new Promise((resolvePromise) => setTimeout(resolvePromise, 300));

  const row = selectRow(harness, 'SELECT * FROM jobs WHERE id = ?', jobId);
  assert.equal(row.status, 'running');
  assert.equal(row.attempts, 1);

  const attempts = selectRows(harness, 'SELECT * FROM job_attempts WHERE job_id = ?', jobId);
  assert.equal(attempts.length, 1);
  assert.equal(attempts[0].status, 'publishing');
});
