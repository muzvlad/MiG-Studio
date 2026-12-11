/**
 * Тесты пакетной очистки карантина.
 *
 * Основание: код-ревью `docs/reports/CODE_REVIEW_2026-12-10.md` §3.18.
 * Спецификация: `docs/specs/024-deletion-quarantine-safety.md`.
 *
 * Ошибка одной операции не должна останавливать очистку остальных: отчёт
 * показывает, что именно не удалось, а не молчит об ошибке.
 */
import assert from 'node:assert/strict';
import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import {
  createHarness,
  createProject,
  inject,
  MUTATION_HEADERS,
  selectRow,
} from './lib/backend-harness.mjs';

/** Минимальный корректный PNG. */
const PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44,
  0xae, 0x42, 0x60, 0x82,
]);

/** Создаёт harness и гарантирует очистку после теста. */
async function harnessFor(t, options) {
  const harness = await createHarness(options);
  t.after(async () => {
    await harness.cleanup();
  });
  return harness;
}

/** Собирает multipart-тело запроса импорта. */
function multipartBody(name, content) {
  const boundary = '----migstudiobatch';
  return {
    boundary,
    body: Buffer.concat([
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\n` +
          'Content-Type: application/octet-stream\r\n\r\n',
        'utf8',
      ),
      content,
      Buffer.from(`\r\n--${boundary}--\r\n`, 'utf8'),
    ]),
  };
}

/** Импортирует файл в проект и возвращает ассет. */
async function importAsset(harness, projectId, name, content) {
  const { body, boundary } = multipartBody(name, content);
  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${projectId}/assets/import`,
    headers: {
      ...MUTATION_HEADERS,
      'content-type': `multipart/form-data; boundary=${boundary}`,
    },
    payload: body,
  });
  assert.equal(response.statusCode, 201, response.body);
  return response.json().items[0].asset;
}

/** Абсолютный путь файла внутри storage. */
function absolutePath(harness, relativePath) {
  return join(harness.config.storageRoot, ...relativePath.split('/'));
}

/** Записывает политику хранения карантина в `app_settings`. */
function setQuarantinePolicy(harness, policy) {
  harness.temporary.connection.sqlite
    .prepare(
      'INSERT INTO app_settings (key, value_json, updated_at) VALUES (?, ?, ?) ' +
        'ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at',
    )
    .run('quarantine_policy', JSON.stringify(policy), Date.now());
}

test('ошибка одной операции не останавливает очистку остальных', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  const first = await importAsset(harness, project.id, 'first.png', PNG_BYTES);
  const second = await importAsset(harness, project.id, 'second.png', Buffer.concat([PNG_BYTES, Buffer.from([0x00])]));

  for (const asset of [first, second]) {
    const response = await inject(harness, {
      method: 'DELETE',
      url: `/api/v1/assets/${asset.id}`,
      headers: MUTATION_HEADERS,
    });
    assert.equal(response.statusCode, 200, response.body);
  }

  const operations = harness.temporary.connection.sqlite
    .prepare('SELECT * FROM deletion_operations ORDER BY created_at, id')
    .all();
  assert.equal(operations.length, 2);

  // Содержимое первой операции исчезло с диска: очистить её нечем.
  const broken = operations[0];
  rmSync(absolutePath(harness, broken.quarantine_root_path), { recursive: true, force: true });

  setQuarantinePolicy(harness, {
    retentionDays: 7,
    quotaBytes: null,
    cleanupIntervalMinutes: 360,
  });

  const old = Date.now() - 8 * 24 * 60 * 60 * 1000;
  harness.temporary.connection.sqlite
    .prepare('UPDATE deletion_operations SET created_at = ?, updated_at = ?')
    .run(old, old);

  const response = await inject(harness, {
    method: 'POST',
    url: '/api/v1/deletion-operations/cleanup',
    headers: MUTATION_HEADERS,
  });

  assert.equal(response.statusCode, 200, response.body);
  const report = response.json();

  assert.ok(
    report.processedOperationIds.includes(operations[1].id),
    'вторая операция очищена, несмотря на ошибку первой',
  );
  assert.ok(
    !report.processedOperationIds.includes(broken.id),
    'операция без содержимого не отмечена как очищенная',
  );
  assert.ok(report.failedOperationIds.includes(broken.id), 'ошибка первой операции в отчёте');
  assert.equal(report.failureCodes[broken.id], 'FILE_ALREADY_MISSING');
  assert.deepEqual(report.skippedOperationIds, []);

  assert.equal(
    selectRow(harness, 'SELECT * FROM deletion_operations WHERE id = ?', operations[1].id),
    undefined,
    'успешная операция удалена из журнала',
  );
  assert.ok(
    selectRow(harness, 'SELECT * FROM deletion_operations WHERE id = ?', broken.id),
    'неудачная операция осталась в журнале для повторной попытки',
  );
  assert.ok(
    existsSync(absolutePath(harness, operations[1].quarantine_root_path)) === false,
    'содержимое успешно очищенной операции удалено с диска',
  );
});
