/**
 * Тесты постановки генерации изображения.
 *
 * Проверяются правила, которые защищают локальность и целостность снимка
 * (TC-28-06…TC-28-10, `docs/TEST_SPECIFICATION.md`, ISSUE-28):
 *
 * 1. endpoint вне loopback отклоняется — студия не обращается к облаку;
 * 2. недоступный ComfyUI отклоняется с понятной причиной;
 * 3. отсутствующий файл чекпойнта отклоняется до постановки задачи;
 * 4. задача получает снимок, собранный backend'ом: клиент не может подменить
 *    workflow, модель, промпт, seed или адрес;
 * 5. клиент не может поставить `generate_image` напрямую через общий API задач.
 */
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import {
  createHarness,
  createProject,
  inject,
  MUTATION_HEADERS,
  parseError,
  selectRow,
} from './lib/backend-harness.mjs';

/** Создаёт harness с подменённой проверкой локального сервера. */
async function harnessFor(t, probe) {
  const harness = await createHarness(
    probe === undefined ? {} : { generationServerProbe: probe },
  );
  t.after(async () => {
    await harness.cleanup();
  });
  return harness;
}

/** Проверка сервера: отвечает. */
function availableProbe() {
  return async () => ({ available: true, reason: null, httpStatus: 200 });
}

/** Проверка сервера: не отвечает. */
function unavailableProbe(reason = 'not_reachable') {
  return async () => ({ available: false, reason, httpStatus: null });
}

/** Регистрирует и утверждает модель проекта. */
async function createApprovedModel(harness, projectId, body = {}) {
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
      ...body,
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

/** Тело запроса генерации. */
function requestBody(modelId, body = {}) {
  return {
    modelId,
    prompt: 'Уютная комната Геры',
    negativePrompt: 'размытость',
    width: 1024,
    height: 768,
    steps: 20,
    cfg: 7,
    seed: null,
    samplerName: 'euler',
    scheduler: 'normal',
    category: 'backgrounds',
    name: 'Комната Геры, день',
    description: 'Задний план',
    ...body,
  };
}

test('TC-28-06: адрес вне loopback не записывается в настройки', async (t) => {
  const harness = await harnessFor(t, availableProbe());

  const settings = await inject(harness, {
    method: 'PUT',
    url: '/api/v1/generation/settings',
    headers: MUTATION_HEADERS,
    payload: { endpoint: 'https://example.com' },
  });
  assert.equal(settings.statusCode, 422, settings.body);
  assert.equal(parseError(settings).code, 'GENERATION_ENDPOINT_NOT_LOCAL');

  const read = await inject(harness, {
    method: 'GET',
    url: '/api/v1/generation/settings',
  });
  assert.equal(read.statusCode, 200, read.body);
  assert.equal(
    read.json().endpoint,
    'http://127.0.0.1:8188',
    'нелокальный адрес не сохранён: студия осталась на loopback',
  );
});

test('TC-28-06: нелокальный адрес в окружении отклоняется при генерации', async (t) => {
  // Адрес может прийти из переменной окружения мимо интерфейса: такая
  // конфигурация тоже обязана быть отвергнута, а не использована.
  const previous = process.env.MIG_COMFYUI_ENDPOINT;
  process.env.MIG_COMFYUI_ENDPOINT = 'https://example.com';
  t.after(() => {
    if (previous === undefined) {
      delete process.env.MIG_COMFYUI_ENDPOINT;
    } else {
      process.env.MIG_COMFYUI_ENDPOINT = previous;
    }
  });

  const harness = await harnessFor(t, availableProbe());
  const project = await createProject(harness);
  const model = await createApprovedModel(harness, project.id);

  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${project.id}/generation/images`,
    headers: MUTATION_HEADERS,
    payload: requestBody(model.id),
  });
  assert.equal(response.statusCode, 422, response.body);
  assert.equal(parseError(response).code, 'GENERATION_ENDPOINT_NOT_LOCAL');
});

test('TC-28-06: адрес loopback принимается', async (t) => {
  const harness = await harnessFor(t, availableProbe());
  const project = await createProject(harness);
  const model = await createApprovedModel(harness, project.id);

  const settings = await inject(harness, {
    method: 'PUT',
    url: '/api/v1/generation/settings',
    headers: MUTATION_HEADERS,
    payload: { endpoint: 'http://127.0.0.1:8188/' },
  });
  assert.equal(settings.statusCode, 200, settings.body);
  assert.equal(settings.json().endpoint, 'http://127.0.0.1:8188');
});

test('TC-28-07: недоступный ComfyUI отклоняется с причиной', async (t) => {
  const harness = await harnessFor(t, unavailableProbe('not_reachable'));
  const project = await createProject(harness);
  const model = await createApprovedModel(harness, project.id);

  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${project.id}/generation/images`,
    headers: MUTATION_HEADERS,
    payload: requestBody(model.id),
  });
  assert.equal(response.statusCode, 409, response.body);
  const error = parseError(response);
  assert.equal(error.code, 'GENERATION_ENDPOINT_UNAVAILABLE');
  assert.equal(error.details.reason, 'not_reachable');
});

