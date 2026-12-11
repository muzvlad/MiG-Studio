/**
 * Тесты устойчивости публикации результата задачи.
 *
 * Покрывают решения спецификации 025: технический сбой публикации — исход
 * задачи, а не авария процесса. Необработанный reject останавливал backend в
 * момент публикации и терял активных worker'ов.
 *
 * Сбой базы имитируется триггером SQLite: он отказывает ровно в момент
 * захвата права публикации или фиксации результата, не затрагивая остальную
 * работу backend'а.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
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

/**
 * Ставит триггер, отказывающий в захвате права публикации.
 *
 * Триггер срабатывает на переходе попытки в состояние `publishing`: это ровно
 * тот момент, когда публикация перестаёт быть безопасной откатом.
 *
 * @param {object} harness тестовая студия.
 * @param {number | null} attemptNumber номер попытки, на которой срабатывает
 *   триггер; `null` — на любой.
 */
function failPublicationCapture(harness, attemptNumber = null) {
  const condition =
    attemptNumber === null ? '' : ` AND NEW.attempt_number = ${Number(attemptNumber)}`;
  harness.temporary.connection.sqlite.exec(`
    CREATE TRIGGER test_fail_publication_capture
    BEFORE UPDATE ON job_attempts
    WHEN NEW.status = 'publishing'${condition}
    BEGIN
      SELECT RAISE(ABORT, 'publication capture failed');
    END;
  `);
}

/**
 * Ставит триггер, отказывающий в фиксации результата публикации.
 *
 * Право публикации к этому моменту уже захвачено: durable-манифест сохранён,
 * файлы перемещены, а финальная транзакция не выполнена.
 */
function failPublicationCommit(harness) {
  harness.temporary.connection.sqlite.exec(`
    CREATE TRIGGER test_fail_publication_commit
    BEFORE UPDATE ON job_attempts
    WHEN NEW.status = 'succeeded'
    BEGIN
      SELECT RAISE(ABORT, 'publication commit failed');
    END;
  `);
}

/** Убирает триггеры, имитирующие сбой публикации. */
function restorePublication(harness) {
  harness.temporary.connection.sqlite.exec('DROP TRIGGER IF EXISTS test_fail_publication_capture');
  harness.temporary.connection.sqlite.exec('DROP TRIGGER IF EXISTS test_fail_publication_commit');
}

/** Готовит попытку задачи и файл результата в temp-каталоге. */
function seedPublishingAttempt(harness, options = {}) {
  const jobId = options.jobId ?? randomUUID();
  const attemptId = randomUUID();
  const attemptNumber = options.attemptNumber ?? 1;
  const tempDir = `temp/jobs/${jobId}/attempt-${attemptNumber}-${attemptId}`;
  const content = options.content ?? 'результат';
  const absolute = join(harness.temporary.storageRoot, tempDir, 'result.txt');
  mkdirSync(dirname(absolute), { recursive: true });
  writeFileSync(absolute, content, 'utf8');

  harness.temporary.connection.sqlite
    .prepare(
      `INSERT INTO jobs (
         id, project_id, episode_id, scene_id, type, status, progress,
         input_json, output_json, error_code, error_message, attempts, max_attempts,
         cancel_requested_at, worker_id, protocol_version, idempotency_key,
         created_at, started_at, finished_at, heartbeat_at
       ) VALUES (?, NULL, NULL, NULL, ?, 'running', 0, '{}', NULL, NULL, NULL, ?, ?, NULL, NULL, NULL, NULL, 1, 1, NULL, 1)`,
    )
    .run(jobId, options.type ?? 'diagnostic.demo', attemptNumber, options.maxAttempts ?? 1);

  const seq = harness.temporary.connection.sqlite
    .prepare(
      `INSERT INTO job_attempts (
         seq, id, job_id, attempt_number, worker_id, status, temp_dir,
         cancel_requested_at, started_at, finished_at, result_manifest_json,
         created_at, updated_at
       ) VALUES (NULL, ?, ?, ?, 'fixture-worker', 'running', ?, NULL, 1, NULL, NULL, 1, 1)`,
    )
    .run(attemptId, jobId, attemptNumber, tempDir).lastInsertRowid;

  return {
    jobId,
    attemptId,
    seq,
    output: {
      path: 'result.txt',
      sha256: createHash('sha256').update(content).digest('hex'),
      size: Buffer.byteLength(content, 'utf8'),
    },
  };
}

/** Собирает опции публикатора из собранного backend. */
function publisherOptions(harness) {
  const { jobs } = harness.modules;
  return {
    client: harness.connection.client,
    jobs: jobs.createJobRepository(),
    attempts: jobs.createJobAttemptRepository(),
    logs: jobs.createJobLogRepository(),
    layout: jobs.createJobLayout(harness.temporary.storageRoot),
    storageRoot: harness.temporary.storageRoot,
    clock: harness.clock,
    audit: harness.composition.audit,
  };
}

