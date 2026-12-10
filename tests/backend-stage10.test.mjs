/**
 * Тесты этапа 10: привязка сцены к точной канонической версии, блокировка
 * production render по неактуальной версии и агрегат обзора производства.
 *
 * Покрывают TC-05-05…TC-05-07 (инварианты `scene_canonical_references`),
 * блокировку render по архивированной версии и маршрут `GET /api/v1/dashboard`.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  createHarness,
  createProject,
  inject,
  MUTATION_HEADERS,
  parseError,
  selectRow,
  selectRows,
  waitForJobStatus,
} from './lib/backend-harness.mjs';

/** Создаёт harness и гарантирует очистку после теста. */
async function harnessFor(t, options) {
  const harness = await createHarness(options);
  t.after(async () => {
    await harness.cleanup();
  });
  return harness;
}

/** Минимальный корректный PNG: сигнатура плюс пустой блок IEND. */
const PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44,
  0xae, 0x42, 0x60, 0x82,
]);

/** Другое содержимое PNG с отличной контрольной суммой. */
const PNG_BYTES_SECOND = Buffer.concat([PNG_BYTES, Buffer.from([0x00])]);

/** Собирает multipart-тело запроса импорта. */
function multipartBody(files) {
  const boundary = '----migstudiostage10';
  const chunks = [];

  for (const file of files) {
    chunks.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; ` +
          `filename="${file.name}"\r\nContent-Type: ${file.contentType ?? 'application/octet-stream'}\r\n\r\n`,
        'utf8',
      ),
      Buffer.isBuffer(file.content) ? file.content : Buffer.from(file.content),
      Buffer.from('\r\n', 'utf8'),
    );
  }

  chunks.push(Buffer.from(`--${boundary}--\r\n`, 'utf8'));
  return { body: Buffer.concat(chunks), boundary };
}

/** Импортирует файл в проект и возвращает созданный ассет. */
async function importAsset(harness, projectId, name, content) {
  const { body, boundary } = multipartBody([{ name, content }]);
  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${projectId}/assets/import`,
    headers: {
      ...MUTATION_HEADERS,
      'content-type': `multipart/form-data; boundary=${boundary}`,
    },
    payload: body,
  });
  assert.equal(response.statusCode, 201, response.body);
  return response.json().items[0].asset;
}

/** Создаёт персонажа проекта. */
async function createCharacter(harness, projectId, name = 'Мария') {
  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${projectId}/characters`,
    headers: MUTATION_HEADERS,
    payload: { name },
  });
  assert.equal(response.statusCode, 201, response.body);
  return response.json();
}

/** Создаёт эпизод и сцену. */
async function createEpisodeAndScene(harness, projectId) {
  const episode = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${projectId}/episodes`,
    headers: MUTATION_HEADERS,
    payload: { episodeNumber: 1, title: 'Первый эпизод' },
  });
  assert.equal(episode.statusCode, 201, episode.body);
  const episodeId = episode.json().id;

  const scene = await inject(harness, {
    method: 'POST',
    url: `/api/v1/episodes/${episodeId}/scenes`,
    headers: MUTATION_HEADERS,
    payload: { title: 'Первая сцена' },
  });
  assert.equal(scene.statusCode, 201, scene.body);
  return { episodeId, sceneId: scene.json().id };
}

/** Связывает персонажа со сценой. */
async function linkCharacter(harness, sceneId, characterId) {
  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/scenes/${sceneId}/characters`,
    headers: MUTATION_HEADERS,
    payload: { characterId },
  });
  assert.equal(response.statusCode, 204, response.body);
}

/**
 * Готовит канонический материал с утверждённой версией.
 *
 * Возвращает материал, версию и персонажа.
 */
async function prepareApprovedCanonical(harness, projectId, characterId, name = 'Кадр 01.png') {
  const asset = await importAsset(harness, projectId, name, PNG_BYTES);
  const created = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${projectId}/canonical-assets/${characterId}/versions`,
    headers: MUTATION_HEADERS,
    payload: { assetId: asset.id, kind: 'model_sheet' },
  });
  assert.equal(created.statusCode, 201, created.body);
  const material = created.json();
  const version = material.versions[0];

  const submitted = await inject(harness, {
    method: 'POST',
    url: `/api/v1/canonical-assets/${material.id}/versions/${version.id}/submit`,
    headers: MUTATION_HEADERS,
  });
  assert.equal(submitted.statusCode, 200, submitted.body);

  const approved = await inject(harness, {
    method: 'POST',
    url: `/api/v1/canonical-assets/${material.id}/versions/${version.id}/approve`,
    headers: MUTATION_HEADERS,
    payload: {},
  });
  assert.equal(approved.statusCode, 200, approved.body);

  return { material, version };
}

