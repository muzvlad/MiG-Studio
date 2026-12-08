/**
 * Тесты двухфазной публикации результата задачи.
 *
 * Покрывают TC-14-09…TC-14-18 и TC-15-06, TC-15-07
 * (`docs/TEST_SPECIFICATION.md`, разделы 17 и 18).
 *
 * Сценарии публикации проверяются на уровне публикатора: тест сам готовит
 * состояние БД (попытка, temp-каталог, durable-манифест) и вызывает
 * `publishAttemptResult`/`recoverJobs` собранного backend. Так проверяется
 * порядок проверок фазы A, условный захват права публикации и reconciliation
 * после рестарта — без зависимости от таймингов живого worker'а.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { randomUUID } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';

import {
  createHarness,
  insertAttemptFixture,
  insertJobFixture,
  selectRow,
  selectRows,
} from './lib/backend-harness.mjs';

/**
 * Создаёт harness с публикатором результата.
 *
 * Публикатор собирается из тех же фабрик, что и production-композиция:
 * проверяется настоящий код модуля, а не его копия.
 */
async function publisherFor(t) {
  const harness = await createHarness();
  t.after(async () => {
    await harness.cleanup();
  });

  const { jobs } = harness.modules;
  const client = harness.connection.client;

  const options = {
    client,
    jobs: jobs.createJobRepository(),
    attempts: jobs.createJobAttemptRepository(),
    logs: jobs.createJobLogRepository(),
    layout: jobs.createJobLayout(harness.temporary.storageRoot),
    storageRoot: harness.temporary.storageRoot,
    clock: harness.clock,
    audit: harness.composition.audit,
  };

  return { harness, options };
}

/** Создаёт задачу в состоянии `running`. */
function seedJob(harness, options = {}) {
  const id = options.id ?? randomUUID();
  insertJobFixture(harness, {
    id,
    type: options.type ?? 'diagnostic.demo',
    status: options.status ?? 'running',
    attempts: options.attempts ?? 1,
    maxAttempts: options.maxAttempts ?? 1,
    inputJson: options.inputJson ?? '{}',
    workerId: 'fixture-worker',
    protocolVersion: '1.0',
    cancelRequestedAt: options.cancelRequestedAt ?? null,
    startedAt: 1,
    heartbeatAt: 1,
  });
  return id;
}

/** Создаёт попытку задачи. */
function seedAttempt(harness, options) {
  const id = options.id ?? randomUUID();
  const seq = insertAttemptFixture(harness, {
    id,
    jobId: options.jobId,
    attemptNumber: options.attemptNumber ?? 1,
    seq: options.seq ?? null,
    status: options.status ?? 'running',
    tempDir: options.tempDir ?? null,
    workerId: 'fixture-worker',
    cancelRequestedAt: options.cancelRequestedAt ?? null,
    resultManifestJson: options.resultManifestJson ?? null,
  });
  return { id, seq };
}

/** Записывает файл результата в temp-каталог попытки. */
function writeResultFile(harness, jobId, attemptNumber, attemptId, fileName, content) {
  const tempDir = `temp/jobs/${jobId}/attempt-${attemptNumber}-${attemptId}`;
  const absolute = join(harness.temporary.storageRoot, tempDir, fileName);
  mkdirSync(dirname(absolute), { recursive: true });
  writeFileSync(absolute, content, 'utf8');

  return {
    tempDir,
    output: {
      path: fileName,
      sha256: createHash('sha256').update(content).digest('hex'),
      size: Buffer.byteLength(content, 'utf8'),
    },
  };
}

/** Собирает durable-манифест публикации. */
function buildManifest(jobId, attemptId, file) {
  return JSON.stringify({
    version: 1,
    jobId,
    attemptId,
    files: [
      {
        tempPath: file.output.path,
        size: file.output.size,
        sha256: file.output.sha256,
        finalPath: `renders/${jobId}/${file.output.path}`,
      },
    ],
  });
}

