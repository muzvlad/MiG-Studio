/**
 * Тесты жизненного цикла задачи генерации видео (SPEC-012).
 *
 * Проверяется путь от постановки до материала:
 *
 * 1. задача `generate_video` выполняется worker'ом, публикуется и
 *    регистрируется в Asset Manager как материал категории `animations`;
 * 2. вариант сцены получает ссылку на созданный материал;
 * 3. отмена задачи переводит её в `cancelled` и останавливает worker;
 * 4. сбой worker'а переводит задачу в `failed` с понятным кодом, а вариант
 *    остаётся видимым с ошибкой;
 * 5. сбой первой попытки приводит к автоматическому повтору: вторая попытка
 *    публикует результат и связывает его с вариантом;
 * 6. после перезапуска backend'а незавершённая задача не теряется: recovery
 *    возвращает её в очередь или фиксирует отказ.
 */
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import {
  createHarness,
  createProject,
  inject,
  insertAttemptFixture,
  insertJobFixture,
  loadModules,
  MUTATION_HEADERS,
  parseError,
  selectRow,
  selectRows,
  waitForJobStatus,
} from './lib/backend-harness.mjs';
import { createPng } from './lib/png.mjs';
import { multipartBody } from './lib/production-harness.mjs';
import { createFixtureRegistry } from './lib/worker-fixtures.mjs';

/**
 * Таймауты Job Manager для тестов видео.
 *
 * Fixture-worker не шлёт heartbeat: весь его жизненный цикл (запуск
 * процесса, handshake, результат) должен уложиться в `workerTimeoutMs`.
 * Тесты выполняются параллельно, и под нагрузкой полного прогона запуск
 * Node-процесса занимает больше 800 мс, поэтому окно запуска расширено.
 * Окно отмены остаётся коротким: отменённая задача закрывается быстро.
 */
const VIDEO_JOB_TIMEOUTS = {
  heartbeatIntervalMs: 100,
  workerTimeoutMs: 5_000,
  cancelWindowMs: 800,
  schedulerIntervalMs: 50,
};

/** Проверка сервера: отвечает. */
function availableProbe() {
  return async () => ({ available: true, reason: null, httpStatus: 200 });
}

/** Список узлов, поддерживаемых установленным ComfyUI. */
function supportedObjectInfo() {
  return {
    UNETLoader: {},
    CLIPLoader: {},
    VAELoader: {},
    ModelSamplingSD3: {},
    KSampler: {},
    Wan22ImageToVideoLatent: {},
    VAEDecode: {},
    CreateVideo: {},
    SaveVideo: {},
  };
}

/** Создаёт harness с fixture-worker'ом видео. */
async function harnessFor(t, options = {}) {
  const modules = await loadModules();
  const workers = createFixtureRegistry(modules, {
    file: options.file ?? 'video-worker.mjs',
    jobTypes: ['generate_video'],
  });
  const harness = await createHarness({
    workers,
    jobTimeouts: VIDEO_JOB_TIMEOUTS,
    resourceGuard: {
      minimumFreeDiskBytes: 1,
      minimumFreeMemoryBytes: 1,
    },
    generationServerProbe: availableProbe(),
    videoObjectInfoReader: async () => supportedObjectInfo(),
  });
  t.after(async () => {
    await harness.cleanup();
  });
  return harness;
}

/**
 * Готовит каталог установки ComfyUI с файлами модели.
 *
 * Файлы настоящие, но маленькие: проверяется логика сверки размера и хеша, а
 * не объём набора.
 */
function createComfyUiRoot() {
  const root = mkdtempSync(join(tmpdir(), 'mig-studio-comfy-'));
  const components = [
    { directory: ['models', 'diffusion_models'], fileName: 'wan2.2_ti2v_5B_fp16.safetensors' },
    { directory: ['models', 'text_encoders'], fileName: 'umt5_xxl_fp8_e4m3fn_scaled.safetensors' },
    { directory: ['models', 'vae'], fileName: 'wan2.2_vae.safetensors' },
  ];
  for (const component of components) {
    const directory = join(root, ...component.directory);
    mkdirSync(directory, { recursive: true });
    writeFileSync(join(directory, component.fileName), `содержимое ${component.fileName}`, 'utf8');
  }
  return { root, components };
}

/** Записывает настройки локальных инструментов. */
function writeToolPaths(harness, toolPaths) {
  harness.temporary.connection.sqlite
    .prepare(
      'INSERT INTO app_settings (key, value_json, updated_at) VALUES (?, ?, ?) ' +
        'ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, ' +
        'updated_at = excluded.updated_at',
    )
    .run('tool_paths', JSON.stringify(toolPaths), Date.now());
}

/** Описание компонента набора файлов по содержимому. */
function describeComponent(root, component) {
  const content = Buffer.from(`содержимое ${component.fileName}`, 'utf8');
  return {
    fileName: component.fileName,
    sizeBytes: content.byteLength,
    sha256: createHash('sha256').update(content).digest('hex'),
  };
}

