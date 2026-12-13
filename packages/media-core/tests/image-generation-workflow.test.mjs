/**
 * Тесты примитивов локальной генерации изображений.
 *
 * Проверяются две вещи, на которых держится этап 19 (TC-28-11…TC-28-12,
 * `docs/TEST_SPECIFICATION.md`, ISSUE-28):
 *
 * 1. **Workflow собирается правильно** — API-формат ComfyUI: числовые ключи
 *    узлов, связи через `[nodeId, outputIndex]`, все параметры sampling'а на
 *    своих местах. Студия не исполняет произвольный JSON пользователя, поэтому
 *    граф должен быть ровно один и заранее известный.
 * 2. **PNG проверяется строго** — сигнатура и размеры из IHDR. «Картинка
 *    другого разрешения» результатом генерации не считается.
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { test } from 'node:test';

const packageDistEntry = fileURLToPath(new URL('../dist/index.js', import.meta.url));

if (!existsSync(packageDistEntry)) {
  throw new Error(
    `пакет @mig-studio/media-core не собран: отсутствует ${packageDistEntry}. ` +
      'Выполните `npm run build --workspace @mig-studio/media-core`.',
  );
}

const mediaCore = await import(pathToFileURL(packageDistEntry).href);

/** Параметры встроенного workflow. */
function workflowInput(overrides = {}) {
  return {
    checkpointFileName: 'sdxl_base.safetensors',
    prompt: 'Уютная комната Геры',
    negativePrompt: 'размытость',
    width: 1024,
    height: 768,
    steps: 24,
    cfg: 7,
    seed: 42_000,
    samplerName: 'euler',
    scheduler: 'normal',
    ...overrides,
  };
}

/**
 * Собирает заголовок PNG заданного размера.
 *
 * Проверяется только IHDR: тесту достаточно сигнатуры и размеров, а целой
 * картинки он не декодирует.
 */
function createPng(width, height) {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const length = Buffer.alloc(4);
  length.writeUInt32BE(13, 0);
  const type = Buffer.from('IHDR', 'ascii');
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.writeUInt8(8, 8);
  ihdr.writeUInt8(2, 9);
  const checksum = Buffer.alloc(4);
  return Buffer.concat([signature, length, type, ihdr, checksum]);
}

test('TC-28-11: workflow собирается в API-формате ComfyUI', () => {
  const workflow = mediaCore.buildTextToImageWorkflow(workflowInput());

  assert.deepEqual(Object.keys(workflow).sort(), ['1', '2', '3', '4', '5', '6', '7']);
  assert.equal(workflow['1'].class_type, 'CheckpointLoaderSimple');
  assert.equal(workflow['1'].inputs.ckpt_name, 'sdxl_base.safetensors');
  assert.equal(workflow['2'].class_type, 'CLIPTextEncode');
  assert.equal(workflow['2'].inputs.text, 'Уютная комната Геры');
  assert.deepEqual(workflow['2'].inputs.clip, ['1', 1]);
  assert.equal(workflow['3'].inputs.text, 'размытость');
  assert.equal(workflow['4'].class_type, 'EmptyLatentImage');
  assert.equal(workflow['4'].inputs.width, 1024);
  assert.equal(workflow['4'].inputs.height, 768);
  assert.equal(workflow['4'].inputs.batch_size, 1);
  assert.equal(workflow['5'].class_type, 'KSampler');
  assert.equal(workflow['5'].inputs.seed, 42_000);
  assert.equal(workflow['5'].inputs.steps, 24);
  assert.equal(workflow['5'].inputs.cfg, 7);
  assert.equal(workflow['5'].inputs.sampler_name, 'euler');
  assert.equal(workflow['5'].inputs.scheduler, 'normal');
  assert.deepEqual(workflow['5'].inputs.model, ['1', 0]);
  assert.deepEqual(workflow['5'].inputs.positive, ['2', 0]);
  assert.deepEqual(workflow['5'].inputs.negative, ['3', 0]);
  assert.deepEqual(workflow['5'].inputs.latent_image, ['4', 0]);
  assert.equal(workflow['6'].class_type, 'VAEDecode');
  assert.deepEqual(workflow['6'].inputs.samples, ['5', 0]);
  assert.deepEqual(workflow['6'].inputs.vae, ['1', 2]);
  assert.equal(workflow['7'].class_type, 'PreviewImage');
  assert.deepEqual(workflow['7'].inputs.images, ['6', 0]);
});

test('TC-28-11: размер кадра приводится к кратному 8', () => {
  assert.equal(mediaCore.alignDimensionToMultipleOfEight(1023), 1016);
  assert.equal(mediaCore.alignDimensionToMultipleOfEight(1024), 1024);
  assert.equal(mediaCore.alignDimensionToMultipleOfEight(4), 8);
});

test('TC-28-12: PNG проверяется по сигнатуре и разрешению', () => {
  const png = createPng(1024, 768);

  assert.deepEqual(mediaCore.readPngDimensions(png), { width: 1024, height: 768 });
  mediaCore.assertPngDimensions(png, { width: 1024, height: 768 });
});

test('TC-28-12: файл не-PNG отклоняется', () => {
  const notPng = Buffer.from('Это не PNG, а текст.', 'utf8');

  assert.throws(() => mediaCore.readPngDimensions(notPng), mediaCore.InvalidPngError);
});

test('TC-28-12: PNG другого разрешения отклоняется', () => {
  const png = createPng(512, 512);

  assert.throws(
    () => mediaCore.assertPngDimensions(png, { width: 1024, height: 768 }),
    /не совпадает с заказанным/u,
  );
});

test('TC-28-11: адрес вне loopback отклоняется', () => {
  assert.equal(mediaCore.normalizeLoopbackEndpoint('http://127.0.0.1:8188'), 'http://127.0.0.1:8188');
  assert.equal(mediaCore.normalizeLoopbackEndpoint('http://localhost:8188/'), 'http://localhost:8188');
  assert.equal(mediaCore.normalizeLoopbackEndpoint('http://[::1]:8188'), 'http://[::1]:8188');
  assert.throws(
    () => mediaCore.normalizeLoopbackEndpoint('https://example.com'),
    mediaCore.NonLoopbackEndpointError,
  );
  assert.throws(
    () => mediaCore.normalizeLoopbackEndpoint('http://192.168.0.10:8188'),
    mediaCore.NonLoopbackEndpointError,
  );
});
