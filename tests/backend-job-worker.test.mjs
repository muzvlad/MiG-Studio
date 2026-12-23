/**
 * Тесты Worker Protocol: handshake, heartbeat, retry, отмена.
 *
 * Покрывают TC-06-01…TC-06-12 (`docs/TEST_SPECIFICATION.md`, раздел 9).
 *
 * Тесты поднимают настоящий Job Manager и запускают настоящие процессы
 * worker'ов: проверяется поведение собранного backend, а не отдельная
 * копия логики. Негативные сценарии используют fixture-worker'ов из
 * `tests/fixtures/workers`: они реализуют протокол вручную и нарушают его
 * ровно в том одном месте, которое проверяет тест.
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import {
  createHarness,
  delay,
  inject,
  insertAttemptFixture,
  insertJobFixture,
  loadModules,
  MUTATION_HEADERS,
  repoRoot,
  selectRow,
  selectRows,
  waitForJobLog,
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

/** Читает попытки задачи. */
async function attempts(harness, jobId) {
  const response = await inject(harness, {
    method: 'GET',
    url: `/api/v1/jobs/${jobId}/attempts`,
  });
  assert.equal(response.statusCode, 200);
  return response.json().items;
}

/**
 * Проверяет, что temp-каталоги попыток задачи удалены.
 *
 * Проверка опрашивает каталог: рабочий каталог worker'а на Windows занят до
 * выхода процесса, поэтому удаление temp-каталога завершается с задержкой.
 */
async function assertNoAttemptTempDirs(harness, jobId) {
  const tempRoot = join(harness.temporary.storageRoot, 'temp', 'jobs', jobId);
  const deadline = Date.now() + 5_000;

  const entries = () => {
    if (!existsSync(tempRoot)) {
      return [];
    }
    return readdirSync(tempRoot).filter((entry) => entry.startsWith('attempt-'));
  };

  while (Date.now() < deadline) {
    if (entries().length === 0) {
      return;
    }
    await delay(50);
  }

  assert.deepEqual(entries(), [], 'temp-каталог попытки не удалён');
}

test('TC-06-01: успешный handshake фиксирует worker и версию протокола', async (t) => {
  const harness = await harnessFor(t, 'stable-worker.mjs');
  const job = await enqueue(harness, { type: 'diagnostic.demo' });

  const running = await waitForJobStatus(harness, job.id, 'running');
  assert.equal(running.workerId, 'fixture-worker');
  assert.equal(running.protocolVersion, '1.0');
  assert.notEqual(running.startedAt, null);
  assert.notEqual(running.heartbeatAt, null);

  const rows = await attempts(harness, job.id);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].attemptNumber, 1);
  assert.equal(rows[0].status, 'running');
  assert.equal(rows[0].workerId, 'fixture-worker');
  assert.ok(rows[0].tempDir.startsWith('temp/jobs/'));
});

test('TC-06-02: несовпадающая версия протокола отклоняется', async (t) => {
  const harness = await harnessFor(t, 'mismatch-worker.mjs');
  const job = await enqueue(harness, { type: 'diagnostic.demo' });

  const failed = await waitForJobStatus(harness, job.id, 'failed');
  assert.equal(failed.errorCode, 'WORKER_PROTOCOL_MISMATCH');

  const row = selectRow(harness, 'SELECT * FROM jobs WHERE id = ?', job.id);
  assert.equal(row.protocol_version, null);
  assert.equal(row.worker_id, null);
  assert.notEqual(row.finished_at, null);

  const entries = await logs(harness, job.id);
  assert.ok(
    entries.some((entry) => entry.data?.code === 'WORKER_PROTOCOL_MISMATCH'),
    'в журнале нет записи о несовпадении версии протокола',
  );
});

test('TC-06-03: сообщение неизвестного типа игнорируется', async (t) => {
  const harness = await harnessFor(t, 'unknown-message-worker.mjs');
  const job = await enqueue(harness, { type: 'diagnostic.demo' });

  await waitForJobStatus(harness, job.id, 'running');

  const rejection = await waitForJobLog(harness, job.id, 'WORKER_PROTOCOL_MISMATCH');
  assert.ok(rejection, 'в журнале нет записи об отклонённом сообщении');
  assert.match(String(rejection.data.detail), /unknown_type/);

  const row = selectRow(harness, 'SELECT * FROM jobs WHERE id = ?', job.id);
  assert.equal(row.status, 'running');
  assert.equal(row.output_json, null);
  assert.equal(row.progress, 0);
});

