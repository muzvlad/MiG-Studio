/**
 * Тесты домена проектов: Output Profiles, Production Settings, архивирование.
 *
 * Покрывают TC-02-06, TC-04-01…TC-04-04, TC-04-09, TC-04-10, TC-10-01…TC-10-04,
 * TC-10-09, TC-15-01…TC-15-05.
 *
 * Тесты выполняются против собранного backend и реальной временной SQLite:
 * проверяется поведение настоящей сборки, включая транзакции, CHECK-ограничения
 * и partial unique index'ы схемы.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  createHarness,
  createProject,
  countRows,
  inject,
  insertJobFixture,
  MUTATION_HEADERS,
  parseError,
  selectRow,
  selectRows,
} from './lib/backend-harness.mjs';

/** Создаёт harness и гарантирует очистку после теста. */
async function harnessFor(t, options) {
  const harness = await createHarness(options);
  t.after(async () => {
    await harness.cleanup();
  });
  return harness;
}

/** Возвращает активные профили проекта из БД. */
function activeProfiles(harness, projectId) {
  return selectRows(
    harness,
    "SELECT * FROM output_profiles WHERE project_id = ? AND status = 'active' ORDER BY role",
    projectId,
  );
}

/** Создаёт профиль выдачи через API. */
async function createProfile(harness, projectId, body) {
  return inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${projectId}/output-profiles`,
    headers: MUTATION_HEADERS,
    payload: body,
  });
}

/** Тело профиля выдачи с корректными значениями по умолчанию. */
function profileBody(overrides = {}) {
  return {
    role: 'adapted',
    name: 'Adapted 9:16 custom',
    aspectRatio: '9:16',
    width: 1080,
    height: 1920,
    exportContainer: 'mp4',
    codec: 'h264',
    bitrate: '8M',
    subtitleSettings: {
      mode: 'none',
      fontFamily: 'Arial',
      fontSizePx: 48,
      marginPx: 24,
      language: 'ru-RU',
    },
    reframePolicy: {
      policy: 'fit_center_safe_area',
      safeArea: { top: 0.1, bottom: 0.1, left: 0.1, right: 0.1 },
    },
    ...overrides,
  };
}

test('TC-04-01: проект создаётся с двумя профилями по умолчанию', async (t) => {
  const harness = await harnessFor(t);

  const project = await createProject(harness, { name: 'Мирон и Гера' });

  const response = await inject(harness, {
    url: `/api/v1/projects/${project.id}/output-profiles`,
  });
  assert.equal(response.statusCode, 200);

  const profiles = response.json();
  assert.equal(profiles.length, 2);

  const master = profiles.find((profile) => profile.role === 'master');
  const adapted = profiles.find((profile) => profile.role === 'adapted');
  assert.ok(master, 'master-профиль присутствует');
  assert.ok(adapted, 'adapted-профиль присутствует');
  assert.equal(master.name, 'Master 16:9');
  assert.equal(adapted.name, 'Adapted 9:16');
  assert.equal(master.aspectRatio, '16:9');
  assert.equal(adapted.aspectRatio, '9:16');

  const rows = activeProfiles(harness, project.id);
  assert.equal(rows.length, 2);
  for (const row of rows) {
    assert.equal(row.revision, 1);
  }

  const settings = selectRow(
    harness,
    'SELECT * FROM production_settings WHERE project_id = ?',
    project.id,
  );
  const masterRow = rows.find((row) => row.role === 'master');
  assert.equal(masterRow.width, settings.master_width);
  assert.equal(masterRow.height, settings.master_height);

  assert.equal(countRows(harness, 'project_bible'), 1);
  assert.equal(countRows(harness, 'production_settings'), 1);
});

test('TC-04-02: второй активный профиль той же роли отклоняется', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  // Роль adapted уже занята активным профилем из defaults.
  const response = await createProfile(harness, project.id, profileBody());

  assert.equal(response.statusCode, 409);
  assert.equal(parseError(response).code, 'OUTPUT_PROFILE_ROLE_CONFLICT');
  assert.equal(activeProfiles(harness, project.id).length, 2);
});

test('TC-04-03: архивирование профиля освобождает роль', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  const profiles = activeProfiles(harness, project.id);
  const adapted = profiles.find((row) => row.role === 'adapted');

  const archiveResponse = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${project.id}/output-profiles/${adapted.id}/archive`,
    headers: MUTATION_HEADERS,
  });
  assert.equal(archiveResponse.statusCode, 200);
  assert.equal(archiveResponse.json().status, 'archived');

  const createResponse = await createProfile(harness, project.id, profileBody());
  assert.equal(createResponse.statusCode, 201);

  const rows = selectRows(
    harness,
    "SELECT * FROM output_profiles WHERE project_id = ? AND role = 'adapted' ORDER BY status",
    project.id,
  );
  const archived = rows.find((row) => row.status === 'archived');
  const active = rows.find((row) => row.status === 'active');
  assert.equal(archived.id, adapted.id);
  assert.ok(active, 'новый профиль активен');
  assert.notEqual(active.id, adapted.id);
});