test('сцена привязывается к точной утверждённой канонической версии', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const character = await createCharacter(harness, project.id);
  const { sceneId } = await createEpisodeAndScene(harness, project.id);
  await linkCharacter(harness, sceneId, character.id);

  const { material, version } = await prepareApprovedCanonical(harness, project.id, character.id);

  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/scenes/${sceneId}/canonical-references`,
    headers: MUTATION_HEADERS,
    payload: { characterId: character.id, versionId: version.id },
  });
  assert.equal(response.statusCode, 201, response.body);

  const body = response.json();
  assert.equal(body.versionId, version.id);
  assert.equal(body.status, 'approved');
  assert.equal(body.role, 'model_sheet');
  assert.equal(body.characterName, 'Мария');

  const list = await inject(harness, {
    method: 'GET',
    url: `/api/v1/scenes/${sceneId}/canonical-references`,
  });
  assert.equal(list.statusCode, 200, list.body);
  assert.equal(list.json().length, 1);

  const row = selectRow(
    harness,
    'SELECT * FROM scene_canonical_references WHERE scene_id = ?',
    sceneId,
  );
  assert.equal(row.version_id, version.id);
  assert.equal(row.canonical_asset_id, material.id);
  assert.equal(row.role, 'model_sheet');
});

test('привязка отклоняет неутверждённую версию', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const character = await createCharacter(harness, project.id);
  const { sceneId } = await createEpisodeAndScene(harness, project.id);
  await linkCharacter(harness, sceneId, character.id);

  const asset = await importAsset(harness, project.id, 'Черновик.png', PNG_BYTES);
  const created = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${project.id}/canonical-assets/${character.id}/versions`,
    headers: MUTATION_HEADERS,
    payload: { assetId: asset.id, kind: 'model_sheet' },
  });
  assert.equal(created.statusCode, 201, created.body);
  const draftVersion = created.json().versions[0];

  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/scenes/${sceneId}/canonical-references`,
    headers: MUTATION_HEADERS,
    payload: { characterId: character.id, versionId: draftVersion.id },
  });
  assert.equal(response.statusCode, 409, response.body);
  assert.equal(parseError(response).code, 'CANONICAL_REFERENCE_INVALID');
  assert.equal(
    selectRows(harness, 'SELECT * FROM scene_canonical_references').length,
    0,
  );
});

test('привязка отклоняет персонажа, который не участвует в сцене', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const character = await createCharacter(harness, project.id);
  const { sceneId } = await createEpisodeAndScene(harness, project.id);

  const { version } = await prepareApprovedCanonical(harness, project.id, character.id);

  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/scenes/${sceneId}/canonical-references`,
    headers: MUTATION_HEADERS,
    payload: { characterId: character.id, versionId: version.id },
  });
  assert.equal(response.statusCode, 409, response.body);
  assert.equal(parseError(response).code, 'CANONICAL_REFERENCE_INVALID');
});

