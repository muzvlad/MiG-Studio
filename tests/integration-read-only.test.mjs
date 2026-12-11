/**
 * Чтение статуса инструментов и сводки студии не меняет базу (TC-18-04).
 *
 * `GET /api/v1/integrations/status` и `GET /api/v1/dashboard` — операции чтения.
 * Строки реестра создаются при старте backend, а не при каждом чтении.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createHarness, inject, countRows } from './lib/backend-harness.mjs';

test('чтение реестра интеграций и сводки не меняет число строк integrations', async (t) => {
  const harness = await createHarness();
  t.after(async () => {
    await harness.cleanup();
  });

  const before = countRows(harness, 'integrations');
  assert.ok(before > 0, 'реестр инструментов заполнен при старте');

  const status = await inject(harness, { url: '/api/v1/integrations/status' });
  assert.equal(status.statusCode, 200, status.body);
  assert.equal(countRows(harness, 'integrations'), before);

  const statusAgain = await inject(harness, { url: '/api/v1/integrations/status' });
  assert.equal(statusAgain.statusCode, 200, statusAgain.body);
  assert.equal(countRows(harness, 'integrations'), before);

  const dashboard = await inject(harness, { url: '/api/v1/dashboard' });
  assert.equal(dashboard.statusCode, 200, dashboard.body);
  assert.equal(countRows(harness, 'integrations'), before);
});
