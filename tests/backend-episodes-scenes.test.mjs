/**
 * Тесты домена эпизодов и сцен.
 *
 * Покрывают TC-11-01…TC-11-07, TC-11-09…TC-11-11, а также доменные правила
 * уникальности номера эпизода и порядкового номера сцены.
 *
 * Job Manager появляется на этапе 5, поэтому сценарии с активными задачами
 * используют фикстуры строк `jobs`, созданные напрямую в тестовой БД.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  createHarness,
  createProject,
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

/** Создаёт эпизод через API. */
async function createEpisode(harness, projectId, body = {}) {
  return inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${projectId}/episodes`,
    headers: MUTATION_HEADERS,
    payload: { episodeNumber: 1, title: 'Первый эпизод', ...body },
  });
}

/** Создаёт сцену через API. */
async function createScene(harness, episodeId, body = {}) {
  return inject(harness, {
    method: 'POST',
    url: `/api/v1/episodes/${episodeId}/scenes`,
    headers: MUTATION_HEADERS,
    payload: { title: 'Первая сцена', ...body },
  });
}

/** Создаёт персонажа через API. */
async function createCharacter(harness, projectId, name) {
  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${projectId}/characters`,
    headers: MUTATION_HEADERS,
    payload: { name },
  });
  assert.equal(response.statusCode, 201, response.body);
  return response.json();
}

test('номер эпизода уникален внутри проекта и повторяем в другом проекте', async (t) => {
  const harness = await harnessFor(t);
  const first = await createProject(harness, { name: 'Первый проект' });
  const second = await createProject(harness, { name: 'Второй проект' });

  const created = await createEpisode(harness, first.id);
  assert.equal(created.statusCode, 201);

  const conflict = await createEpisode(harness, first.id, { title: 'Дубль номера' });
  assert.equal(conflict.statusCode, 409);
  assert.equal(parseError(conflict).code, 'EPISODE_NUMBER_CONFLICT');

  const otherProject = await createEpisode(harness, second.id);
  assert.equal(otherProject.statusCode, 201);

  assert.equal(
    selectRows(harness, 'SELECT * FROM episodes WHERE episode_number = 1').length,
    2,
  );
});

test('эпизод создаётся с доступными ролями профиля выдачи', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  const response = await createEpisode(harness, project.id);
  assert.equal(response.statusCode, 201);

  const body = response.json();
  assert.equal(body.primaryProfileRole, 'master');
  assert.equal(body.secondaryProfileRole, 'adapted');
  assert.equal(body.status, 'idea');

  const row = selectRow(harness, 'SELECT * FROM episodes WHERE id = ?', body.id);
  assert.equal(row.project_id, project.id);
  assert.equal(row.episode_number, 1);
});

