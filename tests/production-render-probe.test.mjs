/**
 * Доступность FFmpeg проверяется явно, а не в пути запроса (TC-18-05).
 *
 * Рендер сцены использует последний известный результат проверки: процесс
 * `ffmpeg -version` не запускается внутри HTTP-запроса. Проверка выполняется
 * по явной команде «Обновить» и при старте backend.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createHarness, inject, MUTATION_HEADERS, parseError } from './lib/backend-harness.mjs';

/** Собирает поддельный сервис доступности FFmpeg. */
function fakeFfmpeg(probeCalls) {
  let status = { available: false, checkedAt: null, reason: 'not_checked' };

  return {
    status: () => status,
    refresh: async () => {
      probeCalls.count += 1;
      status = { available: false, checkedAt: Date.now(), reason: 'not_found' };
      return status;
    },
  };
}

test('рендер отказывает без запуска внешнего процесса, пока движок не проверен', async (t) => {
  const probeCalls = { count: 0 };
  const harness = await createHarness({
    ffmpegAvailability: fakeFfmpeg(probeCalls),
  });
  t.after(async () => {
    await harness.cleanup();
  });

  const response = await inject(harness, {
    method: 'POST',
    url: '/api/v1/scenes/44444444-4444-4444-8444-444444444444/render',
    headers: MUTATION_HEADERS,
    payload: {},
  });

  assert.equal(response.statusCode, 409, response.body);
  const error = parseError(response);
  assert.equal(error.code, 'RENDER_ENGINE_UNAVAILABLE');
  assert.equal(error.details.reason, 'not_checked');
  assert.equal(probeCalls.count, 0, 'проверка движка не запускается в пути запроса');
});

test('статус движков обновляется только по явной команде', async (t) => {
  const probeCalls = { count: 0 };
  const harness = await createHarness({
    ffmpegAvailability: fakeFfmpeg(probeCalls),
  });
  t.after(async () => {
    await harness.cleanup();
  });

  const before = await inject(harness, { url: '/api/v1/production/engines' });
  assert.equal(before.statusCode, 200, before.body);
  assert.equal(before.json().ffmpeg.available, false);
  assert.equal(before.json().ffmpeg.checkedAt, null);
  assert.equal(before.json().ffmpeg.reason, 'not_checked');
  assert.equal(probeCalls.count, 0);

  const refreshed = await inject(harness, {
    method: 'POST',
    url: '/api/v1/production/engines/refresh',
    headers: MUTATION_HEADERS,
  });
  assert.equal(refreshed.statusCode, 200, refreshed.body);
  assert.equal(probeCalls.count, 1, 'проверка запускается только по явной команде');
  assert.equal(refreshed.json().ffmpeg.available, false);
  assert.notEqual(refreshed.json().ffmpeg.checkedAt, null);
  assert.equal(refreshed.json().ffmpeg.reason, 'not_found');

  const after = await inject(harness, { url: '/api/v1/production/engines' });
  assert.equal(after.statusCode, 200, after.body);
  assert.equal(probeCalls.count, 1, 'чтение статуса не запускает проверку');
  assert.equal(after.json().ffmpeg.reason, 'not_found');
});
