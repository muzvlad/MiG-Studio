/**
 * Stage 17: API монтажа и сборки эпизода.
 *
 * Тест проверяет доменное поведение API без тяжёлого рендера:
 *
 * 1. таймлайн — производная модель: кадры, хронометраж, переходы и дорожки
 *    собираются сервером из сцен, переходов и аудиодорожек;
 * 2. переход ставятся и убираются; после последнего кадра переход запрещён;
 * 3. аудиодорожки создаются, меняются и удаляются; материал обязан быть
 *    аудиофайлом проекта;
 * 4. пакетный рендер ставит задачи по всем сценам и не срывается на плохой
 *    сцене;
 * 5. сборка без готовых кадров отклоняется;
 * 6. клиент не может поставить сборку эпизода напрямую (TC-26-08…TC-26-13,
 *    `docs/TEST_SPECIFICATION.md`, ISSUE-26).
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
import { createWav, loadMediaTools, multipartBody } from './lib/production-harness.mjs';

/** Создаёт harness и гарантирует очистку после теста. */
async function harnessFor(t) {
  const harness = await createHarness();
  t.after(async () => {
    await harness.cleanup();
  });
  return harness;
}

/** Создаёт эпизод и указанное число сцен. */
async function createEpisodeWithScenes(harness, projectId, count) {
  const episodeResponse = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${projectId}/episodes`,
    headers: MUTATION_HEADERS,
    payload: { episodeNumber: 1, title: 'Первый эпизод' },
  });
  assert.equal(episodeResponse.statusCode, 201, episodeResponse.body);
  const episode = episodeResponse.json();

  const scenes = [];
  for (let index = 0; index < count; index += 1) {
    const sceneResponse = await inject(harness, {
      method: 'POST',
      url: `/api/v1/episodes/${episode.id}/scenes`,
      headers: MUTATION_HEADERS,
      payload: { title: `Сцена ${index + 1}` },
    });
    assert.equal(sceneResponse.statusCode, 201, sceneResponse.body);
    scenes.push(sceneResponse.json());
  }

  return { episode, scenes };
}

/** Импортирует файл в проект через Asset Manager. */
async function importAsset(harness, projectId, name, content, category) {
  const { body, boundary } = multipartBody([
    {
      name,
      content,
      contentType: name.endsWith('.png') ? 'image/png' : 'audio/wav',
    },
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

test('Stage 17: таймлайн эпизода — производная модель из сцен', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const { episode, scenes } = await createEpisodeWithScenes(harness, project.id, 2);

  const response = await inject(harness, {
    method: 'GET',
    url: `/api/v1/episodes/${episode.id}/timeline`,
  });
  assert.equal(response.statusCode, 200, response.body);

  const timeline = response.json();
  assert.equal(timeline.episodeId, episode.id);
  assert.equal(timeline.projectId, project.id);
  assert.equal(timeline.shots.length, 2);
  assert.equal(timeline.shots[0].sceneId, scenes[0].id);
  assert.equal(timeline.shots[0].number, 1);
  assert.equal(timeline.shots[1].number, 2);
  assert.equal(timeline.shots[0].startMs, 0);
  assert.equal(timeline.shots[0].transition, null, 'без строки перехода склейка жёсткая');
  assert.equal(timeline.rendersReady, false, 'кадры ещё не отрендерены');
  assert.equal(timeline.audioTracks.length, 0);
  assert.ok(timeline.totalDurationMs > 0, 'длительность эпизода вычислена');
  assert.ok(timeline.targetDurationMs > 0, 'целевая длительность взята из эпизода');
  assert.equal(timeline.masterProfile.width, 1920);
  assert.equal(timeline.masterProfile.height, 1080);
  assert.equal(timeline.adaptedProfile.width, 1080);
  assert.equal(timeline.adaptedProfile.height, 1920);
});

test('Stage 17: переход между кадрами ставится и убирается', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const { episode, scenes } = await createEpisodeWithScenes(harness, project.id, 3);

  const saved = await inject(harness, {
    method: 'PUT',
    url: `/api/v1/episodes/${episode.id}/timeline/transitions/${scenes[0].id}`,
    headers: MUTATION_HEADERS,
    payload: { type: 'dissolve', durationMs: 500 },
  });
  assert.equal(saved.statusCode, 200, saved.body);

  const timeline = saved.json();
  assert.equal(timeline.shots[0].transition.type, 'dissolve');
  assert.equal(timeline.shots[0].transition.durationMs, 500);
  assert.equal(timeline.shots[1].transition, null, 'переход принадлежит кадру, после которого идёт');

  // Переход накладывает кадры: суммарная длительность уменьшается.
  const sumBefore = timeline.shots.reduce(
    (total, shot) => total + shot.durationMs,
    0,
  );
  assert.equal(timeline.totalDurationMs, sumBefore - 500);

  // Повторная правка заменяет переход, а не создаёт второй.
  const replaced = await inject(harness, {
    method: 'PUT',
    url: `/api/v1/episodes/${episode.id}/timeline/transitions/${scenes[0].id}`,
    headers: MUTATION_HEADERS,
    payload: { type: 'wipe_left', durationMs: 700 },
  });
  assert.equal(replaced.statusCode, 200, replaced.body);
  assert.equal(replaced.json().shots[0].transition.type, 'wipe_left');
  assert.equal(replaced.json().shots[0].transition.durationMs, 700);

  const removed = await inject(harness, {
    method: 'DELETE',
    url: `/api/v1/episodes/${episode.id}/timeline/transitions/${scenes[0].id}`,
    headers: MUTATION_HEADERS,
  });
  assert.equal(removed.statusCode, 200, removed.body);
  assert.equal(removed.json().shots[0].transition, null, 'после удаления снова жёсткая склейка');
});

test('Stage 17: переход после последнего кадра запрещён', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const { episode, scenes } = await createEpisodeWithScenes(harness, project.id, 2);

  const response = await inject(harness, {
    method: 'PUT',
    url: `/api/v1/episodes/${episode.id}/timeline/transitions/${scenes[1].id}`,
    headers: MUTATION_HEADERS,
    payload: { type: 'dissolve', durationMs: 500 },
  });
  assert.equal(response.statusCode, 422, response.body);
  assert.equal(parseError(response).code, 'TIMELINE_TRANSITION_INVALID');
});

test('Stage 17: слишком длинный переход отклоняется', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const { episode, scenes } = await createEpisodeWithScenes(harness, project.id, 2);

  const response = await inject(harness, {
    method: 'PUT',
    url: `/api/v1/episodes/${episode.id}/timeline/transitions/${scenes[0].id}`,
    headers: MUTATION_HEADERS,
    payload: { type: 'dissolve', durationMs: 5_000 },
  });
  assert.equal(response.statusCode, 422, response.body);
  assert.equal(parseError(response).code, 'TIMELINE_TRANSITION_INVALID');
});

test('Stage 17: аудиодорожки создаются, меняются и удаляются', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const { episode } = await createEpisodeWithScenes(harness, project.id, 1);
  const music = await importAsset(
    harness,
    project.id,
    'Музыка.wav',
    createWav({ seconds: 2 }),
    'music',
  );

  const created = await inject(harness, {
    method: 'POST',
    url: `/api/v1/episodes/${episode.id}/audio-tracks`,
    headers: MUTATION_HEADERS,
    payload: {
      name: 'Музыка — вступление',
      kind: 'music',
      assetId: music.id,
      startMs: 500,
      volume: 0.3,
    },
  });
  assert.equal(created.statusCode, 201, created.body);
  const track = created.json();
  assert.equal(track.name, 'Музыка — вступление');
  assert.equal(track.kind, 'music');
  assert.equal(track.assetId, music.id);
  assert.equal(track.startMs, 500);
  assert.equal(track.volume, 0.3);
  assert.equal(track.muted, false);

  const listed = await inject(harness, {
    method: 'GET',
    url: `/api/v1/episodes/${episode.id}/audio-tracks`,
  });
  assert.equal(listed.statusCode, 200, listed.body);
  assert.equal(listed.json().length, 1);

  const updated = await inject(harness, {
    method: 'PUT',
    url: `/api/v1/episodes/${episode.id}/audio-tracks/${track.id}`,
    headers: MUTATION_HEADERS,
    payload: { muted: true, volume: 0.1 },
  });
  assert.equal(updated.statusCode, 200, updated.body);
  assert.equal(updated.json().muted, true);
  assert.equal(updated.json().volume, 0.1);

  const removed = await inject(harness, {
    method: 'DELETE',
    url: `/api/v1/episodes/${episode.id}/audio-tracks/${track.id}`,
    headers: MUTATION_HEADERS,
  });
  assert.equal(removed.statusCode, 204, removed.body);

  const empty = await inject(harness, {
    method: 'GET',
    url: `/api/v1/episodes/${episode.id}/audio-tracks`,
  });
  assert.equal(empty.json().length, 0, 'дорожка удалена');
});

test('Stage 17: дорожка не принимает неаудиоматериал', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const { episode } = await createEpisodeWithScenes(harness, project.id, 1);
  const picture = await importAsset(
    harness,
    project.id,
    'Фон.png',
    createPng(32, 18, { r: 10, g: 20, b: 30 }),
    'backgrounds',
  );

  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/episodes/${episode.id}/audio-tracks`,
    headers: MUTATION_HEADERS,
    payload: {
      name: 'Фон',
      kind: 'music',
      assetId: picture.id,
      startMs: 0,
      volume: 0.5,
    },
  });
  assert.equal(response.statusCode, 422, response.body);
  assert.equal(parseError(response).code, 'AUDIO_TRACK_INVALID');
});

