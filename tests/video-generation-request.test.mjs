/**
 * Тесты постановки локальной генерации видео (SPEC-012).
 *
 * Проверяются правила, которые защищают целостность снимка и локальность
 * видеодвижка:
 *
 * 1. видеомодель нельзя утвердить, пока файлы набора не проверены по размеру и
 *    SHA-256: недокачанный файл ComfyUI принимает в очередь и падает уже на
 *    середине генерации;
 * 2. неутверждённая модель и модель с ограниченной лицензией не принимаются;
 * 3. задача получает снимок, собранный backend'ом: клиент не может подменить
 *    workflow, файлы модели, промпт, seed, разрешение или адрес;
 * 4. ключевой кадр режима `i2v` — фон композиции сцены, и клиент не может
 *    подменить его чужим материалом;
 * 5. вариант создаётся вместе с задачей и получает решение пользователя;
 * 6. клиент не может поставить `generate_video` напрямую через общий API задач.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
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
import { createPng } from './lib/png.mjs';
import { multipartBody } from './lib/production-harness.mjs';

/** Проверка сервера: отвечает. */
function availableProbe() {
  return async () => ({ available: true, reason: null, httpStatus: 200 });
}

/** Проверка сервера: не отвечает. */
function unavailableProbe(reason = 'not_reachable') {
  return async () => ({ available: false, reason, httpStatus: null });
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

/** Создаёт harness с подменёнными проверками видеодвижка. */
async function harnessFor(t, options = {}) {
  const harness = await createHarness({
    generationServerProbe: options.probe ?? availableProbe(),
    videoObjectInfoReader: options.objectInfoReader ?? (async () => supportedObjectInfo()),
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
  const path = join(root, ...component.directory, component.fileName);
  const content = Buffer.from(`содержимое ${component.fileName}`, 'utf8');
  return {
    fileName: component.fileName,
    sizeBytes: content.byteLength,
    sha256: createHash('sha256').update(content).digest('hex'),
  };
}

/** Регистрирует видеомодель по подготовленному каталогу ComfyUI. */
async function createVideoModel(harness, root, components, body = {}) {
  const response = await inject(harness, {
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
      ...body,
    },
  });
  assert.equal(response.statusCode, 201, response.body);
  return response.json();
}

/** Утверждает видеомодель. */
async function approveVideoModel(harness, modelId) {
  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/video/models/${modelId}/approve`,
    headers: MUTATION_HEADERS,
    payload: {},
  });
  assert.equal(response.statusCode, 200, response.body);
  return response.json();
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
async function importAsset(harness, projectId, name, content, category = 'backgrounds') {
  const { body, boundary } = multipartBody([
    { name, content, contentType: 'image/png' },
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

/** Готовит проект, эпизод, сцену и фон композиции. */
async function prepareScene(harness) {
  const project = await createProject(harness);
  const episode = await createEpisode(harness, project.id);
  const scene = await createScene(harness, episode.id);
  const background = await importAsset(
    harness,
    project.id,
    'Лес.png',
    createPng(64, 36),
    'backgrounds',
  );
  await saveBackgroundComposition(harness, scene.id, background.id);
  return { project, episode, scene, background };
}

/** Тело запроса генерации видео. */
function requestBody(modelId, body = {}) {
  return {
    modelId,
    sceneId: '00000000-0000-4000-8000-000000000000',
    mode: 'i2v',
    keyframeAssetId: null,
    prompt: 'Мирон и Гера гуляют по лесу',
    negativePrompt: 'размытость',
    profile: 'production',
    seed: null,
    ...body,
  };
}

test('SPEC-012: видеомодель не утверждается, пока файлы набора не проверены', async (t) => {
  const harness = await harnessFor(t);
  const { root, components } = createComfyUiRoot();
  writeToolPaths(harness, { comfyui_root: root, comfyui_endpoint: 'http://127.0.0.1:8188' });

  const model = await createVideoModel(harness, root, components);

  // Файл текстового энкодера удалён: набор неполон, и утверждать нечего.
  const { rmSync } = await import('node:fs');
  rmSync(join(root, 'models', 'text_encoders', components[1].fileName));

  const approved = await inject(harness, {
    method: 'POST',
    url: `/api/v1/video/models/${model.id}/approve`,
    headers: MUTATION_HEADERS,
    payload: {},
  });
  assert.equal(approved.statusCode, 409, approved.body);
  assert.equal(parseError(approved).code, 'VIDEO_MODEL_FILES_INVALID');

  const stored = selectRow(harness, 'SELECT status FROM video_models WHERE id = ?', model.id);
  assert.equal(stored.status, 'draft', 'непроверенная модель не должна быть утверждена');
});

test('SPEC-012: модель с ограниченной лицензией не принимается к генерации', async (t) => {
  const harness = await harnessFor(t);
  const { root, components } = createComfyUiRoot();
  writeToolPaths(harness, { comfyui_root: root, comfyui_endpoint: 'http://127.0.0.1:8188' });

  const model = await createVideoModel(harness, root, components, {
    commercialUseStatus: 'review_required',
  });
  await approveVideoModel(harness, model.id);

  const { scene } = await prepareScene(harness);
  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${scene.projectId}/video/generations`,
    headers: MUTATION_HEADERS,
    payload: requestBody(model.id, { sceneId: scene.id }),
  });
  assert.equal(response.statusCode, 422, response.body);
  assert.equal(parseError(response).code, 'VIDEO_MODEL_LICENSE_RESTRICTED');
});

