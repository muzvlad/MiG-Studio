/**
 * Интеграционные тесты для Asset Processing API (SPEC-058, motion validation).
 *
 * Проверяют маршруты `asset-processing-routes.ts` через реальные Fastify
 * routes с тестовой конфигурацией и контролируемыми зависимостями.
 *
 * Покрывают:
 * - запрос на валидацию клипа с clipId;
 * - отсутствие обязательного параметра clipId;
 * - валидацию таймлайна с корректными сегментами;
 * - валидацию таймлайна с некорректными сегментами;
 * - обработку ошибок сервиса;
 * - использование shared motion-validation через сервисный слой.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  createHarness,
  inject,
  MUTATION_HEADERS,
} from './lib/backend-harness.mjs';

async function harnessFor(t) {
  const harness = await createHarness({
    ffmpegAvailability: {
      status: () => ({ available: true, checkedAt: 1, reason: null }),
      refresh: async () => ({ available: true, checkedAt: 1, reason: null }),
    },
  });
  t.after(async () => {
    await harness.cleanup();
  });
  return harness;
}

test('validate-clip: корректный запрос с clipId возвращает отчёт', async (t) => {
  const harness = await harnessFor(t);

  const response = await inject(harness, {
    method: 'GET',
    url: '/api/v1/animation-resolution/validate-clip?clipId=test-clip-1',
  });

  assert.equal(response.statusCode, 200, response.body);
  const body = response.json();
  assert.equal(typeof body.valid, 'boolean');
  assert.ok(typeof body.report === 'object' && body.report !== null);
  assert.equal(typeof body.report.status, 'string');
  assert.ok(['PASS', 'FAIL', 'WARN'].includes(body.report.status));
});

test('validate-clip: отсутствие clipId возвращает ошибку', async (t) => {
  const harness = await harnessFor(t);

  const response = await inject(harness, {
    method: 'GET',
    url: '/api/v1/animation-resolution/validate-clip',
  });

  assert.equal(response.statusCode, 200, response.body);
  const body = response.json();
  assert.equal(body.valid, false);
  assert.equal(body.error, 'clipId is required');
});

test('validate-clip: пустой clipId возвращает ошибку', async (t) => {
  const harness = await harnessFor(t);

  const response = await inject(harness, {
    method: 'GET',
    url: '/api/v1/animation-resolution/validate-clip?clipId=',
  });

  assert.equal(response.statusCode, 200, response.body);
  const body = response.json();
  assert.equal(body.valid, false);
  assert.equal(body.error, 'clipId is required');
});

test('validate-timeline: корректные сегменты возвращают валидный результат', async (t) => {
  const harness = await harnessFor(t);

  const response = await inject(harness, {
    method: 'POST',
    url: '/api/v1/animation-resolution/validate-timeline',
    headers: MUTATION_HEADERS,
    payload: {
      segments: [
        {
          document: {
            version: 1,
            durationMs: 2000,
            loop: true,
            tracks: [],
          },
          startMs: 0,
          endMs: 2000,
        },
      ],
    },
  });

  assert.equal(response.statusCode, 200, response.body);
  const body = response.json();
  assert.equal(typeof body.valid, 'boolean');
  assert.ok(Array.isArray(body.findings));
});

test('validate-timeline: сегмент с движением проходит валидацию', async (t) => {
  const harness = await harnessFor(t);

  const response = await inject(harness, {
    method: 'POST',
    url: '/api/v1/animation-resolution/validate-timeline',
    headers: MUTATION_HEADERS,
    payload: {
      segments: [
        {
          document: {
            version: 1,
            durationMs: 2000,
            loop: true,
            tracks: [
              {
                target: 'bone',
                role: 'arm_l',
                keyframes: [
                  { timeMs: 0, rotation: 0, offsetX: 0, offsetY: 0, scale: 1, opacity: 1, interpolation: 'linear' },
                  { timeMs: 1000, rotation: 10, offsetX: 0, offsetY: 0, scale: 1, opacity: 1, interpolation: 'linear' },
                ],
              },
            ],
          },
          startMs: 0,
          endMs: 2000,
        },
      ],
    },
  });

  assert.equal(response.statusCode, 200, response.body);
  const body = response.json();
  assert.equal(body.valid, true, `ожидалось valid=true, получены findings: ${body.findings.join(', ')}`);
});

test('validate-timeline: статичный клип без движения не проходит', async (t) => {
  const harness = await harnessFor(t);

  const response = await inject(harness, {
    method: 'POST',
    url: '/api/v1/animation-resolution/validate-timeline',
    headers: MUTATION_HEADERS,
    payload: {
      segments: [
        {
          document: {
            version: 1,
            durationMs: 2000,
            loop: false,
            tracks: [
              {
                target: 'bone',
                role: 'arm_l',
                keyframes: [
                  { timeMs: 0, rotation: 0, offsetX: 0, offsetY: 0, scale: 1, opacity: 1, interpolation: 'linear' },
                  { timeMs: 2000, rotation: 0, offsetX: 0, offsetY: 0, scale: 1, opacity: 1, interpolation: 'linear' },
                ],
              },
            ],
          },
          startMs: 0,
          endMs: 2000,
        },
      ],
    },
  });

  assert.equal(response.statusCode, 200, response.body);
  const body = response.json();
  assert.equal(body.valid, false);
  assert.ok(body.findings.length > 0, 'ожидались findings о нехватке движения');
});

test('validate-timeline: некорректное тело запроса отклоняется', async (t) => {
  const harness = await harnessFor(t);

  const response = await inject(harness, {
    method: 'POST',
    url: '/api/v1/animation-resolution/validate-timeline',
    headers: MUTATION_HEADERS,
    payload: { segments: 'not-an-array' },
  });

  assert.equal(response.statusCode, 422, response.body);
  const error = response.json();
  assert.equal(error.error.code, 'DOMAIN_VALIDATION_FAILED');
});

test('validate-timeline: отсутствие обязательного поля durationMs отклоняется', async (t) => {
  const harness = await harnessFor(t);

  const response = await inject(harness, {
    method: 'POST',
    url: '/api/v1/animation-resolution/validate-timeline',
    headers: MUTATION_HEADERS,
    payload: {
      segments: [
        {
          document: {
            version: 1,
            loop: true,
            tracks: [],
          },
          startMs: 0,
          endMs: 2000,
        },
      ],
    },
  });

  assert.equal(response.statusCode, 422, response.body);
});