test('TC-14-09: падение после rename, но до commit, восстанавливается сверкой checksum', async (t) => {
  const { harness, options } = await publisherFor(t);
  const { publishAttemptResult, recoverJobs } = harness.modules.jobs;

  const jobId = seedJob(harness);
  const attemptId = randomUUID();
  const file = writeResultFile(harness, jobId, 1, attemptId, 'result.txt', 'результат');

  const manifest = buildManifest(jobId, attemptId, file);
  seedAttempt(harness, {
    id: attemptId,
    jobId,
    status: 'publishing',
    tempDir: file.tempDir,
    resultManifestJson: manifest,
  });

  // Файл уже перемещён в финальный путь, но commit не выполнен.
  const finalPath = join(harness.temporary.storageRoot, 'renders', jobId, 'result.txt');
  mkdirSync(dirname(finalPath), { recursive: true });
  writeFileSync(finalPath, 'результат', 'utf8');

  const result = await recoverJobs(options);
  assert.equal(result.published, 1);

  const job = selectRow(harness, 'SELECT * FROM jobs WHERE id = ?', jobId);
  assert.equal(job.status, 'completed');
  assert.notEqual(job.output_json, null);
  assert.notEqual(job.finished_at, null);

  const attempt = selectRow(harness, 'SELECT * FROM job_attempts WHERE id = ?', attemptId);
  assert.equal(attempt.status, 'succeeded');

  const output = JSON.parse(job.output_json);
  assert.equal(output.files.length, 1);
  assert.equal(output.files[0].path, `renders/${jobId}/result.txt`);
  assert.equal(output.files[0].sha256, file.output.sha256);

  // Результат не публикуется повторно: повторная доставка отклоняется.
  const repeat = await publishAttemptResult(options, {
    jobId,
    attemptId,
    fencingToken: 1,
    output: [file.output],
  });
  assert.equal(repeat.kind, 'rejected');
});

test('TC-14-10: право на публикацию захватывается атомарно: ровно один победитель', async (t) => {
  const { harness, options } = await publisherFor(t);
  const { publishAttemptResult } = harness.modules.jobs;

  const jobId = seedJob(harness);
  const attemptId = randomUUID();
  const file = writeResultFile(harness, jobId, 1, attemptId, 'result.txt', 'результат');
  const attempt = seedAttempt(harness, {
    id: attemptId,
    jobId,
    status: 'running',
    tempDir: file.tempDir,
  });

  const request = {
    jobId,
    attemptId,
    fencingToken: attempt.seq,
    output: [file.output],
  };

  const outcomes = await Promise.all([
    publishAttemptResult(options, request),
    publishAttemptResult(options, request),
  ]);

  const kinds = outcomes.map((outcome) => outcome.kind).sort();
  assert.deepEqual(kinds, ['published', 'rejected']);

  const rejected = outcomes.find((outcome) => outcome.kind === 'rejected');
  assert.equal(rejected.code, 'ATTEMPT_NOT_PUBLISHABLE');

  const job = selectRow(harness, 'SELECT * FROM jobs WHERE id = ?', jobId);
  assert.equal(job.status, 'completed');
  assert.equal(JSON.parse(job.output_json).files.length, 1);

  const finalPath = join(harness.temporary.storageRoot, 'renders', jobId, 'result.txt');
  assert.equal(existsSync(finalPath), true);
  assert.equal(readFileSync(finalPath, 'utf8'), 'результат');
});