test('привязка отклоняет версию другого персонажа', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const first = await createCharacter(harness, project.id, 'Мария');
  const second = await createCharacter(harness, project.id, 'Иван');
  const { sceneId } = await createEpisodeAndScene(harness, project.id);
  await linkCharacter(harness, sceneId, first.id);

  const { version } = await prepareApprovedCanonical(harness, project.id, second.id);

  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/scenes/${sceneId}/canonical-references`,
    headers: MUTATION_HEADERS,
    payload: { characterId: first.id, versionId: version.id },
  });
  assert.equal(response.statusCode, 409, response.body);
  assert.equal(parseError(response).code, 'CANONICAL_REFERENCE_INVALID');
});

test('привязка отклоняет канонический материал чужого проекта', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness, { name: 'Первый проект' });
  const other = await createProject(harness, { name: 'Второй проект' });
  const character = await createCharacter(harness, project.id);
  const { sceneId } = await createEpisodeAndScene(harness, project.id);
  await linkCharacter(harness, sceneId, character.id);

  const foreignCharacter = await createCharacter(harness, other.id, 'Чужой');
  const { version } = await prepareApprovedCanonical(harness, other.id, foreignCharacter.id);

  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/scenes/${sceneId}/canonical-references`,
    headers: MUTATION_HEADERS,
    payload: { characterId: character.id, versionId: version.id },
  });
  assert.equal(response.statusCode, 409, response.body);
  assert.equal(parseError(response).code, 'CROSS_PROJECT_REFERENCE');
});