test('TC-04-04: растр master-профиля сверяется с Production Settings', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  const master = activeProfiles(harness, project.id).find((row) => row.role === 'master');
  const settingsBefore = selectRow(
    harness,
    'SELECT * FROM production_settings WHERE project_id = ?',
    project.id,
  );

  const response = await inject(harness, {
    method: 'PATCH',
    url: `/api/v1/projects/${project.id}/output-profiles/${master.id}`,
    headers: MUTATION_HEADERS,
    payload: { width: 1280, height: 720 },
  });

  assert.equal(response.statusCode, 409);
  assert.equal(parseError(response).code, 'OUTPUT_PROFILE_MASTER_MISMATCH');

  const masterAfter = selectRow(harness, 'SELECT * FROM output_profiles WHERE id = ?', master.id);
  assert.equal(masterAfter.width, 1920);
  assert.equal(masterAfter.height, 1080);
  assert.equal(masterAfter.revision, 1);

  const settingsAfter = selectRow(
    harness,
    'SELECT * FROM production_settings WHERE project_id = ?',
    project.id,
  );
  assert.equal(settingsAfter.master_width, settingsBefore.master_width);
  assert.equal(settingsAfter.master_height, settingsBefore.master_height);
});

test('TC-04-09: неуспешная запись профиля откатывается целиком', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  const master = activeProfiles(harness, project.id).find((row) => row.role === 'master');
  const updatedAtBefore = master.updated_at;
  const auditBefore = countRows(harness, 'audit_logs');

  // Отказ внутри транзакции: вставка в журнал действий падает после обновления
  // строки профиля. Тестовый seam в production-коде не вводится — используется
  // настоящий SQLite-триггер.
  harness.temporary.connection.sqlite.exec(
    "CREATE TRIGGER trg_fail_audit BEFORE INSERT ON audit_logs BEGIN " +
      "SELECT RAISE(ABORT, 'аудит недоступен'); END;",
  );

  const response = await inject(harness, {
    method: 'PATCH',
    url: `/api/v1/projects/${project.id}/output-profiles/${master.id}`,
    headers: MUTATION_HEADERS,
    payload: { codec: 'h265', bitrate: '20M' },
  });

  assert.equal(response.statusCode, 500);
  const error = parseError(response);
  assert.equal(error.code, 'OUTPUT_PROFILE_WRITE_FAILED');
  assert.equal(error.message.includes('sqlite'), false);
  assert.equal(JSON.stringify(error).includes('trg_fail_audit'), false);

  const masterAfter = selectRow(harness, 'SELECT * FROM output_profiles WHERE id = ?', master.id);
  assert.equal(masterAfter.revision, 1);
  assert.equal(masterAfter.codec, 'h264');
  assert.equal(masterAfter.bitrate, '12M');
  assert.equal(masterAfter.updated_at, updatedAtBefore);
  assert.equal(countRows(harness, 'audit_logs'), auditBefore);
});

