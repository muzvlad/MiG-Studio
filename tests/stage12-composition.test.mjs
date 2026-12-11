/**
 * Stage 12: контракт композиции сцены и границы production render.
 *
 * Проверяются доменные инварианты модуля `production`:
 *
 * - композиция хранится в метаданных сцены под зарезервированным ключом;
 * - общий `PATCH /scenes/:id` не может подменить композицию;
 * - слои и реплики проверяются на принадлежность проекту и существование файла;
 * - публичная постановка задачи не принимает снимок production render;
 * - Integration Registry и Production Engines сообщают фактическое состояние
 *   локальных инструментов, а не запись в базе.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  createHarness,
  createProject,
  inject,
  MUTATION_HEADERS,
  parseError,
} from './lib/backend-harness.mjs';
import { createPng } from './lib/png.mjs';
import { multipartBody } from './lib/production-harness.mjs';

/** Создаёт harness и гарантирует очистку после теста. */
async function harnessFor(t) {
  const harness = await createHarness({
    // Движок считается проверенным: тесты проверяют правила постановки, а не
    // наличие FFmpeg на машине (`docs/specs/archives/026-external-tools-integrations.md`).
    ffmpegAvailability: {
      status: () => ({ available: true, checkedAt: Date.now(), reason: null }),
      refresh: async () => ({ available: true, checkedAt: Date.now(), reason: null }),
    },
  });
  t.after(async () => {
    await harness.cleanup();
  });
  return harness;
}

/** Создаёт эпизод через API. */
async function createEpisode(harness, projectId) {
  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${projectId}/episodes`,
    headers: MUTATION_HEADERS,
    payload: { episodeNumber: 1, title: 'Первый эпизод' },
  });
  assert.equal(response.statusCode, 201, response.body);
  return response.json();
}

/** Создаёт сцену через API. */
async function createScene(harness, episodeId) {
  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/episodes/${episodeId}/scenes`,
    headers: MUTATION_HEADERS,
    payload: { title: 'Первая сцена' },
  });
  assert.equal(response.statusCode, 201, response.body);
  return response.json();
}