/** Регистрирует и утверждает видеомодель. */
async function createApprovedModel(harness, root, components) {
  const created = await inject(harness, {
    method: 'POST',
    url: '/api/v1/video/models',
    headers: MUTATION_HEADERS,
    payload: {
      name: 'Wan 2.2 TI2V 5B',
      provider: 'comfyui',
      version: '5B',
      diffusionModel: describeComponent(root, components[0]),
      textEncoder: describeComponent(root, components[1]),
      vae: describeComponent(root, components[2]),
      licenseId: 'apache-2.0',
      licenseSummary: 'Коммерческое использование разрешено',
      sourceUrl: 'https://huggingface.co/Comfy-Org/Wan_2.2_TI2V_5B',
      commercialUseStatus: 'approved',
      status: 'draft',
    },
  });
  assert.equal(created.statusCode, 201, created.body);

  const approved = await inject(harness, {
    method: 'POST',
    url: `/api/v1/video/models/${created.json().id}/approve`,
    headers: MUTATION_HEADERS,
    payload: {},
  });
  assert.equal(approved.statusCode, 200, approved.body);
  return created.json();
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
    payload: { title: 'Прогулка по лесу' },
  });
  assert.equal(response.statusCode, 201, response.body);
  return response.json();
}

/** Импортирует файл в проект через Asset Manager. */
async function importAsset(harness, projectId, name, content) {
  const { body, boundary } = multipartBody([
    { name, content, contentType: 'image/png' },
  ]);
  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${projectId}/assets/import?category=backgrounds`,
    headers: {
      ...MUTATION_HEADERS,
      'content-type': `multipart/form-data; boundary=${boundary}`,
    },
    payload: body,
  });
  assert.equal(response.statusCode, 201, response.body);
  return response.json().items[0].asset;
}

/** Сохраняет композицию сцены с фоновым слоем. */
async function saveBackgroundComposition(harness, sceneId, assetId) {
  const response = await inject(harness, {
    method: 'PUT',
    url: `/api/v1/scenes/${sceneId}/composition`,
    headers: MUTATION_HEADERS,
    payload: {
      layers: [
        {
          id: '77777777-7777-4777-8777-777777777777',
          kind: 'background',
          name: 'Лес',
          assetId,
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
  assert.equal(response.statusCode, 200, response.body);
  return response.json();
}

/**
 * Готовит проект, сцену с фоном и утверждённую видеомодель.
 *
 * @returns {Promise<object>} готовые сущности для постановки генерации.
 */
async function prepare(harness) {
  const { root, components } = createComfyUiRoot();
  writeToolPaths(harness, { comfyui_root: root, comfyui_endpoint: 'http://127.0.0.1:8188' });
  const model = await createApprovedModel(harness, root, components);

  const project = await createProject(harness);
  const episode = await createEpisode(harness, project.id);
  const scene = await createScene(harness, episode.id);
  const background = await importAsset(harness, project.id, 'Лес.png', createPng(64, 36));
  await saveBackgroundComposition(harness, scene.id, background.id);

  return { project, scene, model };
}

/** Ставит генерацию видео через API. */
async function enqueueGeneration(harness, prepared) {
  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${prepared.project.id}/video/generations`,
    headers: MUTATION_HEADERS,
    payload: {
      modelId: prepared.model.id,
      sceneId: prepared.scene.id,
      mode: 'i2v',
      keyframeAssetId: null,
      prompt: 'Мирон и Гера гуляют по лесу',
      negativePrompt: 'размытость',
      profile: 'production',
      seed: 4242,
    },
  });
  assert.equal(response.statusCode, 202, response.body);
  return response.json();
}

test('SPEC-012: результат генерации публикуется и регистрируется как материал', async (t) => {
  const harness = await harnessFor(t);
  const prepared = await prepare(harness);
  const enqueued = await enqueueGeneration(harness, prepared);

  await harness.startManager();
  const job = await waitForJobStatus(harness, enqueued.jobId, 'completed');
  assert.equal(job.status, 'completed');

  // Материал зарегистрирован в Asset Manager как видео в категории `animations`.
  const asset = selectRow(harness, 'SELECT * FROM assets WHERE project_id = ?', prepared.project.id);
  assert.ok(asset, 'материал не зарегистрирован');
  assert.equal(asset.category, 'animations');
  assert.equal(asset.mime_type, 'video/mp4');
  assert.match(asset.stored_path, /wan-video\.mp4$/u);

  // Вариант сцены связан с материалом.
  const variant = selectRow(harness, 'SELECT * FROM video_variants WHERE id = ?', enqueued.variantId);
  assert.equal(variant.asset_id, asset.id);
  assert.equal(variant.decision, 'pending');

  // Метаданные материала хранят параметры генерации.
  const metadata = JSON.parse(asset.metadata_json);
  const generation = metadata.data.videoGeneration;
  assert.equal(generation.mode, 'i2v');
  assert.equal(generation.seed, 4242);
  assert.equal(generation.modelName, 'wan 2.2 ti2v 5b');
});