/** Создаёт студию с fixture-worker'ом, завершающим задачу результатом. */
async function harnessFor(t) {
  const modules = await loadModules();
  const workers = createFixtureRegistry(modules, { file: 'run-dump-worker.mjs' });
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

test('публикатор возвращает исход error вместо исключения', async (t) => {
  const harness = await createHarness();
  t.after(async () => {
    await harness.cleanup();
  });

  const seeded = seedPublishingAttempt(harness);
  failPublicationCapture(harness);

  const outcome = await harness.modules.jobs.publishAttemptResult(publisherOptions(harness), {
    jobId: seeded.jobId,
    attemptId: seeded.attemptId,
    fencingToken: seeded.seq,
    output: [seeded.output],
  });

  assert.equal(outcome.kind, 'error');
  assert.equal(outcome.code, 'INTERNAL_ERROR');

  const attempt = selectRow(harness, 'SELECT * FROM job_attempts WHERE id = ?', seeded.attemptId);
  assert.equal(attempt.status, 'running', 'попытка не захватила право публикации');
  assert.equal(attempt.result_manifest_json, null);

  const entries = selectRows(harness, 'SELECT * FROM job_logs WHERE job_id = ?', seeded.jobId);
  assert.ok(
    entries.some((entry) => entry.level === 'error' && entry.data_json?.includes('INTERNAL_ERROR')),
    'в журнале задачи нет записи о сбое публикации',
  );
});

test('сбой публикации не роняет backend: задача переходит в failed', async (t) => {
  const harness = await harnessFor(t);
  const unhandled = [];
  const onUnhandled = (reason) => {
    unhandled.push(reason);
  };
  process.on('unhandledRejection', onUnhandled);
  t.after(() => {
    process.off('unhandledRejection', onUnhandled);
  });

  await harness.startManager();
  failPublicationCapture(harness);

  const job = await enqueue(harness, { type: 'diagnostic.demo', maxAttempts: 1 });
  const failed = await waitForJobStatus(harness, job.id, 'failed');

  assert.equal(failed.errorCode, 'RETRY_LIMIT_EXCEEDED');
  assert.equal(failed.output, null);

  const attempt = selectRow(harness, 'SELECT * FROM job_attempts WHERE job_id = ?', job.id);
  assert.equal(attempt.status, 'failed');

  const entries = selectRows(harness, 'SELECT * FROM job_logs WHERE job_id = ?', job.id);
  assert.ok(
    entries.some((entry) => entry.data_json?.includes('INTERNAL_ERROR')),
    'в журнале задачи нет кода причины сбоя публикации',
  );

  await delay(50);
  assert.deepEqual(unhandled, [], 'публикация породила необработанный reject');

  // Backend продолжает обслуживать запросы: падения процесса не было.
  const health = await inject(harness, { method: 'GET', url: '/api/v1/health' });
  assert.equal(health.statusCode, 200);
});

test('сбой публикации при свободных попытках возвращает задачу в очередь', async (t) => {
  const harness = await harnessFor(t);

  await harness.startManager();
  failPublicationCapture(harness, 1);

  const job = await enqueue(harness, { type: 'diagnostic.demo', maxAttempts: 2 });
  const completed = await waitForJobStatus(harness, job.id, 'completed');

  assert.equal(completed.attempts, 2, 'задача не была переочередирована после сбоя публикации');
  assert.equal(completed.output.files.length, 1);

  const attempts = selectRows(harness, 'SELECT * FROM job_attempts WHERE job_id = ?', job.id);
  assert.equal(attempts.length, 2);
  assert.equal(attempts[0].status, 'superseded');
  assert.equal(attempts[1].status, 'succeeded');
});

test('сбой после захвата права публикации оставляет результат recovery', async (t) => {
  const harness = await harnessFor(t);

  await harness.startManager();
  failPublicationCommit(harness);

  const job = await enqueue(harness, { type: 'diagnostic.demo', maxAttempts: 1 });
  await waitForJobStatus(harness, job.id, 'running');

  // Право публикации захвачено: манифест сохранён, файл перемещён, но
  // финальная транзакция не выполнена. Задача остаётся в `running` — её
  // доводит startup-recovery (§6.9.1).
  await delay(300);

  const attempt = selectRow(harness, 'SELECT * FROM job_attempts WHERE job_id = ?', job.id);
  assert.equal(attempt.status, 'publishing');
  assert.notEqual(attempt.result_manifest_json, null);

  const resultPath = join(harness.temporary.storageRoot, 'renders', job.id, 'run-message.json');
  assert.equal(existsSync(resultPath), true, 'файл результата потерян');

  restorePublication(harness);
  await harness.rebuild();

  const completed = await waitForJobStatus(harness, job.id, 'completed');
  assert.equal(completed.output.files.length, 1);
  assert.equal(existsSync(resultPath), true, 'файл результата не сохранён после recovery');
});