test('SPEC-012: недоступный видеодвижок отклоняется с понятной причиной', async (t) => {
  const harness = await harnessFor(t, { probe: unavailableProbe() });
  const { root, components } = createComfyUiRoot();
  writeToolPaths(harness, { comfyui_root: root, comfyui_endpoint: 'http://127.0.0.1:8188' });

  const model = await createVideoModel(harness, root, components);
  await approveVideoModel(harness, model.id);

  const { scene } = await prepareScene(harness);
  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${scene.projectId}/video/generations`,
    headers: MUTATION_HEADERS,
    payload: requestBody(model.id, { sceneId: scene.id }),
  });
  assert.equal(response.statusCode, 409, response.body);
  assert.equal(parseError(response).code, 'VIDEO_ENDPOINT_UNAVAILABLE');
});

test('SPEC-012: несовместимый ComfyUI отклоняется до постановки задачи', async (t) => {
  const harness = await harnessFor(t, {
    objectInfoReader: async () => {
      const info = supportedObjectInfo();
      delete info['Wan22ImageToVideoLatent'];
      return info;
    },
  });
  const { root, components } = createComfyUiRoot();
  writeToolPaths(harness, { comfyui_root: root, comfyui_endpoint: 'http://127.0.0.1:8188' });

  const model = await createVideoModel(harness, root, components);
  await approveVideoModel(harness, model.id);

  const { scene } = await prepareScene(harness);
  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${scene.projectId}/video/generations`,
    headers: MUTATION_HEADERS,
    payload: requestBody(model.id, { sceneId: scene.id }),
  });
  assert.equal(response.statusCode, 409, response.body);
  assert.equal(parseError(response).code, 'VIDEO_WORKFLOW_UNAVAILABLE');
});

test('SPEC-012: режим i2v требует фон композиции сцены', async (t) => {
  const harness = await harnessFor(t);
  const { root, components } = createComfyUiRoot();
  writeToolPaths(harness, { comfyui_root: root, comfyui_endpoint: 'http://127.0.0.1:8188' });

  const model = await createVideoModel(harness, root, components);
  await approveVideoModel(harness, model.id);

  const project = await createProject(harness);
  const episode = await createEpisode(harness, project.id);
  const scene = await createScene(harness, episode.id);

  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${project.id}/video/generations`,
    headers: MUTATION_HEADERS,
    payload: requestBody(model.id, { sceneId: scene.id }),
  });
  assert.equal(response.statusCode, 422, response.body);
  assert.equal(parseError(response).code, 'VIDEO_KEYFRAME_MISSING');
});

test('SPEC-012: генерация ставит задачу со снимком, собранным backend', async (t) => {
  const harness = await harnessFor(t);
  const { root, components } = createComfyUiRoot();
  writeToolPaths(harness, { comfyui_root: root, comfyui_endpoint: 'http://127.0.0.1:8188' });

  const model = await createVideoModel(harness, root, components);
  await approveVideoModel(harness, model.id);

  const { project, scene, background } = await prepareScene(harness);

  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${project.id}/video/generations`,
    headers: MUTATION_HEADERS,
    payload: requestBody(model.id, { sceneId: scene.id, seed: 12345 }),
  });
  assert.equal(response.statusCode, 202, response.body);
  const enqueued = response.json();

  assert.equal(enqueued.width, 1280);
  assert.equal(enqueued.height, 704);
  assert.equal(enqueued.length, 121);
  assert.equal(enqueued.fps, 24);
  assert.equal(enqueued.seed, 12345);
  assert.equal(enqueued.profile, 'production');
  assert.equal(enqueued.mode, 'i2v');

  const job = selectRow(harness, 'SELECT * FROM jobs WHERE id = ?', enqueued.jobId);
  assert.equal(job.type, 'generate_video');
  assert.equal(job.project_id, project.id);
  assert.equal(job.scene_id, scene.id);

  const snapshot = JSON.parse(job.input_json);
  assert.equal(snapshot.workflowVersion, 1);
  assert.equal(snapshot.endpoint, 'http://127.0.0.1:8188');
  assert.equal(snapshot.diffusionModelFileName, components[0].fileName);
  assert.equal(snapshot.textEncoderFileName, components[1].fileName);
  assert.equal(snapshot.vaeFileName, components[2].fileName);
  assert.equal(snapshot.samplerName, 'uni_pc');
  assert.equal(snapshot.scheduler, 'simple');
  assert.equal(snapshot.shift, 8);
  assert.equal(snapshot.steps, 20);
  assert.equal(snapshot.cfg, 5);
  assert.equal(snapshot.seed, 12345);
  assert.equal(snapshot.keyframe.assetId, background.id);
  assert.equal(snapshot.keyframe.storedPath, background.storedPath);

  const variant = selectRow(harness, 'SELECT * FROM video_variants WHERE id = ?', enqueued.variantId);
  assert.ok(variant, 'вариант видео должен быть создан вместе с задачей');
  assert.equal(variant.job_id, enqueued.jobId);
  assert.equal(variant.decision, 'pending');
  assert.equal(variant.scene_id, scene.id);
  assert.equal(variant.asset_id, null);
  assert.equal(variant.length, 121);
});

