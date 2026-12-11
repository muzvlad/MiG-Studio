/**
 * Тесты продолжения прерванных операций карантина.
 *
 * Основание: код-ревью `docs/reports/CODE_REVIEW_2026-12-10.md` §3.9 (P2).
 * Спецификация: `docs/specs/024-deletion-quarantine-safety.md`.
 *
 * Операция, остановившаяся в состоянии `deleting` или `restoring`, должна
 * продолжаться по команде пользователя: перезапуск backend не должен быть
 * единственным способом выйти из состояния.
 */
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import {
  createHarness,
  createProject,
  inject,
  MUTATION_HEADERS,
  parseError,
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
  const boundary = '----migstudioresume';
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
async function importAsset(harness, projectId, name = 'Кадр.png') {
  const { body, boundary } = multipartBody(name, PNG_BYTES);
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

/** Переводит операцию карантина в указанное состояние. */
function setOperationState(harness, operationId, state) {
  harness.temporary.connection.sqlite
    .prepare('UPDATE deletion_operations SET state = ? WHERE id = ?')
    .run(state, operationId);
}

/** Удаляет ассет и возвращает созданную операцию карантина. */
async function deleteAsset(harness, projectId) {
  const asset = await importAsset(harness, projectId);
  const response = await inject(harness, {
    method: 'DELETE',
    url: `/api/v1/assets/${asset.id}`,
    headers: MUTATION_HEADERS,
  });
  assert.equal(response.statusCode, 200, response.body);

  const operation = selectRow(harness, 'SELECT * FROM deletion_operations LIMIT 1');
  assert.ok(operation, 'операция карантина создана');
  return { asset, operation };
}

test('прерванная очистка продолжается повторной командой', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const { asset, operation } = await deleteAsset(harness, project.id);

  // Очистка прервалась на середине: операция осталась в состоянии `deleting`.
  setOperationState(harness, operation.id, 'deleting');

  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/deletion-operations/${operation.id}/purge`,
    headers: MUTATION_HEADERS,
  });

  assert.equal(response.statusCode, 200, response.body);
  assert.equal(response.json().outcome, 'completed');
  assert.equal(
    selectRow(harness, 'SELECT * FROM deletion_operations WHERE id = ?', operation.id),
    undefined,
    'операция завершена и удалена из журнала',
  );
  assert.ok(
    !existsSync(absolutePath(harness, operation.quarantine_root_path)),
    'каталог карантина удалён',
  );
  assert.equal(
    selectRow(harness, 'SELECT * FROM assets WHERE id = ?', asset.id),
    undefined,
    'ассет остался удалённым: очистка не восстанавливает metadata',
  );
});

test('прерванное восстановление продолжается повторной командой', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const { asset, operation } = await deleteAsset(harness, project.id);

  // Восстановление прервалось: операция осталась в состоянии `restoring`.
  setOperationState(harness, operation.id, 'restoring');

  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/deletion-operations/${operation.id}/restore`,
    headers: MUTATION_HEADERS,
  });

  assert.equal(response.statusCode, 200, response.body);
  assert.equal(response.json().outcome, 'restored');
  assert.equal(
    selectRow(harness, 'SELECT * FROM deletion_operations WHERE id = ?', operation.id),
    undefined,
    'операция завершена и удалена из журнала',
  );
  assert.ok(existsSync(absolutePath(harness, asset.storedPath)), 'файл вернулся на исходное место');
  assert.deepEqual(readFileSync(absolutePath(harness, asset.storedPath)), PNG_BYTES);
  assert.ok(selectRow(harness, 'SELECT * FROM assets WHERE id = ?', asset.id), 'ассет восстановлен');
});

test('второй вызов очистки прерванной операции получает отказ', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const { operation } = await deleteAsset(harness, project.id);

  setOperationState(harness, operation.id, 'deleting');

  // Вызовы запускаются без ожидания: блокировку захватывает первый из них.
  const first = harness.composition.deletion.cleanup(operation.id);
  const second = harness.composition.deletion.cleanup(operation.id);

  await assert.rejects(
    second,
    (error) => error?.code === 'QUARANTINE_STATE_CHANGED',
    'второй вызов отказал: операция уже выполняется',
  );

  const result = await first;
  assert.equal(result.outcome, 'completed');
});

test('повторная очистка завершённой операции отказывает с 404', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const { operation } = await deleteAsset(harness, project.id);

  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/deletion-operations/${operation.id}/purge`,
    headers: MUTATION_HEADERS,
  });
  assert.equal(response.statusCode, 200, response.body);

  const repeated = await inject(harness, {
    method: 'POST',
    url: `/api/v1/deletion-operations/${operation.id}/purge`,
    headers: MUTATION_HEADERS,
  });
  assert.equal(repeated.statusCode, 404, repeated.body);
  assert.equal(parseError(repeated).code, 'NOT_FOUND');
});
