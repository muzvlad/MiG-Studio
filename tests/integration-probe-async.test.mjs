/**
 * Проверка внешних инструментов не блокирует сервер (TC-18-01…TC-18-03).
 *
 * Сценарий: пользователь нажал «Обновить» в настройках инструментов. Проверка
 * идёт параллельно, укладывается в общий дедлайн и не мешает соседним
 * запросам: event loop студии обслуживает HTTP и планировщик задач.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  createHarness,
  inject,
  MUTATION_HEADERS,
  repoRoot,
} from './lib/backend-harness.mjs';

const integrationsEntry = join(
  repoRoot,
  'apps',
  'backend',
  'dist',
  'modules',
  'integrations',
  'index.js',
);

const integrationsModule = await import(pathToFileURL(integrationsEntry).href);

test('refresh интеграций идёт параллельно и не блокирует соседние запросы', async (t) => {
  const windows = [];
  const harness = await createHarness({
    integrationRefreshDeadlineMs: 2_000,
    integrationProbe: async (key) => {
      const startedAt = Date.now();
      await new Promise((resolve) => setTimeout(resolve, 60));
      windows.push({ key, startedAt, finishedAt: Date.now() });
      return {
        status: 'available',
        version: '1.0.0',
        message: 'Инструмент доступен.',
        details: { detected: true },
      };
    },
  });
  t.after(async () => {
    await harness.cleanup();
  });

  const startedAt = Date.now();
  let refreshSettled = false;
  const refreshPromise = inject(harness, {
    method: 'POST',
    url: '/api/v1/integrations/status/refresh',
    headers: MUTATION_HEADERS,
  }).finally(() => {
    refreshSettled = true;
  });

  // Соседний запрос обслуживается, пока идёт проверка инструментов.
  const health = await inject(harness, { url: '/api/v1/health' });
  const healthAt = Date.now();
  assert.equal(health.statusCode, 200);
  assert.equal(
    refreshSettled,
    false,
    'соседний запрос ждал завершения проверки инструментов',
  );

  const refresh = await refreshPromise;
  assert.equal(refresh.statusCode, 200, refresh.body);

  assert.equal(windows.length, 5, 'проверяются все пять инструментов');
  assert.ok(
    healthAt - startedAt < 150,
    `соседний запрос ждал завершения проверки: ${healthAt - startedAt} мс`,
  );

  // Проверки идут параллельно: все инструменты проверены в одном интервале.
  // Последовательный обход занял бы не меньше 5 × 60 мс.
  const firstStart = Math.min(...windows.map((window) => window.startedAt));
  const lastFinish = Math.max(...windows.map((window) => window.finishedAt));
  assert.ok(
    lastFinish - firstStart < 150,
    `проверка инструментов шла последовательно: ${lastFinish - firstStart} мс`,
  );

  const items = refresh.json().items;
  assert.equal(items.length, 5);
  for (const item of items) {
    assert.equal(item.status, 'available', item.key);
    assert.ok(item.lastCheckedAt !== null, item.key);
  }
});

test('инструмент, не отвечающий вовсегда, получает статус unavailable с причиной timeout', async (t) => {
  const harness = await createHarness({
    integrationRefreshDeadlineMs: 150,
    // Проверка голосовых движков запускает Python и занимает больше секунды:
    // измерять её здесь не нужно, сценарий проверяет дедлайн проверки
    // инструментов. Статус движков проверяется отдельно.
    voiceGeneration: {
      probe: async () => [],
      status: async () => [],
      refresh: async () => [],
      lastCheckedAt: () => null,
      generate: async () => {
        throw new Error('генерация голоса не используется в этом сценарии');
      },
    },
    integrationProbe: async (key) => {
      if (key === 'ffmpeg') {
        // Инструмент не отвечает никогда: запрос не должен зависать.
        return new Promise(() => {});
      }
      return {
        status: 'available',
        version: null,
        message: 'Инструмент доступен.',
        details: { detected: true },
      };
    },
  });
  t.after(async () => {
    await harness.cleanup();
  });

  const startedAt = Date.now();
  const response = await inject(harness, {
    method: 'POST',
    url: '/api/v1/integrations/status/refresh',
    headers: MUTATION_HEADERS,
  });
  const elapsed = Date.now() - startedAt;

  assert.equal(response.statusCode, 200, response.body);
  assert.ok(elapsed < 2_000, `refresh ждал слишком долго: ${elapsed} мс`);

  const ffmpeg = response.json().items.find((item) => item.key === 'ffmpeg');
  assert.equal(ffmpeg.status, 'unavailable');
  assert.equal(ffmpeg.details.reason, 'timeout');
  assert.ok(
    ffmpeg.lastCheckedAt !== null,
    'проверка была предпринята — отметка времени заполняется',
  );
});

test('пути инструментов читаются один раз за вызов refresh', async (t) => {
  const harness = await createHarness();
  t.after(async () => {
    await harness.cleanup();
  });

  let settingsReads = 0;
  const service = integrationsModule.createIntegrationService({
    client: harness.temporary.connection.client,
    integrations: integrationsModule.createIntegrationRepository(),
    settings: {
      getJson() {
        settingsReads += 1;
        return {};
      },
    },
    clock: harness.clock,
    repoRoot,
    probe: async () => ({
      status: 'available',
      version: null,
      message: 'Инструмент доступен.',
      details: {},
    }),
  });
  service.ensureRegistered();

  await service.refresh();
  assert.equal(settingsReads, 1, 'tool_paths читается один раз на весь вызов');

  await service.refresh(['ffmpeg', 'piper']);
  assert.equal(settingsReads, 2, 'повторный вызов читает пути ещё раз');
});