test('SPEC-012: отмена задачи останавливает worker и закрывает вариант', async (t) => {
  const harness = await harnessFor(t, { file: 'video-silent-worker.mjs' });
  const prepared = await prepare(harness);
  const enqueued = await enqueueGeneration(harness, prepared);

  await harness.startManager();
  await waitForJobStatus(harness, enqueued.jobId, 'running');

  const cancelled = await inject(harness, {
    method: 'POST',
    url: `/api/v1/jobs/${enqueued.jobId}/cancel`,
    headers: MUTATION_HEADERS,
  });
  assert.equal(cancelled.statusCode, 200, cancelled.body);

  const job = await waitForJobStatus(harness, enqueued.jobId, ['cancelled', 'failed']);
  assert.equal(job.status, 'cancelled');

  const variant = selectRow(harness, 'SELECT * FROM video_variants WHERE id = ?', enqueued.variantId);
  assert.equal(variant.asset_id, null, 'отменённая генерация не публикует материал');
});

test('SPEC-012: сбой worker\'а оставляет вариант видимым с ошибкой', async (t) => {
  const harness = await harnessFor(t, { file: 'video-failing-worker.mjs' });
  const prepared = await prepare(harness);
  const enqueued = await enqueueGeneration(harness, prepared);

  await harness.startManager();
  const job = await waitForJobStatus(harness, enqueued.jobId, 'failed');
  assert.equal(job.status, 'failed');
  assert.equal(job.attempts, 2, 'задача видео делает одну автоматическую повторную попытку');
  assert.equal(job.errorCode, 'RETRY_LIMIT_EXCEEDED');
  assert.ok(job.errorMessage, 'у сбойной задачи должно быть сообщение о причине');

  const variants = await inject(harness, {
    method: 'GET',
    url: `/api/v1/projects/${prepared.project.id}/video/variants`,
  });
  assert.equal(variants.statusCode, 200, variants.body);
  const variant = variants.json().items.find((item) => item.id === enqueued.variantId);
  assert.ok(variant, 'вариант сбойной генерации должен остаться видимым');
  assert.equal(variant.jobStatus, 'failed');
  assert.equal(variant.assetId, null);
  assert.ok(variant.errorCode, 'в варианте должна быть причина сбоя');
});

test('SPEC-012: после сбоя первой попытки задача повторяется и завершается', async (t) => {
  const harness = await harnessFor(t, { file: 'video-flaky-worker.mjs' });
  const prepared = await prepare(harness);
  const enqueued = await enqueueGeneration(harness, prepared);

  await harness.startManager();
  const job = await waitForJobStatus(harness, enqueued.jobId, 'completed');
  assert.equal(job.status, 'completed');
  assert.equal(job.attempts, 2, 'результат дала вторая попытка');

  const variant = selectRow(harness, 'SELECT * FROM video_variants WHERE id = ?', enqueued.variantId);
  assert.ok(variant.asset_id, 'успешная попытка связана с материалом');
  const asset = selectRow(harness, 'SELECT * FROM assets WHERE id = ?', variant.asset_id);
  assert.match(asset.stored_path, /wan-video\.mp4$/u);
});

test('SPEC-012: прерванная задача видео не теряется после перезапуска', async (t) => {
  const harness = await harnessFor(t);
  const prepared = await prepare(harness);

  // Задача оставлена в `running` с прерванной попыткой: так выглядит backend,
  // упавший во время генерации.
  const jobId = randomUUID();
  insertJobFixture(harness, {
    id: jobId,
    projectId: prepared.project.id,
    type: 'generate_video',
    status: 'running',
    attempts: 1,
    maxAttempts: 2,
    inputJson: '{}',
    workerId: 'fixture-worker',
    protocolVersion: '1.0',
    startedAt: 1,
    heartbeatAt: 1,
  });
  insertAttemptFixture(harness, {
    id: randomUUID(),
    jobId,
    attemptNumber: 1,
    status: 'running',
    workerId: 'fixture-worker',
  });

  const { jobs } = harness.modules;
  const result = await jobs.recoverJobs({
    client: harness.connection.client,
    jobs: jobs.createJobRepository(),
    attempts: jobs.createJobAttemptRepository(),
    logs: jobs.createJobLogRepository(),
    layout: jobs.createJobLayout(harness.temporary.storageRoot),
    storageRoot: harness.temporary.storageRoot,
    clock: harness.clock,
    audit: harness.composition.audit,
  });

  assert.ok(result.requeued >= 1, 'прерванная задача должна вернуться в очередь');
  const job = selectRow(harness, 'SELECT * FROM jobs WHERE id = ?', jobId);
  assert.equal(job.status, 'queued');
  assert.equal(job.output_json, null);
});
