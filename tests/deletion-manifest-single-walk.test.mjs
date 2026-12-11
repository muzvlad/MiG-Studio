/**
 * Манифест удаления строится одним обходом дерева.
 *
 * Основание: код-ревью `docs/reports/CODE_REVIEW_2026-12-10.md` §3.5 (P2).
 * Спецификация: `docs/specs/027-asset-import-manifest-integrity.md`.
 *
 * Каждый файл читается один раз: `lstat` вызывается ровно один раз на путь, а
 * каталог перечисляется повторно только для сравнения состава — без `lstat` и
 * без рекурсии. Второй полный обход дерева не выполняется.
 */
import assert from 'node:assert/strict';
import { lstatSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';

import { repoRoot } from './lib/backend-harness.mjs';

const mediaCore = await import(
  pathToFileURL(join(repoRoot, 'packages', 'media-core', 'dist', 'index.js')).href
);

/** Создаёт временный каталог storage и гарантирует его удаление. */
function createStorage(t) {
  const root = mkdtempSync(join(tmpdir(), 'mig-manifest-walk-'));
  t.after(() => {
    rmSync(root, { recursive: true, force: true });
  });
  return root;
}

/** Файловая система манифеста поверх реальной со счётчиком обращений. */
function createCountingFileSystem() {
  const statCalls = new Map();

  return {
    statCalls,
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
      statCalls.set(absolutePath, (statCalls.get(absolutePath) ?? 0) + 1);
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

test('состояние каждого пути читается ровно один раз', async (t) => {
  const storageRoot = createStorage(t);
  const rootPath = 'projects/p1/scenes/s1';
  mkdirSync(join(storageRoot, rootPath, 'nested', 'deep'), { recursive: true });
  writeFileSync(join(storageRoot, rootPath, 'a.txt'), 'a', 'utf8');
  writeFileSync(join(storageRoot, rootPath, 'b.txt'), 'b', 'utf8');
  writeFileSync(join(storageRoot, rootPath, 'nested', 'c.txt'), 'c', 'utf8');
  writeFileSync(join(storageRoot, rootPath, 'nested', 'deep', 'd.txt'), 'd', 'utf8');

  const fileSystem = createCountingFileSystem();
  const manifest = await mediaCore.buildDeletionManifest({
    storageRoot,
    rootPath,
    fileSystem,
  });

  assert.equal(manifest.entries.length, 4);
  assert.equal(
    fileSystem.statCalls.size,
    7,
    'состояние читается один раз для каждого пути: 4 файла и 3 каталога',
  );
  for (const [path, calls] of fileSystem.statCalls) {
    assert.equal(calls, 1, `путь прочитан повторно: ${path}`);
  }
});

test('посторонний файл не попадает в манифест', async (t) => {
  const storageRoot = createStorage(t);
  const rootPath = 'projects/p1/scenes/s1';
  mkdirSync(join(storageRoot, rootPath), { recursive: true });
  writeFileSync(join(storageRoot, rootPath, 'a.txt'), 'a', 'utf8');

  const base = createCountingFileSystem();
  let rootReads = 0;
  const fileSystem = {
    readDirectory(absolutePath) {
      rootReads += 1;
      // Файл появился после того, как каталог был перечислен при обходе.
      return rootReads === 1 ? base.readDirectory(absolutePath) : ['a.txt', 'later.txt'];
    },
    statPath: (absolutePath) => base.statPath(absolutePath),
  };

  const manifest = await mediaCore.buildDeletionManifest({
    storageRoot,
    rootPath,
    fileSystem,
  });

  assert.deepEqual(
    manifest.entries.map((entry) => entry.relativePath),
    ['a.txt'],
    'посторонний файл не перемещается и не удаляется никогда',
  );
  assert.deepEqual(manifest.foreignEntries, ['later.txt']);
});
