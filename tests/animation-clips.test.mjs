/**
 * Тесты библиотеки анимационных клипов.
 *
 * Покрывают TC-24-06…TC-24-11 (`docs/TEST_SPECIFICATION.md`, ISSUE-24):
 * жизненный цикл клипа, неизменяемость утверждённого клипа, доменную проверку
 * документа, привязку клипа к сцене, несовместимость клипа с профилем
 * персонажа и авто-подстановку фонового и разговорного клипов.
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

/**
 * Создаёт harness с подменённой доступностью FFmpeg.
 *
 * Проверка снимка рендера не требует кодирования: снимок попадает в задачу
 * до запуска worker'а, поэтому тест не ждёт реального видео.
 */
async function harnessFor(t) {
  const harness = await createHarness({
    ffmpegAvailability: {
      status: () => ({ available: true, checkedAt: 1, reason: null }),
      refresh: async () => ({ available: true, checkedAt: 1, reason: null }),
    },
  });
  t.after(async () => {
    await harness.cleanup();
  });
  return harness;
}

/** Собирает multipart-тело запроса импорта. */
function multipartBody(files) {
  const boundary = '----migstudioanimation';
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

/** Документ профиля персонажа с костью и ролью. */
function profileDocument(assetId, boneRoles) {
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
      {
        id: 'arm',
        name: 'Рука',
        parentId: 'root',
        offsetX: 0.2,
        offsetY: 0,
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
      {
        id: 'hand',
        name: 'Кисть',
        assetId,
        boneId: 'arm',
        pivotX: 0.5,
        pivotY: 0.5,
        offsetX: 0,
        offsetY: 0,
        rotation: 0,
        scale: 1,
        zIndex: 11,
      },
    ],
    poses: [],
    voice: { voiceModelId: null, speed: 1, pitch: 0, pauseMs: 0 },
    boneRoles,
  };
}

/** Создаёт и утверждает профиль персонажа, привязанный к сцене. */
async function approveProfileForScene(harness, projectId, characterId, sceneId, boneRoles) {
  const asset = await importImage(harness, projectId, 'torso.png');

  const created = await inject(harness, {
    method: 'POST',
    url: `/api/v1/characters/${characterId}/production-profile/versions`,
    headers: MUTATION_HEADERS,
    payload: {},
  });
  assert.equal(created.statusCode, 201, created.body);
  const versionId = created.json().versions[0].id;

  const saved = await inject(harness, {
    method: 'PUT',
    url: `/api/v1/characters/${characterId}/production-profile/versions/${versionId}`,
    headers: MUTATION_HEADERS,
    payload: { document: profileDocument(asset.id, boneRoles) },
  });
  assert.equal(saved.statusCode, 200, saved.body);

  const submitted = await inject(harness, {
    method: 'POST',
    url: `/api/v1/characters/${characterId}/production-profile/versions/${versionId}/submit`,
    headers: MUTATION_HEADERS,
  });
  assert.equal(submitted.statusCode, 200, submitted.body);

  const approved = await inject(harness, {
    method: 'POST',
    url: `/api/v1/characters/${characterId}/production-profile/versions/${versionId}/approve`,
    headers: MUTATION_HEADERS,
  });
  assert.equal(approved.statusCode, 200, approved.body);

  const bound = await inject(harness, {
    method: 'PUT',
    url: `/api/v1/scenes/${sceneId}/character-profiles/${characterId}`,
    headers: MUTATION_HEADERS,
    payload: { versionId },
  });
  assert.equal(bound.statusCode, 201, bound.body);

  return { versionId, asset };
}

/** Документ клипа с одной дорожкой персонажа. */
function clipDocument(overrides = {}) {
  return {
    version: 1,
    durationMs: 2000,
    loop: true,
    tracks: [
      {
        target: 'character',
        keyframes: [
          {
            timeMs: 0,
            rotation: 0,
            offsetX: 0,
            offsetY: 0,
            scale: 1,
            interpolation: 'linear',
          },
          {
            timeMs: 1000,
            rotation: 6,
            offsetX: 0.01,
            offsetY: 0,
            scale: 1,
            interpolation: 'linear',
          },
        ],
      },
    ],
    ...overrides,
  };
}