test('SPEC-012: клиент не может подменить ключевой кадр', async (t) => {
  const harness = await harnessFor(t);
  const { root, components } = createComfyUiRoot();
  writeToolPaths(harness, { comfyui_root: root, comfyui_endpoint: 'http://127.0.0.1:8188' });

  const model = await createVideoModel(harness, root, components);
  await approveVideoModel(harness, model.id);

  const { project, scene } = await prepareScene(harness);
  const чужой = await importAsset(harness, project.id, 'Другой.png', createPng(16, 16), 'props');

  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${project.id}/video/generations`,
    headers: MUTATION_HEADERS,
    payload: requestBody(model.id, { sceneId: scene.id, keyframeAssetId: чужой.id }),
  });
  assert.equal(response.statusCode, 422, response.body);
  assert.equal(parseError(response).code, 'VIDEO_KEYFRAME_MISMATCH');
});

test('SPEC-012: решение пользователя фиксируется в варианте', async (t) => {
  const harness = await harnessFor(t);
  const { root, components } = createComfyUiRoot();
  writeToolPaths(harness, { comfyui_root: root, comfyui_endpoint: 'http://127.0.0.1:8188' });

  const model = await createVideoModel(harness, root, components);
  await approveVideoModel(harness, model.id);

  const { project, scene } = await prepareScene(harness);
  const enqueued = (
    await inject(harness, {
      method: 'POST',
      url: `/api/v1/projects/${project.id}/video/generations`,
      headers: MUTATION_HEADERS,
      payload: requestBody(model.id, { sceneId: scene.id }),
    })
  ).json();

  const accepted = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${project.id}/video/variants/${enqueued.variantId}/decision`,
    headers: MUTATION_HEADERS,
    payload: { decision: 'accepted' },
  });
  assert.equal(accepted.statusCode, 200, accepted.body);
  assert.equal(accepted.json().decision, 'accepted');

  const rejected = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${project.id}/video/variants/${enqueued.variantId}/decision`,
    headers: MUTATION_HEADERS,
    payload: { decision: 'rejected' },
  });
  assert.equal(rejected.statusCode, 200, rejected.body);
  assert.equal(rejected.json().decision, 'rejected');

  const list = await inject(harness, {
    method: 'GET',
    url: `/api/v1/projects/${project.id}/video/variants?sceneId=${scene.id}`,
  });
  assert.equal(list.statusCode, 200, list.body);
  assert.equal(list.json().items.length, 1);
  assert.equal(list.json().items[0].decision, 'rejected');
});

test('SPEC-012: клиент не может поставить generate_video напрямую', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  const response = await inject(harness, {
    method: 'POST',
    url: '/api/v1/jobs',
    headers: MUTATION_HEADERS,
    payload: {
      type: 'generate_video',
      projectId: project.id,
      payload: { endpoint: 'https://example.com' },
    },
  });
  assert.equal(response.statusCode, 422, response.body);
  assert.equal(parseError(response).code, 'DOMAIN_VALIDATION_FAILED');

  const count = selectRow(
    harness,
    "SELECT COUNT(*) AS count FROM jobs WHERE type = 'generate_video'",
  );
  assert.equal(count.count, 0, 'задача не должна была появиться в очереди');
});

test('SPEC-012: состояние видеодвижка показывает поддержку workflow', async (t) => {
  const harness = await harnessFor(t);
  const { root } = createComfyUiRoot();
  writeToolPaths(harness, { comfyui_root: root, comfyui_endpoint: 'http://127.0.0.1:8188' });

  const response = await inject(harness, {
    method: 'GET',
    url: '/api/v1/video/status',
  });
  assert.equal(response.statusCode, 200, response.body);
  const status = response.json();
  assert.equal(status.available, true);
  assert.equal(status.endpoint, 'http://127.0.0.1:8188');
  assert.equal(status.rootConfigured, true);
  assert.equal(status.workflowSupported, true);
  assert.deepEqual(status.missingNodes, []);
  assert.equal(status.workflowVersion, 1);
});