test('эпизод не может ссылаться на отсутствующую роль профиля выдачи', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  // Архивируем adapted-профиль: роль `adapted` больше недоступна.
  const adapted = selectRows(
    harness,
    "SELECT * FROM output_profiles WHERE project_id = ? AND role = 'adapted'",
    project.id,
  )[0];
  const archive = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${project.id}/output-profiles/${adapted.id}/archive`,
    headers: MUTATION_HEADERS,
  });
  assert.equal(archive.statusCode, 200);

  const response = await createEpisode(harness, project.id);
  assert.equal(response.statusCode, 409);
  assert.equal(parseError(response).code, 'OUTPUT_PROFILE_ROLE_MISSING');
  assert.equal(
    selectRows(harness, 'SELECT * FROM episodes WHERE project_id = ?', project.id).length,
    0,
  );
});

test('удаление эпизода разрешено только для статуса idea', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  const created = await createEpisode(harness, project.id);
  const episode = created.json();

  const update = await inject(harness, {
    method: 'PATCH',
    url: `/api/v1/episodes/${episode.id}`,
    headers: MUTATION_HEADERS,
    payload: { status: 'scripting' },
  });
  assert.equal(update.statusCode, 200);

  const response = await inject(harness, {
    method: 'DELETE',
    url: `/api/v1/episodes/${episode.id}`,
    headers: MUTATION_HEADERS,
  });

  assert.equal(response.statusCode, 409);
  assert.equal(parseError(response).code, 'EPISODE_DELETE_NOT_ALLOWED');
  assert.ok(
    selectRow(harness, 'SELECT * FROM episodes WHERE id = ?', episode.id),
    'эпизод остался на месте',
  );
});

test('удаление эпизода в статусе idea освобождает ссылки ассетов и задач', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  const created = await createEpisode(harness, project.id);
  const episode = created.json();

  insertJobFixture(harness, {
    id: 'job-completed-episode',
    projectId: project.id,
    episodeId: episode.id,
    status: 'completed',
    finishedAt: 2,
  });

  const response = await inject(harness, {
    method: 'DELETE',
    url: `/api/v1/episodes/${episode.id}`,
    headers: MUTATION_HEADERS,
  });

  assert.equal(response.statusCode, 200);
  assert.equal(
    selectRow(harness, 'SELECT * FROM episodes WHERE id = ?', episode.id),
    undefined,
    'эпизод удалён',
  );

  const job = selectRow(harness, 'SELECT * FROM jobs WHERE id = ?', 'job-completed-episode');
  assert.ok(job, 'задача сохранена');
  assert.equal(job.episode_id, null, 'ссылка на эпизод обнулена');

  const audits = selectRows(
    harness,
    "SELECT * FROM audit_logs WHERE action = 'episode.deleted' AND entity_id = ?",
    episode.id,
  );
  assert.equal(audits.length, 1);
});

test('TC-11-01: удаление сцены без активных jobs разрешено', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  const episode = (await createEpisode(harness, project.id)).json();
  const character = await createCharacter(harness, project.id, 'Мирон');
  const scene = (await createScene(harness, episode.id)).json();

  const link = await inject(harness, {
    method: 'POST',
    url: `/api/v1/scenes/${scene.id}/characters`,
    headers: MUTATION_HEADERS,
    payload: { characterId: character.id },
  });
  assert.equal(link.statusCode, 204);

  const response = await inject(harness, {
    method: 'DELETE',
    url: `/api/v1/scenes/${scene.id}`,
    headers: MUTATION_HEADERS,
  });

  assert.equal(response.statusCode, 200);
  assert.equal(selectRow(harness, 'SELECT * FROM scenes WHERE id = ?', scene.id), undefined);
  assert.equal(
    selectRows(harness, 'SELECT * FROM scene_characters WHERE scene_id = ?', scene.id).length,
    0,
  );

  // Связанные сущности не удаляются вместе со сценой.
  assert.ok(
    selectRow(harness, 'SELECT * FROM characters WHERE id = ?', character.id),
    'персонаж сохранён',
  );

  const audits = selectRows(
    harness,
    "SELECT * FROM audit_logs WHERE action = 'scene.deleted' AND entity_id = ?",
    scene.id,
  );
  assert.equal(audits.length, 1);
});

test('TC-11-02: удаление сцены при queued job отклоняется', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  const episode = (await createEpisode(harness, project.id)).json();
  const scene = (await createScene(harness, episode.id)).json();

  insertJobFixture(harness, {
    id: 'job-queued-scene',
    projectId: project.id,
    episodeId: episode.id,
    sceneId: scene.id,
    status: 'queued',
  });

  const response = await inject(harness, {
    method: 'DELETE',
    url: `/api/v1/scenes/${scene.id}`,
    headers: MUTATION_HEADERS,
  });

  assert.equal(response.statusCode, 409);
  const error = parseError(response);
  assert.equal(error.code, 'SCENE_DELETE_BLOCKED');
  assert.deepEqual(error.details.blockingJobIds, ['job-queued-scene']);

  assert.ok(selectRow(harness, 'SELECT * FROM scenes WHERE id = ?', scene.id), 'сцена на месте');
  assert.equal(
    selectRow(harness, 'SELECT * FROM jobs WHERE id = ?', 'job-queued-scene').status,
    'queued',
  );
});

test('TC-11-03: удаление сцены при running job отклоняется', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  const episode = (await createEpisode(harness, project.id)).json();
  const scene = (await createScene(harness, episode.id)).json();

  insertJobFixture(harness, {
    id: 'job-running-scene',
    projectId: project.id,
    episodeId: episode.id,
    sceneId: scene.id,
    status: 'running',
    startedAt: 1,
  });

  const response = await inject(harness, {
    method: 'DELETE',
    url: `/api/v1/scenes/${scene.id}`,
    headers: MUTATION_HEADERS,
  });

  assert.equal(response.statusCode, 409);
  assert.equal(parseError(response).code, 'SCENE_DELETE_BLOCKED');
  assert.equal(
    selectRow(harness, 'SELECT * FROM jobs WHERE id = ?', 'job-running-scene').status,
    'running',
  );
  assert.ok(selectRow(harness, 'SELECT * FROM scenes WHERE id = ?', scene.id), 'сцена на месте');
});

test('TC-11-04: завершённые jobs переживают удаление сцены', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  const episode = (await createEpisode(harness, project.id)).json();
  const scene = (await createScene(harness, episode.id)).json();

  insertJobFixture(harness, {
    id: 'job-completed-scene',
    projectId: project.id,
    episodeId: episode.id,
    sceneId: scene.id,
    status: 'completed',
    outputJson: '{"result":"render.mp4"}',
    finishedAt: 2,
    logs: [{ message: 'render завершён' }],
  });
  insertJobFixture(harness, {
    id: 'job-failed-scene',
    projectId: project.id,
    episodeId: episode.id,
    sceneId: scene.id,
    status: 'failed',
    errorCode: 'RENDER_FAILED',
    finishedAt: 2,
  });
  insertJobFixture(harness, {
    id: 'job-cancelled-scene',
    projectId: project.id,
    episodeId: episode.id,
    sceneId: scene.id,
    status: 'cancelled',
    finishedAt: 2,
  });

  const response = await inject(harness, {
    method: 'DELETE',
    url: `/api/v1/scenes/${scene.id}`,
    headers: MUTATION_HEADERS,
  });

  assert.equal(response.statusCode, 200);

  for (const id of ['job-completed-scene', 'job-failed-scene', 'job-cancelled-scene']) {
    const job = selectRow(harness, 'SELECT * FROM jobs WHERE id = ?', id);
    assert.ok(job, `${id} сохранён`);
    assert.equal(job.scene_id, null, `${id}: ссылка на сцену обнулена`);
  }

  const completed = selectRow(harness, 'SELECT * FROM jobs WHERE id = ?', 'job-completed-scene');
  assert.equal(completed.output_json, '{"result":"render.mp4"}');

  const logs = selectRows(
    harness,
    'SELECT * FROM job_logs WHERE job_id = ?',
    'job-completed-scene',
  );
  assert.equal(logs.length, 1);
});

test('TC-11-05: audit logs не удаляются вместе со сценой', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  const episode = (await createEpisode(harness, project.id)).json();
  const scene = (await createScene(harness, episode.id)).json();

  const update = await inject(harness, {
    method: 'PATCH',
    url: `/api/v1/scenes/${scene.id}`,
    headers: MUTATION_HEADERS,
    payload: { notes: 'Заметка режиссёра' },
  });
  assert.equal(update.statusCode, 200);

  const response = await inject(harness, {
    method: 'DELETE',
    url: `/api/v1/scenes/${scene.id}`,
    headers: MUTATION_HEADERS,
  });
  assert.equal(response.statusCode, 200);

  const updates = selectRows(
    harness,
    "SELECT * FROM audit_logs WHERE action = 'scene.updated' AND entity_id = ?",
    scene.id,
  );
  assert.equal(updates.length, 1);

  const deletions = selectRows(
    harness,
    "SELECT * FROM audit_logs WHERE action = 'scene.deleted' AND entity_id = ?",
    scene.id,
  );
  assert.equal(deletions.length, 1);
});

test('TC-11-06: canonical materials не удаляются вместе со сценой', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  const episode = (await createEpisode(harness, project.id)).json();
  const character = await createCharacter(harness, project.id, 'Гера');
  const scene = (await createScene(harness, episode.id)).json();

  const link = await inject(harness, {
    method: 'POST',
    url: `/api/v1/scenes/${scene.id}/characters`,
    headers: MUTATION_HEADERS,
    payload: { characterId: character.id },
  });
  assert.equal(link.statusCode, 204);

  // Канонический материал создаётся напрямую в БД: canonical workflow
  // появляется на этапе 8, но ограничение удаления сцены проверяется уже сейчас.
  const sqlite = harness.temporary.connection.sqlite;
  sqlite
    .prepare(
      'INSERT INTO canonical_assets (id, project_id, character_id, kind, name, description, status, created_at, updated_at) ' +
        "VALUES (?, ?, ?, 'model_sheet', ?, '', 'approved', 1, 1)",
    )
    .run('canonical-asset-1', project.id, character.id, 'Ракурсная модель Геры');

  sqlite
    .prepare(
      'INSERT INTO canonical_asset_versions (id, canonical_asset_id, version_number, original_filename, stored_path, mime_type, size_bytes, checksum_sha256, status, replacement_reason, created_by, created_at, submitted_at, approved_at, archived_at) ' +
        "VALUES (?, ?, 1, 'gera.glb', 'canonical/gera.glb', 'model/gltf-binary', 10, ?, 'approved', NULL, 'local_user', 1, 1, 1, NULL)",
    )
    .run('canonical-version-1', 'canonical-asset-1', 'a'.repeat(64));

  sqlite
    .prepare(
      'INSERT INTO scene_canonical_references (project_id, scene_id, character_id, canonical_asset_id, version_id, role, created_at) ' +
        "VALUES (?, ?, ?, ?, ?, 'model_sheet', 1)",
    )
    .run(
      project.id,
      scene.id,
      character.id,
      'canonical-asset-1',
      'canonical-version-1',
    );

  const response = await inject(harness, {
    method: 'DELETE',
    url: `/api/v1/scenes/${scene.id}`,
    headers: MUTATION_HEADERS,
  });
  assert.equal(response.statusCode, 200);

  assert.equal(
    selectRows(
      harness,
      'SELECT * FROM scene_canonical_references WHERE scene_id = ?',
      scene.id,
    ).length,
    0,
  );
  const asset = selectRow(
    harness,
    'SELECT * FROM canonical_assets WHERE id = ?',
    'canonical-asset-1',
  );
  assert.ok(asset, 'канонический материал сохранён');
  assert.equal(asset.status, 'approved');
  assert.ok(
    selectRow(harness, 'SELECT * FROM canonical_asset_versions WHERE id = ?', 'canonical-version-1'),
    'версия сохранена',
  );
});

test('TC-11-07: обычные assets не удаляются вместе со сценой', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  const episode = (await createEpisode(harness, project.id)).json();
  const scene = (await createScene(harness, episode.id)).json();

  const sqlite = harness.temporary.connection.sqlite;
  sqlite
    .prepare(
      'INSERT INTO assets (id, project_id, episode_id, canonical_version_id, name, category, description, stored_path, mime_type, size_bytes, checksum_sha256, status, is_canonical, metadata_json, created_at, updated_at) ' +
        "VALUES (?, ?, NULL, NULL, 'Фон', 'backgrounds', '', 'assets/background.png', 'image/png', 10, ?, 'approved', 0, '{}', 1, 1)",
    )
    .run('asset-1', project.id, 'b'.repeat(64));

  sqlite
    .prepare(
      'INSERT INTO scene_assets (project_id, scene_id, asset_id, purpose, created_at) ' +
        "VALUES (?, ?, ?, 'background', 1)",
    )
    .run(project.id, scene.id, 'asset-1');

  const response = await inject(harness, {
    method: 'DELETE',
    url: `/api/v1/scenes/${scene.id}`,
    headers: MUTATION_HEADERS,
  });
  assert.equal(response.statusCode, 200);

  assert.equal(
    selectRows(harness, 'SELECT * FROM scene_assets WHERE scene_id = ?', scene.id).length,
    0,
  );
  const asset = selectRow(harness, 'SELECT * FROM assets WHERE id = ?', 'asset-1');
  assert.ok(asset, 'ассет сохранён');
  assert.equal(asset.stored_path, 'assets/background.png');
});

test('TC-11-09: удаление сцены в архивном проекте запрещено', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  const episode = (await createEpisode(harness, project.id)).json();
  const scene = (await createScene(harness, episode.id)).json();

  const archive = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${project.id}/archive`,
    headers: MUTATION_HEADERS,
  });
  assert.equal(archive.statusCode, 200);

  const response = await inject(harness, {
    method: 'DELETE',
    url: `/api/v1/scenes/${scene.id}`,
    headers: MUTATION_HEADERS,
  });

  assert.equal(response.statusCode, 409);
  assert.equal(parseError(response).code, 'PROJECT_ARCHIVED');
  assert.ok(selectRow(harness, 'SELECT * FROM scenes WHERE id = ?', scene.id), 'сцена на месте');
});