/** Импортирует файл в проект через Asset Manager. */
async function importAsset(harness, projectId, name, content, category = 'backgrounds') {
  const { body, boundary } = multipartBody([
    { name, content, contentType: contentTypeFor(name) },
  ]);
  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${projectId}/assets/import?category=${category}`,
    headers: {
      ...MUTATION_HEADERS,
      'content-type': `multipart/form-data; boundary=${boundary}`,
    },
    payload: body,
  });
  assert.equal(response.statusCode, 201, response.body);
  return response.json().items[0].asset;
}

/** MIME-тип файла по расширению. */
function contentTypeFor(name) {
  return name.endsWith('.png') ? 'image/png' : 'application/octet-stream';
}

/** Готовит проект, эпизод и сцену. */
async function prepareScene(harness) {
  const project = await createProject(harness);
  const episode = await createEpisode(harness, project.id);
  const scene = await createScene(harness, episode.id);
  return { project, episode, scene };
}

test('композиция новой сцены пуста и принадлежит сцене', async (t) => {
  const harness = await harnessFor(t);
  const { project, episode, scene } = await prepareScene(harness);

  const response = await inject(harness, {
    method: 'GET',
    url: `/api/v1/scenes/${scene.id}/composition`,
  });

  assert.equal(response.statusCode, 200, response.body);
  const composition = response.json();
  assert.equal(composition.sceneId, scene.id);
  assert.equal(composition.projectId, project.id);
  assert.equal(composition.episodeId, episode.id);
  assert.equal(composition.version, 1);
  assert.deepEqual(composition.layers, []);
  assert.deepEqual(composition.dialogue, []);
});

test('сохранение композиции принимает слои и реплики', async (t) => {
  const harness = await harnessFor(t);
  const { scene } = await prepareScene(harness);
  const asset = await importAsset(harness, scene.projectId, 'Фон.png', createPng(64, 36));

  const response = await inject(harness, {
    method: 'PUT',
    url: `/api/v1/scenes/${scene.id}/composition`,
    headers: MUTATION_HEADERS,
    payload: {
      layers: [
        {
          id: '4f0e4a1e-6f1a-4a0e-9a5f-7c2e1b8d4a10',
          kind: 'background',
          name: 'Фон',
          assetId: asset.id,
          canonicalVersionId: null,
          characterId: null,
          positionX: 0.5,
          positionY: 0.5,
          scale: 1,
          zIndex: 0,
          animation: 'static',
          startMs: 0,
          endMs: null,
        },
      ],
      dialogue: [
        {
          id: '9c1d2e3f-4a5b-4c6d-8e7f-0a1b2c3d4e5f',
          characterId: null,
          text: 'Привет, Мирон!',
          voiceModelId: null,
          audioAssetId: null,
          startMs: 0,
          durationMs: null,
        },
      ],
    },
  });

  assert.equal(response.statusCode, 200, response.body);
  const composition = response.json();
  assert.equal(composition.layers.length, 1);
  assert.equal(composition.layers[0].kind, 'background');
  assert.equal(composition.layers[0].animation, 'static');
  assert.equal(composition.dialogue.length, 1);
  assert.equal(composition.dialogue[0].text, 'Привет, Мирон!');

  const reread = await inject(harness, {
    method: 'GET',
    url: `/api/v1/scenes/${scene.id}/composition`,
  });
  assert.equal(reread.statusCode, 200);
  assert.equal(reread.json().layers.length, 1);
});

test('общий PATCH сцены не может переписать композицию', async (t) => {
  const harness = await harnessFor(t);
  const { scene } = await prepareScene(harness);
  const asset = await importAsset(harness, scene.projectId, 'Фон.png', createPng(64, 36));

  await inject(harness, {
    method: 'PUT',
    url: `/api/v1/scenes/${scene.id}/composition`,
    headers: MUTATION_HEADERS,
    payload: {
      layers: [
        {
          id: '4f0e4a1e-6f1a-4a0e-9a5f-7c2e1b8d4a10',
          kind: 'background',
          name: 'Фон',
          assetId: asset.id,
          canonicalVersionId: null,
          characterId: null,
          positionX: 0.5,
          positionY: 0.5,
          scale: 1,
          zIndex: 0,
          animation: 'static',
          startMs: 0,
          endMs: null,
        },
      ],
      dialogue: [],
    },
  });

  const response = await inject(harness, {
    method: 'PATCH',
    url: `/api/v1/scenes/${scene.id}`,
    headers: MUTATION_HEADERS,
    payload: {
      metadata: {
        composition: { version: 1, layers: [], dialogue: [] },
      },
    },
  });

  assert.equal(response.statusCode, 422, response.body);
  assert.equal(parseError(response).code, 'DOMAIN_VALIDATION_FAILED');

  const reread = await inject(harness, {
    method: 'GET',
    url: `/api/v1/scenes/${scene.id}/composition`,
  });
  assert.equal(reread.json().layers.length, 1, 'композиция должна сохраниться');
});

test('обычные метаданные сцены не стирают композицию', async (t) => {
  const harness = await harnessFor(t);
  const { scene } = await prepareScene(harness);
  const asset = await importAsset(harness, scene.projectId, 'Фон.png', createPng(64, 36));

  await inject(harness, {
    method: 'PUT',
    url: `/api/v1/scenes/${scene.id}/composition`,
    headers: MUTATION_HEADERS,
    payload: {
      layers: [
        {
          id: '4f0e4a1e-6f1a-4a0e-9a5f-7c2e1b8d4a10',
          kind: 'background',
          name: 'Фон',
          assetId: asset.id,
          canonicalVersionId: null,
          characterId: null,
          positionX: 0.5,
          positionY: 0.5,
          scale: 1,
          zIndex: 0,
          animation: 'static',
          startMs: 0,
          endMs: null,
        },
      ],
      dialogue: [],
    },
  });

  const response = await inject(harness, {
    method: 'PATCH',
    url: `/api/v1/scenes/${scene.id}`,
    headers: MUTATION_HEADERS,
    payload: { metadata: { note: 'Подсказка режиссёру' } },
  });

  assert.equal(response.statusCode, 200, response.body);

  const reread = await inject(harness, {
    method: 'GET',
    url: `/api/v1/scenes/${scene.id}/composition`,
  });
  assert.equal(reread.json().layers.length, 1, 'композиция должна пережить правку заметок');
});

test('слой не может ссылаться на материал чужого проекта', async (t) => {
  const harness = await harnessFor(t);
  const { project, scene } = await prepareScene(harness);
  const other = await createProject(harness, { name: 'Другой проект' });
  const foreignAsset = await importAsset(harness, other.id, 'Чужой.png', createPng(32, 18));

  const response = await inject(harness, {
    method: 'PUT',
    url: `/api/v1/scenes/${scene.id}/composition`,
    headers: MUTATION_HEADERS,
    payload: {
      layers: [
        {
          id: '4f0e4a1e-6f1a-4a0e-9a5f-7c2e1b8d4a10',
          kind: 'background',
          name: 'Фон',
          assetId: foreignAsset.id,
          canonicalVersionId: null,
          characterId: null,
          positionX: 0.5,
          positionY: 0.5,
          scale: 1,
          zIndex: 0,
          animation: 'static',
          startMs: 0,
          endMs: null,
        },
      ],
      dialogue: [],
    },
  });

  assert.equal(response.statusCode, 409, response.body);
  assert.equal(parseError(response).code, 'CROSS_PROJECT_REFERENCE');
  assert.ok(project.id !== other.id);
});

test('пустая сцена не ставится в рендер', async (t) => {
  const harness = await harnessFor(t);
  const { scene } = await prepareScene(harness);

  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/scenes/${scene.id}/render`,
    headers: MUTATION_HEADERS,
    payload: {},
  });

  assert.equal(response.statusCode, 422, response.body);
  assert.equal(parseError(response).code, 'RENDER_SCENE_EMPTY');
});

