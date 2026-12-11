/**
 * Тесты preflight карантина: свободное место и тип переноса.
 *
 * Основание: код-ревью `docs/reports/CODE_REVIEW_2026-12-10.md` §3.18.
 * Спецификация: `docs/specs/024-deletion-quarantine-safety.md`.
 *
 * Перенос в карантин выполняется `rename` в пределах одного тома: место под
 * сами файлы не требуется. Проверяется только запас на метаданные и журнал.
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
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
  const boundary = '----migstudiospace';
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
async function importAsset(harness, projectId) {
  const { body, boundary } = multipartBody('Кадр.png', PNG_BYTES);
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

test('удаление проходит, когда свободного места хватает на запас карантина', async (t) => {
  const reserve = 1024;
  const harness = await harnessFor(t, {
    freeSpaceReader: () => reserve,
    quarantineSpaceReserveBytes: reserve,
  });
  const project = await createProject(harness);
  const asset = await importAsset(harness, project.id);

  const response = await inject(harness, {
    method: 'DELETE',
    url: `/api/v1/assets/${asset.id}`,
    headers: MUTATION_HEADERS,
  });

  assert.equal(response.statusCode, 200, response.body);
  const operation = selectRow(harness, 'SELECT * FROM deletion_operations LIMIT 1');
  assert.ok(operation, 'операция карантина создана');
  assert.equal(operation.state, 'metadata_deleted');
  assert.ok(
    existsSync(absolutePath(harness, operation.quarantine_root_path)),
    'файл перенесён в карантин',
  );
});

test('запас карантина больше свободного места отклоняет удаление', async (t) => {
  const harness = await harnessFor(t, {
    freeSpaceReader: () => 0,
    quarantineSpaceReserveBytes: 1024,
  });
  const project = await createProject(harness);
  const asset = await importAsset(harness, project.id);

  const response = await inject(harness, {
    method: 'DELETE',
    url: `/api/v1/assets/${asset.id}`,
    headers: MUTATION_HEADERS,
  });

  assert.equal(response.statusCode, 409, response.body);
  const error = parseError(response);
  assert.equal(error.code, 'INSUFFICIENT_SPACE_FOR_QUARANTINE');
  assert.equal(error.details.requiredBytes, 1024);
  assert.equal(error.details.freeBytes, 0);
  assert.equal(
    selectRow(harness, 'SELECT * FROM deletion_operations LIMIT 1'),
    undefined,
    'операция не создавалась',
  );
  assert.ok(existsSync(absolutePath(harness, asset.storedPath)), 'файл остался на месте');
});

test('перенос не требует места под объём файлов', async (t) => {
  // Свободного места меньше размера файла, но больше нулевого запаса:
  // `rename` в пределах тома места не требует, поэтому удаление проходит.
  const harness = await harnessFor(t, { freeSpaceReader: () => 1 });
  const project = await createProject(harness);
  const asset = await importAsset(harness, project.id);

  const response = await inject(harness, {
    method: 'DELETE',
    url: `/api/v1/assets/${asset.id}`,
    headers: MUTATION_HEADERS,
  });

  assert.equal(response.statusCode, 200, response.body);
  const operation = selectRow(harness, 'SELECT * FROM deletion_operations LIMIT 1');
  assert.ok(operation, 'операция карантина создана');
  assert.ok(existsSync(absolutePath(harness, operation.quarantine_root_path)), 'файл в карантине');
});
