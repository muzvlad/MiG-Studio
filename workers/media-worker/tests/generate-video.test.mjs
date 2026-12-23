/**
 * Тесты исполнителя генерации видео в worker'е (SPEC-012).
 *
 * Проверяется протокол работы с локальным сервером ComfyUI:
 *
 * 1. ключевой кадр загружается в каталог `input`, а имя файла берётся из
 *    ответа сервера: при конфликте имён ComfyUI дописывает суффикс, и
 *    подставленное имя привело бы к отказу workflow;
 * 2. workflow Wan ставится в API-формате ComfyUI и дожидается результата;
 * 3. MP4 скачивается и проверяется по содержимому: сигнатура контейнера и
 *    `ffprobe` (разрешение и длительность);
 * 4. отмена прерывает конкретную попытку через `POST /interrupt`;
 * 5. адрес вне loopback отклоняется до обращения к сети;
 * 6. VRAM освобождается и после успешного результата, и после отказа;
 * 7. ошибка выполнения промпта и завершение без видеофайла отклоняются сразу,
 *    а не после истечения таймаута ожидания.
 *
 * Проверка идёт против локального сервера-эмулятора ComfyUI: это проверка
 * протокола, а не заявление о работе Wan на GPU.
 */
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { test } from 'node:test';

import { startComfyUiVideoEmulator } from '../../../tests/lib/comfy-ui-video-emulator.mjs';
import { loadMediaTools } from '../../../tests/lib/production-harness.mjs';

const workerDistEntry = fileURLToPath(new URL('../dist/generate-video.js', import.meta.url));

if (!existsSync(workerDistEntry)) {
  throw new Error(
    `worker не собран: отсутствует ${workerDistEntry}. ` +
      'Выполните `npm run build --workspace @mig-studio/media-worker`.',
  );
}

const { generateVideo, VideoGenerationFailure } = await import(
  pathToFileURL(workerDistEntry).href
);

/** Снимок генерации видео для теста. */
function snapshot(overrides = {}) {
  return {
    version: 1,
    workflowVersion: 1,
    projectId: 'project-1',
    sceneId: 'scene-1',
    endpoint: 'http://127.0.0.1:8188',
    modelId: 'model-1',
    modelName: 'Wan 2.2 TI2V 5B',
    modelVersion: '5B',
    diffusionModelFileName: 'wan2.2_ti2v_5B_fp16.safetensors',
    textEncoderFileName: 'umt5_xxl_fp8_e4m3fn_scaled.safetensors',
    vaeFileName: 'wan2.2_vae.safetensors',
    licenseId: 'apache-2.0',
    licenseSummary: 'Коммерческое использование разрешено',
    commercialUseStatus: 'approved',
    mode: 'i2v',
    prompt: 'Мирон и Гера гуляют по лесу',
    negativePrompt: 'размытость',
    width: 1280,
    height: 704,
    length: 24,
    fps: 24,
    steps: 20,
    cfg: 5,
    seed: 42_000,
    samplerName: 'uni_pc',
    scheduler: 'simple',
    shift: 8,
    keyframe: null,
    filePrefix: 'wan-video',
    timeoutMs: 30_000,
    ...overrides,
  };
}

/** Создаёт временный каталог попытки. */
function createAttemptTemp() {
  return mkdtempSync(join(tmpdir(), 'mig-worker-video-'));
}

/**
 * Готовит storage с ключевым кадром.
 *
 * @returns {{storageRoot: string, keyframe: {assetId: string, fileName: string, storedPath: string}}}
 */
function createStorageWithKeyframe() {
  const storageRoot = mkdtempSync(join(tmpdir(), 'mig-worker-video-storage-'));
  const storedPath = 'assets/project-1/scene-1/frame.png';
  const absolutePath = join(storageRoot, ...storedPath.split('/'));
  mkdirSync(join(absolutePath, '..'), { recursive: true });
  writeFileSync(absolutePath, Buffer.from([0x89, 0x50, 0x4e, 0x47]), 'binary');
  return {
    storageRoot,
    keyframe: { assetId: 'asset-1', fileName: 'frame.png', storedPath },
  };
}

/** Отправляет сообщения worker'а в пустую корзину. */
function noopSend() {}

