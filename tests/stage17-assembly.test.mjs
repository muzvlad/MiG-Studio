/**
 * Stage 17: настоящая сборка эпизода в MP4.
 *
 * Тест проверяет производственный результат, а не записи в базе:
 *
 * 1. две сцены эпизода состоят из фона и реплики, каждая отрендерена в
 *    master-профиль — это готовая картинка 1920×1080;
 * 2. между кадрами стоит переход, поверх сцен звучит музыкальная дорожка;
 * 3. сборка эпизода соединяет кадры в master-файл, делает вертикальный
 *    выход и превью;
 * 4. `ffprobe` подтверждает разрешение, FPS, звук и длительность каждого
 *    результата, а длительность учитывает наложение перехода
 *    (TC-26-14…TC-26-16, `docs/TEST_SPECIFICATION.md`, ISSUE-26).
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
  workerTimeoutMs: 180_000,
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

/** Создаёт эпизод и две сцены. */
async function createEpisodeWithScenes(harness, projectId) {
  const episodeResponse = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${projectId}/episodes`,
    headers: MUTATION_HEADERS,
    payload: { episodeNumber: 1, title: 'Первый эпизод' },
  });
  assert.equal(episodeResponse.statusCode, 201, episodeResponse.body);
  const episode = episodeResponse.json();

  const scenes = [];
  for (const title of ['Первая сцена', 'Вторая сцена']) {
    const sceneResponse = await inject(harness, {
      method: 'POST',
      url: `/api/v1/episodes/${episode.id}/scenes`,
      headers: MUTATION_HEADERS,
      payload: { title },
    });
    assert.equal(sceneResponse.statusCode, 201, sceneResponse.body);
    scenes.push(sceneResponse.json());
  }

  return { episode, scenes };
}

/**
 * Ставит композицию сцены: фон и одна реплика со звуком.
 *
 * Слои и реплика собираются из настоящих материалов проекта: иначе кадр
 * получится пустым и монтажу нечего будет соединять.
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

/** Рендерит сцену и ждёт готового файла. */
async function renderScene(harness, scene, durationSeconds) {
  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/scenes/${scene.id}/render`,
    headers: MUTATION_HEADERS,
    payload: { durationSeconds },
  });
  assert.equal(response.statusCode, 202, response.body);
  return response.json().jobId;
}

test('Stage 17: эпизод собирается из отрендеренных сцен в три файла', async (t) => {
  const tools = await loadMediaTools();
  const harness = await harnessFor(t);

  if (tools.ffmpeg === null || tools.ffprobe === null) {
    const engines = await inject(harness, {
      method: 'GET',
      url: '/api/v1/production/engines',
    });
    assert.equal(engines.statusCode, 200, engines.body);
    t.skip('FFmpeg не установлен: проверка медиафайла неприменима');
    return;
  }

  const project = await createProject(harness);
  const { episode, scenes } = await createEpisodeWithScenes(harness, project.id);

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
  const music = await importAsset(
    harness,
    project.id,
    'Музыка.wav',
    createWav({ seconds: 4, frequency: 220 }),
    'music',
  );

  for (const scene of scenes) {
    await composeScene(harness, scene, background, voice);
  }

  await harness.startManager();

  const renderJobs = [];
  for (const scene of scenes) {
    renderJobs.push(await renderScene(harness, scene, 2));
  }
  for (const jobId of renderJobs) {
    const job = await waitForJobStatus(harness, jobId, 'completed', 240_000);
    assert.equal(job.errorCode, null);
  }

  // Переход между кадрами и музыкальная дорожка поверх речи сцен.
  const transition = await inject(harness, {
    method: 'PUT',
    url: `/api/v1/episodes/${episode.id}/timeline/transitions/${scenes[0].id}`,
    headers: MUTATION_HEADERS,
    payload: { type: 'dissolve', durationMs: 500 },
  });
  assert.equal(transition.statusCode, 200, transition.body);

  const track = await inject(harness, {
    method: 'POST',
    url: `/api/v1/episodes/${episode.id}/audio-tracks`,
    headers: MUTATION_HEADERS,
    payload: {
      name: 'Музыка — вступление',
      kind: 'music',
      assetId: music.id,
      startMs: 200,
      volume: 0.2,
    },
  });
  assert.equal(track.statusCode, 201, track.body);

  const assembly = await inject(harness, {
    method: 'POST',
    url: `/api/v1/episodes/${episode.id}/assembly`,
    headers: MUTATION_HEADERS,
    payload: { includeAdapted: true, includePreview: true },
  });
  assert.equal(assembly.statusCode, 200, assembly.body);

  const planned = assembly.json();
  assert.equal(planned.shotCount, 2);
  // Два кадра по 2 секунды и наложенный переход в 0.5 секунды.
  assert.equal(planned.totalDurationMs, 3500);

  const job = await waitForJobStatus(harness, planned.jobId, 'completed', 240_000);
  assert.equal(job.errorCode, null, 'сборка эпизода завершилась ошибкой');
  assert.ok(job.output !== null, 'сборка завершилась без результата');
  assert.equal(job.output.files.length, 3, 'ожидались master, вертикальный выход и превью');

  const resultDir = join(harness.temporary.storageRoot, 'renders', planned.jobId);
  const masterPath = join(resultDir, 'episode-master.mp4');
  const adaptedPath = join(resultDir, 'episode-adapted.mp4');
  const previewPath = join(resultDir, 'episode-preview.mp4');

  for (const path of [masterPath, adaptedPath, previewPath]) {
    assert.equal(existsSync(path), true, `файл результата не найден: ${path}`);
    assert.ok(statSync(path).size > 0, 'файл результата не должен быть пустым');
  }

  const master = probeMedia(tools.ffprobe.path, masterPath);
  const masterVideo = videoStream(master);
  assert.equal(masterVideo.codec_name, 'h264');
  assert.equal(masterVideo.width, 1920);
  assert.equal(masterVideo.height, 1080);
  assert.equal(masterVideo.r_frame_rate, '24/1');
  assert.equal(audioStream(master).codec_name, 'aac');
  const masterDuration = Number.parseFloat(master.format.duration);
  assert.ok(
    masterDuration >= 3.4 && masterDuration <= 3.7,
    `неожиданная длительность master: ${masterDuration}`,
  );

  const adapted = probeMedia(tools.ffprobe.path, adaptedPath);
  const adaptedVideo = videoStream(adapted);
  assert.equal(adaptedVideo.width, 1080);
  assert.equal(adaptedVideo.height, 1920);
  assert.equal(audioStream(adapted).codec_name, 'aac');

  const preview = probeMedia(tools.ffprobe.path, previewPath);
  const previewVideo = videoStream(preview);
  assert.equal(previewVideo.width, 1280);
  assert.equal(previewVideo.height, 720);
  assert.equal(audioStream(preview).codec_name, 'aac');
});