test('TC-11-10: сбой внутри удаления сцены откатывает удаление целиком', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  const episode = (await createEpisode(harness, project.id)).json();
  const character = await createCharacter(harness, project.id, 'Мирон');
  const scene = (await createScene(harness, episode.id)).json();

  const link = await inject(harness, {
    method: 'POST',
    url: `/api/v1/scenes/${scene.id}/characters`,
    headers: MUTATION_HEADERS,
    payload: { characterId: character.id },
  });
  assert.equal(link.statusCode, 204);

  const sceneBefore = selectRow(harness, 'SELECT * FROM scenes WHERE id = ?', scene.id);
  const linksBefore = selectRows(
    harness,
    'SELECT * FROM scene_characters WHERE scene_id = ?',
    scene.id,
  ).length;

  // Отказ после удаления строки сцены, но до commit: настоящий SQLite-триггер
  // на вставке в журнал действий, без тестового seam'а в production-коде.
  harness.temporary.connection.sqlite.exec(
    "CREATE TRIGGER trg_fail_scene_audit BEFORE INSERT ON audit_logs BEGIN " +
      "SELECT RAISE(ABORT, 'аудит недоступен'); END;",
  );

  const response = await inject(harness, {
    method: 'DELETE',
    url: `/api/v1/scenes/${scene.id}`,
    headers: MUTATION_HEADERS,
  });

  assert.equal(response.statusCode, 500);
  const error = parseError(response);
  assert.equal(error.code, 'SCENE_DELETE_FAILED');
  assert.equal(JSON.stringify(error).includes('trg_fail_scene_audit'), false);

  const sceneAfter = selectRow(harness, 'SELECT * FROM scenes WHERE id = ?', scene.id);
  assert.ok(sceneAfter, 'сцена восстановлена');
  assert.equal(sceneAfter.updated_at, sceneBefore.updated_at);
  assert.equal(
    selectRows(harness, 'SELECT * FROM scene_characters WHERE scene_id = ?', scene.id).length,
    linksBefore,
  );
  assert.ok(
    selectRow(harness, 'SELECT * FROM characters WHERE id = ?', character.id),
    'персонаж не изменён',
  );

  const audits = selectRows(
    harness,
    "SELECT * FROM audit_logs WHERE action = 'scene.deleted' AND entity_id = ?",
    scene.id,
  );
  assert.equal(audits.length, 0);
});