test('TC-14-12: финальный путь результата вычисляет backend', async (t) => {
  const { harness, options } = await publisherFor(t);
  const { publishAttemptResult } = harness.modules.jobs;

  const jobId = seedJob(harness);
  const attemptId = randomUUID();
  const file = writeResultFile(harness, jobId, 1, attemptId, 'result.txt', 'результат');
  const attempt = seedAttempt(harness, {
    id: attemptId,
    jobId,
    status: 'running',
    tempDir: file.tempDir,
  });

  const outcome = await publishAttemptResult(options, {
    jobId,
    attemptId,
    fencingToken: attempt.seq,
    output: [
      {
        ...file.output,
        // Поле назначения worker'а игнорируется: финальный путь — производная
        // от `job_id`.
        finalPath: '../../../other-job/result.txt',
      },
    ],
  });
  assert.equal(outcome.kind, 'published');

  const job = selectRow(harness, 'SELECT * FROM jobs WHERE id = ?', jobId);
  const output = JSON.parse(job.output_json);
  assert.equal(output.files[0].path, `renders/${jobId}/result.txt`);

  const attemptRow = selectRow(harness, 'SELECT * FROM job_attempts WHERE id = ?', attemptId);
  const manifest = JSON.parse(attemptRow.result_manifest_json);
  assert.equal(manifest.files[0].finalPath, `renders/${jobId}/result.txt`);

  assert.equal(
    existsSync(join(harness.temporary.storageRoot, 'renders', 'other-job')),
    false,
    'файл вне каталога job\'а не должен создаваться',
  );
});

test('TC-14-13: durable-манифест публикации сохраняется до перемещения файлов', async (t) => {
  const { harness, options } = await publisherFor(t);
  const { publishAttemptResult } = harness.modules.jobs;

  const jobId = seedJob(harness);
  const attemptId = randomUUID();
  const file = writeResultFile(harness, jobId, 1, attemptId, 'result.txt', 'результат');
  const attempt = seedAttempt(harness, {
    id: attemptId,
    jobId,
    status: 'running',
    tempDir: file.tempDir,
  });

  await publishAttemptResult(options, {
    jobId,
    attemptId,
    fencingToken: attempt.seq,
    output: [file.output],
  });

  const attemptRow = selectRow(harness, 'SELECT * FROM job_attempts WHERE id = ?', attemptId);
  assert.notEqual(attemptRow.result_manifest_json, null);

  const manifest = JSON.parse(attemptRow.result_manifest_json);
  assert.equal(manifest.version, 1);
  assert.equal(manifest.jobId, jobId);
  assert.equal(manifest.attemptId, attemptId);
  assert.equal(manifest.files.length, 1);
  assert.equal(manifest.files[0].tempPath, 'result.txt');
  assert.equal(manifest.files[0].size, file.output.size);
  assert.equal(manifest.files[0].sha256, file.output.sha256);
  assert.equal(manifest.files[0].finalPath, `renders/${jobId}/result.txt`);
});

test('TC-14-14: reconciliation после рестарта доводит публикацию по сохранённому манифесту', async (t) => {
  const { harness, options } = await publisherFor(t);
  const { recoverJobs } = harness.modules.jobs;

  const jobId = seedJob(harness);
  const attemptId = randomUUID();
  const file = writeResultFile(harness, jobId, 1, attemptId, 'result.txt', 'результат');
  const manifest = buildManifest(jobId, attemptId, file);

  seedAttempt(harness, {
    id: attemptId,
    jobId,
    status: 'publishing',
    tempDir: file.tempDir,
    resultManifestJson: manifest,
  });

  const result = await recoverJobs(options);
  assert.equal(result.published, 1);

  const job = selectRow(harness, 'SELECT * FROM jobs WHERE id = ?', jobId);
  assert.equal(job.status, 'completed');
  assert.notEqual(job.output_json, null);

  const attempt = selectRow(harness, 'SELECT * FROM job_attempts WHERE id = ?', attemptId);
  assert.equal(attempt.status, 'succeeded');

  const finalPath = join(harness.temporary.storageRoot, 'renders', jobId, 'result.txt');
  assert.equal(existsSync(finalPath), true);
  assert.equal(readFileSync(finalPath, 'utf8'), 'результат');
});

