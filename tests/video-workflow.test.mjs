/**
 * Тесты workflow Wan 2.2 TI2V-5B и проверки видеофайла (SPEC-012).
 *
 * Проверяются правила, которые иначе обнаружились бы только на реальном
 * прогоне GPU:
 *
 * 1. workflow — версионируемый API-граф: узлы и связи не меняются молча;
 * 2. совместимость с установленной версией ComfyUI проверяется по списку узлов
 *    до постановки задачи, а не в середине генерации;
 * 3. разрешение приводится к кратному 32, длина — к виду 1 + 4n: иначе Wan
 *    отклоняет latent;
 * 4. MP4 принимается только по содержимому: файл с верным расширением, но не
 *    являющийся MP4, отказом считается;
 * 5. отчёт `ffprobe` разбирается в сведения о видеопотоке.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  InvalidVideoError,
  WAN_REQUIRED_NODE_CLASSES,
  WAN_WORKFLOW_VERSION,
  alignDimensionToMultipleOfThirtyTwo,
  alignLengthToWanFrames,
  assertMp4Container,
  assertVideoStreamMatches,
  buildWanVideoWorkflow,
  checkWanWorkflowCompatibility,
  parseFfprobeReport,
  resolveVideoModelPaths,
} from '@mig-studio/media-core';

/** Параметры тестового workflow. */
const BASE_INPUT = {
  diffusionModelFileName: 'wan2.2_ti2v_5B_fp16.safetensors',
  textEncoderFileName: 'umt5_xxl_fp8_e4m3fn_scaled.safetensors',
  vaeFileName: 'wan2.2_vae.safetensors',
  prompt: 'Мирон и Гера гуляют по лесу',
  negativePrompt: 'размытость',
  width: 1280,
  height: 704,
  length: 121,
  fps: 24,
  steps: 20,
  cfg: 5,
  seed: 42,
  keyframeFileName: null,
  filenamePrefix: 'wan-video',
};

/** Читает узел графа. */
function node(workflow, id) {
  const value = workflow[id];
  assert.equal(typeof value, 'object', `узел ${id} отсутствует в графе`);
  return value;
}

test('SPEC-012: workflow Wan собирает официальный набор узлов', () => {
  const workflow = buildWanVideoWorkflow(BASE_INPUT);

  assert.equal(node(workflow, '37').class_type, 'UNETLoader');
  assert.equal(node(workflow, '48').class_type, 'ModelSamplingSD3');
  assert.equal(node(workflow, '3').class_type, 'KSampler');
  assert.equal(node(workflow, '38').class_type, 'CLIPLoader');
  assert.equal(node(workflow, '39').class_type, 'VAELoader');
  assert.equal(node(workflow, '55').class_type, 'Wan22ImageToVideoLatent');
  assert.equal(node(workflow, '8').class_type, 'VAEDecode');
  assert.equal(node(workflow, '57').class_type, 'CreateVideo');
  assert.equal(node(workflow, '58').class_type, 'SaveVideo');
});

test('SPEC-012: параметры официального workflow не искажаются сборкой', () => {
  const workflow = buildWanVideoWorkflow(BASE_INPUT);

  assert.deepEqual(node(workflow, '37').inputs, {
    unet_name: 'wan2.2_ti2v_5B_fp16.safetensors',
    weight_dtype: 'default',
  });
  assert.equal(node(workflow, '48').inputs.shift, 8);
  assert.deepEqual(node(workflow, '38').inputs, {
    clip_name: 'umt5_xxl_fp8_e4m3fn_scaled.safetensors',
    type: 'wan',
    device: 'default',
  });
  assert.deepEqual(node(workflow, '3').inputs, {
    model: ['48', 0],
    seed: 42,
    steps: 20,
    cfg: 5,
    sampler_name: 'uni_pc',
    scheduler: 'simple',
    positive: ['6', 0],
    negative: ['7', 0],
    latent_image: ['55', 0],
    denoise: 1,
  });
  assert.deepEqual(node(workflow, '55').inputs, {
    vae: ['39', 0],
    width: 1280,
    height: 704,
    length: 121,
    batch_size: 1,
  });
  assert.equal(node(workflow, '57').inputs.fps, 24);
  assert.deepEqual(node(workflow, '58').inputs, {
    video: ['57', 0],
    filename_prefix: 'wan-video',
    format: 'mp4',
    codec: 'h264',
  });
});

test('SPEC-012: режим i2v добавляет ключевой кадр и не меняет остальной граф', () => {
  const workflow = buildWanVideoWorkflow({ ...BASE_INPUT, keyframeFileName: 'keyframe.png' });

  assert.equal(node(workflow, '56').class_type, 'LoadImage');
  assert.equal(node(workflow, '56').inputs.image, 'keyframe.png');
  assert.equal(node(workflow, '55').inputs.start_image[0], '56');
});

test('SPEC-012: режим t2v не добавляет узел загрузки кадра', () => {
  const workflow = buildWanVideoWorkflow(BASE_INPUT);

  assert.equal(workflow['56'], undefined);
  assert.equal(node(workflow, '55').inputs.start_image, undefined);
});

