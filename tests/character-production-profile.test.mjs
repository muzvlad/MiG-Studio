/**
 * Тесты производственного профиля персонажа.
 *
 * Покрывают TC-23-01…TC-23-10 (`docs/TEST_SPECIFICATION.md`, ISSUE-23):
 * создание профиля и черновика, правку черновика, неизменяемость утверждённой
 * версии, отправку и утверждение, вытеснение прежней версии, запрет утверждения
 * без частей, цикл костей, чужой материал, привязку версии к сцене и запрет
 * архивирования используемой версии.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createPng } from './lib/png.mjs';
import {
  createHarness,
  createProject,
  inject,
  MUTATION_HEADERS,
  parseError,
  selectRow,
} from './lib/backend-harness.mjs';

/** Создаёт harness и гарантирует очистку после теста. */
async function harnessFor(t) {
  const harness = await createHarness();
  t.after(async () => {
    await harness.cleanup();
  });
  return harness;
}

/** Собирает multipart-тело запроса импорта. */
function multipartBody(files) {
  const boundary = '----migstudioprofile';
  const chunks = [];

  for (const file of files) {
    chunks.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; ` +
          `filename="${file.name}"\r\nContent-Type: ${file.contentType}\r\n\r\n`,
        'utf8',
      ),
      Buffer.isBuffer(file.content) ? file.content : Buffer.from(file.content),
      Buffer.from('\r\n', 'utf8'),
    );
  }

  chunks.push(Buffer.from(`--${boundary}--\r\n`, 'utf8'));
  return { body: Buffer.concat(chunks), boundary };
}

/** Импортирует изображение в проект и возвращает созданный ассет. */
async function importImage(harness, projectId, name) {
  const { body, boundary } = multipartBody([
    { name, content: createPng(16, 16), contentType: 'image/png' },
  ]);
  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${projectId}/assets/import?category=characters`,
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
async function createCharacter(harness, projectId, name = 'Мирон') {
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
  const episodeResponse = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${projectId}/episodes`,
    headers: MUTATION_HEADERS,
    payload: { episodeNumber: 1, title: 'Первый эпизод' },
  });
  assert.equal(episodeResponse.statusCode, 201, episodeResponse.body);
  const episode = episodeResponse.json();

  const sceneResponse = await inject(harness, {
    method: 'POST',
    url: `/api/v1/episodes/${episode.id}/scenes`,
    headers: MUTATION_HEADERS,
    payload: { title: 'Первая сцена' },
  });
  assert.equal(sceneResponse.statusCode, 201, sceneResponse.body);
  return sceneResponse.json();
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

/** Создаёт черновик версии профиля. */
async function createVersion(harness, characterId, body = {}) {
  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/characters/${characterId}/production-profile/versions`,
    headers: MUTATION_HEADERS,
    payload: body,
  });
  assert.equal(response.statusCode, 201, response.body);
  return response.json();
}

/** Сохраняет документ черновика. */
async function updateVersion(harness, characterId, versionId, document) {
  return inject(harness, {
    method: 'PUT',
    url: `/api/v1/characters/${characterId}/production-profile/versions/${versionId}`,
    headers: MUTATION_HEADERS,
    payload: { document },
  });
}

/** Документ профиля с одной частью, привязанной к кости. */
function documentWithPart(assetId, overrides = {}) {
  return {
    version: 1,
    canvas: { width: 1024, height: 1024 },
    bones: [
      {
        id: 'root',
        name: 'Корень',
        parentId: null,
        offsetX: 0.5,
        offsetY: 0.5,
        rotation: 0,
      },
    ],
    parts: [
      {
        id: 'torso',
        name: 'Торс',
        assetId,
        boneId: 'root',
        pivotX: 0.5,
        pivotY: 0.5,
        offsetX: 0,
        offsetY: 0,
        rotation: 0,
        scale: 1,
        zIndex: 10,
      },
    ],
    poses: [],
    voice: { voiceModelId: null, speed: 1, pitch: 0, pauseMs: 0 },
    ...overrides,
  };
}