test('TC-11-11: восстановление после аварии сохраняет сцену и её связи', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  const episode = (await createEpisode(harness, project.id)).json();
  const character = await createCharacter(harness, project.id, 'Гера');
  const scene = (await createScene(harness, episode.id)).json();

  const link = await inject(harness, {
    method: 'POST',
    url: `/api/v1/scenes/${scene.id}/characters`,
    headers: MUTATION_HEADERS,
    payload: { characterId: character.id },
  });
  assert.equal(link.statusCode, 204);

  const jobsBefore = selectRows(harness, 'SELECT * FROM jobs').length;
  const auditsBefore = selectRows(harness, 'SELECT * FROM audit_logs').length;

  // Имитация аварии: приложение пересобирается на той же БД.
  const app = await harness.rebuild();

  const response = await app.inject({
    method: 'GET',
    url: `/api/v1/scenes/${scene.id}`,
    headers: { host: '127.0.0.1:3210' },
  });
  assert.equal(response.statusCode, 200);
  assert.equal(response.json().id, scene.id);

  assert.equal(
    selectRows(harness, 'SELECT * FROM scene_characters WHERE scene_id = ?', scene.id).length,
    1,
  );
  assert.equal(selectRows(harness, 'SELECT * FROM jobs').length, jobsBefore);
  assert.equal(selectRows(harness, 'SELECT * FROM audit_logs').length, auditsBefore);

  const deletions = selectRows(
    harness,
    "SELECT * FROM audit_logs WHERE action = 'scene.deleted' AND entity_id = ?",
    scene.id,
  );
  assert.equal(deletions.length, 0);
});

test('порядковый номер сцены уникален внутри эпизода', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  const episode = (await createEpisode(harness, project.id)).json();

  const first = await createScene(harness, episode.id, { sortOrder: 1 });
  assert.equal(first.statusCode, 201);
  assert.equal(first.json().sortOrder, 1);

  const conflict = await createScene(harness, episode.id, { sortOrder: 1 });
  assert.equal(conflict.statusCode, 409);
  assert.equal(parseError(conflict).code, 'SCENE_ORDER_CONFLICT');

  assert.equal(
    selectRows(harness, 'SELECT * FROM scenes WHERE episode_id = ?', episode.id).length,
    1,
  );
});

test('сцены эпизода получают последовательные порядковые номера', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  const episode = (await createEpisode(harness, project.id)).json();

  const first = await createScene(harness, episode.id, { title: 'Сцена 1' });
  const second = await createScene(harness, episode.id, { title: 'Сцена 2' });

  assert.equal(first.json().sortOrder, 0);
  assert.equal(second.json().sortOrder, 1);
});