test('TC-04-10: startup-диагностика не сообщает о расхождении master-растра', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  const master = activeProfiles(harness, project.id).find((row) => row.role === 'master');
  const settings = selectRow(
    harness,
    'SELECT * FROM production_settings WHERE project_id = ?',
    project.id,
  );

  const composition = harness.modules.bootstrap.createBackendComposition({
    client: harness.connection.client,
    clock: harness.clock,
    storageRoot: harness.config.storageRoot,
  });

  const diagnostics = composition.collectOutputProfileDiagnostics();
  assert.deepEqual(diagnostics, [], 'расхождений master-растра нет');

  const profileAfter = selectRow(harness, 'SELECT * FROM output_profiles WHERE id = ?', master.id);
  assert.equal(profileAfter.revision, master.revision);
  assert.equal(profileAfter.width, settings.master_width);
  assert.equal(profileAfter.height, settings.master_height);
});

test('TC-10-01: архивирование при running job отклоняется', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  insertJobFixture(harness, {
    id: 'job-running',
    projectId: project.id,
    status: 'running',
    startedAt: 1,
  });

  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${project.id}/archive`,
    headers: MUTATION_HEADERS,
  });

  assert.equal(response.statusCode, 409);
  const error = parseError(response);
  assert.equal(error.code, 'PROJECT_ARCHIVE_BLOCKED');
  assert.deepEqual(error.details.blockingJobIds, ['job-running']);

  const projectAfter = selectRow(harness, 'SELECT * FROM projects WHERE id = ?', project.id);
  assert.equal(projectAfter.status, 'active');

  const job = selectRow(harness, 'SELECT * FROM jobs WHERE id = ?', 'job-running');
  assert.equal(job.status, 'running');

  const archiveAudits = selectRows(
    harness,
    "SELECT * FROM audit_logs WHERE action = 'project.archived' AND entity_id = ?",
    project.id,
  );
  assert.equal(archiveAudits.length, 0);
});

test('TC-10-02: архивирование при queued job отменяет его в той же транзакции', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  insertJobFixture(harness, {
    id: 'job-queued',
    projectId: project.id,
    status: 'queued',
  });

  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${project.id}/archive`,
    headers: MUTATION_HEADERS,
  });

  assert.equal(response.statusCode, 200);
  assert.equal(response.json().status, 'archived');

  const projectAfter = selectRow(harness, 'SELECT * FROM projects WHERE id = ?', project.id);
  assert.equal(projectAfter.status, 'archived');

  const job = selectRow(harness, 'SELECT * FROM jobs WHERE id = ?', 'job-queued');
  assert.equal(job.status, 'cancelled');
  assert.ok(job.cancel_requested_at !== null, 'cancel_requested_at заполнен');
  assert.ok(job.finished_at !== null, 'finished_at заполнен');

  const archiveAudits = selectRows(
    harness,
    "SELECT * FROM audit_logs WHERE action = 'project.archived' AND entity_id = ?",
    project.id,
  );
  assert.equal(archiveAudits.length, 1);

  const cancelAudits = selectRows(
    harness,
    "SELECT * FROM audit_logs WHERE action = 'job.cancelled' AND entity_id = ?",
    'job-queued',
  );
  assert.equal(cancelAudits.length, 1);
  assert.equal(JSON.parse(cancelAudits[0].details_json).reason, 'project_archived');
});