/** Отправляет версию на проверку. */
async function submitVersion(harness, characterId, versionId) {
  return inject(harness, {
    method: 'POST',
    url: `/api/v1/characters/${characterId}/production-profile/versions/${versionId}/submit`,
    headers: MUTATION_HEADERS,
  });
}

/** Утверждает версию. */
async function approveVersion(harness, characterId, versionId) {
  return inject(harness, {
    method: 'POST',
    url: `/api/v1/characters/${characterId}/production-profile/versions/${versionId}/approve`,
    headers: MUTATION_HEADERS,
  });
}

test('профиль персонажа: до первого черновика профиля нет', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const character = await createCharacter(harness, project.id);

  const response = await inject(harness, {
    method: 'GET',
    url: `/api/v1/characters/${character.id}/production-profile`,
  });

  assert.equal(response.statusCode, 404);
  assert.equal(parseError(response).code, 'CHARACTER_PROFILE_NOT_FOUND');
});

test('профиль персонажа: первый черновик создаёт профиль', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const character = await createCharacter(harness, project.id);

  const profile = await createVersion(harness, character.id);

  assert.equal(profile.characterId, character.id);
  assert.equal(profile.projectId, project.id);
  assert.equal(profile.approvedVersionId, null);
  assert.equal(profile.versions.length, 1);
  assert.equal(profile.versions[0].versionNumber, 1);
  assert.equal(profile.versions[0].status, 'draft');
  assert.equal(profile.versions[0].document.parts.length, 0);

  const read = await inject(harness, {
    method: 'GET',
    url: `/api/v1/characters/${character.id}/production-profile`,
  });
  assert.equal(read.statusCode, 200);
  assert.equal(read.json().id, profile.id);
});

test('профиль персонажа: черновик принимает документ, утверждённая версия неизменна', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const character = await createCharacter(harness, project.id);
  const asset = await importImage(harness, project.id, 'torso.png');

  const profile = await createVersion(harness, character.id);
  const versionId = profile.versions[0].id;

  const saved = await updateVersion(
    harness,
    character.id,
    versionId,
    documentWithPart(asset.id),
  );
  assert.equal(saved.statusCode, 200, saved.body);
  assert.equal(saved.json().document.parts.length, 1);

  assert.equal((await submitVersion(harness, character.id, versionId)).statusCode, 200);
  const approved = await approveVersion(harness, character.id, versionId);
  assert.equal(approved.statusCode, 200, approved.body);
  assert.equal(approved.json().status, 'approved');

  const rejected = await updateVersion(
    harness,
    character.id,
    versionId,
    documentWithPart(asset.id, { canvas: { width: 512, height: 512 } }),
  );
  assert.equal(rejected.statusCode, 409);
  assert.equal(parseError(rejected).code, 'CHARACTER_PROFILE_VERSION_IMMUTABLE');
});

test('профиль персонажа: документ без поля прозрачности принимается с единичной прозрачностью', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const character = await createCharacter(harness, project.id);
  const asset = await importImage(harness, project.id, 'torso.png');

  const profile = await createVersion(harness, character.id);
  const versionId = profile.versions[0].id;

  const document = documentWithPart(asset.id);
  delete document.parts[0].opacity;

  const saved = await updateVersion(harness, character.id, versionId, document);
  assert.equal(saved.statusCode, 200, saved.body);
  assert.equal(saved.json().document.parts[0].opacity, 1, 'прозрачность старого документа по умолчанию');

  const read = await inject(harness, {
    method: 'GET',
    url: `/api/v1/characters/${character.id}/production-profile`,
  });
  assert.equal(read.statusCode, 200);
  assert.equal(read.json().versions[0].document.parts[0].opacity, 1, 'прозрачность сохранена в документе');
});