test('Stage 17: пакетный рендер ставит задачи по всем сценам', async (t) => {
  const tools = await loadMediaTools();
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const { episode, scenes } = await createEpisodeWithScenes(harness, project.id, 2);

  if (tools.ffmpeg === null) {
    t.skip('FFmpeg не установлен: проверка рендера неприменима');
    return;
  }

  await inject(harness, {
    method: 'POST',
    url: '/api/v1/production/engines/refresh',
    headers: MUTATION_HEADERS,
  });

  // Сцена без слоёв не может быть отрендерена: пакетный рендер не должен
  // из-за неё срывать рендер остальных кадров.
  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/episodes/${episode.id}/render`,
    headers: MUTATION_HEADERS,
    payload: {},
  });
  assert.equal(response.statusCode, 200, response.body);

  const batch = response.json();
  assert.equal(batch.episodeId, episode.id);
  assert.equal(batch.enqueued.length, 0, 'ни одна сцена без композиции не ставится');
  assert.equal(batch.skipped.length, 2, 'каждая сцена без композиции попала в пропущенные');
  assert.equal(batch.skipped[0].code, 'RENDER_SCENE_EMPTY');
  assert.equal(batch.skipped[0].sceneId, scenes[0].id);
});

/**
 * Ставит композицию сцены: фон и одна реплика со звуком.
 *
 * Сцена должна быть готова к рендеру: иначе сборка остановится на контроле
 * качества (Stage 18), а не на отсутствии готовых кадров.
 */
async function composeScene(harness, scene, background, audio) {
  const response = await inject(harness, {
    method: 'PUT',
    url: `/api/v1/scenes/${scene.id}/composition`,
    headers: MUTATION_HEADERS,
    payload: {
      layers: [
        {
          id: '77777777-7777-4777-8777-777777777777',
          kind: 'background',
          name: 'Фон',
          assetId: background.id,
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
          id: '99999999-9999-4999-8999-999999999999',
          characterId: null,
          text: 'Привет!',
          voiceModelId: null,
          audioAssetId: audio.id,
          startMs: 0,
          durationMs: 1000,
        },
      ],
    },
  });
  assert.equal(response.statusCode, 200, response.body);
}

test('Stage 17: сборка без готовых кадров отклоняется', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const { episode, scenes } = await createEpisodeWithScenes(harness, project.id, 2);

  const background = await importAsset(
    harness,
    project.id,
    'Фон.png',
    createPng(320, 180, { r: 20, g: 40, b: 90 }),
    'backgrounds',
  );
  const voice = await importAsset(
    harness,
    project.id,
    'Реплика.wav',
    createWav({ seconds: 1.5 }),
    'audio',
  );
  for (const scene of scenes) {
    await composeScene(harness, scene, background, voice);
  }

  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/episodes/${episode.id}/assembly`,
    headers: MUTATION_HEADERS,
    payload: { includeAdapted: true, includePreview: true },
  });
  assert.equal(response.statusCode, 409, response.body);
  const error = parseError(response);
  assert.equal(error.code, 'ASSEMBLY_SCENE_RENDER_MISSING');
  assert.deepEqual(error.details.missingSceneIds, [scenes[0].id, scenes[1].id]);
});

test('Stage 17: сборка эпизода без сцен отклоняется', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const episodeResponse = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${project.id}/episodes`,
    headers: MUTATION_HEADERS,
    payload: { episodeNumber: 1, title: 'Пустой эпизод' },
  });
  assert.equal(episodeResponse.statusCode, 201, episodeResponse.body);

  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/episodes/${episodeResponse.json().id}/assembly`,
    headers: MUTATION_HEADERS,
    payload: {},
  });
  assert.equal(response.statusCode, 409, response.body);
  assert.equal(parseError(response).code, 'ASSEMBLY_EMPTY');
});

test('Stage 17: клиент не может поставить сборку эпизода напрямую', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const { episode } = await createEpisodeWithScenes(harness, project.id, 1);

  const response = await inject(harness, {
    method: 'POST',
    url: '/api/v1/jobs',
    headers: MUTATION_HEADERS,
    payload: {
      type: 'assemble_episode',
      projectId: project.id,
      episodeId: episode.id,
      maxAttempts: 1,
      payload: {},
    },
  });
  assert.equal(response.statusCode, 422, response.body);
  assert.equal(parseError(response).code, 'DOMAIN_VALIDATION_FAILED');
});