test('SPEC-012: worker загружает ключевой кадр и скачивает проверенный MP4', async (t) => {
  const tools = await loadMediaTools();
  if (tools.ffmpeg === null || tools.ffprobe === null) {
    t.skip('FFmpeg не установлен: проверка медиафайла неприменима');
    return;
  }

  const emulator = await startComfyUiVideoEmulator({
    width: 1280,
    height: 704,
    durationSeconds: 1,
    uploadName: 'frame (1).png',
  });
  t.after(async () => {
    await emulator.close();
  });

  const { storageRoot, keyframe } = createStorageWithKeyframe();
  const attemptTempPath = createAttemptTemp();

  const result = await generateVideo({
    snapshot: snapshot({ endpoint: emulator.endpoint, keyframe }),
    attemptTempPath,
    storageRoot,
    send: noopSend,
    isCancelled: () => false,
    pollIntervalMs: 5,
  });

  assert.equal(result.fileName, 'wan-video.mp4');
  assert.equal(result.absolutePath, join(attemptTempPath, 'wan-video.mp4'));
  assert.ok(existsSync(result.absolutePath), 'результат записан в temp-каталог попытки');
  assert.ok(result.bytes > 0);
  assert.equal(result.memoryReleased, true);

  // Ключевой кадр загружен в каталог `input` локального сервера.
  assert.equal(emulator.uploadCount, 1);
  assert.equal(emulator.lastUploadFileName, 'frame.png');

  // Workflow дошёл до сервера в API-формате ComfyUI.
  assert.equal(emulator.promptCount, 1);
  const workflow = emulator.lastWorkflow;
  assert.ok(workflow !== null, 'workflow передан серверу');
  assert.equal(workflow['37'].class_type, 'UNETLoader');
  assert.equal(workflow['55'].class_type, 'Wan22ImageToVideoLatent');
  assert.equal(workflow['58'].class_type, 'SaveVideo');
  assert.equal(workflow['3'].inputs.sampler_name, 'uni_pc');
  assert.equal(workflow['3'].inputs.scheduler, 'simple');

  // Имя файла кадра берётся из ответа сервера: ComfyUI дописал суффикс.
  assert.equal(workflow['56'].inputs.image, 'frame (1).png');
  assert.deepEqual(workflow['55'].inputs.start_image, ['56', 0]);

  // Память сервера освобождена: следующая тяжёлая задача не упрётся в VRAM.
  assert.equal(emulator.freeCount, 1);
});

test('SPEC-012: отмена прерывает конкретную попытку', async (t) => {
  const tools = await loadMediaTools();
  if (tools.ffmpeg === null || tools.ffprobe === null) {
    t.skip('FFmpeg не установлен: проверка медиафайла неприменима');
    return;
  }

  const emulator = await startComfyUiVideoEmulator({ width: 1280, height: 704 });
  t.after(async () => {
    await emulator.close();
  });

  const { storageRoot, keyframe } = createStorageWithKeyframe();

  await assert.rejects(
    () =>
      generateVideo({
        snapshot: snapshot({ endpoint: emulator.endpoint, keyframe }),
        attemptTempPath: createAttemptTemp(),
        storageRoot,
        send: noopSend,
        isCancelled: () => true,
        pollIntervalMs: 5,
      }),
    (error) => {
      assert.ok(error instanceof VideoGenerationFailure);
      assert.equal(error.code, 'CANCELLED');
      return true;
    },
  );

  assert.equal(emulator.promptCount, 0, 'отменённая задача не ставится в очередь');
});

test('SPEC-012: отмена во время генерации прерывает запущенный промпт', async (t) => {
  const tools = await loadMediaTools();
  if (tools.ffmpeg === null || tools.ffprobe === null) {
    t.skip('FFmpeg не установлен: проверка медиафайла неприменима');
    return;
  }

  const emulator = await startComfyUiVideoEmulator({ width: 1280, height: 704 });
  t.after(async () => {
    await emulator.close();
  });

  const { storageRoot, keyframe } = createStorageWithKeyframe();

  // Отмена приходит после постановки промпта: первый запрос проверки отмены
  // проходит, второй — уже во время ожидания результата.
  let checks = 0;
  await assert.rejects(
    () =>
      generateVideo({
        snapshot: snapshot({ endpoint: emulator.endpoint, keyframe }),
        attemptTempPath: createAttemptTemp(),
        storageRoot,
        send: noopSend,
        isCancelled: () => {
          checks += 1;
          return checks > 1;
        },
        pollIntervalMs: 5,
      }),
    (error) => {
      assert.ok(error instanceof VideoGenerationFailure);
      assert.equal(error.code, 'CANCELLED');
      return true;
    },
  );

  assert.equal(emulator.promptCount, 1, 'промпт был поставлен до отмены');
  assert.equal(emulator.interruptCount, 1, 'выполняющийся промпт должен быть прерван');
  assert.equal(
    emulator.lastInterruptPromptId,
    'prompt-1',
    'прерывается именно текущая попытка, а не последняя вообще',
  );
});