test('TC-10-03: архивирование при только завершённых jobs разрешено', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  insertJobFixture(harness, {
    id: 'job-completed',
    projectId: project.id,
    status: 'completed',
    outputJson: '{"result":"ok"}',
    finishedAt: 2,
  });
  insertJobFixture(harness, {
    id: 'job-failed',
    projectId: project.id,
    status: 'failed',
    errorCode: 'RENDER_FAILED',
    finishedAt: 2,
  });
  insertJobFixture(harness, {
    id: 'job-cancelled',
    projectId: project.id,
    status: 'cancelled',
    finishedAt: 2,
  });

  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${project.id}/archive`,
    headers: MUTATION_HEADERS,
  });

  assert.equal(response.statusCode, 200);

  const projectAfter = selectRow(harness, 'SELECT * FROM projects WHERE id = ?', project.id);
  assert.equal(projectAfter.status, 'archived');

  const completed = selectRow(harness, 'SELECT * FROM jobs WHERE id = ?', 'job-completed');
  assert.equal(completed.status, 'completed');
  assert.equal(completed.output_json, '{"result":"ok"}');
  const failed = selectRow(harness, 'SELECT * FROM jobs WHERE id = ?', 'job-failed');
  assert.equal(failed.status, 'failed');
  assert.equal(failed.error_code, 'RENDER_FAILED');
  const cancelled = selectRow(harness, 'SELECT * FROM jobs WHERE id = ?', 'job-cancelled');
  assert.equal(cancelled.status, 'cancelled');

  const archiveAudits = selectRows(
    harness,
    "SELECT * FROM audit_logs WHERE action = 'project.archived' AND entity_id = ?",
    project.id,
  );
  assert.equal(archiveAudits.length, 1);
});

test('TC-10-04: повторный archive идемпотентен', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  insertJobFixture(harness, {
    id: 'job-queued-idempotent',
    projectId: project.id,
    status: 'queued',
  });

  const first = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${project.id}/archive`,
    headers: MUTATION_HEADERS,
  });
  assert.equal(first.statusCode, 200);

  const archiveAuditsBefore = countRows(harness, 'audit_logs');
  const cancelAuditsBefore = selectRows(
    harness,
    "SELECT * FROM audit_logs WHERE action = 'job.cancelled'",
  ).length;

  const second = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${project.id}/archive`,
    headers: MUTATION_HEADERS,
  });

  assert.equal(second.statusCode, 200);
  assert.equal(second.json().status, 'archived');

  const archiveAuditsAfter = selectRows(
    harness,
    "SELECT * FROM audit_logs WHERE action = 'project.archived' AND entity_id = ?",
    project.id,
  );
  assert.equal(archiveAuditsAfter.length, 1);
  assert.equal(countRows(harness, 'audit_logs'), archiveAuditsBefore);

  const cancelAuditsAfter = selectRows(
    harness,
    "SELECT * FROM audit_logs WHERE action = 'job.cancelled'",
  );
  assert.equal(cancelAuditsAfter.length, cancelAuditsBefore);

  const job = selectRow(harness, 'SELECT * FROM jobs WHERE id = ?', 'job-queued-idempotent');
  assert.equal(job.status, 'cancelled');
});

test('TC-10-09: unarchive возвращает проект в активный статус без потери данных', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  const characterResponse = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${project.id}/characters`,
    headers: MUTATION_HEADERS,
    payload: { name: 'Мирон' },
  });
  assert.equal(characterResponse.statusCode, 201);

  const episodeResponse = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${project.id}/episodes`,
    headers: MUTATION_HEADERS,
    payload: { episodeNumber: 1, title: 'Первый эпизод' },
  });
  assert.equal(episodeResponse.statusCode, 201);
  const episode = episodeResponse.json();

  const sceneResponse = await inject(harness, {
    method: 'POST',
    url: `/api/v1/episodes/${episode.id}/scenes`,
    headers: MUTATION_HEADERS,
    payload: { title: 'Первая сцена' },
  });
  assert.equal(sceneResponse.statusCode, 201);

  insertJobFixture(harness, {
    id: 'job-completed-unarchive',
    projectId: project.id,
    status: 'completed',
    finishedAt: 2,
  });

  const archive = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${project.id}/archive`,
    headers: MUTATION_HEADERS,
  });
  assert.equal(archive.statusCode, 200);

  const countsBefore = {
    assets: countRows(harness, 'assets'),
    scenes: countRows(harness, 'scenes'),
    characters: countRows(harness, 'characters'),
    jobs: countRows(harness, 'jobs'),
    auditLogs: countRows(harness, 'audit_logs'),
  };

  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${project.id}/unarchive`,
    headers: MUTATION_HEADERS,
  });

  assert.equal(response.statusCode, 200);
  assert.equal(response.json().status, 'active');

  const projectAfter = selectRow(harness, 'SELECT * FROM projects WHERE id = ?', project.id);
  assert.equal(projectAfter.status, 'active');

  assert.equal(countRows(harness, 'assets'), countsBefore.assets);
  assert.equal(countRows(harness, 'scenes'), countsBefore.scenes);
  assert.equal(countRows(harness, 'characters'), countsBefore.characters);
  assert.equal(countRows(harness, 'jobs'), countsBefore.jobs);
  assert.equal(countRows(harness, 'audit_logs'), countsBefore.auditLogs + 1);

  const unarchiveAudits = selectRows(
    harness,
    "SELECT * FROM audit_logs WHERE action = 'project.unarchived' AND entity_id = ?",
    project.id,
  );
  assert.equal(unarchiveAudits.length, 1);
});

test('TC-10-06: изменяющие операции для архивного проекта запрещены', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  const master = activeProfiles(harness, project.id).find((row) => row.role === 'master');

  const episodeResponse = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${project.id}/episodes`,
    headers: MUTATION_HEADERS,
    payload: { episodeNumber: 1, title: 'Эпизод до архивирования' },
  });
  assert.equal(episodeResponse.statusCode, 201);
  const episode = episodeResponse.json();

  const archive = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${project.id}/archive`,
    headers: MUTATION_HEADERS,
  });
  assert.equal(archive.statusCode, 200);

  const before = {
    projects: selectRow(harness, 'SELECT * FROM projects WHERE id = ?', project.id),
    bible: selectRow(harness, 'SELECT * FROM project_bible WHERE project_id = ?', project.id),
    settings: selectRow(
      harness,
      'SELECT * FROM production_settings WHERE project_id = ?',
      project.id,
    ),
    profiles: countRows(harness, 'output_profiles'),
    characters: countRows(harness, 'characters'),
    episodes: countRows(harness, 'episodes'),
    scenes: countRows(harness, 'scenes'),
  };

  const requests = [
    {
      method: 'PATCH',
      url: `/api/v1/projects/${project.id}`,
      payload: { name: 'Переименованный' },
    },
    {
      method: 'PUT',
      url: `/api/v1/projects/${project.id}/bible`,
      payload: { visualStyle: { coreStyle: 'flat' } },
    },
    {
      method: 'PUT',
      url: `/api/v1/projects/${project.id}/production-settings`,
      payload: { fps: 30 },
    },
    {
      method: 'PATCH',
      url: `/api/v1/projects/${project.id}/output-profiles/${master.id}`,
      payload: { bitrate: '20M' },
    },
    {
      method: 'POST',
      url: `/api/v1/projects/${project.id}/characters`,
      payload: { name: 'Новый персонаж' },
    },
    {
      method: 'POST',
      url: `/api/v1/projects/${project.id}/episodes`,
      payload: { episodeNumber: 2, title: 'Новый эпизод' },
    },
    {
      method: 'POST',
      url: `/api/v1/episodes/${episode.id}/scenes`,
      payload: { title: 'Новая сцена' },
    },
  ];

  for (const request of requests) {
    const response = await inject(harness, {
      method: request.method,
      url: request.url,
      headers: MUTATION_HEADERS,
      payload: request.payload,
    });
    assert.equal(response.statusCode, 409, `${request.method} ${request.url}`);
    assert.equal(parseError(response).code, 'PROJECT_ARCHIVED');
  }

  assert.equal(
    selectRow(harness, 'SELECT * FROM projects WHERE id = ?', project.id).name,
    before.projects.name,
  );
  assert.equal(
    selectRow(harness, 'SELECT * FROM project_bible WHERE project_id = ?', project.id)
      .visual_style_json,
    before.bible.visual_style_json,
  );
  assert.equal(
    selectRow(harness, 'SELECT * FROM production_settings WHERE project_id = ?', project.id).fps,
    before.settings.fps,
  );
  assert.equal(countRows(harness, 'output_profiles'), before.profiles);
  assert.equal(countRows(harness, 'characters'), before.characters);
  assert.equal(countRows(harness, 'episodes'), before.episodes);
  assert.equal(countRows(harness, 'scenes'), before.scenes);
});

test('TC-10-07: чтение архивного проекта разрешено', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  const archive = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${project.id}/archive`,
    headers: MUTATION_HEADERS,
  });
  assert.equal(archive.statusCode, 200);

  const before = countRows(harness, 'projects');

  const projectResponse = await inject(harness, { url: `/api/v1/projects/${project.id}` });
  assert.equal(projectResponse.statusCode, 200);
  assert.equal(projectResponse.json().status, 'archived');

  const bibleResponse = await inject(harness, { url: `/api/v1/projects/${project.id}/bible` });
  assert.equal(bibleResponse.statusCode, 200);

  const settingsResponse = await inject(harness, {
    url: `/api/v1/projects/${project.id}/production-settings`,
  });
  assert.equal(settingsResponse.statusCode, 200);

  const profilesResponse = await inject(harness, {
    url: `/api/v1/projects/${project.id}/output-profiles`,
  });
  assert.equal(profilesResponse.statusCode, 200);

  assert.equal(countRows(harness, 'projects'), before);
});