test('TC-06-04: сообщение с чужим jobId игнорируется', async (t) => {
  const harness = await harnessFor(t, 'foreign-job-worker.mjs');
  const job = await enqueue(harness, { type: 'diagnostic.demo' });

  // Вторая задача создаётся фикстурой: её тип не зарегистрирован в registry,
  // поэтому планировщик её не подхватывает.
  insertJobFixture(harness, {
    id: '00000000-0000-4000-8000-000000000000',
    type: 'render',
    status: 'queued',
  });

  await waitForJobStatus(harness, job.id, 'running');

  const rejection = await waitForJobLog(harness, job.id, 'STALE_ATTEMPT_REJECTED');
  assert.ok(rejection, 'в журнале нет записи об отклонённом сообщении');

  const row = selectRow(harness, 'SELECT * FROM jobs WHERE id = ?', job.id);
  assert.equal(row.status, 'running');
  assert.equal(row.progress, 0);

  const foreign = selectRow(
    harness,
    'SELECT * FROM jobs WHERE id = ?',
    '00000000-0000-4000-8000-000000000000',
  );
  assert.equal(foreign.status, 'queued');
});

test('TC-06-05: heartbeat timeout переводит job в failed', async (t) => {
  const harness = await harnessFor(t, 'silent-worker.mjs');
  const job = await enqueue(harness, { type: 'diagnostic.demo' });

  await waitForJobStatus(harness, job.id, 'running');
  const failed = await waitForJobStatus(harness, job.id, 'failed');

  assert.equal(failed.errorCode, 'WORKER_LOST');
  assert.equal(failed.attempts, 1);
  assert.notEqual(failed.finishedAt, null);

  const entries = await logs(harness, job.id);
  assert.ok(
    entries.some((entry) => entry.data?.code === 'WORKER_LOST'),
    'в журнале нет записи о потере worker\'а',
  );
});

test('TC-06-06: retry возвращает job в очередь и увеличивает число попыток', async (t) => {
  const harness = await harnessFor(t, 'retry-worker.mjs');
  const job = await enqueue(harness, { type: 'diagnostic.demo', maxAttempts: 2 });

  const completed = await waitForJobStatus(harness, job.id, 'completed');
  assert.equal(completed.attempts, 2);
  assert.equal(completed.output.files.length, 1);
  assert.equal(
    completed.output.files[0].path,
    `renders/${job.id}/result.txt`,
  );

  const rows = await attempts(harness, job.id);
  assert.equal(rows.length, 2);
  // Попытки возвращаются свежими первыми: последняя попытка — успешная.
  assert.equal(rows[0].status, 'succeeded');
  assert.equal(rows[0].attemptNumber, 2);
  assert.equal(rows[1].status, 'superseded');
  assert.equal(rows[1].attemptNumber, 1);
  assert.ok(rows[0].seq > rows[1].seq, 'fencing token не вырос');
  assert.notEqual(rows[0].attemptId, rows[1].attemptId);
});

test('TC-06-07: graceful cancellation подтверждается worker\'ом', async (t) => {
  const harness = await harnessFor(t, 'cancel-worker.mjs');
  const job = await enqueue(harness, { type: 'diagnostic.demo' });

  await waitForJobStatus(harness, job.id, 'running');

  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/jobs/${job.id}/cancel`,
    headers: MUTATION_HEADERS,
  });
  assert.equal(response.statusCode, 200, response.body);

  const cancelled = response.json();
  assert.equal(cancelled.status, 'cancelled');
  assert.notEqual(cancelled.cancelRequestedAt, null);
  assert.notEqual(cancelled.finishedAt, null);
  assert.equal(cancelled.output, null);

  const row = selectRow(harness, 'SELECT * FROM jobs WHERE id = ?', job.id);
  assert.equal(row.status, 'cancelled');
  assert.notEqual(row.cancel_requested_at, null);
  assert.notEqual(row.finished_at, null);
  assert.equal(row.output_json, null);

  const attemptRows = await attempts(harness, job.id);
  assert.equal(attemptRows[0].status, 'cancelled');

  const audit = selectRow(
    harness,
    "SELECT * FROM audit_logs WHERE entity_type = 'job' AND entity_id = ? AND action = 'job.cancelled'",
    job.id,
  );
  assert.ok(audit, 'в audit_logs нет записи об отмене задачи');
});

test('TC-06-08: отсутствие подтверждения отмены приводит к принудительному завершению', async (t) => {
  const harness = await harnessFor(t, 'ignore-cancel-worker.mjs');
  const job = await enqueue(harness, { type: 'diagnostic.demo' });

  await waitForJobStatus(harness, job.id, 'running');

  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/jobs/${job.id}/cancel`,
    headers: MUTATION_HEADERS,
  });
  assert.equal(response.statusCode, 200, response.body);

  const cancelled = response.json();
  assert.equal(cancelled.status, 'cancelled');
  assert.equal(cancelled.output, null);

  const row = selectRow(harness, 'SELECT * FROM jobs WHERE id = ?', job.id);
  assert.equal(row.status, 'cancelled');
  assert.equal(row.output_json, null);
});