/** Создаёт клип библиотеки. */
async function createClip(harness, projectId, name, category = 'gesture', document = clipDocument()) {
  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${projectId}/animation-clips`,
    headers: MUTATION_HEADERS,
    payload: { name, category, document },
  });
  assert.equal(response.statusCode, 201, response.body);
  return response.json();
}

/** Отправляет клип на проверку. */
async function submitClip(harness, projectId, clipId) {
  return inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${projectId}/animation-clips/${clipId}/submit`,
    headers: MUTATION_HEADERS,
  });
}

/** Утверждает клип. */
async function approveClip(harness, projectId, clipId) {
  return inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${projectId}/animation-clips/${clipId}/approve`,
    headers: MUTATION_HEADERS,
  });
}

test('TC-24-06: клип создаётся черновиком и читается по списку проекта', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  const empty = await inject(harness, {
    method: 'GET',
    url: `/api/v1/projects/${project.id}/animation-clips`,
  });
  assert.equal(empty.statusCode, 200);
  assert.deepEqual(empty.json(), []);

  const clip = await createClip(harness, project.id, 'машет рукой');
  assert.equal(clip.status, 'draft');
  assert.equal(clip.category, 'gesture');
  assert.equal(clip.durationMs, 2000);
  assert.equal(clip.document.tracks.length, 1);

  const list = await inject(harness, {
    method: 'GET',
    url: `/api/v1/projects/${project.id}/animation-clips`,
  });
  assert.equal(list.statusCode, 200);
  assert.equal(list.json().length, 1);
  assert.equal(list.json()[0].id, clip.id);

  const single = await inject(harness, {
    method: 'GET',
    url: `/api/v1/projects/${project.id}/animation-clips/${clip.id}`,
  });
  assert.equal(single.statusCode, 200);
  assert.equal(single.json().name, 'машет рукой');
});

test('TC-24-06: клип чужого проекта не виден', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const other = await createProject(harness, { name: 'Другой проект' });
  const clip = await createClip(harness, project.id, 'машет рукой');

  const response = await inject(harness, {
    method: 'GET',
    url: `/api/v1/projects/${other.id}/animation-clips/${clip.id}`,
  });

  assert.equal(response.statusCode, 404);
  assert.equal(parseError(response).code, 'ANIMATION_CLIP_NOT_FOUND');
});

test('TC-24-07: нарушения правил документа отклоняются доменом', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  const lateStart = clipDocument();
  lateStart.tracks[0].keyframes[0].timeMs = 100;

  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${project.id}/animation-clips`,
    headers: MUTATION_HEADERS,
    payload: { name: 'поздний старт', category: 'gesture', document: lateStart },
  });

  assert.equal(response.statusCode, 422, response.body);
  assert.equal(parseError(response).code, 'ANIMATION_CLIP_INVALID');
});

test('TC-24-07: ключевой кадр за пределами длительности отклоняется', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  const beyond = clipDocument();
  beyond.tracks[0].keyframes[1].timeMs = 5000;

  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${project.id}/animation-clips`,
    headers: MUTATION_HEADERS,
    payload: { name: 'за пределами', category: 'gesture', document: beyond },
  });

  assert.equal(response.statusCode, 422, response.body);
  assert.equal(parseError(response).code, 'ANIMATION_CLIP_INVALID');
});

test('TC-24-08: утверждённый клип неизменен, а архивный остаётся пригодным', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  const clip = await createClip(harness, project.id, 'машет рукой');
  assert.equal((await submitClip(harness, project.id, clip.id)).statusCode, 200);
  assert.equal((await approveClip(harness, project.id, clip.id)).statusCode, 200);

  const changed = clipDocument({ durationMs: 3000 });
  const update = await inject(harness, {
    method: 'PUT',
    url: `/api/v1/projects/${project.id}/animation-clips/${clip.id}`,
    headers: MUTATION_HEADERS,
    payload: { document: changed },
  });
  assert.equal(update.statusCode, 409, update.body);
  assert.equal(parseError(update).code, 'ANIMATION_CLIP_IMMUTABLE');

  // Утверждение клипа, который уже утверждён, невозможно.
  const repeated = await approveClip(harness, project.id, clip.id);
  assert.equal(repeated.statusCode, 409);
  assert.equal(parseError(repeated).code, 'ANIMATION_CLIP_NOT_APPROVABLE');

  // Архивный клип читается и остаётся в библиотеке.
  const archived = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${project.id}/animation-clips/${clip.id}/archive`,
    headers: MUTATION_HEADERS,
  });
  assert.equal(archived.statusCode, 200, archived.body);

  const read = await inject(harness, {
    method: 'GET',
    url: `/api/v1/projects/${project.id}/animation-clips/${clip.id}`,
  });
  assert.equal(read.statusCode, 200);
  assert.equal(read.json().status, 'archived');
});