test('TC-15-01: master-холст по умолчанию — 1920×1080 / 16:9', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  const response = await inject(harness, {
    url: `/api/v1/projects/${project.id}/production-settings`,
  });

  assert.equal(response.statusCode, 200);
  const body = response.json();
  assert.equal(body.masterWidth, 1920);
  assert.equal(body.masterHeight, 1080);
  assert.equal(body.masterAspectRatio, '16:9');

  const row = selectRow(
    harness,
    'SELECT * FROM production_settings WHERE project_id = ?',
    project.id,
  );
  assert.equal(row.master_width, 1920);
  assert.equal(row.master_height, 1080);
  assert.equal(row.master_aspect_ratio, '16:9');
});

test('TC-15-02: изменение master-растра отклоняется', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  const response = await inject(harness, {
    method: 'PUT',
    url: `/api/v1/projects/${project.id}/production-settings`,
    headers: MUTATION_HEADERS,
    payload: { masterWidth: 1080, masterHeight: 1920 },
  });

  assert.equal(response.statusCode, 409);
  const error = parseError(response);
  assert.equal(error.code, 'MASTER_FORMAT_IMMUTABLE');
  assert.equal(error.message.includes('at '), false, 'stack trace не выдаётся');

  const row = selectRow(
    harness,
    'SELECT * FROM production_settings WHERE project_id = ?',
    project.id,
  );
  assert.equal(row.master_width, 1920);
  assert.equal(row.master_height, 1080);

  const audits = selectRows(
    harness,
    "SELECT * FROM audit_logs WHERE action = 'production_settings.updated'",
  );
  assert.equal(audits.length, 0);
});