test('профиль персонажа: утверждение без частей отклоняется', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const character = await createCharacter(harness, project.id);

  const profile = await createVersion(harness, character.id);
  const versionId = profile.versions[0].id;

  assert.equal((await submitVersion(harness, character.id, versionId)).statusCode, 200);
  const approved = await approveVersion(harness, character.id, versionId);

  assert.equal(approved.statusCode, 422);
  assert.equal(parseError(approved).code, 'CHARACTER_PROFILE_INVALID');
});

test('профиль персонажа: цикл костей и чужой материал отклоняются', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const other = await createProject(harness, { name: 'Другой проект' });
  const character = await createCharacter(harness, project.id);
  const asset = await importImage(harness, project.id, 'torso.png');
  const foreignAsset = await importImage(harness, other.id, 'foreign.png');

  const profile = await createVersion(harness, character.id);
  const versionId = profile.versions[0].id;

  const cycle = documentWithPart(asset.id);
  cycle.bones = [
    {
      id: 'root',
      name: 'Корень',
      parentId: 'hand',
      offsetX: 0.5,
      offsetY: 0.5,
      rotation: 0,
    },
    {
      id: 'hand',
      name: 'Рука',
      parentId: 'root',
      offsetX: 0,
      offsetY: 0,
      rotation: 0,
    },
  ];

  const cycleResponse = await updateVersion(harness, character.id, versionId, cycle);
  assert.equal(cycleResponse.statusCode, 422);
  assert.equal(parseError(cycleResponse).code, 'CHARACTER_PROFILE_INVALID');

  const foreign = await updateVersion(
    harness,
    character.id,
    versionId,
    documentWithPart(foreignAsset.id),
  );
  assert.equal(foreign.statusCode, 422);
  assert.equal(parseError(foreign).code, 'CHARACTER_PROFILE_INVALID');
});

test('профиль персонажа: утверждение новой версии архивирует прежнюю', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const character = await createCharacter(harness, project.id);
  const asset = await importImage(harness, project.id, 'torso.png');

  const first = await createVersion(harness, character.id);
  const firstVersionId = first.versions[0].id;
  await updateVersion(harness, character.id, firstVersionId, documentWithPart(asset.id));
  await submitVersion(harness, character.id, firstVersionId);
  const firstApproval = await approveVersion(harness, character.id, firstVersionId);
  assert.equal(firstApproval.statusCode, 200, firstApproval.body);

  const second = await createVersion(harness, character.id);
  const secondVersionId = second.versions[0].id;
  assert.equal(second.versions.length, 2);
  assert.equal(second.versions[0].versionNumber, 2);
  // Новый черновик продолжает утверждённую работу.
  assert.equal(second.versions[0].document.parts.length, 1);

  await submitVersion(harness, character.id, secondVersionId);
  const secondApproval = await approveVersion(harness, character.id, secondVersionId);
  assert.equal(secondApproval.statusCode, 200, secondApproval.body);
  assert.equal(secondApproval.json().archivedVersionId, firstVersionId);

  const read = await inject(harness, {
    method: 'GET',
    url: `/api/v1/characters/${character.id}/production-profile`,
  });
  const body = read.json();
  assert.equal(body.approvedVersionId, secondVersionId);
  const archived = body.versions.find((version) => version.id === firstVersionId);
  assert.equal(archived.status, 'archived');
});