test('TC-24-09: утверждение нового клипа архивирует прежний с тем же именем', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  const first = await createClip(harness, project.id, 'машет рукой');
  await submitClip(harness, project.id, first.id);
  await approveClip(harness, project.id, first.id);

  const second = await createClip(harness, project.id, 'машет рукой');
  assert.equal(second.status, 'draft', 'черновик с именем утверждённого клипа допустим');

  await submitClip(harness, project.id, second.id);
  const approved = await approveClip(harness, project.id, second.id);
  assert.equal(approved.statusCode, 200, approved.body);
  assert.equal(approved.json().archivedClipId, first.id);

  const rows = selectRow(
    harness,
    "SELECT status FROM animation_clips WHERE id = ?",
    first.id,
  );
  assert.equal(rows.status, 'archived');
});

test('TC-24-10: неутверждённый клип нельзя назначить слою сцены', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const character = await createCharacter(harness, project.id);
  const scene = await createEpisodeAndScene(harness, project.id);
  await linkCharacter(harness, scene.id, character.id);

  const clip = await createClip(harness, project.id, 'машет рукой');

  const response = await inject(harness, {
    method: 'PUT',
    url: `/api/v1/scenes/${scene.id}/composition`,
    headers: MUTATION_HEADERS,
    payload: {
      layers: [
        {
          id: '55555555-5555-4555-8555-555555555555',
          kind: 'character',
          name: 'Мирон',
          assetId: null,
          canonicalVersionId: null,
          characterId: character.id,
          positionX: 0.5,
          positionY: 0.7,
          scale: 0.6,
          zIndex: 1,
          animation: 'idle',
          startMs: 0,
          endMs: null,
          clips: [
            {
              id: '66666666-6666-4666-8666-666666666666',
              clipId: clip.id,
              startMs: 0,
              endMs: 2000,
              speed: 1,
              transitionMs: 0,
            },
          ],
        },
      ],
      dialogue: [],
    },
  });

  assert.equal(response.statusCode, 422, response.body);
  assert.equal(parseError(response).code, 'SCENE_COMPOSITION_INVALID');
});

test('TC-24-11: клип с неизвестной ролью несовместим с профилем персонажа', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const character = await createCharacter(harness, project.id);
  const scene = await createEpisodeAndScene(harness, project.id);
  await linkCharacter(harness, scene.id, character.id);
  await approveProfileForScene(harness, project.id, character.id, scene.id, {
    body: 'root',
    arm_r: 'arm',
  });

  const clip = await createClip(
    harness,
    project.id,
    'поворот головы',
    'gesture',
    clipDocument({
      tracks: [
        {
          target: 'bone',
          role: 'head',
          keyframes: [
            {
              timeMs: 0,
              rotation: 0,
              offsetX: 0,
              offsetY: 0,
              scale: 1,
              interpolation: 'linear',
            },
          ],
        },
      ],
    }),
  );
  await submitClip(harness, project.id, clip.id);
  await approveClip(harness, project.id, clip.id);

  const response = await inject(harness, {
    method: 'PUT',
    url: `/api/v1/scenes/${scene.id}/composition`,
    headers: MUTATION_HEADERS,
    payload: {
      layers: [
        {
          id: '55555555-5555-4555-8555-555555555555',
          kind: 'character',
          name: 'Мирон',
          assetId: null,
          canonicalVersionId: null,
          characterId: character.id,
          positionX: 0.5,
          positionY: 0.7,
          scale: 0.6,
          zIndex: 1,
          animation: 'idle',
          startMs: 0,
          endMs: null,
          clips: [
            {
              id: '66666666-6666-4666-8666-666666666666',
              clipId: clip.id,
              startMs: 0,
              endMs: 2000,
              speed: 1,
              transitionMs: 0,
            },
          ],
        },
      ],
      dialogue: [],
    },
  });

  assert.equal(response.statusCode, 422, response.body);
  assert.equal(parseError(response).code, 'SCENE_COMPOSITION_INVALID');
});