test('TC-15-03: иное соотношение сторон master отклоняется сервисом и схемой', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  const response = await inject(harness, {
    method: 'PUT',
    url: `/api/v1/projects/${project.id}/production-settings`,
    headers: MUTATION_HEADERS,
    payload: { masterAspectRatio: '9:16' },
  });

  assert.equal(response.statusCode, 409);
  assert.equal(parseError(response).code, 'MASTER_ASPECT_RATIO_NOT_ALLOWED');

  // Обход service layer: DDL не допускает значения `9:16` для master.
  assert.throws(() =>
    harness.temporary.connection.sqlite
      .prepare('UPDATE production_settings SET master_aspect_ratio = ? WHERE project_id = ?')
      .run('9:16', project.id),
  );

  const row = selectRow(
    harness,
    'SELECT * FROM production_settings WHERE project_id = ?',
    project.id,
  );
  assert.equal(row.master_aspect_ratio, '16:9');
});

test('TC-15-04: профиль с ролью master обязан иметь 16:9 и растр master', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  const wrongRatio = await createProfile(
    harness,
    project.id,
    profileBody({
      role: 'master',
      name: 'Master 9:16',
      aspectRatio: '9:16',
      width: 1080,
      height: 1920,
    }),
  );
  assert.equal(wrongRatio.statusCode, 409);
  assert.equal(parseError(wrongRatio).code, 'OUTPUT_PROFILE_ASPECT_MISMATCH');

  const master = activeProfiles(harness, project.id).find((row) => row.role === 'master');
  const wrongRaster = await inject(harness, {
    method: 'PATCH',
    url: `/api/v1/projects/${project.id}/output-profiles/${master.id}`,
    headers: MUTATION_HEADERS,
    payload: { width: 1080, height: 1920 },
  });
  assert.equal(wrongRaster.statusCode, 409);
  assert.equal(parseError(wrongRaster).code, 'OUTPUT_PROFILE_ASPECT_MISMATCH');

  const rows = selectRows(
    harness,
    "SELECT * FROM output_profiles WHERE project_id = ? AND role = 'master'",
    project.id,
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].aspect_ratio, '16:9');
  assert.equal(rows[0].width, 1920);
  assert.equal(rows[0].height, 1080);
});