test('профиль персонажа: версия привязывается к сцене и защищает от архивирования', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const character = await createCharacter(harness, project.id);
  const asset = await importImage(harness, project.id, 'torso.png');
  const scene = await createEpisodeAndScene(harness, project.id);
  await linkCharacter(harness, scene.id, character.id);

  const profile = await createVersion(harness, character.id);
  const versionId = profile.versions[0].id;
  await updateVersion(harness, character.id, versionId, documentWithPart(asset.id));
  await submitVersion(harness, character.id, versionId);
  assert.equal((await approveVersion(harness, character.id, versionId)).statusCode, 200);

  const bound = await inject(harness, {
    method: 'PUT',
    url: `/api/v1/scenes/${scene.id}/character-profiles/${character.id}`,
    headers: MUTATION_HEADERS,
    payload: { versionId },
  });
  assert.equal(bound.statusCode, 201, bound.body);
  assert.equal(bound.json().versionId, versionId);

  const list = await inject(harness, {
    method: 'GET',
    url: `/api/v1/scenes/${scene.id}/character-profiles`,
  });
  assert.equal(list.statusCode, 200);
  assert.equal(list.json().length, 1);
  assert.equal(list.json()[0].characterId, character.id);

  const archived = await inject(harness, {
    method: 'POST',
    url: `/api/v1/characters/${character.id}/production-profile/versions/${versionId}/archive`,
    headers: MUTATION_HEADERS,
  });
  assert.equal(archived.statusCode, 409);
  assert.equal(parseError(archived).code, 'CHARACTER_PROFILE_IN_USE');

  const unbound = await inject(harness, {
    method: 'DELETE',
    url: `/api/v1/scenes/${scene.id}/character-profiles/${character.id}`,
    headers: MUTATION_HEADERS,
  });
  assert.equal(unbound.statusCode, 204, unbound.body);

  const archivedAfter = await inject(harness, {
    method: 'POST',
    url: `/api/v1/characters/${character.id}/production-profile/versions/${versionId}/archive`,
    headers: MUTATION_HEADERS,
  });
  assert.equal(archivedAfter.statusCode, 200, archivedAfter.body);
});

test('профиль персонажа: неутверждённую версию привязать к сцене нельзя', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const character = await createCharacter(harness, project.id);
  const scene = await createEpisodeAndScene(harness, project.id);
  await linkCharacter(harness, scene.id, character.id);

  const profile = await createVersion(harness, character.id);
  const versionId = profile.versions[0].id;

  const bound = await inject(harness, {
    method: 'PUT',
    url: `/api/v1/scenes/${scene.id}/character-profiles/${character.id}`,
    headers: MUTATION_HEADERS,
    payload: { versionId },
  });

  assert.equal(bound.statusCode, 422);
  assert.equal(parseError(bound).code, 'CHARACTER_PROFILE_INVALID');
});

test('профиль персонажа: персонаж не в сцене не привязывается', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const character = await createCharacter(harness, project.id);
  const asset = await importImage(harness, project.id, 'torso.png');
  const scene = await createEpisodeAndScene(harness, project.id);

  const profile = await createVersion(harness, character.id);
  const versionId = profile.versions[0].id;
  await updateVersion(harness, character.id, versionId, documentWithPart(asset.id));
  await submitVersion(harness, character.id, versionId);
  await approveVersion(harness, character.id, versionId);

  const bound = await inject(harness, {
    method: 'PUT',
    url: `/api/v1/scenes/${scene.id}/character-profiles/${character.id}`,
    headers: MUTATION_HEADERS,
    payload: { versionId },
  });

  assert.equal(bound.statusCode, 422);
  assert.equal(parseError(bound).code, 'CHARACTER_PROFILE_INVALID');
});

test('профиль персонажа: история версий и статусы сохраняются в базе', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const character = await createCharacter(harness, project.id);
  const asset = await importImage(harness, project.id, 'torso.png');

  const profile = await createVersion(harness, character.id);
  const versionId = profile.versions[0].id;
  await updateVersion(harness, character.id, versionId, documentWithPart(asset.id));
  await submitVersion(harness, character.id, versionId);
  await approveVersion(harness, character.id, versionId);

  const row = selectRow(
    harness,
    'SELECT status, version_number, document_json FROM character_production_profile_versions WHERE id = ?',
    versionId,
  );
  assert.equal(row.status, 'approved');
  assert.equal(row.version_number, 1);
  assert.equal(JSON.parse(row.document_json).parts.length, 1);

  const profileRow = selectRow(
    harness,
    'SELECT project_id, character_id FROM character_production_profiles WHERE id = ?',
    profile.id,
  );
  assert.equal(profileRow.project_id, project.id);
  assert.equal(profileRow.character_id, character.id);
});