test('TC-24-11: клипы по умолчанию подставляются по репликам персонажа', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const character = await createCharacter(harness, project.id);
  const scene = await createEpisodeAndScene(harness, project.id);
  await linkCharacter(harness, scene.id, character.id);
  await approveProfileForScene(harness, project.id, character.id, scene.id, {
    body: 'root',
    arm_r: 'arm',
  });

  const idle = await createClip(harness, project.id, 'дыхание', 'idle');
  await submitClip(harness, project.id, idle.id);
  await approveClip(harness, project.id, idle.id);

  const talk = await createClip(harness, project.id, 'речь', 'talk');
  await submitClip(harness, project.id, talk.id);
  await approveClip(harness, project.id, talk.id);

  const composition = await inject(harness, {
    method: 'PUT',
    url: `/api/v1/scenes/${scene.id}/composition`,
    headers: MUTATION_HEADERS,
    payload: {
      layers: [
        {
          id: '55555555-5555-4555-8555-555555555555',
          kind: 'character',
          name: 'Мирон',
          assetId: null,
          canonicalVersionId: null,
          characterId: character.id,
          positionX: 0.5,
          positionY: 0.7,
          scale: 0.6,
          zIndex: 1,
          animation: 'idle',
          startMs: 0,
          endMs: null,
        },
      ],
      dialogue: [],
    },
  });
  assert.equal(composition.statusCode, 200, composition.body);

  const render = await inject(harness, {
    method: 'POST',
    url: `/api/v1/scenes/${scene.id}/render`,
    headers: MUTATION_HEADERS,
    payload: { durationSeconds: 3 },
  });
  assert.equal(render.statusCode, 202, render.body);

  const job = selectRow(harness, 'SELECT input_json FROM jobs WHERE id = ?', render.json().jobId);
  const snapshot = JSON.parse(job.input_json);
  const layer = snapshot.layers.find((item) => item.id === '55555555-5555-4555-8555-555555555555');

  assert.ok(layer !== undefined, 'слой персонажа попал в снимок');
  assert.equal(layer.sourcePath, null, 'персонаж собирается из частей, а не из плоской картинки');
  assert.ok(layer.character !== null, 'снимок несёт производственный профиль персонажа');
  assert.equal(layer.character.segments.length, 1, 'подставлен только фоновой клип');
  assert.equal(layer.character.segments[0].clipId, idle.id);
  assert.equal(layer.character.segments[0].startMs, 0);
  // Окно анимации — свойство сцены, а не параметр выдачи: укороченный рендер
  // показывает начало сцены, поэтому сегмент идёт по плановой длительности
  // сцены (ADR-064).
  assert.equal(layer.character.segments[0].endMs, 30_000);
  assert.equal(layer.character.partPaths.length, 2, 'части персонажа указаны с путями к материалам');
});