test('публичная постановка задачи не принимает снимок production render', async (t) => {
  const harness = await harnessFor(t);
  const { project, episode, scene } = await prepareScene(harness);

  const response = await inject(harness, {
    method: 'POST',
    url: '/api/v1/jobs',
    headers: MUTATION_HEADERS,
    payload: {
      type: 'render_scene',
      projectId: project.id,
      episodeId: episode.id,
      sceneId: scene.id,
      payload: {
        sceneId: scene.id,
        width: 1920,
        height: 1080,
        fps: 24,
        durationMs: 2000,
        backgroundColor: '#101828',
        layers: [],
        dialogue: [],
      },
    },
  });

  assert.equal(response.statusCode, 422, response.body);
  const error = parseError(response);
  assert.equal(error.code, 'DOMAIN_VALIDATION_FAILED');
  assert.match(JSON.stringify(error.details), /payload\.layers/);
});

test('состояние движков производства отражает фактическую доступность', async (t) => {
  const harness = await harnessFor(t);

  const response = await inject(harness, {
    method: 'GET',
    url: '/api/v1/production/engines',
  });

  assert.equal(response.statusCode, 200, response.body);
  const engines = response.json();
  assert.ok(Array.isArray(engines.tts));
  assert.ok(engines.tts.length > 0, 'список локальных движков речи не должен быть пустым');
  for (const engine of engines.tts) {
    assert.equal(typeof engine.provider, 'string');
    assert.equal(typeof engine.available, 'boolean');
    if (!engine.available) {
      assert.equal(typeof engine.reason, 'string');
      assert.ok(engine.reason.length > 0, 'недоступный движок должен объяснять причину');
    }
  }
  assert.equal(typeof engines.ffmpeg.available, 'boolean');
});