test('SPEC-012: версия workflow положительная и стабильная', () => {
  assert.equal(WAN_WORKFLOW_VERSION, 1);
  assert.ok(WAN_REQUIRED_NODE_CLASSES.length > 0);
});

test('SPEC-012: отсутствующий узел ComfyUI обнаруживается до генерации', () => {
  const complete = Object.fromEntries(WAN_REQUIRED_NODE_CLASSES.map((name) => [name, {}]));
  const supported = checkWanWorkflowCompatibility(complete);
  assert.equal(supported.supported, true);
  assert.deepEqual([...supported.missingNodes], []);

  const incomplete = { ...complete };
  delete incomplete['Wan22ImageToVideoLatent'];
  const broken = checkWanWorkflowCompatibility(incomplete);
  assert.equal(broken.supported, false);
  assert.deepEqual([...broken.missingNodes], ['Wan22ImageToVideoLatent']);
});

test('SPEC-012: имя файла модели не может указать за пределы каталога', () => {
  const paths = resolveVideoModelPaths('C:\\comfy', {
    diffusionModelFileName: '..\\..\\evil.safetensors',
    textEncoderFileName: 'umt5.safetensors',
    vaeFileName: 'vae.safetensors',
  });
  assert.equal(paths, null);

  const valid = resolveVideoModelPaths('C:\\comfy', {
    diffusionModelFileName: 'wan.safetensors',
    textEncoderFileName: 'umt5.safetensors',
    vaeFileName: 'vae.safetensors',
  });
  assert.ok(valid !== null);
  assert.match(valid.diffusionModel, /models[\\/]diffusion_models[\\/]wan\.safetensors$/u);
  assert.match(valid.textEncoder, /models[\\/]text_encoders[\\/]umt5\.safetensors$/u);
  assert.match(valid.vae, /models[\\/]vae[\\/]vae\.safetensors$/u);
});

test('SPEC-012: разрешение приводится к кратному 32, длина — к виду 1 + 4n', () => {
  assert.equal(alignDimensionToMultipleOfThirtyTwo(1080), 1056);
  assert.equal(alignDimensionToMultipleOfThirtyTwo(1280), 1280);
  assert.equal(alignDimensionToMultipleOfThirtyTwo(704), 704);

  assert.equal(alignLengthToWanFrames(121), 121);
  assert.equal(alignLengthToWanFrames(120), 117);
  assert.equal(alignLengthToWanFrames(49), 49);
});

test('SPEC-012: MP4 принимается только по содержимому', () => {
  // Заголовок `ftyp` в том виде, в каком его пишет FFmpeg: размер блока 32.
  const header = Uint8Array.from([
    0x00, 0x00, 0x00, 0x20, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d,
    0x00, 0x00, 0x02, 0x00, 0x69, 0x73, 0x6f, 0x6d,
  ]);
  assert.doesNotThrow(() => assertMp4Container(header));

  // Размер блока `ftyp` варьируется: 24 байта тоже встречаются.
  const shortHeader = Uint8Array.from([
    0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d,
  ]);
  assert.doesNotThrow(() => assertMp4Container(shortHeader));

  assert.throws(() => assertMp4Container(Uint8Array.from([1, 2, 3])), InvalidVideoError);
  const notMp4 = Uint8Array.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x00,
  ]);
  assert.throws(() => assertMp4Container(notMp4), InvalidVideoError);
});

test('SPEC-012: видеопоток проверяется по разрешению и длительности', () => {
  const probe = {
    width: 1280,
    height: 704,
    fps: 24,
    frameCount: 121,
    durationSeconds: 5.04,
    codec: 'h264',
  };
  assert.doesNotThrow(() =>
    assertVideoStreamMatches(probe, { width: 1280, height: 704, durationSeconds: 5.04 }),
  );
  assert.throws(
    () => assertVideoStreamMatches(probe, { width: 640, height: 352, durationSeconds: 5.04 }),
    InvalidVideoError,
  );
  assert.throws(
    () => assertVideoStreamMatches(probe, { width: 1280, height: 704, durationSeconds: 2 }),
    InvalidVideoError,
  );
});

test('SPEC-012: отчёт ffprobe разбирается в сведения о видеопотоке', () => {
  const report = {
    streams: [
      { codec_type: 'audio', codec_name: 'aac' },
      {
        codec_type: 'video',
        codec_name: 'h264',
        width: 1280,
        height: 704,
        avg_frame_rate: '24/1',
        nb_frames: '121',
        duration: '5.041667',
      },
    ],
    format: { duration: '5.041667' },
  };

  const probe = parseFfprobeReport(report);
  assert.ok(probe !== null);
  assert.equal(probe.width, 1280);
  assert.equal(probe.height, 704);
  assert.equal(probe.fps, 24);
  assert.equal(probe.frameCount, 121);
  assert.equal(probe.codec, 'h264');
  assert.ok(Math.abs(probe.durationSeconds - 5.041667) < 0.001);

  assert.equal(parseFfprobeReport({ streams: [] }), null);
  assert.equal(parseFfprobeReport(null), null);
});