test('дорожка части без идентификатора части отклоняется', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  const invalid = clipDocument({
    tracks: [
      {
        target: 'part',
        keyframes: [
          {
            timeMs: 0,
            rotation: 0,
            offsetX: 0,
            offsetY: 0,
            scale: 1,
            opacity: 1,
            interpolation: 'linear',
          },
        ],
      },
    ],
  });

  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${project.id}/animation-clips`,
    headers: MUTATION_HEADERS,
    payload: { name: 'без части', category: 'gesture', document: invalid },
  });

  assert.equal(response.statusCode, 422, response.body);
  assert.equal(parseError(response).code, 'DOMAIN_VALIDATION_FAILED');
});

test('повторяющийся идентификатор части в клипе отклоняется', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  const duplicate = clipDocument({
    tracks: [
      {
        target: 'part',
        partId: 'hand',
        keyframes: [
          {
            timeMs: 0,
            rotation: 0,
            offsetX: 0,
            offsetY: 0,
            scale: 1,
            opacity: 1,
            interpolation: 'linear',
          },
        ],
      },
      {
        target: 'part',
        partId: 'hand',
        keyframes: [
          {
            timeMs: 0,
            rotation: 0,
            offsetX: 0,
            offsetY: 0,
            scale: 1,
            opacity: 0,
            interpolation: 'linear',
          },
        ],
      },
    ],
  });

  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${project.id}/animation-clips`,
    headers: MUTATION_HEADERS,
    payload: { name: 'дубль части', category: 'gesture', document: duplicate },
  });

  assert.equal(response.statusCode, 422, response.body);
  assert.equal(parseError(response).code, 'DOMAIN_VALIDATION_FAILED');
});

test('прозрачность ключевого кадра вне диапазона отклоняется', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  const beyond = clipDocument({
    tracks: [
      {
        target: 'part',
        partId: 'hand',
        keyframes: [
          {
            timeMs: 0,
            rotation: 0,
            offsetX: 0,
            offsetY: 0,
            scale: 1,
            opacity: 1.5,
            interpolation: 'linear',
          },
        ],
      },
    ],
  });

  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${project.id}/animation-clips`,
    headers: MUTATION_HEADERS,
    payload: { name: 'прозрачность вне диапазона', category: 'gesture', document: beyond },
  });

  assert.equal(response.statusCode, 422, response.body);
  assert.equal(parseError(response).code, 'DOMAIN_VALIDATION_FAILED');
});

test('клип с неизвестной частью несовместим с профилем персонажа', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const character = await createCharacter(harness, project.id);
  const scene = await createEpisodeAndScene(harness, project.id);
  await linkCharacter(harness, scene.id, character.id);
  await approveProfileForScene(harness, project.id, character.id, scene.id, {
    body: 'root',
    arm_r: 'arm',
  });

  const clip = await createClip(
    harness,
    project.id,
    'затенение кисти',
    'gesture',
    clipDocument({
      tracks: [
        {
          target: 'part',
          partId: 'missing',
          keyframes: [
            {
              timeMs: 0,
              rotation: 0,
              offsetX: 0,
              offsetY: 0,
              scale: 1,
              opacity: 0,
              interpolation: 'linear',
            },
          ],
        },
      ],
    }),
  );
  await submitClip(harness, project.id, clip.id);
  await approveClip(harness, project.id, clip.id);

  const response = await inject(harness, {
    method: 'PUT',
    url: `/api/v1/scenes/${scene.id}/composition`,
    headers: MUTATION_HEADERS,
    payload: {
      layers: [
        {
          id: '55555555-5555-4555-8555-555555555555',
          kind: 'character',
          name: 'Мирон',
          assetId: null,
          canonicalVersionId: null,
          characterId: character.id,
          positionX: 0.5,
          positionY: 0.7,
          scale: 0.6,
          zIndex: 1,
          animation: 'idle',
          startMs: 0,
          endMs: null,
          clips: [
            {
              id: '66666666-6666-4666-8666-666666666666',
              clipId: clip.id,
              startMs: 0,
              endMs: 2000,
              speed: 1,
              transitionMs: 0,
            },
          ],
        },
      ],
      dialogue: [],
    },
  });

  assert.equal(response.statusCode, 422, response.body);
  assert.equal(parseError(response).code, 'SCENE_COMPOSITION_INVALID');
});
