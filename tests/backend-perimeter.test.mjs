/**
 * Matrix-тесты browser HTTP perimeter (уровень 1, Fastify.inject).
 *
 * Покрывают TC-16-01…TC-16-09, TC-16-14 и применимую часть TC-02-01…TC-02-11.
 * Результаты inject-тестов не являются доказательством поведения настоящего
 * браузера: browser-level проверки TC-16-10…TC-16-13 остаются на этапах 6, 10
 * и 11 (архитектура §14.3.2).
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { test } from 'node:test';

import {
  createHarness,
  countRows,
  DEFAULT_DEV_ORIGINS,
  DEFAULT_HOST,
  inject,
  parseError,
  repoRoot,
} from './lib/backend-harness.mjs';

/** Создаёт harness и гарантирует очистку после теста. */
async function harnessFor(t, options) {
  const harness = await createHarness(options);
  t.after(async () => {
    await harness.cleanup();
  });
  return harness;
}

/** Регистрирует изменяющий тестовый маршрут и считает вызовы обработчика. */
function registerMutationRoute(harness) {
  const counters = { calls: 0 };
  harness.app.post('/api/v1/test/mutation', async () => {
    counters.calls += 1;
    return { ok: true };
  });
  return counters;
}

test('TC-16-09: подменённый Host отклоняется до маршрутизации', async (t) => {
  const harness = await harnessFor(t);

  const response = await inject(harness, {
    url: '/api/v1/health',
    headers: { host: 'attacker.example:3210' },
  });

  assert.equal(response.statusCode, 403);
  assert.equal(parseError(response).code, 'HOST_NOT_ALLOWED');
});

test('TC-02-02/TC-02-07: Host с чужим портом отклоняется', async (t) => {
  const harness = await harnessFor(t);

  const wrongPort = await inject(harness, {
    url: '/api/v1/health',
    headers: { host: '127.0.0.1:9999' },
  });
  assert.equal(wrongPort.statusCode, 403);
  assert.equal(parseError(wrongPort).code, 'HOST_NOT_ALLOWED');

  // Явно настроенный dev-frontend входит в allowlist `Host` со своим портом.
  const devHost = await inject(harness, {
    url: '/api/v1/health',
    headers: { host: 'localhost:5173' },
  });
  assert.equal(devHost.statusCode, 200);

  // Порт из allowlist'а не подставляется автоматически.
  const wrongDevPort = await inject(harness, {
    url: '/api/v1/health',
    headers: { host: 'localhost:5174' },
  });
  assert.equal(wrongDevPort.statusCode, 403);
  assert.equal(parseError(wrongDevPort).code, 'HOST_NOT_ALLOWED');
});

test('TC-02-02: Host dev-frontend отклоняется, если dev-origin не настроен', async (t) => {
  const harness = await harnessFor(t, { devOrigins: [] });

  const response = await inject(harness, {
    url: '/api/v1/health',
    headers: { host: 'localhost:5173' },
  });

  assert.equal(response.statusCode, 403);
  assert.equal(parseError(response).code, 'HOST_NOT_ALLOWED');
});

test('TC-16-01: Origin: null отклоняется и не вызывает обработчик', async (t) => {
  const harness = await harnessFor(t);
  const counters = registerMutationRoute(harness);

  const response = await inject(harness, {
    method: 'POST',
    url: '/api/v1/test/mutation',
    headers: { origin: 'null', 'x-mig-request': '1' },
  });

  assert.equal(response.statusCode, 403);
  assert.equal(parseError(response).code, 'ORIGIN_NOT_ALLOWED');
  assert.equal(counters.calls, 0, 'обработчик не должен вызываться');
  assert.equal(countRows(harness, 'audit_logs'), 0);
});

test('TC-02-01: чужой Origin отклоняется', async (t) => {
  const harness = await harnessFor(t);
  const counters = registerMutationRoute(harness);

  const response = await inject(harness, {
    method: 'POST',
    url: '/api/v1/test/mutation',
    headers: { origin: 'http://evil.example', 'x-mig-request': '1' },
  });

  assert.equal(response.statusCode, 403);
  assert.equal(parseError(response).code, 'ORIGIN_NOT_ALLOWED');
  assert.equal(counters.calls, 0);
});

test('TC-16-03: cross-site без Origin отклоняется', async (t) => {
  const harness = await harnessFor(t);

  const response = await inject(harness, {
    url: '/api/v1/health',
    headers: { 'sec-fetch-site': 'cross-site' },
  });

  assert.equal(response.statusCode, 403);
  assert.equal(parseError(response).code, 'CROSS_SITE_REQUEST_BLOCKED');
});

