/**
 * Тесты реестра моделей локальной генерации.
 *
 * Проверяется то, из-за чего реестр и существует (TC-28-01…TC-28-05,
 * `docs/TEST_SPECIFICATION.md`, ISSUE-28):
 *
 * 1. модель проходит путь `draft → approved → archived`;
 * 2. имя и версия модели уникальны в пределах проекта;
 * 3. модель одного проекта не видна другому проекту;
 * 4. глобальная модель доступна всем проектам;
 * 5. лицензионный gate закрывает генерацию для неутверждённой модели и для
 *    модели, чья лицензия не разрешает использование.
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

/** Создаёт harness и гарантирует очистку после теста. */
async function harnessFor(t) {
  const harness = await createHarness();
  t.after(async () => {
    await harness.cleanup();
  });
  return harness;
}

/** Тело регистрации модели. */
function modelBody(overrides = {}) {
  return {
    name: 'SDXL Base',
    provider: 'comfyui',
    version: '1.0',
    modelFileName: 'sdxl_base.safetensors',
    licenseId: 'creativeml-openrail-m',
    licenseSummary: 'Коммерческое использование разрешено',
    sourceUrl: 'https://huggingface.co/stabilityai/sdxl-base-1.0',
    commercialUseStatus: 'approved',
    status: 'draft',
    ...overrides,
  };
}

