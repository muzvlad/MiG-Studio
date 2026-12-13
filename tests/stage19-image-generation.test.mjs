/**
 * Stage 19: полный путь локальной генерации изображения.
 *
 * Тест проверяет производственный результат, а не записи в базе:
 *
 * 1. запрос генерации ставит задачу со снимком, собранным backend'ом;
 * 2. worker выполняет задачу против локального сервера-эмулятора ComfyUI:
 *    постановка → ожидание → скачивание → проверка PNG;
 * 3. штатная публикация переносит результат в `storage/renders/<job-id>/`;
 * 4. результат регистрируется в Asset Manager как материал категории «фоны» с
 *    происхождением в метаданных (TC-28-15, `docs/TEST_SPECIFICATION.md`,
 *    ISSUE-28).
 *
 * Проверка идёт против локального сервера-эмулятора ComfyUI: это проверка
 * протокола, публикации и каталога, а не заявление о работе на GPU.
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import {
  createHarness,
  createProject,
  inject,
  MUTATION_HEADERS,
  waitForJobStatus,
} from './lib/backend-harness.mjs';
import { startComfyUiEmulator } from './lib/comfy-ui-emulator.mjs';

/** Размер генерируемого изображения. */
const WIDTH = 1024;
const HEIGHT = 768;

/** Таймауты Job Manager: тяжёлая задача с реальным worker'ом. */
const GENERATION_JOB_TIMEOUTS = {
  heartbeatIntervalMs: 500,
  workerTimeoutMs: 120_000,
  cancelWindowMs: 5_000,
  schedulerIntervalMs: 100,
};

/** Создаёт harness и гарантирует очистку после теста. */
async function harnessFor(t) {
  const harness = await createHarness({
    jobTimeouts: GENERATION_JOB_TIMEOUTS,
    resourceGuard: {
      minimumFreeDiskBytes: 1,
      minimumFreeMemoryBytes: 1,
    },
  });
  t.after(async () => {
    await harness.cleanup();
  });
  return harness;
}

/** Регистрирует и утверждает модель проекта. */
async function createApprovedModel(harness, projectId) {
  const created = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${projectId}/generation/models`,
    headers: MUTATION_HEADERS,
    payload: {
      name: 'SDXL Base',
      provider: 'comfyui',
      version: '1.0',
      modelFileName: 'sdxl_base.safetensors',
      licenseId: 'creativeml-openrail-m',
      licenseSummary: 'Коммерческое использование разрешено',
      sourceUrl: 'https://huggingface.co/stabilityai/sdxl-base-1.0',
      commercialUseStatus: 'approved',
      status: 'draft',
    },
  });
  assert.equal(created.statusCode, 201, created.body);
  const model = created.json();

  const approved = await inject(harness, {
    method: 'POST',
    url: `/api/v1/generation/models/${model.id}/approve`,
    headers: MUTATION_HEADERS,
    payload: {},
  });
  assert.equal(approved.statusCode, 200, approved.body);
  return model;
}

test('Stage 19: генерация становится материалом каталога', async (t) => {
  const emulator = await startComfyUiEmulator({ width: WIDTH, height: HEIGHT });
  t.after(async () => {
    await emulator.close();
  });

  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const model = await createApprovedModel(harness, project.id);

  // Адрес локального сервера задаётся настройкой: он попадёт в снимок.
  const settings = await inject(harness, {
    method: 'PUT',
    url: '/api/v1/generation/settings',
    headers: MUTATION_HEADERS,
    payload: { endpoint: emulator.endpoint },
  });
  assert.equal(settings.statusCode, 200, settings.body);

  await harness.startManager();

  const requested = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${project.id}/generation/images`,
    headers: MUTATION_HEADERS,
    payload: {
      modelId: model.id,
      prompt: 'Уютная комната Геры, дневной свет',
      negativePrompt: 'размытость',
      width: WIDTH,
      height: HEIGHT,
      steps: 12,
      cfg: 7,
      seed: 24_680,
      samplerName: 'euler',
      scheduler: 'normal',
      category: 'backgrounds',
      name: 'Комната Геры, день',
      description: 'Задний план для сцен квартиры',
    },
  });
  assert.equal(requested.statusCode, 202, requested.body);
  const jobId = requested.json().jobId;

  const job = await waitForJobStatus(harness, jobId, ['completed', 'failed'], 120_000);
  assert.equal(job.status, 'completed', `задача завершилась ошибкой: ${job.errorCode}`);
  assert.equal(job.errorCode, null);

  // Протокол ComfyUI соблюдён: workflow поставлен, память освобождена.
  assert.equal(emulator.promptCount, 1);
  assert.equal(emulator.freeCount, 1);
  assert.equal(emulator.lastWorkflow['1'].inputs.ckpt_name, 'sdxl_base.safetensors');
  assert.equal(emulator.lastWorkflow['5'].inputs.seed, 24_680);

  // Штатная публикация: файл результата в каталоге результата задачи.
  const rendered = join(harness.temporary.storageRoot, 'renders', jobId, 'generated.png');
  assert.ok(existsSync(rendered), 'результат опубликован в storage/renders');

  // Материал зарегистрирован в Asset Manager с происхождением в метаданных.
  const assets = await inject(harness, {
    method: 'GET',
    url: `/api/v1/projects/${project.id}/assets?category=backgrounds`,
  });
  assert.equal(assets.statusCode, 200, assets.body);
  const items = assets.json();
  assert.equal(items.length, 1, 'в каталоге появился ровно один материал');

  const asset = items[0];
  assert.equal(asset.name, 'Комната Геры, день');
  assert.equal(asset.category, 'backgrounds');
  assert.equal(asset.mimeType, 'image/png');
  assert.equal(asset.description, 'Задний план для сцен квартиры');

  const generation = asset.metadata.generation;
  assert.ok(generation !== undefined, 'в метаданных записано происхождение материала');
  assert.equal(generation.provider, 'comfyui');
  assert.equal(generation.jobId, jobId);
  assert.equal(generation.modelFileName, 'sdxl_base.safetensors');
  assert.equal(generation.prompt, 'Уютная комната Геры, дневной свет');
  assert.equal(generation.seed, 24_680);
  assert.equal(generation.width, WIDTH);
  assert.equal(generation.height, HEIGHT);
  assert.equal(generation.steps, 12);
  assert.equal(generation.licenseId, 'creativeml-openrail-m');
  assert.equal(generation.commercialUseStatus, 'approved');

  // Список генераций проекта показывает готовый материал.
  const images = await inject(harness, {
    method: 'GET',
    url: `/api/v1/projects/${project.id}/generation/images`,
  });
  assert.equal(images.statusCode, 200, images.body);
  const image = images.json().items.find((item) => item.jobId === jobId);
  assert.ok(image !== undefined, 'задача генерации видна в списке');
  assert.equal(image.status, 'completed');
  assert.equal(image.assetId, asset.id);
});
