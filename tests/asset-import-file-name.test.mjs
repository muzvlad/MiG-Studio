/**
 * Имя файла в хранилище безопасно для Windows и ограничено по длине.
 *
 * Основание: код-ревью `docs/reports/CODE_REVIEW_2026-12-10.md` §3.5 (P2, P2).
 * Спецификация: `docs/specs/027-asset-import-manifest-integrity.md`.
 *
 * Windows резервирует `CON`, `NUL` и подобные имена с любым расширением, а
 * длина имени ограничена соглашениями о путях. Пользовательский файл при этом
 * полезен: имя получает безопасный префикс, а импорт не отклоняется.
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

import {
  createHarness,
  createProject,
  inject,
  MUTATION_HEADERS,
  repoRoot,
} from './lib/backend-harness.mjs';

const backendAssets = await import(
  pathToFileURL(join(repoRoot, 'apps', 'backend', 'dist', 'modules', 'assets', 'index.js')).href
);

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
  const boundary = '----migstudioimportname';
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
async function importAsset(harness, projectId, name) {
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

test('зарезервированное имя Windows получает безопасный префикс', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  const asset = await importAsset(harness, project.id, 'con.png');

  assert.match(asset.storedPath, /_con\.png$/u, 'имя файла не создаётся на Windows');
  assert.equal(
    existsSync(join(harness.config.storageRoot, ...asset.storedPath.split('/'))),
    true,
    'файл действительно сохранён под безопасным именем',
  );
});

test('длинное имя усекается до лимита и сохраняет расширение', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);

  const asset = await importAsset(harness, project.id, `${'a'.repeat(200)}.png`);

  const storedName = asset.storedPath.split('/').at(-1) ?? '';
  assert.ok(storedName.length <= 120, `имя длиннее лимита: ${storedName.length}`);
  assert.match(storedName, /\.png$/u, 'расширение, по которому определяется тип, сохраняется');
});

test('длинное расширение ограничивается отдельно от имени', () => {
  const normalized = backendAssets.normalizeStoredFileName(`кадр.${'b'.repeat(200)}`);

  assert.ok(normalized.length <= 120, `имя длиннее лимита: ${normalized.length}`);
  const extension = normalized.split('.').at(-1) ?? '';
  assert.ok(extension.length <= 16, `расширение длиннее лимита: ${extension.length}`);
});

test('нормализация имени учитывает регистр и расширение зарезервированного имени', () => {
  assert.equal(backendAssets.normalizeStoredFileName('CON.PNG'), '_CON.png');
  assert.equal(backendAssets.normalizeStoredFileName('nul'), '_nul');
  assert.equal(backendAssets.normalizeStoredFileName('console.png'), 'console.png');
  assert.equal(backendAssets.normalizeStoredFileName('Кадр.png'), '____.png');
});