test('TC-28-07: состояние сервера показывает причину недоступности', async (t) => {
  const harness = await harnessFor(t, unavailableProbe('timeout'));
  const project = await createProject(harness);

  const response = await inject(harness, {
    method: 'GET',
    url: `/api/v1/projects/${project.id}/generation/status`,
  });
  assert.equal(response.statusCode, 200, response.body);
  const status = response.json();
  assert.equal(status.available, false);
  assert.equal(status.reason, 'timeout');
  assert.equal(status.endpoint, 'http://127.0.0.1:8188');
  assert.deepEqual(status.checkpoints, []);
});

test('TC-28-08: отсутствующий файл модели отклоняется до постановки задачи', async (t) => {
  const harness = await harnessFor(t, availableProbe());
  const project = await createProject(harness);
  const model = await createApprovedModel(harness, project.id);

  // Каталог ComfyUI указан, но файла модели в нём нет.
  const root = join(harness.temporary.storageRoot, 'comfyui');
  mkdirSync(join(root, 'models', 'checkpoints'), { recursive: true });

  const settings = await inject(harness, {
    method: 'PUT',
    url: '/api/v1/generation/settings',
    headers: MUTATION_HEADERS,
    payload: { root },
  });
  assert.equal(settings.statusCode, 200, settings.body);

  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${project.id}/generation/images`,
    headers: MUTATION_HEADERS,
    payload: requestBody(model.id),
  });
  assert.equal(response.statusCode, 409, response.body);
  assert.equal(parseError(response).code, 'GENERATION_MODEL_FILE_MISSING');

  const count = selectRow(
    harness,
    "SELECT COUNT(*) AS count FROM jobs WHERE type = 'generate_image'",
  );
  assert.equal(count.count, 0, 'задача не ставится, если файл модели отсутствует');
});

test('TC-28-08: найденный файл модели проходит проверку', async (t) => {
  const harness = await harnessFor(t, availableProbe());
  const project = await createProject(harness);
  const model = await createApprovedModel(harness, project.id);

  const root = join(harness.temporary.storageRoot, 'comfyui');
  mkdirSync(join(root, 'models', 'checkpoints'), { recursive: true });
  writeFileSync(join(root, 'models', 'checkpoints', 'sdxl_base.safetensors'), 'веса');

  await inject(harness, {
    method: 'PUT',
    url: '/api/v1/generation/settings',
    headers: MUTATION_HEADERS,
    payload: { root },
  });

  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${project.id}/generation/images`,
    headers: MUTATION_HEADERS,
    payload: requestBody(model.id),
  });
  assert.equal(response.statusCode, 202, response.body);
});

