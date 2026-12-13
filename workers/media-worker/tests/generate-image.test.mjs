/**
 * Тесты исполнителя генерации изображения в worker'е.
 *
 * Проверяется протокол работы с локальным сервером ComfyUI (TC-28-13…TC-28-14,
 * `docs/TEST_SPECIFICATION.md`, ISSUE-28):
 *
 * 1. задача ставит workflow, дожидается результата, скачивает PNG, проверяет
 *    его и записывает в temp-каталог попытки;
 * 2. сервер, отклонивший workflow узлами, приводит к отказу с кодом
 *    `GENERATION_FAILED`, а не к «пустому» результату.
 *
 * Проверка идёт против локального сервера-эмулятора ComfyUI: это проверка
 * протокола, а не заявление о работе на GPU.
 */
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { test } from 'node:test';

import { startComfyUiEmulator } from '../../../tests/lib/comfy-ui-emulator.mjs';

const workerDistEntry = fileURLToPath(new URL('../dist/generate-image.js', import.meta.url));

if (!existsSync(workerDistEntry)) {
  throw new Error(
    `worker не собран: отсутствует ${workerDistEntry}. ` +
      'Выполните `npm run build --workspace @mig-studio/media-worker`.',
  );
}

const { generateImage, GenerationFailure } = await import(pathToFileURL(workerDistEntry).href);

/** Снимок генерации для теста. */
function snapshot(overrides = {}) {
  return {
    version: 1,
    projectId: 'project-1',
    endpoint: 'http://127.0.0.1:8188',
    modelFileName: 'sdxl_base.safetensors',
    modelName: 'SDXL Base',
    modelVersion: '1.0',
    licenseId: 'creativeml-openrail-m',
    licenseSummary: 'Коммерческое использование разрешено',
    commercialUseStatus: 'approved',
    prompt: 'Уютная комната Геры',
    negativePrompt: 'размытость',
    width: 1024,
    height: 768,
    steps: 20,
    cfg: 7,
    seed: 42_000,
    samplerName: 'euler',
    scheduler: 'normal',
    category: 'backgrounds',
    assetName: 'Комната Геры, день',
    description: 'Задний план',
    filePrefix: 'generated',
    timeoutMs: 10_000,
    ...overrides,
  };
}

/** Создаёт временный каталог попытки. */
function createAttemptTemp() {
  return mkdtempSync(join(tmpdir(), 'mig-worker-generation-'));
}

/** Отправляет сообщения worker'а в пустую корзину. */
function noopSend() {}

test('TC-28-13: worker ставит workflow, скачивает PNG и пишет результат', async (t) => {
  const emulator = await startComfyUiEmulator({ width: 1024, height: 768 });
  t.after(async () => {
    await emulator.close();
  });

  const attemptTempPath = createAttemptTemp();
  const result = await generateImage({
    snapshot: snapshot({ endpoint: emulator.endpoint }),
    attemptTempPath,
    send: noopSend,
    isCancelled: () => false,
    pollIntervalMs: 5,
  });

  assert.equal(result.fileName, 'generated.png');
  assert.equal(result.absolutePath, join(attemptTempPath, 'generated.png'));
  assert.ok(existsSync(result.absolutePath), 'результат записан в temp-каталог попытки');
  assert.ok(result.bytes > 0);
  assert.equal(result.memoryReleased, true);

  // Workflow дошёл до сервера в API-формате ComfyUI.
  assert.equal(emulator.promptCount, 1);
  const workflow = emulator.lastWorkflow;
  assert.ok(workflow !== null, 'workflow передан серверу');
  assert.equal(workflow['1'].class_type, 'CheckpointLoaderSimple');
  assert.equal(workflow['1'].inputs.ckpt_name, 'sdxl_base.safetensors');
  assert.equal(workflow['5'].inputs.seed, 42_000);
  assert.equal(workflow['5'].inputs.steps, 20);

  // Память сервера освобождена: следующая тяжёлая задача не упрётся в VRAM.
  assert.equal(emulator.freeCount, 1);

  // Файл действительно PNG заказанного размера.
  const bytes = readFileSync(result.absolutePath);
  assert.deepEqual([...bytes.subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47]);
  assert.equal(bytes.readUInt32BE(16), 1024);
  assert.equal(bytes.readUInt32BE(20), 768);
});

test('TC-28-14: отклонение workflow узлами приводит к отказу', async (t) => {
  const emulator = await startComfyUiEmulator({
    nodeErrors: { '5': { errors: ['Sampler не найден'], details: '' } },
  });
  t.after(async () => {
    await emulator.close();
  });

  const attemptTempPath = createAttemptTemp();

  await assert.rejects(
    () =>
      generateImage({
        snapshot: snapshot({ endpoint: emulator.endpoint }),
        attemptTempPath,
        send: noopSend,
        isCancelled: () => false,
        pollIntervalMs: 5,
      }),
    (error) => {
      assert.ok(error instanceof GenerationFailure);
      assert.equal(error.code, 'GENERATION_FAILED');
      assert.match(error.message, /узлы: 5/u);
      return true;
    },
  );

  assert.equal(emulator.freeCount, 0, 'при отказе память не освобождается: результата нет');
});

test('TC-28-14: адрес вне loopback отклоняется до обращения к сети', async (t) => {
  const emulator = await startComfyUiEmulator();
  t.after(async () => {
    await emulator.close();
  });

  await assert.rejects(
    () =>
      generateImage({
        snapshot: snapshot({ endpoint: 'https://example.com' }),
        attemptTempPath: createAttemptTemp(),
        send: noopSend,
        isCancelled: () => false,
      }),
    (error) => {
      assert.ok(error instanceof GenerationFailure);
      assert.equal(error.code, 'GENERATION_ENDPOINT_NOT_LOCAL');
      return true;
    },
  );

  assert.equal(emulator.promptCount, 0, 'к облачному адресу запрос не отправлен');
});

test('TC-28-14: PNG другого разрешения отклоняется', async (t) => {
  const emulator = await startComfyUiEmulator({ width: 1024, height: 768, wrongSize: true });
  t.after(async () => {
    await emulator.close();
  });

  await assert.rejects(
    () =>
      generateImage({
        snapshot: snapshot({ endpoint: emulator.endpoint }),
        attemptTempPath: createAttemptTemp(),
        send: noopSend,
        isCancelled: () => false,
        pollIntervalMs: 5,
      }),
    (error) => {
      assert.ok(error instanceof GenerationFailure);
      assert.equal(error.code, 'GENERATION_FAILED');
      assert.match(error.message, /не совпадает с заказанным/u);
      return true;
    },
  );
});