test('TC-16-04: cross-site с доверенным dev-origin допускается', async (t) => {
  const harness = await harnessFor(t);
  const origin = DEFAULT_DEV_ORIGINS[1];

  const response = await inject(harness, {
    url: '/api/v1/health',
    headers: { origin, 'sec-fetch-site': 'cross-site' },
  });

  assert.equal(response.statusCode, 200);
  assert.equal(response.headers['access-control-allow-origin'], origin);
});

test('TC-16-05: Sec-Fetch-Mode: navigate на изменяющем методе отклоняется', async (t) => {
  const harness = await harnessFor(t);
  const counters = registerMutationRoute(harness);

  const response = await inject(harness, {
    method: 'POST',
    url: '/api/v1/test/mutation',
    headers: {
      origin: `http://${DEFAULT_HOST}`,
      'sec-fetch-mode': 'navigate',
      'x-mig-request': '1',
    },
  });

  assert.equal(response.statusCode, 403);
  assert.equal(parseError(response).code, 'CROSS_SITE_REQUEST_BLOCKED');
  assert.equal(counters.calls, 0);
});

test('TC-16-06: X-Mig-Request: 0 даёт CSRF_HEADER_INVALID', async (t) => {
  const harness = await harnessFor(t);
  const counters = registerMutationRoute(harness);

  const response = await inject(harness, {
    method: 'POST',
    url: '/api/v1/test/mutation',
    headers: { origin: `http://${DEFAULT_HOST}`, 'x-mig-request': '0' },
  });

  assert.equal(response.statusCode, 403);
  assert.equal(parseError(response).code, 'CSRF_HEADER_INVALID');
  assert.equal(counters.calls, 0);
});

test('TC-02-03: изменяющий запрос без X-Mig-Request даёт CSRF_HEADER_MISSING', async (t) => {
  const harness = await harnessFor(t);
  const counters = registerMutationRoute(harness);

  const response = await inject(harness, {
    method: 'POST',
    url: '/api/v1/test/mutation',
    headers: { origin: `http://${DEFAULT_HOST}` },
  });

  assert.equal(response.statusCode, 403);
  assert.equal(parseError(response).code, 'CSRF_HEADER_MISSING');
  assert.equal(counters.calls, 0);
});

test('TC-16-02/TC-16-07: не-браузерный клиент проходит без Fetch Metadata', async (t) => {
  const harness = await harnessFor(t);
  const counters = registerMutationRoute(harness);

  const withoutOrigin = await inject(harness, {
    method: 'POST',
    url: '/api/v1/test/mutation',
    headers: { 'x-mig-request': '1' },
  });
  assert.equal(withoutOrigin.statusCode, 200);

  const withOrigin = await inject(harness, {
    method: 'POST',
    url: '/api/v1/test/mutation',
    headers: { origin: `http://${DEFAULT_HOST}`, 'x-mig-request': '1' },
  });
  assert.equal(withOrigin.statusCode, 200);

  assert.equal(counters.calls, 2);
});

test('TC-02-05: безопасный GET без Origin и Sec-Fetch-Site проходит', async (t) => {
  const harness = await harnessFor(t);

  const response = await inject(harness, { url: '/api/v1/health' });

  assert.equal(response.statusCode, 200);
  assert.equal(response.json().database.status, 'ok');
});

test('TC-16-08: не-loopback адрес удалённого сокета отклоняется', async (t) => {
  const harness = await harnessFor(t);

  const response = await inject(harness, {
    url: '/api/v1/health',
    remoteAddress: '10.1.2.3',
  });

  assert.equal(response.statusCode, 403);
  assert.equal(parseError(response).code, 'REMOTE_ADDRESS_NOT_ALLOWED');
});

test('порядок: loopback проверяется раньше Host', async (t) => {
  const harness = await harnessFor(t);

  const response = await inject(harness, {
    url: '/api/v1/health',
    remoteAddress: '192.168.1.10',
    headers: { host: 'attacker.example:3210' },
  });

  assert.equal(response.statusCode, 403);
  assert.equal(parseError(response).code, 'REMOTE_ADDRESS_NOT_ALLOWED');
});

test('порядок: Host проверяется раньше Origin', async (t) => {
  const harness = await harnessFor(t);

  const response = await inject(harness, {
    url: '/api/v1/health',
    headers: { host: 'attacker.example:3210', origin: 'null' },
  });

  assert.equal(response.statusCode, 403);
  assert.equal(parseError(response).code, 'HOST_NOT_ALLOWED');
});

