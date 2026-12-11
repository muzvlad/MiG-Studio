/**
 * Исчезнувший файл — доменный исход, а не сбой сервера.
 *
 * Основание: код-ревью `docs/reports/CODE_REVIEW_2026-12-10.md` §3.5 (P1).
 * Спецификация: `docs/specs/027-asset-import-manifest-integrity.md`.
 *
 * Файл может исчезнуть между проверкой и чтением: антивирус забрал файл,
 * параллельная операция успела его перенести. Операция удаления обязана
 * сказать пользователю, что файл уже отсутствует, и не падать в `500`.
 */
import assert from 'node:assert/strict';
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

import {
  createHarness,
  createProject,
  inject,
  MUTATION_HEADERS,
  parseError,
  repoRoot,
  selectRow,
} from './lib/backend-harness.mjs';

const mediaCore = await import(
  pathToFileURL(join(repoRoot, 'packages', 'media-core', 'dist', 'index.js')).href
);

/** Минимальный корректный PNG. */
const PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e, 0x44,
  0xae, 0x42, 0x60, 0x82,
]);

/** Создаёт временный каталог storage и гарантирует его удаление. */
function createStorage(t) {
  const root = mkdtempSync(join(tmpdir(), 'mig-manifest-missing-'));
  t.after(() => {
    rmSync(root, { recursive: true, force: true });
  });
  return root;
}

/** Файловая система манифеста поверх реальной: считает обращения к диску. */
function createFileSystem() {
  return {
    readDirectory(absolutePath) {
      try {
        return readdirSync(absolutePath);
      } catch (error) {
        if (error.code === 'ENOENT') {
          return null;
        }
        throw error;
      }
    },
    statPath(absolutePath) {
      try {
        const stats = lstatSync(absolutePath);
        return {
          isDirectory: stats.isDirectory(),
          isFile: stats.isFile(),
          isSymbolicLink: stats.isSymbolicLink(),
          sizeBytes: stats.size,
        };
      } catch (error) {
        if (error.code === 'ENOENT') {
          return null;
        }
        throw error;
      }
    },
  };
}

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
  const boundary = '----migstudiomanifest';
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

test('исчезнувший файл не попадает в манифест, а попадает в missingPaths', async (t) => {
  const storageRoot = createStorage(t);
  const rootPath = 'projects/p1/scenes/s1';
  mkdirSync(join(storageRoot, rootPath), { recursive: true });
  writeFileSync(join(storageRoot, rootPath, 'a.txt'), 'a', 'utf8');

  const manifest = await mediaCore.buildDeletionManifest({
    storageRoot,
    rootPath,
    onlyFiles: ['a.txt', 'b.txt'],
    fileSystem: createFileSystem(),
  });

  assert.deepEqual(
    manifest.entries.map((entry) => entry.relativePath),
    ['a.txt'],
    'исчезнувший файл не попадает в манифест',
  );
  assert.deepEqual(manifest.missingPaths, ['b.txt']);
  assert.equal(manifest.totalBytes, 1);
});

test('исчезновение файла во время обхода не прерывает обход каталога', async (t) => {
  const storageRoot = createStorage(t);
  const rootPath = 'projects/p1/scenes/s1';
  mkdirSync(join(storageRoot, rootPath, 'nested'), { recursive: true });
  writeFileSync(join(storageRoot, rootPath, 'a.txt'), 'a', 'utf8');
  writeFileSync(join(storageRoot, rootPath, 'b.txt'), 'b', 'utf8');
  writeFileSync(join(storageRoot, rootPath, 'nested', 'c.txt'), 'c', 'utf8');

  const base = createFileSystem();
  // Файл исчезает между перечислением каталога и чтением его состояния.
  const fileSystem = {
    readDirectory: (absolutePath) => base.readDirectory(absolutePath),
    statPath(absolutePath) {
      if (absolutePath.endsWith('b.txt')) {
        return null;
      }
      return base.statPath(absolutePath);
    },
  };

  const manifest = await mediaCore.buildDeletionManifest({
    storageRoot,
    rootPath,
    fileSystem,
  });

  assert.deepEqual(
    manifest.entries.map((entry) => entry.relativePath).sort(),
    ['a.txt', 'nested/c.txt'],
    'обход продолжается, остальные файлы попадают в манифест',
  );
  assert.deepEqual(manifest.missingPaths, ['b.txt']);
});

test('исчезнувший корень удаления даёт понятную доменную ошибку', async (t) => {
  const storageRoot = createStorage(t);

  await assert.rejects(
    mediaCore.buildDeletionManifest({
      storageRoot,
      rootPath: 'projects/p1/scenes/s1',
      fileSystem: createFileSystem(),
    }),
    (error) => {
      assert.ok(error instanceof mediaCore.InvalidManifestRootError);
      assert.match(error.message, /не найден/u);
      return true;
    },
  );
});

test('удаление ассета с исчезнувшим файлом отвечает 409, а не 500', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const asset = await importAsset(harness, project.id);

  // Файл исчезает после импорта: антивирус или параллельная операция.
  rmSync(join(harness.config.storageRoot, ...asset.storedPath.split('/')));

  const response = await inject(harness, {
    method: 'DELETE',
    url: `/api/v1/assets/${asset.id}`,
    headers: MUTATION_HEADERS,
  });

  assert.equal(response.statusCode, 409, response.body);
  assert.equal(parseError(response).code, 'FILE_ALREADY_MISSING');
});

test('удаление ассета с исчезнувшим каталогом отвечает 409, а не 500', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const asset = await importAsset(harness, project.id);

  const assetDirectory = join(
    harness.config.storageRoot,
    ...asset.storedPath.split('/').slice(0, -1),
  );
  rmSync(assetDirectory, { recursive: true, force: true });
  assert.equal(existsSync(assetDirectory), false);

  const response = await inject(harness, {
    method: 'DELETE',
    url: `/api/v1/assets/${asset.id}`,
    headers: MUTATION_HEADERS,
  });

  assert.equal(response.statusCode, 409, response.body);
  assert.equal(parseError(response).code, 'FILE_ALREADY_MISSING');
});

test('исчезнувший файл фиксируется в журнале действий', async (t) => {
  const harness = await harnessFor(t);
  const project = await createProject(harness);
  const asset = await importAsset(harness, project.id);

  rmSync(join(harness.config.storageRoot, ...asset.storedPath.split('/')));

  const response = await inject(harness, {
    method: 'DELETE',
    url: `/api/v1/assets/${asset.id}`,
    headers: MUTATION_HEADERS,
  });
  assert.equal(response.statusCode, 409, response.body);

  const record = selectRow(
    harness,
    "SELECT details_json FROM audit_logs WHERE action = 'deletion.files_missing' LIMIT 1",
  );
  assert.ok(record, 'факт исчезновения зафиксирован в журнале действий');
  const details = JSON.parse(record.details_json);
  assert.deepEqual(details.missingPaths, [asset.storedPath.split('/').at(-1)]);
});
