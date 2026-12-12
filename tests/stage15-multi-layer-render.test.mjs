/**
 * Stage 15: многослойный рендер с персонажем из частей.
 *
 * Тест проверяет настоящее производство, а не записи в базе:
 *
 * 1. персонаж готовится производственным профилем: части тела, кости рига и
 *    семантические роли костей;
 * 2. библиотека клипов наполняется утверждёнными клипами `idle` и `talk`;
 * 3. worker собирает кадр сам: фон, части персонажа по ригу и клипу;
 * 4. `ffprobe` подтверждает разрешение 1920×1080, 24 FPS, H.264, AAC и
 *    длительность сцены;
 * 5. в кадре виден персонаж — часть тела попадает в кадр по ригу;
 * 6. кадры в разные моменты различаются: клип действительно двигает героя.
 */
import assert from 'node:assert/strict';
import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';

import {
  createHarness,
  createProject,
  inject,
  MUTATION_HEADERS,
  parseError,
  waitForJobStatus,
} from './lib/backend-harness.mjs';
import { createPng } from './lib/png.mjs';
import {
  audioStream,
  createWav,
  extractFrame,
  loadMediaTools,
  multipartBody,
  probeMedia,
  sha256File,
  videoStream,
} from './lib/production-harness.mjs';

/** Таймауты Job Manager: реальный рендер дольше модульных задач. */
const RENDER_JOB_TIMEOUTS = {
  heartbeatIntervalMs: 500,
  workerTimeoutMs: 120_000,
  cancelWindowMs: 5_000,
  schedulerIntervalMs: 100,
};

/** Цвет торса персонажа: по нему проверяется, что части попали в кадр. */
const TORSO_COLOR = { r: 220, g: 40, b: 40 };

/** Цвет кисти персонажа. */
const HAND_COLOR = { r: 40, g: 220, b: 40 };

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

/** Создаёт эпизод и сцену. */
async function createEpisodeAndScene(harness, projectId) {
  const episodeResponse = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${projectId}/episodes`,
    headers: MUTATION_HEADERS,
    payload: { episodeNumber: 1, title: 'Первый эпизод' },
  });
  assert.equal(episodeResponse.statusCode, 201, episodeResponse.body);

  const sceneResponse = await inject(harness, {
    method: 'POST',
    url: `/api/v1/episodes/${episodeResponse.json().id}/scenes`,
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

/** Документ профиля персонажа: торс, кисть и семантические роли костей. */
function profileDocument(torsoAssetId, handAssetId) {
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
        offsetX: 0.3,
        offsetY: -0.1,
        rotation: 0,
      },
    ],
    parts: [
      {
        id: 'torso',
        name: 'Торс',
        assetId: torsoAssetId,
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
        assetId: handAssetId,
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
    boneRoles: { body: 'root', arm_r: 'arm' },
  };
}

/** Создаёт, заполняет и утверждает профиль персонажа. */
async function approveProfile(harness, projectId, characterId, torsoAssetId, handAssetId) {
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
    payload: { document: profileDocument(torsoAssetId, handAssetId) },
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

  return versionId;
}

/** Клип с одной дорожкой персонажа и двумя ключевыми кадрами. */
function clipDocument(durationMs, from, to) {
  return {
    version: 1,
    durationMs,
    loop: true,
    tracks: [
      {
        target: 'character',
        keyframes: [
          {
            timeMs: 0,
            rotation: 0,
            offsetX: from.offsetX ?? 0,
            offsetY: from.offsetY ?? 0,
            scale: 1,
            interpolation: 'linear',
          },
          {
            timeMs: durationMs,
            rotation: 0,
            offsetX: to.offsetX ?? 0,
            offsetY: to.offsetY ?? 0,
            scale: 1,
            interpolation: 'linear',
          },
        ],
      },
    ],
  };
}

/** Создаёт и утверждает клип библиотеки. */
async function approveClip(harness, projectId, name, category, document) {
  const created = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${projectId}/animation-clips`,
    headers: MUTATION_HEADERS,
    payload: { name, category, document },
  });
  assert.equal(created.statusCode, 201, created.body);
  const clipId = created.json().id;

  const submitted = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${projectId}/animation-clips/${clipId}/submit`,
    headers: MUTATION_HEADERS,
  });
  assert.equal(submitted.statusCode, 200, submitted.body);

  const approved = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${projectId}/animation-clips/${clipId}/approve`,
    headers: MUTATION_HEADERS,
  });
  assert.equal(approved.statusCode, 200, approved.body);

  return clipId;
}

