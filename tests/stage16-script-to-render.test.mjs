/**
 * Stage 16: сценарий и раскадровка до настоящего MP4.
 *
 * Сценарий TC-25-16 (`docs/TEST_SPECIFICATION.md`, ISSUE-25) проверяет настоящее
 * производство, а не записи в базе:
 *
 * 1. сценарий эпизода заводится и связывает сцены;
 * 2. строки сценария (действие и реплика) попадают в раскадровку;
 * 3. лист кадров собирает постановку кадра: slug line, тип, движение камеры,
 *    локацию, персонажей, хронометраж и перебор речи;
 * 4. синхронизация переносит реплику сценария в постановку сцены, а id
 *    реплики совпадает с id строки сценария;
 * 5. `ffprobe` подтверждает настоящий MP4: 1920×1080, 24 FPS, H.264, AAC и
 *    длительность сцены.
 */
import assert from 'node:assert/strict';
import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import {
  createHarness,
  createProject,
  inject,
  MUTATION_HEADERS,
  waitForJobStatus,
} from './lib/backend-harness.mjs';
import { createPng } from './lib/png.mjs';
import {
  audioStream,
  createWav,
  loadMediaTools,
  multipartBody,
  probeMedia,
  videoStream,
} from './lib/production-harness.mjs';

/** Таймауты Job Manager: реальный рендер дольше модульных задач. */
const RENDER_JOB_TIMEOUTS = {
  heartbeatIntervalMs: 500,
  workerTimeoutMs: 120_000,
  cancelWindowMs: 5_000,
  schedulerIntervalMs: 100,
};