test('TC-14-15: расхождение checksum переносит файл в карантин и переочередивает job', async (t) => {
  const { harness, options } = await publisherFor(t);
  const { recoverJobs } = harness.modules.jobs;

  const jobId = seedJob(harness, { attempts: 1, maxAttempts: 2 });
  const attemptId = randomUUID();
  const file = writeResultFile(harness, jobId, 1, attemptId, 'result.txt', 'результат');
  const manifest = buildManifest(jobId, attemptId, file);

  seedAttempt(harness, {
    id: attemptId,
    jobId,
    status: 'publishing',
    tempDir: file.tempDir,
    resultManifestJson: manifest,
  });

  // Финальный файл перемещён, но его содержимое изменено.
  const finalPath = join(harness.temporary.storageRoot, 'renders', jobId, 'result.txt');
  mkdirSync(dirname(finalPath), { recursive: true });
  writeFileSync(finalPath, 'повреждённый результат', 'utf8');

  const result = await recoverJobs(options);
  assert.equal(result.quarantined, 1);

  const job = selectRow(harness, 'SELECT * FROM jobs WHERE id = ?', jobId);
  assert.equal(job.status, 'queued');
  assert.equal(job.output_json, null);

  const attempt = selectRow(harness, 'SELECT * FROM job_attempts WHERE id = ?', attemptId);
  assert.equal(attempt.status, 'failed');

  const quarantinePath = join(
    harness.temporary.storageRoot,
    'quarantine',
    'jobs',
    jobId,
    attemptId,
    'result.txt',
  );
  assert.equal(existsSync(quarantinePath), true, 'файл не перенесён в карантин');
  assert.equal(readFileSync(quarantinePath, 'utf8'), 'повреждённый результат');
  assert.equal(existsSync(finalPath), false, 'повреждённый файл остался в финальном пути');

  const audit = selectRow(
    harness,
    "SELECT * FROM audit_logs WHERE entity_type = 'job' AND entity_id = ? AND action = 'job.quarantined'",
    jobId,
  );
  assert.ok(audit, 'в audit_logs нет записи о переносе в карантин');
});

test('TC-14-16: повторная доставка того же completed не публикует результат повторно', async (t) => {
  const { harness, options } = await publisherFor(t);
  const { publishAttemptResult } = harness.modules.jobs;

  const jobId = seedJob(harness);
  const attemptId = randomUUID();
  const file = writeResultFile(harness, jobId, 1, attemptId, 'result.txt', 'результат');
  const attempt = seedAttempt(harness, {
    id: attemptId,
    jobId,
    status: 'running',
    tempDir: file.tempDir,
  });

  const request = {
    jobId,
    attemptId,
    fencingToken: attempt.seq,
    output: [file.output],
  };

  const first = await publishAttemptResult(options, request);
  assert.equal(first.kind, 'published');

  const jobAfterFirst = selectRow(harness, 'SELECT * FROM jobs WHERE id = ?', jobId);

  const second = await publishAttemptResult(options, request);
  assert.equal(second.kind, 'rejected');
  assert.equal(second.code, 'ATTEMPT_NOT_PUBLISHABLE');

  const jobAfterSecond = selectRow(harness, 'SELECT * FROM jobs WHERE id = ?', jobId);
  assert.equal(jobAfterSecond.status, 'completed');
  assert.equal(jobAfterSecond.output_json, jobAfterFirst.output_json);

  const attempts = selectRows(harness, 'SELECT * FROM job_attempts WHERE job_id = ?', jobId);
  assert.equal(attempts.length, 1);

  const resultDir = join(harness.temporary.storageRoot, 'renders', jobId);
  assert.equal(existsSync(join(resultDir, 'result.txt')), true);
});