/**
 * Читает цвет пикселя готового кадра.
 *
 * Пиксель извлекается `ffmpeg`: значение берётся из самого файла результата,
 * а не из промежуточных вычислений композитора. Обрезается блок 2×2: кадр
 * имеет чётное соотношение сторон, а `crop` шириной в один пиксель несовместим
 * с полуразрешённым цветом видео.
 */
function readPixel(ffmpegPath, filePath, atSeconds, x, y) {
  const result = spawnSync(
    ffmpegPath,
    [
      '-y',
      '-hide_banner',
      '-loglevel',
      'error',
      '-ss',
      String(atSeconds),
      '-i',
      filePath,
      '-vf',
      `crop=2:2:${x}:${y}`,
      '-frames:v',
      '1',
      '-f',
      'rawvideo',
      '-pix_fmt',
      'rgb24',
      '-',
    ],
    { encoding: null, windowsHide: true, shell: false },
  );
  assert.equal(result.status, 0, `ffmpeg не прочитал пиксель: ${String(result.stderr)}`);
  assert.ok(result.stdout.length >= 3, 'ffmpeg не вернул пиксель');
  return {
    r: result.stdout[0],
    g: result.stdout[1],
    b: result.stdout[2],
  };
}

test('Stage 15: персонаж из частей рендерится в настоящий MP4 вместе со звуком', async (t) => {
  const tools = await loadMediaTools();
  const harness = await harnessFor(t);

  if (tools.ffmpeg === null || tools.ffprobe === null) {
    const engines = await inject(harness, {
      method: 'GET',
      url: '/api/v1/production/engines',
    });
    assert.equal(engines.statusCode, 200, engines.body);
    assert.equal(engines.json().ffmpeg.available, false);

    const response = await inject(harness, {
      method: 'POST',
      url: '/api/v1/scenes/00000000-0000-4000-8000-000000000000/render',
      headers: MUTATION_HEADERS,
      payload: { durationSeconds: 2 },
    });
    assert.equal(response.statusCode, 404, response.body);
    t.skip('FFmpeg не установлен: проверка медиафайла неприменима');
    return;
  }

  const project = await createProject(harness);
  const character = await createCharacter(harness, project.id, 'Мирон');
  const scene = await createEpisodeAndScene(harness, project.id);
  await linkCharacter(harness, scene.id, character.id);

  const background = await importAsset(
    harness,
    project.id,
    'Фон.png',
    createPng(320, 180, { r: 20, g: 40, b: 90 }),
    'backgrounds',
  );
  const torso = await importAsset(
    harness,
    project.id,
    'Торс.png',
    createPng(64, 64, TORSO_COLOR),
    'characters',
  );
  const hand = await importAsset(
    harness,
    project.id,
    'Кисть.png',
    createPng(64, 64, HAND_COLOR),
    'characters',
  );
  const audio = await importAsset(
    harness,
    project.id,
    'Реплика.wav',
    createWav({ seconds: 1.5 }),
    'audio',
  );

  const versionId = await approveProfile(harness, project.id, character.id, torso.id, hand.id);
  const bound = await inject(harness, {
    method: 'PUT',
    url: `/api/v1/scenes/${scene.id}/character-profiles/${character.id}`,
    headers: MUTATION_HEADERS,
    payload: { versionId },
  });
  assert.equal(bound.statusCode, 201, bound.body);

  // Клипы по умолчанию: фоновой и разговорный. Слой не задаёт сегменты
  // вручную — студия подставляет их сама по репликам персонажа.
  await approveClip(harness, project.id, 'дыхание', 'idle', clipDocument(1000, {}, { offsetY: 0.05 }));
  await approveClip(harness, project.id, 'речь', 'talk', clipDocument(1000, {}, { offsetX: 0.06 }));

  const composition = await inject(harness, {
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
        {
          id: '88888888-8888-4888-8888-888888888888',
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
      dialogue: [
        {
          id: '99999999-9999-4999-8999-999999999999',
          characterId: character.id,
          text: 'Привет, Гера!',
          voiceModelId: null,
          audioAssetId: audio.id,
          startMs: 200,
          durationMs: 1500,
        },
      ],
    },
  });
  assert.equal(composition.statusCode, 200, composition.body);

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

  // Персонаж собран из частей: торс окрашен в цвет материала и виден в кадре.
  // Точка взята из рига: центр торса — центр холста профиля.
  const torsoPixel = readPixel(tools.ffmpeg.path, absolutePath, 0, 900, 780);
  assert.ok(
    torsoPixel.r > 120 && torsoPixel.r > torsoPixel.b + 60,
    `торс персонажа не попал в кадр: пиксель ${JSON.stringify(torsoPixel)}`,
  );

  // Клип действительно двигает героя: кадры в разные моменты различаются.
  const firstFrame = extractFrame(
    tools.ffmpeg.path,
    absolutePath,
    0,
    join(harness.temporary.storageRoot, 'stage15-frame-0.png'),
  );
  const duringSpeech = extractFrame(
    tools.ffmpeg.path,
    absolutePath,
    0.5,
    join(harness.temporary.storageRoot, 'stage15-frame-1.png'),
  );
  const afterSpeech = extractFrame(
    tools.ffmpeg.path,
    absolutePath,
    1.8,
    join(harness.temporary.storageRoot, 'stage15-frame-2.png'),
  );

  const firstHash = sha256File(firstFrame);
  assert.notEqual(
    firstHash,
    sha256File(duringSpeech),
    'разговорный клип не изменил кадр',
  );
  assert.notEqual(
    firstHash,
    sha256File(afterSpeech),
    'фоновый клип не изменил кадр',
  );
});

