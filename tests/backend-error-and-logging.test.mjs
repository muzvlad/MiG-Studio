/**
 * Тесты единого формата ошибок, requestId, JSON-логирования, health/version и
 * audit-модуля.
 *
 * Покрывают safe error tests, требования `docs/ARCHITECTURE.md` §6.3, §14.2, §15
 * и критерии Stage 3 по реальному состоянию БД.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createHarness, inject, parseError } from './lib/backend-harness.mjs';

async function harnessFor(t, options) {
  const harness = await createHarness(options);
  t.after(async () => {
    await harness.cleanup();
  });
  return harness;
}

/** Находит записи лога по имени события. */
function findLogs(harness, event) {
  return harness.lines.filter((entry) => entry.event === event);
}

test('404 использует конверт §6.3 и содержит requestId', async (t) => {
  const harness = await harnessFor(t);

  const response = await inject(harness, { url: '/api/v1/unknown' });

  assert.equal(response.statusCode, 404);
  const error = parseError(response);
  assert.equal(error.code, 'NOT_FOUND');
  assert.equal(error.message, 'Запрошенный ресурс не найден.');
  assert.equal(error.details, undefined);
});

test('внутренняя ошибка не раскрывает stack trace, путь и текст исключения', async (t) => {
  const harness = await harnessFor(t);
  const secret = 'super-secret-token';
  const absolutePath = 'C:\\Users\\owner\\storage\\database\\mig-studio.db';

  harness.app.get('/api/v1/test/failure', async () => {
    throw new Error(`${secret} ${absolutePath}`);
  });

  const response = await inject(harness, { url: '/api/v1/test/failure' });

  assert.equal(response.statusCode, 500);
  const error = parseError(response);
  assert.equal(error.code, 'INTERNAL_ERROR');
  assert.equal(error.message, 'Внутренняя ошибка сервера.');

  const body = response.body;
  assert.equal(body.includes(secret), false);
  assert.equal(body.includes('C:\\Users'), false);
  assert.equal(body.includes('at '), false);
  assert.equal(body.includes('Error:'), false);

  const logged = JSON.stringify(harness.lines);
  assert.equal(logged.includes(secret), false, 'секрет не попадает в лог');
  assert.equal(logged.includes('C:\\Users'), false, 'абсолютный путь не попадает в лог');
});

test('requestId генерируется сервером и игнорирует входящий заголовок', async (t) => {
  const harness = await harnessFor(t);

  const response = await inject(harness, {
    url: '/api/v1/unknown',
    headers: { 'x-request-id': 'forged-request-id' },
  });

  const error = parseError(response);
  assert.notEqual(error.requestId, 'forged-request-id');
  assert.match(error.requestId, /^[0-9a-f-]{36}$/);

  const errorLog = findLogs(harness, 'request.failed');
  assert.equal(errorLog.length, 0, '404 не является внутренней ошибкой');
  const completed = findLogs(harness, 'request.completed');
  assert.equal(completed.length, 1);
  assert.equal(completed[0].requestId, error.requestId);
});

test('JSON-лог содержит обязательные поля и не содержит query-значений', async (t) => {
  const harness = await harnessFor(t);
  const origin = `http://${harness.config.host}:${harness.config.port}`;

  const response = await inject(harness, {
    url: '/api/v1/health?token=super-secret',
    headers: { origin },
  });
  assert.equal(response.statusCode, 200);

  const completed = findLogs(harness, 'request.completed');
  assert.equal(completed.length, 1);
  const entry = completed[0];

  assert.equal(typeof entry.timestamp, 'string');
  assert.equal(Number.isNaN(Date.parse(entry.timestamp)), false);
  assert.equal(typeof entry.level, 'number');
  assert.equal(entry.service, 'mig-studio-backend');
  assert.equal(typeof entry.requestId, 'string');
  assert.equal(entry.event, 'request.completed');
  assert.equal(entry.method, 'GET');
  assert.equal(entry.route, '/api/v1/health');
  assert.equal(entry.status, 200);
  assert.equal(typeof entry.durationMs, 'number');

  const serialized = JSON.stringify(harness.lines);
  assert.equal(serialized.includes('super-secret'), false);
  assert.equal(serialized.includes('token='), false);
  assert.equal(serialized.includes('"body"'), false);
  assert.equal(serialized.includes('cookie'), false);
  assert.equal(serialized.includes('authorization'), false);
});

test('тело больше лимита даёт 413 PAYLOAD_TOO_LARGE', async (t) => {
  const harness = await harnessFor(t);

  const response = await inject(harness, {
    method: 'POST',
    url: '/api/v1/test/large',
    headers: {
      origin: `http://${harness.config.host}:${harness.config.port}`,
      'content-type': 'application/json',
      'x-mig-request': '1',
    },
    payload: JSON.stringify({ value: 'x'.repeat(1024 * 1024 + 16) }),
  });

  assert.equal(response.statusCode, 413);
  const error = parseError(response);
  assert.equal(error.code, 'PAYLOAD_TOO_LARGE');
  assert.equal(response.body.includes('FST_ERR_CTP_BODY_TOO_LARGE'), false);
});

