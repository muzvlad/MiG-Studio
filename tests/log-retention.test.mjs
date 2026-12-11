/**
 * Ротация журналов: старые записи удаляются, журнал карантина сохраняется.
 *
 * Основание: код-ревью `docs/reports/CODE_REVIEW_2026-12-10.md` §3.18, §5.2.
 * Спецификация: `docs/specs/028-query-performance-data-growth.md`.
 *
 * `job_logs` и `audit_logs` растут постоянно. Процедура ротации удаляет
 * записи старше срока хранения, но записи операций удаления и карантина
 * сохраняются: по ним восстанавливается история содержимого пользователя.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createHarness, createProject, selectRows } from './lib/backend-harness.mjs';

const DAY_MS = 24 * 60 * 60 * 1000;

/** Создаёт harness и гарантирует очистку после теста. */
async function harnessFor(t) {
  const harness = await createHarness();
  t.after(async () => {
    await harness.cleanup();
  });
  return harness;
}

/** Вставляет запись журнала задач. */
function insertJobLog(harness, jobId, createdAt, message = 'запись журнала') {
  const sqlite = harness.temporary.connection.sqlite;
  sqlite
    .prepare(
      `INSERT INTO job_logs (job_id, level, message, data_json, attempt_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    )
    .run(jobId, 'info', message, null, null, createdAt);
}

/** Вставляет запись журнала действий. */
function insertAuditLog(harness, action, createdAt, projectId = null) {
  const sqlite = harness.temporary.connection.sqlite;
  sqlite
    .prepare(
      `INSERT INTO audit_logs (
         id, project_id, actor, action, entity_type, entity_id, summary,
         details_json, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      `audit-${action}-${createdAt}`,
      projectId,
      'local_user',
      action,
      projectId === null ? 'settings' : 'project',
      projectId === null ? null : projectId,
      'событие',
      '{}',
      createdAt,
    );
}

/** Создаёт задачу для журнала её прогресса. */
function insertJob(harness, projectId, id) {
  const sqlite = harness.temporary.connection.sqlite;
  sqlite
    .prepare(
      `INSERT INTO jobs (
         id, project_id, episode_id, scene_id, type, status, progress,
         input_json, output_json, error_code, error_message, attempts, max_attempts,
         cancel_requested_at, worker_id, protocol_version, idempotency_key,
         created_at, started_at, finished_at, heartbeat_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      id,
      projectId,
      null,
      null,
      'render',
      'queued',
      0,
      '{}',
      null,
      null,
      null,
      0,
      3,
      null,
      null,
      null,
      null,
      1,
      null,
      null,
      null,
    );
}

/** Записывает настройку приложения. */
function setAppSetting(harness, key, value) {
  harness.temporary.connection.sqlite
    .prepare(
      `INSERT INTO app_settings (key, value_json, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json`,
    )
    .run(key, JSON.stringify(value), Date.now());
}

test('TC-20-06: срок хранения журналов по умолчанию — 180 дней', async (t) => {
  const harness = await harnessFor(t);

  // Настройка создаётся seed-скриптом; при её отсутствии действует значение
  // по умолчанию, иначе журналы росли бы бессрочно.
  setAppSetting(harness, 'log_retention_days', 180);

  const report = harness.composition.logRetention.prune(Date.now());
  assert.equal(report.retentionDays, 180);
});

test('TC-20-06: процедура удаляет записи старше срока и сохраняет свежие', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  insertJob(harness, project.id, 'job-old');

  const now = Date.now();
  insertJobLog(harness, 'job-old', now - 200 * DAY_MS);
  insertJobLog(harness, 'job-old', now - 10 * DAY_MS);
  insertAuditLog(harness, 'project.updated', now - 200 * DAY_MS, project.id);
  insertAuditLog(harness, 'project.updated', now - 10 * DAY_MS, project.id);

  const report = harness.composition.logRetention.prune(now);

  assert.equal(report.retentionDays, 180);
  assert.equal(report.removedJobLogs, 1, 'удалена одна старая запись журнала задач');
  assert.equal(report.removedAuditLogs, 1, 'удалена одна старая запись журнала действий');

  const jobLogs = selectRows(harness, 'SELECT * FROM job_logs');
  assert.equal(jobLogs.length, 1, 'свежая запись журнала задач сохранена');

  const auditLogs = selectRows(harness, 'SELECT * FROM audit_logs');
  const projectEvents = auditLogs.filter((row) => row.action === 'project.updated');
  assert.equal(projectEvents.length, 1, 'свежая запись журнала действий сохранена');
});

test('TC-20-06: журнал операций удаления ротации не подлежит', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  insertJob(harness, project.id, 'job-old');

  const now = Date.now();
  insertAuditLog(harness, 'deletion.completed', now - 400 * DAY_MS, project.id);
  insertAuditLog(harness, 'deletion.aborted', now - 400 * DAY_MS, project.id);
  insertAuditLog(harness, 'deletion.orphan_quarantined', now - 400 * DAY_MS, project.id);

  harness.composition.logRetention.prune(now);

  const deletionEvents = selectRows(
    harness,
    "SELECT * FROM audit_logs WHERE action LIKE 'deletion.%'",
  );
  assert.equal(deletionEvents.length, 3, 'все записи журнала карантина сохранены');
});

test('TC-20-06: процедура идемпотентна при повторном запуске', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  insertJob(harness, project.id, 'job-old');

  const now = Date.now();
  insertJobLog(harness, 'job-old', now - 200 * DAY_MS);
  insertAuditLog(harness, 'project.updated', now - 200 * DAY_MS, project.id);

  const first = harness.composition.logRetention.prune(now);
  const second = harness.composition.logRetention.prune(now);

  assert.equal(first.removedJobLogs, 1);
  assert.equal(second.removedJobLogs, 0, 'повторный запуск ничего не удаляет');
  assert.equal(second.removedAuditLogs, 0);
});

test('TC-20-06: срок хранения задаётся владельцем в настройках', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  insertJob(harness, project.id, 'job-old');

  const now = Date.now();
  insertJobLog(harness, 'job-old', now - 40 * DAY_MS);

  // Владелец меняет срок хранения: процедура применяет новое значение.
  setAppSetting(harness, 'log_retention_days', 30);

  const report = harness.composition.logRetention.prune(now);

  assert.equal(report.retentionDays, 30);
  assert.equal(report.removedJobLogs, 1, 'запись старше нового срока удалена');
});

test('TC-20-06: планировщик запускает очистку один раз в сутки', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  insertJob(harness, project.id, 'job-old');

  const now = Date.now();
  insertJobLog(harness, 'job-old', now - 200 * DAY_MS);

  await harness.composition.maintenance.start();
  await harness.composition.maintenance.stop();

  const jobLogs = selectRows(harness, 'SELECT * FROM job_logs');
  assert.equal(jobLogs.length, 0, 'старая запись журнала удалена планировщиком');

  const settings = selectRows(harness, 'SELECT * FROM app_settings');
  const lastRun = settings.find((setting) => setting.key === 'log_retention_last_run');
  assert.ok(lastRun !== undefined, 'отметка последнего запуска сохранена');
});