test('TC-28-09: задача получает снимок, собранный backend\'ом', async (t) => {
  const harness = await harnessFor(t, availableProbe());
  const project = await createProject(harness);
  const model = await createApprovedModel(harness, project.id);

  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${project.id}/generation/images`,
    headers: MUTATION_HEADERS,
    payload: requestBody(model.id, { seed: 12_345 }),
  });
  assert.equal(response.statusCode, 202, response.body);
  const enqueued = response.json();
  assert.equal(enqueued.status, 'queued');
  assert.equal(enqueued.width, 1024);
  assert.equal(enqueued.height, 768);
  assert.equal(enqueued.seed, 12_345);

  const job = selectRow(harness, 'SELECT * FROM jobs WHERE id = ?', enqueued.jobId);
  assert.ok(job !== undefined);
  assert.equal(job.type, 'generate_image');
  assert.equal(job.project_id, project.id);

  const snapshot = JSON.parse(job.input_json);
  assert.equal(snapshot.version, 1);
  assert.equal(snapshot.endpoint, 'http://127.0.0.1:8188');
  assert.equal(snapshot.modelFileName, 'sdxl_base.safetensors');
  // Имя модели приводится к нижнему регистру: уникальность «имя + версия»
  // не должна зависеть от того, как пользователь набрал регистр.
  assert.equal(snapshot.modelName, 'sdxl base');
  assert.equal(snapshot.licenseId, 'creativeml-openrail-m');
  assert.equal(snapshot.commercialUseStatus, 'approved');
  assert.equal(snapshot.prompt, 'Уютная комната Геры');
  assert.equal(snapshot.seed, 12_345);
  assert.equal(snapshot.category, 'backgrounds');
  assert.equal(snapshot.assetName, 'Комната Геры, день');
  assert.equal(snapshot.filePrefix, 'generated');
});

test('TC-28-09: клиент не может подменить снимок', async (t) => {
  const harness = await harnessFor(t, availableProbe());
  const project = await createProject(harness);
  const model = await createApprovedModel(harness, project.id);

  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${project.id}/generation/images`,
    headers: MUTATION_HEADERS,
    payload: requestBody(model.id, {
      // Клиент пытается задать собственные служебные поля.
      endpoint: 'https://example.com',
      modelFileName: 'evil.safetensors',
      workflow: { '1': { class_type: 'Custom' } },
    }),
  });
  assert.equal(response.statusCode, 422, response.body);

  const count = selectRow(
    harness,
    "SELECT COUNT(*) AS count FROM jobs WHERE type = 'generate_image'",
  );
  assert.equal(count.count, 0);
});

test('TC-28-09: seed выбирается студией, если клиент его не задал', async (t) => {
  const harness = await harnessFor(t, availableProbe());
  const project = await createProject(harness);
  const model = await createApprovedModel(harness, project.id);

  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${project.id}/generation/images`,
    headers: MUTATION_HEADERS,
    payload: requestBody(model.id, { seed: null }),
  });
  assert.equal(response.statusCode, 202, response.body);
  const enqueued = response.json();
  assert.ok(Number.isInteger(enqueued.seed));
  assert.ok(enqueued.seed >= 0 && enqueued.seed <= 4_294_967_295);

  const job = selectRow(harness, 'SELECT input_json FROM jobs WHERE id = ?', enqueued.jobId);
  assert.equal(JSON.parse(job.input_json).seed, enqueued.seed);
});

test('TC-28-10: клиент не может поставить generate_image напрямую', async (t) => {
  const harness = await harnessFor(t, availableProbe());
  const project = await createProject(harness);

  const response = await inject(harness, {
    method: 'POST',
    url: '/api/v1/jobs',
    headers: MUTATION_HEADERS,
    payload: {
      type: 'generate_image',
      projectId: project.id,
      payload: { endpoint: 'https://example.com' },
    },
  });
  assert.equal(response.statusCode, 422, response.body);
  assert.equal(parseError(response).code, 'DOMAIN_VALIDATION_FAILED');

  const count = selectRow(
    harness,
    "SELECT COUNT(*) AS count FROM jobs WHERE type = 'generate_image'",
  );
  assert.equal(count.count, 0);
});

test('TC-28-10: список генераций проекта показывает задачу', async (t) => {
  const harness = await harnessFor(t, availableProbe());
  const project = await createProject(harness);
  const model = await createApprovedModel(harness, project.id);

  const enqueued = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${project.id}/generation/images`,
    headers: MUTATION_HEADERS,
    payload: requestBody(model.id, { seed: 777 }),
  });
  assert.equal(enqueued.statusCode, 202, enqueued.body);

  const list = await inject(harness, {
    method: 'GET',
    url: `/api/v1/projects/${project.id}/generation/images`,
  });
  assert.equal(list.statusCode, 200, list.body);
  const items = list.json().items;
  assert.equal(items.length, 1);
  assert.equal(items[0].jobId, enqueued.json().jobId);
  assert.equal(items[0].status, 'queued');
  assert.equal(items[0].assetName, 'Комната Геры, день');
  assert.equal(items[0].seed, 777);
  assert.equal(items[0].assetId, null, 'материал ещё не создан');
});