test('TC-02-10: CORS-заголовки не выдаются недоверенному origin', async (t) => {
  const harness = await harnessFor(t);

  const preflight = await inject(harness, {
    method: 'OPTIONS',
    url: '/api/v1/health',
    headers: {
      origin: 'http://evil.example',
      'access-control-request-method': 'POST',
    },
  });
  assert.equal(preflight.headers['access-control-allow-origin'], undefined);

  const get = await inject(harness, {
    url: '/api/v1/health',
    headers: { origin: 'http://evil.example' },
  });
  assert.equal(get.statusCode, 403);
  assert.equal(get.headers['access-control-allow-origin'], undefined);
});

test('CORS preflight доверенного dev-origin подтверждается', async (t) => {
  const harness = await harnessFor(t);
  const origin = DEFAULT_DEV_ORIGINS[0];

  const response = await inject(harness, {
    method: 'OPTIONS',
    url: '/api/v1/health',
    headers: {
      origin,
      'access-control-request-method': 'POST',
      'access-control-request-headers': 'x-mig-request',
    },
  });

  assert.equal(response.statusCode, 204);
  assert.equal(response.headers['access-control-allow-origin'], origin);
  assert.match(response.headers['access-control-allow-methods'], /POST/);
});

test('TC-02-11: правила perimeter сохраняются после пересборки приложения', async (t) => {
  const harness = await harnessFor(t);

  const rejected = await inject(harness, {
    url: '/api/v1/health',
    headers: { origin: 'http://evil.example' },
  });
  assert.equal(rejected.statusCode, 403);
  assert.equal(parseError(rejected).code, 'ORIGIN_NOT_ALLOWED');

  await harness.rebuild();

  const missingHeader = await inject(harness, {
    method: 'POST',
    url: '/api/v1/health',
    headers: { origin: `http://${DEFAULT_HOST}` },
  });
  assert.equal(missingHeader.statusCode, 403);
  assert.equal(parseError(missingHeader).code, 'CSRF_HEADER_MISSING');
});

test('отклонённый запрос не вызывает обработчик и не пишет audit_logs', async (t) => {
  const harness = await harnessFor(t);
  const audit = harness.modules.audit.createAuditModule({
    client: harness.connection.client,
    clock: harness.clock,
  });

  const counters = { calls: 0 };
  harness.app.post('/api/v1/test/audited-mutation', async () => {
    counters.calls += 1;
    audit.record({
      actor: 'local_user',
      action: 'test.mutation',
      entityType: 'project',
      summary: 'Тестовая мутация',
    });
    return { ok: true };
  });

  const response = await inject(harness, {
    method: 'POST',
    url: '/api/v1/test/audited-mutation',
    headers: { origin: 'http://evil.example', 'x-mig-request': '1' },
  });

  assert.equal(response.statusCode, 403);
  assert.equal(counters.calls, 0);
  assert.equal(countRows(harness, 'audit_logs'), 0);

  const accepted = await inject(harness, {
    method: 'POST',
    url: '/api/v1/test/audited-mutation',
    headers: { 'x-mig-request': '1' },
  });
  assert.equal(accepted.statusCode, 200);
  assert.equal(counters.calls, 1);
  assert.equal(countRows(harness, 'audit_logs'), 1, 'разрешённый запрос пишет audit');
});

test('TC-16-14: границы гарантий зафиксированы, не-браузерный клиент работает', async (t) => {
  const architecture = await readFile(join(repoRoot, 'docs', 'ARCHITECTURE.md'), 'utf8');
  const decisions = await readFile(join(repoRoot, 'docs', 'TECHNICAL_DECISIONS.md'), 'utf8');

  assert.match(architecture, /\| Посторонний локальный процесс \| нет \|/);
  assert.match(architecture, /`X-Mig-Request` — не самостоятельная защита/);
  assert.match(architecture, /`Fastify\.inject` проверяет логику обработчика perimeter/);
  assert.match(decisions, /не защищает от вредоносного локального процесса/);

  const harness = await harnessFor(t);
  const counters = registerMutationRoute(harness);

  const response = await inject(harness, {
    method: 'POST',
    url: '/api/v1/test/mutation',
    headers: { origin: `http://${DEFAULT_HOST}`, 'x-mig-request': '1' },
  });

  assert.equal(response.statusCode, 200, 'корректные заголовки не являются отказом');
  assert.equal(counters.calls, 1);
});