test('TC-14-17: попытка без выделенного temp-каталога не публикует результат', async (t) => {
  const { harness, options } = await publisherFor(t);
  const { publishAttemptResult } = harness.modules.jobs;

  const jobId = seedJob(harness);
  const attemptId = randomUUID();
  const attempt = seedAttempt(harness, {
    id: attemptId,
    jobId,
    status: 'running',
    tempDir: null,
  });

  const outcome = await publishAttemptResult(options, {
    jobId,
    attemptId,
    fencingToken: attempt.seq,
    output: [
      {
        path: 'result.txt',
        sha256: createHash('sha256').update('результат').digest('hex'),
        size: Buffer.byteLength('результат', 'utf8'),
      },
    ],
  });

  assert.equal(outcome.kind, 'rejected');
  assert.equal(outcome.code, 'ATTEMPT_NOT_STARTED');

  const attemptRow = selectRow(harness, 'SELECT * FROM job_attempts WHERE id = ?', attemptId);
  assert.equal(attemptRow.status, 'running');
  assert.equal(attemptRow.result_manifest_json, null);
  assert.equal(attemptRow.temp_dir, null);

  const job = selectRow(harness, 'SELECT * FROM jobs WHERE id = ?', jobId);
  assert.equal(job.status, 'running');
  assert.equal(job.output_json, null);
});

test('TC-14-18: глобальный MAX(seq) не используется для выбора текущей попытки', async (t) => {
  const { harness, options } = await publisherFor(t);
  const { publishAttemptResult } = harness.modules.jobs;

  const firstJobId = seedJob(harness, { id: randomUUID() });
  const secondJobId = seedJob(harness, { id: randomUUID() });

  const firstAttemptId = randomUUID();
  const file = writeResultFile(
    harness,
    firstJobId,
    1,
    firstAttemptId,
    'result.txt',
    'результат',
  );

  const firstAttempt = seedAttempt(harness, {
    id: firstAttemptId,
    jobId: firstJobId,
    seq: 41,
    attemptNumber: 1,
    status: 'running',
    tempDir: file.tempDir,
  });
  const secondOldAttempt = seedAttempt(harness, {
    jobId: secondJobId,
    seq: 40,
    attemptNumber: 1,
    status: 'running',
  });
  const secondNewAttempt = seedAttempt(harness, {
    jobId: secondJobId,
    seq: 42,
    attemptNumber: 2,
    status: 'running',
  });

  const attempt = selectRow(
    harness,
    'SELECT * FROM job_attempts WHERE id = ?',
    firstAttempt.id,
  );
  assert.equal(attempt.seq, 41);

  const outcome = await publishAttemptResult(options, {
    jobId: firstJobId,
    attemptId: firstAttempt.id,
    fencingToken: 41,
    output: [file.output],
  });
  assert.equal(outcome.kind, 'published');

  const job = selectRow(harness, 'SELECT * FROM jobs WHERE id = ?', firstJobId);
  assert.equal(job.status, 'completed');

  const untouched = selectRows(
    harness,
    'SELECT * FROM job_attempts WHERE job_id = ? ORDER BY seq',
    secondJobId,
  );
  assert.equal(untouched.length, 2);
  assert.equal(untouched[0].id, secondOldAttempt.id);
  assert.equal(untouched[0].status, 'running');
  assert.equal(untouched[1].id, secondNewAttempt.id);
  assert.equal(untouched[1].status, 'running');
});

