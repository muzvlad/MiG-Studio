/**
 * Выбранная голосовая модель не подменяется системным голосом (TC-18-07).
 *
 * Для детского мультсериала другой голос персонажа — брак, а не деградация:
 * если выбранная модель недоступна, синтез отказывает с понятным кодом, а
 * системный голос используется только по явному выбору «любой голос».
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { pathToFileURL } from 'node:url';

import { repoRoot } from './lib/backend-harness.mjs';

const productionEntry = join(
  repoRoot,
  'apps',
  'backend',
  'dist',
  'modules',
  'production',
  'index.js',
);

const productionModule = await import(pathToFileURL(productionEntry).href);

/** Пишет тихий WAV-файл заданной длительности. */
function writeSilentWav(path, durationMs = 1_000) {
  const sampleRate = 8_000;
  const dataSize = Math.round((sampleRate * durationMs) / 1_000);
  const buffer = Buffer.alloc(44 + dataSize);
  buffer.write('RIFF', 0, 'ascii');
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8, 'ascii');
  buffer.write('fmt ', 12, 'ascii');
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate, 28);
  buffer.writeUInt16LE(1, 32);
  buffer.writeUInt16LE(8, 34);
  buffer.write('data', 36, 'ascii');
  buffer.writeUInt32LE(dataSize, 40);
  writeFileSync(path, buffer);
}

/** Поддельный запускатель процесса. */
function createFakeRunner(handler) {
  const calls = [];
  return {
    calls,
    async run(command, args, options = {}) {
      calls.push({ command, args, options });
      return handler({ command, args, options });
    },
  };
}

test('выбранная модель при недоступном Piper отказывает TTS_ENGINE_UNAVAILABLE', async () => {
  const runner = createFakeRunner(() => ({
    code: 1,
    signal: null,
    stdout: '',
    stderr: 'No module named piper',
    timedOut: false,
    truncated: false,
  }));

  const voice = productionModule.createVoiceGenerationService({
    repoRoot,
    runner,
    pythonCommandResolver: () => 'fake-python',
  });

  const outputPath = join(tmpdir(), `mig-voice-test-unavailable-${Date.now()}.wav`);
  await assert.rejects(
    () =>
      voice.generate({
        text: 'Привет!',
        language: 'ru_RU',
        modelSelected: true,
        modelPath: 'C:/voices/hero/model.onnx',
        outputPath,
      }),
    (error) => {
      assert.equal(error.code, 'TTS_ENGINE_UNAVAILABLE');
      assert.equal(error.details.requestedModel, 'model.onnx');
      assert.ok(Array.isArray(error.details.engines));
      return true;
    },
  );

  const piperCalls = runner.calls.filter((call) => call.command === 'fake-python');
  assert.ok(piperCalls.length > 0, 'Piper проверяется перед синтезом');
  assert.equal(
    runner.calls.some((call) =>
      call.args.some((argument) => argument.includes('SetOutputToWaveFile')),
    ),
    false,
    'системный голос не синтезирует реплику вместо выбранной модели',
  );
});

test('при явном выборе «любой голос» синтез идёт через системный синтезатор', async (t) => {
  const outputPath = join(tmpdir(), `mig-voice-test-sapi-${Date.now()}.wav`);

  const runner = createFakeRunner(({ command, options }) => {
    if (command === 'powershell.exe' && options.env?.MIG_SAPI_OUTPUT !== undefined) {
      // Системный синтезатор пишет WAV по пути из окружения.
      writeSilentWav(options.env.MIG_SAPI_OUTPUT, 1_200);
    }
    return {
      code: 0,
      signal: null,
      stdout: '1',
      stderr: '',
      timedOut: false,
      truncated: false,
    };
  });

  const voice = productionModule.createVoiceGenerationService({
    repoRoot,
    runner,
    pythonCommandResolver: () => null,
  });

  t.after(() => {
    // Файл результата — тестовая артефактура: убираем её после проверки.
    rmSync(outputPath, { force: true });
  });

  const result = await voice.generate({
    text: 'Привет!',
    language: 'ru_RU',
    modelSelected: false,
    modelPath: null,
    outputPath,
  });

  assert.equal(result.provider, 'sapi');
  assert.ok(result.durationMs > 0, 'длительность измерена по созданному файлу');
  assert.ok(
    runner.calls.some((call) => call.command === 'powershell.exe'),
    'системный синтезатор действительно запускался',
  );
});
