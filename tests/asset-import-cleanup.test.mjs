/**
 * Очистка временного файла импорта не маскирует исходную ошибку.
 *
 * Основание: код-ревью `docs/reports/CODE_REVIEW_2026-12-10.md` §3.5 (P2).
 * Спецификация: `docs/specs/027-asset-import-manifest-integrity.md`.
 *
 * Поток записи уничтожается при превышении лимита, а файл на Windows может быть
 * ещё не освобождён. Очистка не должна превращать отказ «файл слишком большой»
 * в сообщение об ошибке удаления.
 */
import assert from 'node:assert/strict';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import {
  createHarness,
  createProject,
  inject,
  MUTATION_HEADERS,
  parseError,
} from './lib/backend-harness.mjs';

/** Минимальный корректный PNG. */
const PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44,
  0xae, 0x42, 0x60, 0x82,
]);

/** Создаёт harness и гарантирует очистку после теста. */
async function harnessFor(t) {
  const harness = await createHarness();
  t.after(async () => {
    await harness.cleanup();
  });
  return harness;
}

/** Собирает multipart-тело запроса импорта. */
function multipartBody(name, content) {
  const boundary = '----migstudioimportcleanup';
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

/** Устанавливает лимиты импорта в настройках приложения. */
function setImportLimits(harness, limits) {
  harness.temporary.connection.sqlite
    .prepare(
      'INSERT INTO app_settings (key, value_json, updated_at) VALUES (?, ?, ?) ' +
        'ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at',
    )
    .run('import_limits', JSON.stringify(limits), Date.now());
}

/** Возвращает имена оставшихся временных файлов импорта. */
function tempParts(harness) {
  const directory = join(harness.config.storageRoot, 'temp', 'assets');
  if (!existsSync(directory)) {
    return [];
  }
  return readdirSync(directory).filter((name) => name.endsWith('.part'));
}

test('превышение лимита импорта возвращает причину отказа, а не ошибку очистки', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  setImportLimits(harness, { maxFileBytes: 8, maxBatchBytes: 1024 });

  const { body, boundary } = multipartBody('Кадр.png', PNG_BYTES);
  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${project.id}/assets/import`,
    headers: {
      ...MUTATION_HEADERS,
      'content-type': `multipart/form-data; boundary=${boundary}`,
    },
    payload: body,
  });

  assert.equal(response.statusCode, 413, response.body);
  assert.equal(parseError(response).code, 'ASSET_IMPORT_LIMIT_EXCEEDED');
  assert.deepEqual(tempParts(harness), [], 'временный файл не остаётся после отказа');
});

test('после успешного импорта временных файлов не остаётся', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  const { body, boundary } = multipartBody('Кадр.png', PNG_BYTES);
  const response = await inject(harness, {
    method: 'POST',
    url: `/api/v1/projects/${project.id}/assets/import`,
    headers: {
      ...MUTATION_HEADERS,
      'content-type': `multipart/form-data; boundary=${boundary}`,
    },
    payload: body,
  });

  assert.equal(response.statusCode, 201, response.body);
  assert.deepEqual(tempParts(harness), [], 'временный файл не остаётся после успеха');
});