test('TC-15-06: нарушение safe area переводит задачу в failed', async (t) => {
  const { harness, options } = await publisherFor(t);
  const { publishAttemptResult } = harness.modules.jobs;

  const jobId = seedJob(harness, {
    type: 'render_scene',
    inputJson: JSON.stringify({
      composition: {
        keyObjects: [{ id: 'hero', left: 0.02, top: 0.2, width: 0.3, height: 0.3 }],
      },
      outputProfileSnapshot: {
        id: 'profile-adapted',
        projectId: 'project-1',
        role: 'adapted',
        name: 'Adapted 9:16',
        aspectRatio: '9:16',
        width: 1080,
        height: 1920,
        exportContainer: 'mp4',
        codec: 'h264',
        bitrate: '8M',
        subtitleSettings: {},
        reframePolicy: {
          policy: 'fit_center_safe_area',
          safeArea: { top: 0.1, bottom: 0.1, left: 0.1, right: 0.1 },
        },
        revision: 1,
      },
    }),
  });

  const attemptId = randomUUID();
  const file = writeResultFile(harness, jobId, 1, attemptId, 'result.mp4', 'кадр');
  const attempt = seedAttempt(harness, {
    id: attemptId,
    jobId,
    status: 'running',
    tempDir: file.tempDir,
  });

  const outcome = await publishAttemptResult(options, {
    jobId,
    attemptId,
    fencingToken: attempt.seq,
    output: [file.output],
  });

  assert.equal(outcome.kind, 'failed');
  assert.equal(outcome.code, 'ADAPTATION_CHECK_FAILED');

  const job = selectRow(harness, 'SELECT * FROM jobs WHERE id = ?', jobId);
  assert.equal(job.status, 'failed');
  assert.equal(job.error_code, 'ADAPTATION_CHECK_FAILED');
  assert.equal(job.output_json, null);
  assert.notEqual(job.finished_at, null);

  const attemptRow = selectRow(harness, 'SELECT * FROM job_attempts WHERE id = ?', attemptId);
  assert.equal(attemptRow.status, 'failed');

  assert.equal(
    existsSync(join(harness.temporary.storageRoot, 'renders', jobId)),
    false,
    'результат не должен публиковаться',
  );
});

test('TC-15-07: успешная проверка сохраняет snapshot и результат проверки композиции', async (t) => {
  const { harness, options } = await publisherFor(t);
  const { publishAttemptResult } = harness.modules.jobs;

  const snapshot = {
    id: 'profile-adapted',
    projectId: 'project-1',
    role: 'adapted',
    name: 'Adapted 9:16',
    aspectRatio: '9:16',
    width: 1080,
    height: 1920,
    exportContainer: 'mp4',
    codec: 'h264',
    bitrate: '8M',
    subtitleSettings: {},
    reframePolicy: {
      policy: 'fit_center_safe_area',
      safeArea: { top: 0.1, bottom: 0.1, left: 0.1, right: 0.1 },
    },
    revision: 1,
  };

  const jobId = seedJob(harness, {
    type: 'render_scene',
    inputJson: JSON.stringify({
      composition: {
        keyObjects: [{ id: 'hero', left: 0.2, top: 0.2, width: 0.3, height: 0.3 }],
      },
      outputProfileSnapshot: snapshot,
    }),
  });

  const attemptId = randomUUID();
  const file = writeResultFile(harness, jobId, 1, attemptId, 'result.mp4', 'кадр');
  const attempt = seedAttempt(harness, {
    id: attemptId,
    jobId,
    status: 'running',
    tempDir: file.tempDir,
  });

  const outcome = await publishAttemptResult(options, {
    jobId,
    attemptId,
    fencingToken: attempt.seq,
    output: [file.output],
  });
  assert.equal(outcome.kind, 'published');

  const job = selectRow(harness, 'SELECT * FROM jobs WHERE id = ?', jobId);
  assert.equal(job.status, 'completed');

  const output = JSON.parse(job.output_json);
  assert.equal(output.outputProfileSnapshot.id, snapshot.id);
  assert.equal(output.outputProfileSnapshot.revision, snapshot.revision);
  assert.equal(output.reframe.policy, 'fit_center_safe_area');
  assert.deepEqual(output.reframe.safeArea, {
    top: 0.1,
    bottom: 0.1,
    left: 0.1,
    right: 0.1,
  });
  assert.equal(output.adaptationCheck.passed, true);
  assert.equal(output.adaptationCheck.policy, 'fit_center_safe_area');
  assert.deepEqual(output.adaptationCheck.violations, []);
  assert.equal(output.files.length, 1);
  assert.equal(output.files[0].path, `renders/${jobId}/result.mp4`);
});
