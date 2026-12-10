/**
 * Файловые утилиты для backup/restore скриптов.
 */
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

export function sha256File(path) {
  const hash = createHash('sha256');
  hash.update(readFileSync(path));
  return hash.digest('hex');
}

export function listFiles(root) {
  if (!existsSync(root)) {
    return [];
  }
  const out = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const abs = join(dir, entry.name);
      if (entry.isSymbolicLink()) {
        continue;
      }
      if (entry.isDirectory()) {
        walk(abs);
      } else if (entry.isFile()) {
        out.push(abs);
      }
    }
  };
  walk(root);
  out.sort((a, b) => a.localeCompare(b));
  return out;
}

export function copyFileEnsured(src, dst) {
  mkdirSync(dirname(dst), { recursive: true });
  copyFileSync(src, dst);
}

export function ensureEmptyDirectory(path) {
  if (!existsSync(path)) {
    mkdirSync(path, { recursive: true });
    return;
  }
  const entries = readdirSync(path);
  if (entries.length > 0) {
    throw new Error(`Каталог назначения не пуст: ${path}`);
  }
}

export function isSameOrInside(parent, child) {
  const p = resolve(parent);
  const c = resolve(child);
  return c === p || c.startsWith(p + '\\') || c.startsWith(p + '/');
}

export function readJson(path) {
  return JSON.parse(readFileSync(path, 'utf8'));
}

export function writeJson(path, value) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(value, null, 2) + '\n', 'utf8');
}

export function toPosixPath(path) {
  return path.split('\\').join('/');
}

export function relPosix(root, file) {
  return toPosixPath(relative(root, file));
}
