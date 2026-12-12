/**
 * Stage 18: инкрементальный рендер и пересборка эпизода.
 *
 * Тест проверяет производственный результат, а не записи в базе:
 *
 * 1. готовые кадры переиспользуются — пакетный рендер не рисует их заново;
 * 2. правка сцены делает её кадр устаревшим: отпечаток кадра перестаёт
 *    совпадать с текущим состоянием сцены;
 * 3. сборка отказывает при устаревшем кадре и проходит после перерисовки;
 * 4. упавшая сцена ставится заново, а успешные кадры переиспользуются
 *    (TC-27-12…TC-27-15, `docs/TEST_SPECIFICATION.md`, ISSUE-27).
 */
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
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
  createWav,
  loadMediaTools,
  multipartBody,
} from './lib/production-harness.mjs';

/** Таймауты Job Manager: реальный рендер дольше модульных задач. */
const RENDER_JOB_TIMEOUTS = {
  heartbeatIntervalMs: 500,
  workerTimeoutMs: 180_000,
  cancelWindowMs: 5_000,
  schedulerIntervalMs: 100,
};

/** Длительность сцены в тесте: короткая сцена рисуется быстро. */
const SCENE_DURATION_SECONDS = 2;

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

/** Создаёт эпизод и две сцены заданной длительности. */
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
      payload: { title, durationSeconds: SCENE_DURATION_SECONDS },
    });
    assert.equal(sceneResponse.statusCode, 201, sceneResponse.body);
    scenes.push(sceneResponse.json());
  }

  return { episode, scenes };
}

/**
 * Ставит композицию сцены: фон и одна реплика со звуком.
 *
 * `positionX` сдвигает фон: это правка сцены, которая меняет её отпечаток.
 */
async function composeScene(harness, scene, background, audio, positionX = 0.5) {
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
          positionX,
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
async function renderScene(harness, scene) {
  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/scenes/${scene.id}/render`,
    headers: MUTATION_HEADERS,
    payload: { durationSeconds: SCENE_DURATION_SECONDS },
  });
  assert.equal(response.statusCode, 202, response.body);
  const job = await waitForJobStatus(harness, response.json().jobId, 'completed', 240_000);
  assert.equal(job.errorCode, null, 'рендер сцены завершился ошибкой');
  return response.json().jobId;
}

/** Ставит пакетный рендер эпизода и читает ответ. */
async function renderEpisode(harness, episodeId) {
  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/episodes/${episodeId}/render`,
    headers: MUTATION_HEADERS,
    payload: {},
  });
  assert.equal(response.statusCode, 200, response.body);
  return response.json();
}

/** Читает отчёт контроля качества эпизода. */
async function readPreflight(harness, episodeId) {
  const response = await inject(harness, {
    method: 'GET',
    url: `/api/v1/episodes/${episodeId}/preflight`,
  });
  assert.equal(response.statusCode, 200, response.body);
  return response.json();
}