test('TC-06-09: повторная попытка не создаёт дубликат результата', async (t) => {
  const harness = await harnessFor(t, 'resume-worker.mjs');
  const job = await enqueue(harness, { type: 'diagnostic.demo', maxAttempts: 2 });

  const completed = await waitForJobStatus(harness, job.id, 'completed');
  assert.equal(completed.attempts, 2);
  assert.equal(completed.output.files.length, 1);
  assert.equal(completed.output.files[0].path, `renders/${job.id}/result.txt`);

  const resultDir = join(harness.temporary.storageRoot, 'renders', job.id);
  const files = readdirSync(resultDir);
  assert.deepEqual(files, ['result.txt'], 'в финальном каталоге больше одного файла');

  // Незавершённый файл первой попытки не переиспользуется: его temp-каталог
  // удалён при переочередивании.
  await assertNoAttemptTempDirs(harness, job.id);
});

test('TC-06-10: worker не имеет доступа к API repository backend\'а', async (t) => {
  const harness = await harnessFor(t, 'env-probe-worker.mjs');
  const job = await enqueue(harness, { type: 'diagnostic.demo' });

  const completed = await waitForJobStatus(harness, job.id, 'completed');

  const manifestPath = join(
    harness.temporary.storageRoot,
    'renders',
    job.id,
    'environment.json',
  );
  assert.ok(existsSync(manifestPath), 'отчёт worker\'а не опубликован');

  const report = JSON.parse(readFileSync(manifestPath, 'utf8'));
  assert.deepEqual(report.environment, [
    'MIG_STORAGE_ROOT',
    'MIG_WORKER_ATTEMPT_ID',
    'MIG_WORKER_ATTEMPT_NUMBER',
    'MIG_WORKER_FENCING_TOKEN',
    'MIG_WORKER_JOB_ID',
    'MIG_WORKER_JOB_TYPE',
    'MIG_WORKER_PROTOCOL_VERSION',
    'MIG_WORKER_TOKEN',
  ]);

  // Матрица ADR-002 запрещает worker'у зависеть от пакета базы данных:
  // единственная точка записи в SQLite — backend.
  const manifest = JSON.parse(
    readFileSync(join(repoRoot, 'workers', 'media-worker', 'package.json'), 'utf8'),
  );
  assert.equal(manifest.dependencies['@mig-studio/database'], undefined);
  assert.equal(completed.output.files.length, 1);
});

test('TC-06-11: рестарт backend разрешает зависшие running jobs', async (t) => {
  const harness = await harnessFor(t, 'silent-worker.mjs');

  const jobId = '11111111-1111-4111-8111-111111111111';
  const attemptId = '22222222-2222-4222-8222-222222222222';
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
    workerId: 'fixture-worker',
    status: 'running',
    tempDir: `temp/jobs/${jobId}/attempt-1-${attemptId}`,
  });

  await harness.rebuild();

  const job = await waitForJobStatus(harness, jobId, ['running', 'queued', 'failed']);
  assert.ok(job.attempts >= 1);

  const attemptRows = selectRows(
    harness,
    'SELECT * FROM job_attempts WHERE job_id = ? ORDER BY seq',
    jobId,
  );
  assert.ok(attemptRows.length >= 1);
  assert.notEqual(attemptRows[0].status, 'running', 'попытка предыдущего worker\'а не разрешена');
});

test('TC-06-12: ошибка worker\'а после записи результата не фиксирует неполный output', async (t) => {
  const harness = await harnessFor(t, 'partial-result-worker.mjs');
  const job = await enqueue(harness, { type: 'diagnostic.demo' });

  const failed = await waitForJobStatus(harness, job.id, 'failed');

  assert.equal(failed.output, null);
  assert.equal(failed.errorCode, 'WORKER_LOST');

  const row = selectRow(harness, 'SELECT * FROM jobs WHERE id = ?', job.id);
  assert.equal(row.output_json, null);

  const attemptRows = await attempts(harness, job.id);
  assert.equal(attemptRows[0].status, 'failed');

  await assertNoAttemptTempDirs(harness, job.id);
});

test('встроенный worker публикует результат демонстрационной задачи', async (t) => {
  // Настоящий worker поднимается отдельным процессом: окно ожидания
  // heartbeat для него шире, чем для fixture-worker'ов.
  const harness = await createHarness({
    jobTimeouts: { ...FAST_JOB_TIMEOUTS, workerTimeoutMs: 60_000 },
  });
  t.after(async () => {
    await harness.cleanup();
  });
  await harness.startManager();

  const job = await enqueue(harness, {
    type: 'diagnostic.demo',
    payload: { message: 'Проверка встроенного worker\'а' },
  });

  const completed = await waitForJobStatus(harness, job.id, 'completed');
  assert.equal(completed.workerId, 'media-worker');
  assert.equal(completed.protocolVersion, '1.0');
  assert.equal(completed.output.files.length, 1);
  assert.equal(completed.output.files[0].path, `renders/${job.id}/diagnostic-demo.json`);

  const resultPath = join(
    harness.temporary.storageRoot,
    'renders',
    job.id,
    'diagnostic-demo.json',
  );
  assert.ok(existsSync(resultPath), 'файл результата не опубликован');

  const content = JSON.parse(readFileSync(resultPath, 'utf8'));
  assert.equal(content.jobId, job.id);
  assert.equal(content.message, 'Проверка встроенного worker\'а');
  assert.equal(content.attempt, 1);
});