test('Stage 15: сцена без персонажа с профилем рендерится прежним путём', async (t) => {
  const tools = await loadMediaTools();
  const harness = await harnessFor(t);

  if (tools.ffmpeg === null || tools.ffprobe === null) {
    t.skip('FFmpeg не установлен: проверка медиафайла неприменима');
    return;
  }

  const project = await createProject(harness);
  const scene = await createEpisodeAndScene(harness, project.id);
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
    createWav({ seconds: 1 }),
    'audio',
  );

  const composition = await inject(harness, {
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
  assert.equal(composition.statusCode, 200, composition.body);

  const render = await inject(harness, {
    method: 'POST',
    url: `/api/v1/scenes/${scene.id}/render`,
    headers: MUTATION_HEADERS,
    payload: { durationSeconds: 1 },
  });
  assert.equal(render.statusCode, 202, render.body);

  await harness.startManager();
  const job = await waitForJobStatus(harness, render.json().jobId, 'completed', 240_000);
  assert.equal(job.errorCode, null);

  const absolutePath = join(harness.temporary.storageRoot, 'renders', job.id, 'scene.mp4');
  assert.equal(existsSync(absolutePath), true);

  const report = probeMedia(tools.ffprobe.path, absolutePath);
  const video = videoStream(report);
  assert.equal(video.width, 1920);
  assert.equal(video.height, 1080);
  assert.equal(audioStream(report).codec_name, 'aac');
});
