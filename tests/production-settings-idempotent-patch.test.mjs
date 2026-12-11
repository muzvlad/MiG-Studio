/**
 * Идемпотентное обновление Production Settings (ADR-058).
 *
 * Покрывает TC-21-04 (часть про настройки производства) и проверяет решение 4:
 *
 * - передача текущего растра вместе с новым FPS принимается;
 * - фактическое изменение растра отклоняется `MASTER_FORMAT_IMMUTABLE`.
 *
 * Тесты выполняются против собранного backend и реальной временной SQLite.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  createHarness,
  createProject,
  inject,
  MUTATION_HEADERS,
  parseError,
  selectRow,
} from './lib/backend-harness.mjs';

/** Создаёт harness и гарантирует очистку после теста. */
async function harnessFor(t) {
  const harness = await createHarness();
  t.after(async () => {
    await harness.cleanup();
  });
  return harness;
}

/** Читает текущие настройки производства. */
async function readSettings(harness, projectId) {
  const response = await inject(harness, {
    method: 'GET',
    url: `/api/v1/projects/${projectId}/production-settings`,
  });
  assert.equal(response.statusCode, 200, response.body);
  return response.json();
}

test('TC-21-04: передача текущего растра вместе с новым FPS принимается', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const settings = await readSettings(harness, project.id);

  const response = await inject(harness, {
    method: 'PUT',
    url: `/api/v1/projects/${project.id}/production-settings`,
    headers: MUTATION_HEADERS,
    payload: {
      fps: 30,
      masterWidth: settings.masterWidth,
      masterHeight: settings.masterHeight,
    },
  });

  assert.equal(response.statusCode, 200, response.body);
  assert.equal(response.json().fps, 30);
  assert.equal(response.json().masterWidth, settings.masterWidth);
  assert.equal(response.json().masterHeight, settings.masterHeight);

  const row = selectRow(
    harness,
    'SELECT fps FROM production_settings WHERE project_id = ?',
    project.id,
  );
  assert.equal(row.fps, 30);
});

test('TC-21-04: фактическое изменение растра отклоняется', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const settings = await readSettings(harness, project.id);

  const response = await inject(harness, {
    method: 'PUT',
    url: `/api/v1/projects/${project.id}/production-settings`,
    headers: MUTATION_HEADERS,
    payload: { masterWidth: settings.masterWidth + 2 },
  });

  assert.equal(response.statusCode, 409, response.body);
  assert.equal(parseError(response).code, 'MASTER_FORMAT_IMMUTABLE');

  const row = selectRow(
    harness,
    'SELECT master_width FROM production_settings WHERE project_id = ?',
    project.id,
  );
  assert.equal(row.master_width, settings.masterWidth);
});