test('SPEC-012: отклонение workflow узлами приводит к отказу', async (t) => {
  const emulator = await startComfyUiVideoEmulator({
    nodeErrors: { '55': { errors: ['Wan22ImageToVideoLatent не найден'], details: '' } },
  });
  t.after(async () => {
    await emulator.close();
  });

  const { storageRoot, keyframe } = createStorageWithKeyframe();

  await assert.rejects(
    () =>
      generateVideo({
        snapshot: snapshot({ endpoint: emulator.endpoint, keyframe }),
        attemptTempPath: createAttemptTemp(),
        storageRoot,
        send: noopSend,
        isCancelled: () => false,
        pollIntervalMs: 5,
      }),
    (error) => {
      assert.ok(error instanceof VideoGenerationFailure);
      assert.equal(error.code, 'VIDEO_FAILED');
      assert.match(error.message, /узлы: 55/u);
      return true;
    },
  );

  assert.equal(
    emulator.freeCount,
    1,
    'при отказе память освобождается: повторная попытка начнётся с чистой VRAM',
  );
});

test('SPEC-012: ошибка выполнения в ComfyUI приводит к быстрому отказу', async (t) => {
  const emulator = await startComfyUiVideoEmulator({
    executionError: {
      prompt_id: 'prompt-1',
      node_id: '3',
      node_type: 'KSampler',
      exception_type: 'torch.cuda.OutOfMemoryError',
      exception_message: 'CUDA out of memory. Tried to allocate 2.00 GiB',
    },
  });
  t.after(async () => {
    await emulator.close();
  });

  const { storageRoot, keyframe } = createStorageWithKeyframe();

  await assert.rejects(
    () =>
      generateVideo({
        snapshot: snapshot({ endpoint: emulator.endpoint, keyframe }),
        attemptTempPath: createAttemptTemp(),
        storageRoot,
        send: noopSend,
        isCancelled: () => false,
        pollIntervalMs: 5,
      }),
    (error) => {
      assert.ok(error instanceof VideoGenerationFailure);
      assert.equal(error.code, 'VIDEO_FAILED');
      assert.match(error.message, /KSampler/u);
      assert.match(error.message, /CUDA out of memory/u);
      return true;
    },
  );

  assert.ok(
    emulator.historyPolls <= 2,
    `ожидался быстрый отказ, но история опрашивалась ${emulator.historyPolls} раз`,
  );
  assert.equal(emulator.freeCount, 1, 'после отказа память освобождена');
});

test('SPEC-012: завершение промпта без видеофайла отклоняется сразу', async (t) => {
  const emulator = await startComfyUiVideoEmulator({ withoutVideo: true });
  t.after(async () => {
    await emulator.close();
  });

  const { storageRoot, keyframe } = createStorageWithKeyframe();

  await assert.rejects(
    () =>
      generateVideo({
        snapshot: snapshot({ endpoint: emulator.endpoint, keyframe }),
        attemptTempPath: createAttemptTemp(),
        storageRoot,
        send: noopSend,
        isCancelled: () => false,
        pollIntervalMs: 5,
      }),
    (error) => {
      assert.ok(error instanceof VideoGenerationFailure);
      assert.equal(error.code, 'VIDEO_FAILED');
      assert.match(error.message, /видеофайл не создан/u);
      return true;
    },
  );

  assert.ok(
    emulator.historyPolls <= 2,
    `ожидался быстрый отказ, но история опрашивалась ${emulator.historyPolls} раз`,
  );
});

test('SPEC-012: адрес вне loopback отклоняется до обращения к сети', async (t) => {
  const emulator = await startComfyUiVideoEmulator();
  t.after(async () => {
    await emulator.close();
  });

  await assert.rejects(
    () =>
      generateVideo({
        snapshot: snapshot({ endpoint: 'https://example.com' }),
        attemptTempPath: createAttemptTemp(),
        storageRoot: createStorageWithKeyframe().storageRoot,
        send: noopSend,
        isCancelled: () => false,
      }),
    (error) => {
      assert.ok(error instanceof VideoGenerationFailure);
      assert.equal(error.code, 'VIDEO_ENDPOINT_NOT_LOCAL');
      return true;
    },
  );

  assert.equal(emulator.promptCount, 0, 'к облачному адресу запрос не отправлен');
});

test('SPEC-012: файл не-MP4 отклоняется как негодный результат', async (t) => {
  const emulator = await startComfyUiVideoEmulator({
    videoBytes: Buffer.from('не MP4', 'utf8'),
  });
  t.after(async () => {
    await emulator.close();
  });

  const { storageRoot, keyframe } = createStorageWithKeyframe();

  await assert.rejects(
    () =>
      generateVideo({
        snapshot: snapshot({ endpoint: emulator.endpoint, keyframe }),
        attemptTempPath: createAttemptTemp(),
        storageRoot,
        send: noopSend,
        isCancelled: () => false,
        pollIntervalMs: 5,
      }),
    (error) => {
      assert.ok(error instanceof VideoGenerationFailure);
      assert.equal(error.code, 'VIDEO_FAILED');
      return true;
    },
  );
});
