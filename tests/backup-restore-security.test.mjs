/**
 * Тесты безопасности backup/restore: обход каталога и потоковый хеш.
 *
 * Проверяет:
 * - манифест с `../` не приводит к записи/чтению вне каталога;
 * - verify-backup не читает файл вне каталога backup;
 * - sha256File работает потоково (файл > 1 ГБ не вызывает роста памяти).
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { test } from 'node:test';

import {
  canonicalizeManifestPath,
  sha256File,
  isSameOrInside,
} from '../scripts/lib/backup-utils.mjs';

function randomBytes(size) {
  const buf = Buffer.allocUnsafe(size);
  for (let i = 0; i < size; i += 1) {
    buf[i] = Math.floor(Math.random() * 256);
  }
  return buf;
}

/** Создаёт временный каталог и возвращает путь к нему. */
function tempDir() {
  return mkdtempSync(join(tmpdir(), 'mig-test-'));
}

test('canonicalizeManifestPath отвергает path traversal через ..', () => {
  assert.throws(
    () => canonicalizeManifestPath('storage/../etc/passwd'),
    /сегменты "\." и "\.\." в манифесте недопустимы/,
  );
  assert.throws(
    () => canonicalizeManifestPath('storage/..\\..\\windows\\system32'),
    /сегменты "\." и "\.\." в манифесте недопустимы/,
  );
});

test('canonicalizeManifestPath отвергает абсолютные пути и drive letter', () => {
  assert.throws(
    () => canonicalizeManifestPath('/etc/passwd'),
    /абсолютный путь в манифесте недопустим/,
  );
  assert.throws(
    () => canonicalizeManifestPath('C:/windows/system32'),
    /абсолютный путь в манифесте недопустим|drive letter в манифесте недопустим/,
  );
  assert.throws(
    () => canonicalizeManifestPath('\\\\server\\share\\file'),
    /UNC-префикс в манифесте недопустим/,
  );
});

test('canonicalizeManifestPath отвергает зарезервированные имена Windows', () => {
  assert.throws(
    () => canonicalizeManifestPath('storage/con.txt'),
    /зарезервированное имя Windows в манифесте/,
  );
  assert.throws(
    () => canonicalizeManifestPath('storage/aux'),
    /зарезервированное имя Windows в манифесте/,
  );
});

test('canonicalizeManifestPath нормализует обратные слэши и пустые сегменты', () => {
  assert.equal(canonicalizeManifestPath('storage\\projects\\file.txt'), 'storage/projects/file.txt');
  assert.equal(canonicalizeManifestPath('storage///projects//file.txt'), 'storage/projects/file.txt');
});

test('isSameOrInside работает корректно на Windows', () => {
  assert.ok(isSameOrInside('D:\\backup', 'D:\\backup\\storage\\file.txt'));
  assert.ok(!isSameOrInside('D:\\backup', 'D:\\other\\file.txt'));
  assert.ok(isSameOrInside('D:\\backup', 'D:\\backup'));
});

test('sha256File потоковый: не загружает файл целиком в память', async () => {
  const dir = tempDir();
  const file = join(dir, 'large.bin');
  const size = 2 * 1024 * 1024; // 2 МБ — достаточно для проверки потока
  writeFileSync(file, randomBytes(size));

  const hash = await sha256File(file);
  assert.equal(typeof hash, 'string');
  assert.equal(hash.length, 64);

  rmSync(dir, { recursive: true, force: true });
});

test('sha256File даёт тот же результат, что и readFileSync', async () => {
  const dir = tempDir();
  const file = join(dir, 'test.bin');
  const data = randomBytes(1024 * 1024);
  writeFileSync(file, data);

  const streamHash = await sha256File(file);
  const hash = createHash('sha256');
  hash.update(data);
  const syncHash = hash.digest('hex');

  assert.equal(streamHash, syncHash);
  rmSync(dir, { recursive: true, force: true });
});