/** Регистрирует модель в проекте. */
async function createModel(harness, projectId, body = {}) {
  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${projectId}/generation/models`,
    headers: MUTATION_HEADERS,
    payload: modelBody(body),
  });
  return response;
}

test('TC-28-01: модель проходит путь draft → approved → archived', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  const created = await createModel(harness, project.id);
  assert.equal(created.statusCode, 201, created.body);
  const model = created.json();
  assert.equal(model.status, 'draft');
  assert.equal(model.provider, 'comfyui');
  assert.equal(model.projectId, project.id);
  assert.equal(model.commercialUseStatus, 'approved');
  assert.equal(model.availability, 'unknown', 'каталог ComfyUI не задан: доступность неизвестна');

  const approved = await inject(harness, {
    method: 'POST',
    url: `/api/v1/generation/models/${model.id}/approve`,
    headers: MUTATION_HEADERS,
    payload: {},
  });
  assert.equal(approved.statusCode, 200, approved.body);
  assert.equal(approved.json().status, 'approved');

  const archived = await inject(harness, {
    method: 'POST',
    url: `/api/v1/generation/models/${model.id}/archive`,
    headers: MUTATION_HEADERS,
    payload: {},
  });
  assert.equal(archived.statusCode, 200, archived.body);
  assert.equal(archived.json().status, 'archived');

  const list = await inject(harness, {
    method: 'GET',
    url: `/api/v1/projects/${project.id}/generation/models`,
  });
  assert.equal(list.statusCode, 200, list.body);
  assert.equal(list.json().items.length, 1);
  assert.equal(list.json().items[0].status, 'archived');
});

test('TC-28-02: имя и версия модели уникальны в проекте', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  const first = await createModel(harness, project.id);
  assert.equal(first.statusCode, 201, first.body);

  const second = await createModel(harness, project.id);
  assert.equal(second.statusCode, 422, second.body);
  assert.equal(parseError(second).code, 'DOMAIN_VALIDATION_FAILED');

  // Другая версия — другая модель: ограничение на пару «имя + версия».
  const other = await createModel(harness, project.id, { version: '2.0' });
  assert.equal(other.statusCode, 201, other.body);
});

test('TC-28-03: модель одного проекта не видна другому проекту', async (t) => {
  const harness = await harnessFor(t);
  const first = await createProject(harness, { name: 'Первый' });
  const second = await createProject(harness, { name: 'Второй' });

  const created = await createModel(harness, first.id);
  assert.equal(created.statusCode, 201, created.body);

  const list = await inject(harness, {
    method: 'GET',
    url: `/api/v1/projects/${second.id}/generation/models`,
  });
  assert.equal(list.statusCode, 200, list.body);
  assert.equal(list.json().items.length, 0, 'модель чужого проекта не показывается');
});

test('TC-28-04: глобальная модель доступна всем проектам', async (t) => {
  const harness = await harnessFor(t);
  const first = await createProject(harness, { name: 'Первый' });
  const second = await createProject(harness, { name: 'Второй' });

  const created = await inject(harness, {
    method: 'POST',
    url: '/api/v1/generation/models',
    headers: MUTATION_HEADERS,
    payload: modelBody({ projectId: null }),
  });
  assert.equal(created.statusCode, 201, created.body);
  assert.equal(created.json().projectId, null);

  for (const project of [first, second]) {
    const list = await inject(harness, {
      method: 'GET',
      url: `/api/v1/projects/${project.id}/generation/models?includeGlobal=true`,
    });
    assert.equal(list.statusCode, 200, list.body);
    assert.equal(list.json().items.length, 1, 'глобальная модель видна проекту');
  }
});

test('TC-28-05: лицензионный gate закрывает генерацию', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  const draft = await createModel(harness, project.id);
  assert.equal(draft.statusCode, 201, draft.body);
  const draftModel = draft.json();

  const notApproved = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${project.id}/generation/images`,
    headers: MUTATION_HEADERS,
    payload: {
      modelId: draftModel.id,
      prompt: 'Комната Геры',
      name: 'Комната',
    },
  });
  assert.equal(notApproved.statusCode, 422, notApproved.body);
  assert.equal(parseError(notApproved).code, 'GENERATION_MODEL_NOT_APPROVED');

  // Утверждённая модель с ограниченной лицензией — тоже отказ.
  await inject(harness, {
    method: 'POST',
    url: `/api/v1/generation/models/${draftModel.id}/approve`,
    headers: MUTATION_HEADERS,
    payload: {},
  });
  await inject(harness, {
    method: 'PATCH',
    url: `/api/v1/generation/models/${draftModel.id}`,
    headers: MUTATION_HEADERS,
    payload: { commercialUseStatus: 'review_required' },
  });

  const restricted = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${project.id}/generation/images`,
    headers: MUTATION_HEADERS,
    payload: {
      modelId: draftModel.id,
      prompt: 'Комната Геры',
      name: 'Комната',
    },
  });
  assert.equal(restricted.statusCode, 422, restricted.body);
  assert.equal(parseError(restricted).code, 'GENERATION_MODEL_LICENSE_RESTRICTED');
});

test('TC-28-05: модель другого проекта недоступна для генерации', async (t) => {
  const harness = await harnessFor(t);
  const first = await createProject(harness, { name: 'Первый' });
  const second = await createProject(harness, { name: 'Второй' });

  const created = await createModel(harness, first.id);
  assert.equal(created.statusCode, 201, created.body);
  const model = created.json();

  await inject(harness, {
    method: 'POST',
    url: `/api/v1/generation/models/${model.id}/approve`,
    headers: MUTATION_HEADERS,
    payload: {},
  });

  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${second.id}/generation/images`,
    headers: MUTATION_HEADERS,
    payload: {
      modelId: model.id,
      prompt: 'Комната Геры',
      name: 'Комната',
    },
  });
  assert.equal(response.statusCode, 409, response.body);
  assert.equal(parseError(response).code, 'CROSS_PROJECT_REFERENCE');
});

test('TC-28-01: правка черновика модели сохраняется', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  const created = await createModel(harness, project.id);
  const model = created.json();

  const updated = await inject(harness, {
    method: 'PATCH',
    url: `/api/v1/generation/models/${model.id}`,
    headers: MUTATION_HEADERS,
    payload: { version: '1.5', licenseSummary: 'Уточнённые условия' },
  });
  assert.equal(updated.statusCode, 200, updated.body);
  assert.equal(updated.json().version, '1.5');
  assert.equal(updated.json().licenseSummary, 'Уточнённые условия');
});