test('Stage 18: пересборка эпизода перерисовывает только изменившееся', async (t) => {
  const tools = await loadMediaTools();
  const harness = await harnessFor(t);

  if (tools.ffmpeg === null || tools.ffprobe === null) {
    t.skip('FFmpeg не установлен: проверка рендера неприменима');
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
  for (const scene of scenes) {
    await composeScene(harness, scene, background, voice);
  }

  await harness.startManager();

  for (const scene of scenes) {
    await renderScene(harness, scene);
  }

  // TC-27-12: готовые кадры переиспользуются.
  const ready = await readPreflight(harness, episode.id);
  assert.equal(ready.passed, true, ready.findings.map((item) => item.code).join(', '));
  assert.equal(ready.readyToAssemble, true);
  assert.equal(ready.scenes.filter((scene) => scene.current).length, 2);

  const reused = await renderEpisode(harness, episode.id);
  assert.equal(reused.enqueued.length, 0, 'готовые кадры не рисуются заново');
  assert.equal(reused.reused.length, 2);
  assert.deepEqual(
    reused.reused.map((item) => item.sceneId).sort(),
    scenes.map((scene) => scene.id).sort(),
  );

  // TC-27-13: правка сцены делает её кадр устаревшим.
  await composeScene(harness, scenes[0], background, voice, 0.4);

  const stale = await readPreflight(harness, episode.id);
  const first = stale.scenes.find((scene) => scene.sceneId === scenes[0].id);
  const second = stale.scenes.find((scene) => scene.sceneId === scenes[1].id);
  assert.equal(first.current, false, 'изменённая сцена не имеет актуального кадра');
  assert.ok(first.staleJobId !== null, 'прежний кадр помечен как устаревший');
  assert.equal(second.current, true, 'неизменённая сцена сохранила актуальный кадр');
  assert.ok(
    stale.findings.some((finding) => finding.code === 'PREFLIGHT_RENDER_STALE'),
    'устаревший кадр — находка контроля качества',
  );

  // TC-27-14: сборка устаревшего эпизода отклоняется.
  const refused = await inject(harness, {
    method: 'POST',
    url: `/api/v1/episodes/${episode.id}/assembly`,
    headers: MUTATION_HEADERS,
    payload: { includeAdapted: false, includePreview: false },
  });
  assert.equal(refused.statusCode, 409, refused.body);
  assert.equal(refused.json().error.code, 'ASSEMBLY_SCENE_RENDER_MISSING');
  assert.deepEqual(refused.json().error.details.missingSceneIds, [scenes[0].id]);

  // Пакетный рендер перерисовывает только изменившуюся сцену.
  const partial = await renderEpisode(harness, episode.id);
  assert.equal(partial.enqueued.length, 1);
  assert.equal(partial.enqueued[0].sceneId, scenes[0].id);
  assert.equal(partial.reused.length, 1);
  assert.equal(partial.reused[0].sceneId, scenes[1].id);

  const job = await waitForJobStatus(harness, partial.enqueued[0].jobId, 'completed', 240_000);
  assert.equal(job.errorCode, null, 'перерисовка сцены завершилась ошибкой');

  const rebuilt = await readPreflight(harness, episode.id);
  assert.equal(rebuilt.readyToAssemble, true);

  // Сборка после перерисовки проходит.
  const assembly = await inject(harness, {
    method: 'POST',
    url: `/api/v1/episodes/${episode.id}/assembly`,
    headers: MUTATION_HEADERS,
    payload: { includeAdapted: false, includePreview: false },
  });
  assert.equal(assembly.statusCode, 200, assembly.body);
  assert.equal(assembly.json().shotCount, 2);

  const assemblyJob = await waitForJobStatus(
    harness,
    assembly.json().jobId,
    'completed',
    240_000,
  );
  assert.equal(assemblyJob.errorCode, null, 'сборка эпизода завершилась ошибкой');
});

test('Stage 18: упавшая сцена ставится заново, успешные кадры переиспользуются', async (t) => {
  const tools = await loadMediaTools();
  const harness = await harnessFor(t);

  if (tools.ffmpeg === null || tools.ffprobe === null) {
    t.skip('FFmpeg не установлен: проверка рендера неприменима');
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
  for (const scene of scenes) {
    await composeScene(harness, scene, background, voice);
  }

  await harness.startManager();

  for (const scene of scenes) {
    await renderScene(harness, scene);
  }

  // Правка второй сцены делает её кадр устаревшим, а звук — негодным.
  await composeScene(harness, scenes[1], background, voice, 0.4);
  writeFileSync(
    join(harness.temporary.storageRoot, voice.storedPath),
    Buffer.from('это не аудиофайл'),
  );

  const first = await renderEpisode(harness, episode.id);
  assert.equal(first.enqueued.length, 1, 'устаревшая сцена ставится на рендер');
  assert.equal(first.enqueued[0].sceneId, scenes[1].id);
  assert.equal(first.reused.length, 1, 'актуальный кадр переиспользуется');
  assert.equal(first.reused[0].sceneId, scenes[0].id);

  const failed = await waitForJobStatus(
    harness,
    first.enqueued[0].jobId,
    'failed',
    240_000,
  );
  assert.ok(failed.errorCode !== null, 'рендер негодного кадра завершился ошибкой');

  // TC-27-15: упавшая сцена ставится заново: упавшая задача не даёт
  // завершённого рендера, поэтому кадр не считается готовым.
  const second = await renderEpisode(harness, episode.id);
  assert.equal(second.enqueued.length, 1);
  assert.equal(second.enqueued[0].sceneId, scenes[1].id);
  assert.equal(second.reused.length, 1);
  assert.equal(second.reused[0].sceneId, scenes[0].id);
});
