/**
 * Кэш движков озвучки инвалидируется по явной команде (TC-18-06).
 *
 * Сценарий: владелец установил Piper и нажал «Обновить». Статус движков должен
 * показать, что инструмент доступен, а последующее чтение — сохранить прежний
 * результат до следующего обновления.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { createHarness, inject, MUTATION_HEADERS, repoRoot } from './lib/backend-harness.mjs';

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

/** Поддельный запускатель процесса: отвечает успехом на любой вызов. */
function createFakeRunner() {
  const calls = [];
  return {
    calls,
    async run(command, args) {
      calls.push({ command, args });
      return {
        code: 0,
        signal: null,
        stdout: '1',
        stderr: '',
        timedOut: false,
        truncated: false,
      };
    },
  };
}

/** Поддельная доступность FFmpeg: внешний процесс не запускается. */
function createFakeFfmpeg() {
  let status = { available: true, checkedAt: Date.now(), reason: null };
  return {
    status: () => status,
    refresh: async () => status,
  };
}

test('после установки Piper обновление показывает доступный движок', async (t) => {
  const runner = createFakeRunner();
  const voice = productionModule.createVoiceGenerationService({
    repoRoot,
    runner,
    pythonCommandResolver: () => 'fake-python',
  });

  const harness = await createHarness({
    voiceGeneration: voice,
    ffmpegAvailability: createFakeFfmpeg(),
  });
  t.after(async () => {
    await harness.cleanup();
  });

  const before = await inject(harness, { url: '/api/v1/production/engines' });
  assert.equal(before.statusCode, 200, before.body);
  const beforePiper = before.json().tts.find((item) => item.provider === 'piper-python');
  assert.equal(beforePiper.available, false);
  assert.equal(beforePiper.reason, 'not_checked');
  assert.equal(beforePiper.checkedAt, null);

  const refreshed = await inject(harness, {
    method: 'POST',
    url: '/api/v1/production/engines/refresh',
    headers: MUTATION_HEADERS,
  });
  assert.equal(refreshed.statusCode, 200, refreshed.body);
  const afterPiper = refreshed.json().tts.find((item) => item.provider === 'piper-python');
  assert.equal(afterPiper.available, true);
  assert.equal(afterPiper.reason, null);
  assert.notEqual(afterPiper.checkedAt, null);

  // Повторное чтение не запускает проверку заново и сохраняет результат.
  const callsBeforeRead = runner.calls.length;
  const after = await inject(harness, { url: '/api/v1/production/engines' });
  assert.equal(after.statusCode, 200, after.body);
  const readPiper = after.json().tts.find((item) => item.provider === 'piper-python');
  assert.equal(readPiper.available, true);
  assert.equal(runner.calls.length, callsBeforeRead, 'чтение статуса не запускает процессы');
});