test('TC-15-05: профиль с ролью adapted обязан иметь 9:16', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  const adapted = activeProfiles(harness, project.id).find((row) => row.role === 'adapted');

  const update = await inject(harness, {
    method: 'PATCH',
    url: `/api/v1/projects/${project.id}/output-profiles/${adapted.id}`,
    headers: MUTATION_HEADERS,
    payload: { aspectRatio: '16:9' },
  });
  assert.equal(update.statusCode, 409);
  assert.equal(parseError(update).code, 'OUTPUT_PROFILE_ASPECT_MISMATCH');

  const create = await createProfile(
    harness,
    project.id,
    profileBody({
      role: 'adapted',
      name: 'Adapted 4:3',
      aspectRatio: '4:3',
      width: 1440,
      height: 1080,
    }),
  );
  assert.equal(create.statusCode, 409);
  assert.equal(parseError(create).code, 'OUTPUT_PROFILE_ASPECT_MISMATCH');

  const row = selectRow(harness, 'SELECT * FROM output_profiles WHERE id = ?', adapted.id);
  assert.equal(row.aspect_ratio, '9:16');
  assert.equal(
    selectRows(
      harness,
      "SELECT * FROM output_profiles WHERE project_id = ? AND role = 'adapted'",
      project.id,
    ).length,
    1,
  );
});

test('TC-02-06: изменяющий запрос без Origin и Sec-Fetch-Site проходит', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${project.id}/archive`,
    headers: { 'x-mig-request': '1' },
  });

  assert.equal(response.statusCode, 200);
  assert.equal(response.json().status, 'archived');

  const row = selectRow(harness, 'SELECT * FROM projects WHERE id = ?', project.id);
  assert.equal(row.status, 'archived');

  const audits = selectRows(
    harness,
    "SELECT * FROM audit_logs WHERE action = 'project.archived' AND entity_id = ?",
    project.id,
  );
  assert.equal(audits.length, 1);
});