test('повторная привязка заменяет версию и остаётся в журнале действий', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const character = await createCharacter(harness, project.id);
  const { sceneId } = await createEpisodeAndScene(harness, project.id);
  await linkCharacter(harness, sceneId, character.id);

  const { material, version } = await prepareApprovedCanonical(harness, project.id, character.id);

  const first = await inject(harness, {
    method: 'POST',
    url: `/api/v1/scenes/${sceneId}/canonical-references`,
    headers: MUTATION_HEADERS,
    payload: { characterId: character.id, versionId: version.id },
  });
  assert.equal(first.statusCode, 201, first.body);

  // Вторая версия утверждается с явным подтверждением замены.
  const secondAsset = await importAsset(harness, project.id, 'Кадр 02.png', PNG_BYTES_SECOND);
  const secondCreated = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${project.id}/canonical-assets/${character.id}/versions`,
    headers: MUTATION_HEADERS,
    payload: {
      assetId: secondAsset.id,
      kind: 'model_sheet',
      confirmReplacement: true,
      replacementReason: 'Уточнён ракурс',
    },
  });
  assert.equal(secondCreated.statusCode, 201, secondCreated.body);
  const secondVersion = secondCreated.json().versions.find(
    (item) => item.versionNumber === 2,
  );
  assert.ok(secondVersion !== undefined);

  await inject(harness, {
    method: 'POST',
    url: `/api/v1/canonical-assets/${material.id}/versions/${secondVersion.id}/submit`,
    headers: MUTATION_HEADERS,
  });
  const approved = await inject(harness, {
    method: 'POST',
    url: `/api/v1/canonical-assets/${material.id}/versions/${secondVersion.id}/approve`,
    headers: MUTATION_HEADERS,
    payload: { reason: 'Новый ракурс утверждён' },
  });
  assert.equal(approved.statusCode, 200, approved.body);

  const rebound = await inject(harness, {
    method: 'POST',
    url: `/api/v1/scenes/${sceneId}/canonical-references`,
    headers: MUTATION_HEADERS,
    payload: { characterId: character.id, versionId: secondVersion.id },
  });
  assert.equal(rebound.statusCode, 201, rebound.body);
  assert.equal(rebound.json().versionId, secondVersion.id);

  const rows = selectRows(
    harness,
    'SELECT * FROM scene_canonical_references WHERE scene_id = ?',
    sceneId,
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0].version_id, secondVersion.id);

  const decisions = selectRows(
    harness,
    "SELECT * FROM audit_logs WHERE action = 'scene.canonical_reference.bound'",
  );
  assert.equal(decisions.length, 2);
});

test('привязку можно снять', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const character = await createCharacter(harness, project.id);
  const { sceneId } = await createEpisodeAndScene(harness, project.id);
  await linkCharacter(harness, sceneId, character.id);

  const { version } = await prepareApprovedCanonical(harness, project.id, character.id);
  await inject(harness, {
    method: 'POST',
    url: `/api/v1/scenes/${sceneId}/canonical-references`,
    headers: MUTATION_HEADERS,
    payload: { characterId: character.id, versionId: version.id },
  });

  const removed = await inject(harness, {
    method: 'DELETE',
    url: `/api/v1/scenes/${sceneId}/canonical-references/${character.id}/model_sheet`,
    headers: MUTATION_HEADERS,
  });
  assert.equal(removed.statusCode, 204, removed.body);

  const list = await inject(harness, {
    method: 'GET',
    url: `/api/v1/scenes/${sceneId}/canonical-references`,
  });
  assert.equal(list.json().length, 0);
});

test('production render блокируется по архивированной канонической версии', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const character = await createCharacter(harness, project.id);
  const { sceneId } = await createEpisodeAndScene(harness, project.id);
  await linkCharacter(harness, sceneId, character.id);

  const { material, version } = await prepareApprovedCanonical(harness, project.id, character.id);
  await inject(harness, {
    method: 'POST',
    url: `/api/v1/scenes/${sceneId}/canonical-references`,
    headers: MUTATION_HEADERS,
    payload: { characterId: character.id, versionId: version.id },
  });

  // Версия архивируется: сцена осталась с неактуальной привязкой.
  const archived = await inject(harness, {
    method: 'POST',
    url: `/api/v1/canonical-assets/${material.id}/versions/${version.id}/archive`,
    headers: MUTATION_HEADERS,
  });
  assert.equal(archived.statusCode, 200, archived.body);

  const blocked = await inject(harness, {
    method: 'POST',
    url: '/api/v1/jobs',
    headers: MUTATION_HEADERS,
    payload: {
      type: 'render_scene',
      projectId: project.id,
      sceneId,
      payload: {},
    },
  });
  assert.equal(blocked.statusCode, 409, blocked.body);
  assert.equal(parseError(blocked).code, 'CANONICAL_REFERENCE_INVALID');
  assert.equal(selectRows(harness, "SELECT * FROM jobs WHERE type = 'render_scene'").length, 0);
});

test('production render проходит после привязки актуальной версии', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const character = await createCharacter(harness, project.id);
  const { sceneId } = await createEpisodeAndScene(harness, project.id);
  await linkCharacter(harness, sceneId, character.id);

  const { material, version } = await prepareApprovedCanonical(harness, project.id, character.id);
  await inject(harness, {
    method: 'POST',
    url: `/api/v1/scenes/${sceneId}/canonical-references`,
    headers: MUTATION_HEADERS,
    payload: { characterId: character.id, versionId: version.id },
  });

  const archived = await inject(harness, {
    method: 'POST',
    url: `/api/v1/canonical-assets/${material.id}/versions/${version.id}/archive`,
    headers: MUTATION_HEADERS,
  });
  assert.equal(archived.statusCode, 200, archived.body);

  // Новая утверждённая версия снимает блокировку.
  const secondAsset = await importAsset(harness, project.id, 'Кадр 02.png', PNG_BYTES_SECOND);
  const secondCreated = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${project.id}/canonical-assets/${character.id}/versions`,
    headers: MUTATION_HEADERS,
    payload: {
      assetId: secondAsset.id,
      kind: 'model_sheet',
      confirmReplacement: true,
      replacementReason: 'Уточнён ракурс',
    },
  });
  assert.equal(secondCreated.statusCode, 201, secondCreated.body);
  const secondVersion = secondCreated.json().versions.find((item) => item.versionNumber === 2);
  assert.ok(secondVersion !== undefined);

  await inject(harness, {
    method: 'POST',
    url: `/api/v1/canonical-assets/${material.id}/versions/${secondVersion.id}/submit`,
    headers: MUTATION_HEADERS,
  });
  await inject(harness, {
    method: 'POST',
    url: `/api/v1/canonical-assets/${material.id}/versions/${secondVersion.id}/approve`,
    headers: MUTATION_HEADERS,
    payload: { reason: 'Новый ракурс утверждён' },
  });

  const rebound = await inject(harness, {
    method: 'POST',
    url: `/api/v1/scenes/${sceneId}/canonical-references`,
    headers: MUTATION_HEADERS,
    payload: { characterId: character.id, versionId: secondVersion.id },
  });
  assert.equal(rebound.statusCode, 201, rebound.body);

  const enqueued = await inject(harness, {
    method: 'POST',
    url: '/api/v1/jobs',
    headers: MUTATION_HEADERS,
    payload: {
      type: 'render_scene',
      projectId: project.id,
      sceneId,
      payload: {},
    },
  });
  assert.equal(enqueued.statusCode, 201, enqueued.body);
  assert.equal(selectRows(harness, "SELECT * FROM jobs WHERE type = 'render_scene'").length, 1);
});