/** Создаёт harness и гарантирует очистку после теста. */
async function harnessFor(t) {
  const harness = await createHarness({
    jobTimeouts: RENDER_JOB_TIMEOUTS,
    resourceGuard: {
      minimumFreeDiskBytes: 1,
      minimumFreeMemoryBytes: 1,
    },
  });
  t.after(async () => {
    await harness.cleanup();
  });

  await inject(harness, {
    method: 'POST',
    url: '/api/v1/production/engines/refresh',
    headers: MUTATION_HEADERS,
  });

  return harness;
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

/** Создаёт персонажа проекта. */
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

test('Stage 16: сценарий эпизода доходит до настоящего MP4 со звуком', async (t) => {
  const tools = await loadMediaTools();
  const harness = await harnessFor(t);

  if (tools.ffmpeg === null || tools.ffprobe === null) {
    t.skip('FFmpeg не установлен: проверка медиафайла неприменима');
    return;
  }

  const project = await createProject(harness);
  const character = await createCharacter(harness, project.id, 'Гера');

  const background = await importAsset(
    harness,
    project.id,
    'Фон.png',
    createPng(320, 180, { r: 20, g: 40, b: 90 }),
    'backgrounds',
  );
  const audio = await importAsset(
    harness,
    project.id,
    'Реплика.wav',
    createWav({ seconds: 1.5 }),
    'audio',
  );

  // Локация — переиспользуемое место действия проекта.
  const locationResponse = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${project.id}/locations`,
    headers: MUTATION_HEADERS,
    payload: { name: 'Комната Геры', backgroundAssetId: background.id },
  });
  assert.equal(locationResponse.statusCode, 201, locationResponse.body);
  const location = locationResponse.json();

  const episodeResponse = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${project.id}/episodes`,
    headers: MUTATION_HEADERS,
    payload: { episodeNumber: 1, title: 'Первый эпизод' },
  });
  assert.equal(episodeResponse.statusCode, 201, episodeResponse.body);
  const episode = episodeResponse.json();

  const sceneResponse = await inject(harness, {
    method: 'POST',
    url: `/api/v1/episodes/${episode.id}/scenes`,
    headers: MUTATION_HEADERS,
    payload: {
      title: 'Созвездие',
      durationSeconds: 2,
      heading: 'ИНТ. КОМНАТА ГЕРА — НОЧЬ',
      locationId: location.id,
      shotType: 'medium',
      cameraMovement: 'static',
    },
  });
  assert.equal(sceneResponse.statusCode, 201, sceneResponse.body);
  const scene = sceneResponse.json();

  // Сценарий покрывает эпизод: сцена уходит в ревизию вместе с ним.
  const scriptResponse = await inject(harness, {
    method: 'POST',
    url: `/api/v1/episodes/${episode.id}/script`,
    headers: MUTATION_HEADERS,
    payload: {
      title: 'Сценарий первого эпизода',
      logline: 'Мирон и Гера считают звёзды.',
      synopsis: 'Ночная сцена в комнате Геры.',
    },
  });
  assert.equal(scriptResponse.statusCode, 201, scriptResponse.body);
  const script = scriptResponse.json();
  assert.equal(script.sceneCount, 1, 'сцена привязана к сценарию');

  const actionResponse = await inject(harness, {
    method: 'POST',
    url: `/api/v1/scenes/${scene.id}/script-lines`,
    headers: MUTATION_HEADERS,
    payload: { kind: 'action', text: 'Гера открывает окно.' },
  });
  assert.equal(actionResponse.statusCode, 201, actionResponse.body);

  const lineResponse = await inject(harness, {
    method: 'POST',
    url: `/api/v1/scenes/${scene.id}/script-lines`,
    headers: MUTATION_HEADERS,
    payload: { kind: 'dialogue', characterId: character.id, text: 'Смотри, Мирон!' },
  });
  assert.equal(lineResponse.statusCode, 201, lineResponse.body);
  const line = lineResponse.json();

  // Раскадровка — производная модель: сервер собирает её из сцены.
  const boardResponse = await inject(harness, {
    method: 'GET',
    url: `/api/v1/episodes/${episode.id}/storyboard`,
  });
  assert.equal(boardResponse.statusCode, 200, boardResponse.body);
  const board = boardResponse.json();
  assert.equal(board.shots.length, 1);
  const shot = board.shots[0];
  assert.equal(shot.heading, 'ИНТ. КОМНАТА ГЕРА — НОЧЬ');
  assert.equal(shot.shotType, 'medium');
  assert.equal(shot.cameraMovement, 'static');
  assert.equal(shot.locationName, 'Комната Геры');
  assert.equal(shot.durationMs, 2000);
  assert.equal(shot.startMs, 0);
  assert.equal(shot.lines.length, 2, 'действие и реплика попали в кадр');
  assert.ok(shot.estimatedDialogueMs > 0, 'оценка речи рассчитана');
  assert.equal(shot.overflowMs, Math.max(0, shot.estimatedDialogueMs - 2000));
  assert.equal(board.totalDurationMs, 2000);

  // Постановка: фоновый слой кадра.
  const compositionResponse = await inject(harness, {
    method: 'PUT',
    url: `/api/v1/scenes/${scene.id}/composition`,
    headers: MUTATION_HEADERS,
    payload: {
      layers: [
        {
          id: '77777777-7777-4777-8777-777777777777',
          kind: 'background',
          name: 'Комната',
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
      dialogue: [],
    },
  });
  assert.equal(compositionResponse.statusCode, 200, compositionResponse.body);

  // Синхронизация: реплика сценария переносится в постановку.
  const syncResponse = await inject(harness, {
    method: 'POST',
    url: `/api/v1/scenes/${scene.id}/script/sync`,
    headers: MUTATION_HEADERS,
  });
  assert.equal(syncResponse.statusCode, 200, syncResponse.body);
  const synced = syncResponse.json();
  assert.equal(synced.syncedLineCount, 1, 'описание действия в постановку не попало');
  assert.equal(synced.linkedCharacterCount, 1, 'говорящий персонаж привязан к сцене');
  assert.equal(synced.composition.dialogue.length, 1);
  assert.equal(synced.composition.dialogue[0].id, line.id, 'id реплики совпадает со строкой');
  assert.equal(synced.composition.dialogue[0].text, 'Смотри, Мирон!');

  // Фон кадра в раскадровке — реальный ассет фонового слоя.
  const boardWithBackground = await inject(harness, {
    method: 'GET',
    url: `/api/v1/episodes/${episode.id}/storyboard`,
  });
  assert.equal(boardWithBackground.json().shots[0].backgroundAssetId, background.id);

  // Голос реплики: измеренный звук подставляется в ту же реплику.
  const withVoice = await inject(harness, {
    method: 'PUT',
    url: `/api/v1/scenes/${scene.id}/composition`,
    headers: MUTATION_HEADERS,
    payload: {
      layers: synced.composition.layers,
      dialogue: [
        {
          ...synced.composition.dialogue[0],
          audioAssetId: audio.id,
          durationMs: 1500,
        },
      ],
    },
  });
  assert.equal(withVoice.statusCode, 200, withVoice.body);

  const render = await inject(harness, {
    method: 'POST',
    url: `/api/v1/scenes/${scene.id}/render`,
    headers: MUTATION_HEADERS,
    payload: { durationSeconds: 2 },
  });
  assert.equal(render.statusCode, 202, render.body);

  await harness.startManager();
  const job = await waitForJobStatus(harness, render.json().jobId, 'completed', 240_000);
  assert.equal(job.errorCode, null);
  assert.ok(job.output !== null, 'задача завершилась без результата');

  const absolutePath = join(harness.temporary.storageRoot, 'renders', job.id, 'scene.mp4');
  assert.equal(existsSync(absolutePath), true, 'файл результата не найден на диске');
  assert.ok(statSync(absolutePath).size > 0, 'файл результата не должен быть пустым');

  const report = probeMedia(tools.ffprobe.path, absolutePath);
  const video = videoStream(report);
  const sound = audioStream(report);
  assert.equal(video.codec_name, 'h264');
  assert.equal(video.width, 1920);
  assert.equal(video.height, 1080);
  assert.equal(video.r_frame_rate, '24/1');
  assert.equal(sound.codec_name, 'aac');
  const duration = Number.parseFloat(report.format.duration);
  assert.ok(duration >= 1.9 && duration <= 2.2, `неожиданная длительность результата: ${duration}`);
});
