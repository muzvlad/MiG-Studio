/**
 * Отсутствующий файл отдаётся как 404, а не как 500 (ADR-058).
 *
 * Покрывает TC-21-06:
 *
 * - файл результата задачи, исчезнувший с диска, даёт `404 NOT_FOUND`;
 * - содержимое ассета, исчезнувшее с диска, даёт `404 NOT_FOUND`.
 *
 * Тесты выполняются против собранного backend и реальной временной SQLite.
 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';

import {
  createHarness,
  createProject,
  inject,
  insertJobFixture,
  MUTATION_HEADERS,
  parseError,
} from './lib/backend-harness.mjs';

/** Создаёт harness и гарантирует очистку после теста. */
async function harnessFor(t) {
  const harness = await createHarness();
  t.after(async () => {
    await harness.cleanup();
  });
  return harness;
}

test('TC-21-06: исчезнувший файл результата задачи даёт 404', async (t) => {
  const harness = await harnessFor(t);
  const jobId = randomUUID();

  insertJobFixture(harness, {
    id: jobId,
    status: 'completed',
    outputJson: JSON.stringify({
      files: [{ path: `renders/${jobId}/result.mp4`, size: 1024 }],
    }),
  });

  const response = await inject(harness, {
    method: 'GET',
    url: `/api/v1/jobs/${jobId}/results/result.mp4`,
  });

  assert.equal(response.statusCode, 404, response.body);
  assert.equal(parseError(response).code, 'NOT_FOUND');
});

test('TC-21-06: исчезнувшее содержимое ассета даёт 404', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const assetId = randomUUID();
  const storedPath = `projects/${project.id}/assets/${assetId}.png`;

  harness.temporary.connection.sqlite
    .prepare(
      'INSERT INTO assets (id, project_id, episode_id, canonical_version_id, name, ' +
        'category, description, stored_path, mime_type, size_bytes, checksum_sha256, ' +
        'status, is_canonical, metadata_json, created_at, updated_at) ' +
        'VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
    )
    .run(
      assetId,
      project.id,
      null,
      null,
      'Исчезнувший ассет',
      'other',
      '',
      storedPath,
      'image/png',
      10,
      'a'.repeat(64),
      'approved',
      0,
      '{}',
      1,
      1,
    );

  const response = await inject(harness, {
    method: 'GET',
    url: `/api/v1/assets/${assetId}/content`,
  });

  assert.equal(response.statusCode, 404, response.body);
  assert.equal(parseError(response).code, 'NOT_FOUND');
});