test('production render не стартует по архивированной канонической версии', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const character = await createCharacter(harness, project.id);
  const { sceneId } = await createEpisodeAndScene(harness, project.id);
  await linkCharacter(harness, sceneId, character.id);

  const { material, version } = await prepareApprovedCanonical(harness, project.id, character.id);
  await inject(harness, {
    method: 'POST',
    url: `/api/v1/scenes/${sceneId}/canonical-references`,
    headers: MUTATION_HEADERS,
    payload: { characterId: character.id, versionId: version.id },
  });

  // Задача ставится в очередь, пока привязка ещё актуальна.
  const enqueued = await inject(harness, {
    method: 'POST',
    url: '/api/v1/jobs',
    headers: MUTATION_HEADERS,
    payload: {
      type: 'render_scene',
      projectId: project.id,
      sceneId,
      payload: {},
    },
  });
  assert.equal(enqueued.statusCode, 201, enqueued.body);
  const jobId = enqueued.json().id;

  // Версия архивируется уже после постановки: окно между постановкой и
  // стартом закрывает повторная проверка при запуске.
  const archived = await inject(harness, {
    method: 'POST',
    url: `/api/v1/canonical-assets/${material.id}/versions/${version.id}/archive`,
    headers: MUTATION_HEADERS,
  });
  assert.equal(archived.statusCode, 200, archived.body);

  await harness.startManager();

  const job = await waitForJobStatus(harness, jobId, 'failed');
  assert.equal(job.errorCode, 'CANONICAL_REFERENCE_INVALID');
  assert.equal(
    selectRows(harness, 'SELECT * FROM job_attempts WHERE job_id = ?', jobId).length,
    0,
  );
});

test('обзор производства возвращает проект, эпизоды, изменения, задачи и инструменты', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness, { name: 'Короли луны' });
  const { episodeId, sceneId } = await createEpisodeAndScene(harness, project.id);

  await inject(harness, {
    method: 'POST',
    url: '/api/v1/jobs',
    headers: MUTATION_HEADERS,
    payload: {
      type: 'diagnostic.publish',
      projectId: project.id,
      episodeId,
      sceneId,
      payload: { label: 'Проверка', subjectId: sceneId },
    },
  });

  const response = await inject(harness, {
    method: 'GET',
    url: `/api/v1/dashboard?projectId=${project.id}`,
  });
  assert.equal(response.statusCode, 200, response.body);

  const body = response.json();
  assert.equal(body.project.id, project.id);
  assert.equal(body.project.name, 'Короли луны');
  assert.equal(body.episodeCount, 1);
  assert.equal(body.jobs.length, 1);
  assert.equal(body.jobs[0].type, 'diagnostic.publish');
  assert.ok(body.recentChanges.length > 0);
  assert.ok(Array.isArray(body.toolStatus));
  assert.equal(JSON.stringify(body).includes(project.id + 'audit'), false);
});

test('обзор без выбранного проекта возвращает пустую сводку', async (t) => {
  const harness = await harnessFor(t);
  await createProject(harness);

  const response = await inject(harness, { method: 'GET', url: '/api/v1/dashboard' });
  assert.equal(response.statusCode, 200, response.body);

  const body = response.json();
  assert.equal(body.project, null);
  assert.equal(body.episodeCount, 0);
  assert.deepEqual(body.recentChanges, []);
  assert.deepEqual(body.jobs, []);
});