test('health показывает реальную схему БД и не раскрывает путь', async (t) => {
  const harness = await harnessFor(t);

  const response = await inject(harness, { url: '/api/v1/health' });

  assert.equal(response.statusCode, 200);
  const payload = response.json();
  assert.equal(payload.status, 'ok');
  assert.equal(payload.service, 'mig-studio-backend');
  assert.equal(payload.database.status, 'ok');
  assert.equal(payload.database.schemaVersion, '0001_character_production_profile');
  assert.equal(typeof payload.uptimeSeconds, 'number');

  assert.equal(response.body.includes(harness.config.storageRoot), false);
});

test('health при закрытой БД: backend работает, БД недоступна', async (t) => {
  const harness = await harnessFor(t);
  harness.connection.close();

  const response = await inject(harness, { url: '/api/v1/health' });

  assert.equal(response.statusCode, 200);
  const payload = response.json();
  assert.equal(payload.status, 'degraded');
  assert.equal(payload.database.status, 'unavailable');
  assert.equal(payload.database.schemaVersion, null);
});

test('version отвечает по зафиксированному контракту без путей', async (t) => {
  const harness = await harnessFor(t);

  const response = await inject(harness, { url: '/api/v1/version' });

  assert.equal(response.statusCode, 200);
  const payload = response.json();
  assert.equal(payload.service, 'mig-studio-backend');
  assert.equal(payload.version, '0.1.0');
  assert.equal(payload.schemaVersion, '0001_character_production_profile');
  assert.equal(payload.build.nodeVersion, process.versions.node);
  assert.equal(response.body.includes(harness.config.storageRoot), false);
});

test('audit: запись содержит типизированные поля и безопасные details', async (t) => {
  const harness = await harnessFor(t);
  const fixedClock = { now: () => 1_700_000_000_000 };
  const audit = harness.modules.audit.createAuditModule({
    client: harness.connection.client,
    clock: fixedClock,
    generateId: () => 'audit-fixed-id',
  });

  audit.record({
    projectId: null,
    actor: 'local_user',
    action: 'project.created',
    entityType: 'project',
    entityId: 'project-1',
    summary: 'Создан проект',
    details: { source: 'test' },
  });

  const row = harness.connection.sqlite
    .prepare('SELECT * FROM audit_logs WHERE id = ?')
    .get('audit-fixed-id');

  assert.equal(row.actor, 'local_user');
  assert.equal(row.action, 'project.created');
  assert.equal(row.entity_type, 'project');
  assert.equal(row.entity_id, 'project-1');
  assert.equal(row.summary, 'Создан проект');
  assert.deepEqual(JSON.parse(row.details_json), { source: 'test' });
  assert.equal(row.created_at, 1_700_000_000_000);
});

test('audit: запись в транзакции откатывается вместе с операцией', async (t) => {
  const harness = await harnessFor(t);
  const audit = harness.modules.audit.createAuditModule({
    client: harness.connection.client,
    clock: harness.clock,
  });
  const event = {
    actor: 'local_user',
    action: 'project.created',
    entityType: 'project',
    summary: 'Создан проект',
  };

  assert.throws(() => {
    harness.modules.database.withTransaction(harness.connection.client, (tx) => {
      audit.record(event, tx);
      throw new Error('rollback');
    });
  }, /rollback/);

  const count = harness.connection.sqlite
    .prepare('SELECT COUNT(*) AS count FROM audit_logs')
    .get().count;
  assert.equal(count, 0);

  harness.modules.database.withTransaction(harness.connection.client, (tx) => {
    audit.record(event, tx);
    return tx;
  });

  const committed = harness.connection.sqlite
    .prepare('SELECT COUNT(*) AS count FROM audit_logs')
    .get().count;
  assert.equal(committed, 1);
});

test('audit: неверный entityType и не-объект details отклоняются', async (t) => {
  const harness = await harnessFor(t);
  const audit = harness.modules.audit.createAuditModule({
    client: harness.connection.client,
    clock: harness.clock,
  });

  assert.throws(() => {
    audit.record({
      actor: 'local_user',
      action: 'invalid',
      entityType: 'not_an_entity',
      summary: 'Неверный тип',
    });
  });

  assert.throws(() => {
    audit.record({
      actor: 'local_user',
      action: 'invalid',
      entityType: 'project',
      summary: 'Неверные детали',
      details: ['array'],
    });
  }, /JSON-объектом/);

  const count = harness.connection.sqlite
    .prepare('SELECT COUNT(*) AS count FROM audit_logs')
    .get().count;
  assert.equal(count, 0);
});

test('audit: ошибка записи пробрасывается, а не проглатывается', async (t) => {
  const harness = await harnessFor(t);
  const audit = harness.modules.audit.createAuditModule({
    client: harness.connection.client,
    clock: harness.clock,
  });
  harness.connection.close();

  assert.throws(() => {
    audit.record({
      actor: 'local_user',
      action: 'project.created',
      entityType: 'project',
      summary: 'Создан проект',
    });
  });
});
