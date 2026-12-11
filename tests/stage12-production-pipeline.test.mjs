/**
 * Stage 12: сквозной производственный конвейер.
 *
 * Тест проверяет настоящее производство, а не записи в базе:
 *
 * 1. материалы импортируются через Asset Manager настоящими файлами;
 * 2. локальный движок речи синтезирует настоящий звук реплики;
 * 3. worker собирает настоящий MP4 через FFmpeg;
 * 4. `ffprobe` подтверждает разрешение 1920×1080, соотношение 16:9, видеопоток
 *    H.264 и аудиопоток AAC;
 * 5. кадры в разные моменты времени различаются — шаблон анимации движёт слой;
 * 6. повторный рендер создаёт новый результат и не портит предыдущий.
 *
 * Если локальный инструмент не установлен, тест не делает вид, что производство
 * прошло: проверяется честная диагностика студии.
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
  workerTimeoutMs: 60_000,
  cancelWindowMs: 5_000,
  schedulerIntervalMs: 100,
};

/** Создаёт harness и гарантирует очистку после теста. */
async function harnessFor(t) {
  const harness = await createHarness({
    jobTimeouts: RENDER_JOB_TIMEOUTS,
    // Пороги resource guard ослаблены: тест проверяет конвейер, а не работу
    // guard'а на конкретной машине (её проверяет `stage11-resource-guard`).
    resourceGuard: {
      minimumFreeDiskBytes: 1,
      minimumFreeMemoryBytes: 1,
    },
  });
  t.after(async () => {
    await harness.cleanup();
  });

  // Проверка движков выполняется явно: в пути запроса процессы не запускаются
  // (`docs/specs/archives/026-external-tools-integrations.md`).
  await inject(harness, {
    method: 'POST',
    url: '/api/v1/production/engines/refresh',
    headers: MUTATION_HEADERS,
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

/** Импортирует текстовый файл (MODEL_CARD) как ассет категории `other`. */
async function importTextAsset(harness, projectId, name, text) {
  const { body, boundary } = multipartBody([
    { name, content: Buffer.from(text, 'utf8'), contentType: 'text/plain' },
  ]);
  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${projectId}/assets/import?category=other`,
    headers: {
      ...MUTATION_HEADERS,
      'content-type': `multipart/form-data; boundary=${boundary}`,
    },
    payload: body,
  });
  assert.equal(response.statusCode, 201, response.body);
  return response.json().items[0].asset;
}

/** Сохраняет композицию сцены. */
async function saveComposition(harness, sceneId, composition) {
  const response = await inject(harness, {
    method: 'PUT',
    url: `/api/v1/scenes/${sceneId}/composition`,
    headers: MUTATION_HEADERS,
    payload: composition,
  });
  assert.equal(response.statusCode, 200, response.body);
  return response.json();
}

/** Ставит рендер сцены и возвращает ответ постановки. */
async function requestRender(harness, sceneId, durationSeconds = 2) {
  return inject(harness, {
    method: 'POST',
    url: `/api/v1/scenes/${sceneId}/render`,
    headers: MUTATION_HEADERS,
    payload: { durationSeconds },
  });
}

/** Готовит сцену с фоном, предметом и репликой с импортированным звуком. */
async function prepareSceneWithAudio(harness) {
  const project = await createProject(harness);
  const episode = await createEpisode(harness, project.id);
  const scene = await createScene(harness, episode.id);

  const background = await importAsset(
    harness,
    project.id,
    'Фон.png',
    createPng(320, 180, { r: 32, g: 56, b: 104 }),
    'backgrounds',
  );
  const prop = await importAsset(
    harness,
    project.id,
    'Предмет.png',
    createPng(120, 160, { r: 216, g: 163, b: 93 }),
    'props',
  );
  const audio = await importAsset(
    harness,
    project.id,
    'Реплика.wav',
    createWav({ seconds: 1.5 }),
    'audio',
  );

  const composition = await saveComposition(harness, scene.id, {
    layers: [
      {
        id: '11111111-1111-4111-8111-111111111111',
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
        id: '22222222-2222-4222-8222-222222222222',
        kind: 'prop',
        name: 'Предмет',
        assetId: prop.id,
        canonicalVersionId: null,
        characterId: null,
        positionX: 0.65,
        positionY: 0.6,
        scale: 0.35,
        zIndex: 1,
        animation: 'gesture_wave',
        startMs: 0,
        endMs: null,
      },
    ],
    dialogue: [
      {
        id: '33333333-3333-4333-8333-333333333333',
        characterId: null,
        text: 'Привет, Мирон!',
        voiceModelId: null,
        audioAssetId: audio.id,
        startMs: 200,
        durationMs: 1500,
      },
    ],
  });

  return { project, episode, scene, background, prop, audio, composition };
}

test('сквозной конвейер собирает настоящий MP4 1920×1080 с изображением и звуком', async (t) => {
  const tools = await loadMediaTools();
  const harness = await harnessFor(t);
  const { scene, audio } = await prepareSceneWithAudio(harness);

  if (tools.ffmpeg === null || tools.ffprobe === null) {
    // Без локального FFmpeg производство невозможно: студия обязана сказать
    // об этом прямо, а не создавать пустой файл.
    const engines = await inject(harness, {
      method: 'GET',
      url: '/api/v1/production/engines',
    });
    assert.equal(engines.statusCode, 200, engines.body);
    assert.equal(engines.json().ffmpeg.available, false);

    const response = await requestRender(harness, scene.id);
    assert.equal(response.statusCode, 409, response.body);
    assert.equal(parseError(response).code, 'RENDER_ENGINE_UNAVAILABLE');
    t.skip('FFmpeg не установлен: проверка медиафайла неприменима');
    return;
  }

  const response = await requestRender(harness, scene.id);
  assert.equal(response.statusCode, 202, response.body);
  const queued = response.json();
  assert.equal(queued.sceneId, scene.id);
  assert.equal(queued.status, 'queued');

  await harness.startManager();
  const job = await waitForJobStatus(harness, queued.jobId, 'completed', 180_000);
  assert.equal(job.errorCode, null);
  assert.equal(job.output !== null, true);

  const files = job.output.files;
  assert.equal(files.length, 1);
  assert.equal(files[0].path, `renders/${job.id}/scene.mp4`);
  assert.ok(files[0].size > 0, 'файл результата не должен быть пустым');

  // Файл действительно лежит в каталоге публикации.
  const absolutePath = join(harness.temporary.storageRoot, 'renders', job.id, 'scene.mp4');
  assert.equal(existsSync(absolutePath), true, 'опубликованный файл не найден на диске');
  assert.equal(statSync(absolutePath).size, files[0].size);

  // ffprobe подтверждает формат результата.
  const report = probeMedia(tools.ffprobe.path, absolutePath);
  const video = videoStream(report);
  const audioStreamInfo = audioStream(report);
  assert.equal(video.codec_name, 'h264');
  assert.equal(video.width, 1920);
  assert.equal(video.height, 1080);
  assert.equal(Math.abs(video.width / video.height - 16 / 9) < 1e-9, true);
  assert.equal(audioStreamInfo.codec_name, 'aac');
  const duration = Number.parseFloat(report.format.duration);
  assert.ok(duration >= 1.9 && duration <= 2.2, `неожиданная длительность результата: ${duration}`);

  // Анимация действительно двигает слой: кадры в разные моменты различаются.
  const firstFrame = extractFrame(
    tools.ffmpeg.path,
    absolutePath,
    0,
    join(harness.temporary.storageRoot, 'frame-0.png'),
  );
  const secondFrame = extractFrame(
    tools.ffmpeg.path,
    absolutePath,
    0.6,
    join(harness.temporary.storageRoot, 'frame-1.png'),
  );
  assert.notEqual(
    sha256File(firstFrame),
    sha256File(secondFrame),
    'шаблон анимации не изменил кадр',
  );

  // Результат отдаётся через API: целиком и диапазоном.
  const download = await inject(harness, {
    method: 'GET',
    url: `/api/v1/jobs/${job.id}/results/scene.mp4`,
  });
  assert.equal(download.statusCode, 200, download.body);
  assert.equal(download.headers['content-type'], 'video/mp4');
  assert.equal(download.rawPayload.length, files[0].size);

  const partial = await inject(harness, {
    method: 'GET',
    url: `/api/v1/jobs/${job.id}/results/scene.mp4`,
    headers: { range: 'bytes=0-1023' },
  });
  assert.equal(partial.statusCode, 206, partial.body);
  assert.equal(partial.rawPayload.length, 1024);
  assert.equal(partial.headers['accept-ranges'], 'bytes');

  // Звук реплики остаётся доступным в каталоге материалов.
  const audioContent = await inject(harness, {
    method: 'GET',
    url: `/api/v1/assets/${audio.id}/content`,
  });
  assert.equal(audioContent.statusCode, 200, audioContent.body);
  assert.equal(audioContent.rawPayload.length, audio.sizeBytes);
});

test('повторный рендер создаёт новый результат и не портит предыдущий', async (t) => {
  const tools = await loadMediaTools();
  const harness = await harnessFor(t);
  const { scene } = await prepareSceneWithAudio(harness);

  if (tools.ffmpeg === null || tools.ffprobe === null) {
    t.skip('FFmpeg не установлен: повторный рендер неприменим');
    return;
  }

  const first = await requestRender(harness, scene.id);
  assert.equal(first.statusCode, 202, first.body);
  await harness.startManager();
  const firstJob = await waitForJobStatus(harness, first.json().jobId, 'completed', 180_000);

  const firstPath = join(harness.temporary.storageRoot, 'renders', firstJob.id, 'scene.mp4');
  const firstHash = sha256File(firstPath);

  const second = await requestRender(harness, scene.id);
  assert.equal(second.statusCode, 202, second.body);
  assert.notEqual(second.json().jobId, firstJob.id);
  const secondJob = await waitForJobStatus(harness, second.json().jobId, 'completed', 180_000);

  const secondPath = join(harness.temporary.storageRoot, 'renders', secondJob.id, 'scene.mp4');
  assert.equal(existsSync(secondPath), true);
  assert.equal(sha256File(firstPath), firstHash, 'предыдущий результат изменился');
  assert.equal(
    secondJob.output.files[0].path,
    `renders/${secondJob.id}/scene.mp4`,
  );
});

test('локальный движок речи синтезирует настоящий звук реплики', async (t) => {
  const harness = await harnessFor(t);
  const { project, scene } = await prepareSceneWithAudio(harness);

  const engines = await inject(harness, {
    method: 'GET',
    url: '/api/v1/production/engines',
  });
  assert.equal(engines.statusCode, 200, engines.body);
  const available = engines.json().tts.filter((engine) => engine.available);

  if (available.length === 0) {
    // Ни одного локального движка нет: студия обязана сообщить об этом и не
    // создавать фиктивный звук.
    const response = await inject(harness, {
      method: 'POST',
      url: `/api/v1/scenes/${scene.id}/dialogue/33333333-3333-4333-8333-333333333333/voice`,
      headers: MUTATION_HEADERS,
      payload: { voiceModelId: null },
    });
    assert.ok(
      response.statusCode === 409 || response.statusCode === 422,
      `неожиданный ответ студии: ${response.body}`,
    );
    t.skip('локальный синтезатор речи не установлен');
    return;
  }

  // Регистрируем голосовую модель каталога: локальный файл модели лежит в
  // `tools/piper-voices`, studio его не копирует. Карточка модели — обычный
  // ассет каталога материалов.
  const modelCard = await importTextAsset(
    harness,
    project.id,
    'MODEL_CARD.txt',
    'Piper voice: ru_RU-denis-medium. License: MIT.\n',
  );
  const voice = await inject(harness, {
    method: 'POST',
    url: '/api/v1/voices',
    headers: MUTATION_HEADERS,
    payload: {
      projectId: project.id,
      name: 'ru_RU-denis-medium',
      provider: 'piper',
      language: 'ru_RU',
      version: '1',
      modelFileName: 'ru_RU-denis-medium.onnx',
      voicesRootLabel: 'ru_RU-denis-medium',
      modelCardAssetId: modelCard.id,
      datasetLicense: 'CC0-1.0',
      baseModel: 'nl_BE-rdh-medium',
      trainingChain: {},
      commercialUseStatus: 'approved',
      status: 'approved',
    },
  });
  assert.equal(voice.statusCode, 201, voice.body);

  const composition = await saveComposition(harness, scene.id, {
    layers: [],
    dialogue: [
      {
        id: '44444444-4444-4444-8444-444444444444',
        characterId: null,
        text: 'Привет, Мирон! Это проверка локального голоса.',
        voiceModelId: voice.json().id,
        audioAssetId: null,
        startMs: 0,
        durationMs: null,
      },
    ],
  });
  assert.equal(composition.dialogue.length, 1);

  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/scenes/${scene.id}/dialogue/44444444-4444-4444-8444-444444444444/voice`,
    headers: MUTATION_HEADERS,
    payload: {},
  });

  if (response.statusCode !== 201) {
    // Модель в каталоге есть, но локального файла нет: это честный отказ, а
    // не повод создать пустой звук.
    assert.equal(response.statusCode, 409, response.body);
    assert.equal(parseError(response).code, 'TTS_ENGINE_UNAVAILABLE');
    t.skip('локальная модель голоса не установлена');
    return;
  }

  const generated = response.json();
  assert.ok(generated.durationMs > 0, 'длительность синтезированного звука должна быть измерена');
  assert.equal(typeof generated.provider, 'string');
  assert.ok(generated.provider.length > 0);

  const asset = await inject(harness, {
    method: 'GET',
    url: `/api/v1/assets/${generated.audioAssetId}`,
  });
  assert.equal(asset.statusCode, 200, asset.body);
  assert.equal(asset.json().category, 'audio');
  assert.ok(asset.json().sizeBytes > 0);

  const content = await inject(harness, {
    method: 'GET',
    url: `/api/v1/assets/${generated.audioAssetId}/content`,
  });
  assert.equal(content.statusCode, 200, content.body);
  assert.equal(content.rawPayload.length, asset.json().sizeBytes);
  assert.equal(content.rawPayload.subarray(0, 4).toString('ascii'), 'RIFF');
  assert.equal(content.rawPayload.subarray(8, 12).toString('ascii'), 'WAVE');

  // Длительность синтезированного файла совпадает с измеренной: звук не пустой.
  const wavDuration = readWavDurationMs(content.rawPayload);
  assert.ok(wavDuration !== null, 'WAV-файл синтеза не распознан');
  assert.ok(
    Math.abs(wavDuration - generated.durationMs) <= 50,
    `измеренная длительность (${wavDuration} мс) не совпадает с ответом (${generated.durationMs} мс)`,
  );
  assert.ok(wavDuration > 200, 'синтезированная реплика не должна быть пустой');
});

/**
 * Читает длительность PCM WAV из буфера.
 *
 * Тот же формат, что и у локального синтезатора: заголовок RIFF/WAVE, блок
 * `fmt ` с байтовой скоростью и блок `data` с размером выборки.
 */
function readWavDurationMs(buffer) {
  if (buffer.length < 44 || buffer.toString('ascii', 0, 4) !== 'RIFF') {
    return null;
  }

  let offset = 12;
  let byteRate = 0;
  let dataSize = 0;

  while (offset + 8 <= buffer.length) {
    const chunkId = buffer.toString('ascii', offset, offset + 4);
    const chunkSize = buffer.readUInt32LE(offset + 4);
    const body = offset + 8;

    if (chunkId === 'fmt ' && body + 16 <= buffer.length) {
      byteRate = buffer.readUInt32LE(body + 8);
    } else if (chunkId === 'data') {
      dataSize = Math.min(chunkSize, buffer.length - body);
    }

    offset = body + chunkSize + (chunkSize % 2);
  }

  if (byteRate <= 0) {
    return null;
  }
  return Math.round((dataSize / byteRate) * 1000);
}
