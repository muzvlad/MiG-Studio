/**
 * Файловые утилиты для backup/restore скриптов.
 */
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync, createReadStream } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

/**
 * Потоковый SHA-256 файла.
 *
 * Читает файл чанками, память не зависит от размера файла.
 * Используется в backup/restore/verify вместо `readFileSync` целиком.
 */
export function sha256File(path) {
  return new Promise((resolvePromise, rejectPromise) => {
    const hash = createHash('sha256');
    const stream = createReadStream(path);
    stream.on('error', rejectPromise);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolvePromise(hash.digest('hex')));
  });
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

/**
 * Канонизирует относительный путь из манифеста backup.
 *
 * Запрещает: абсолютные пути, drive letter, UNC, NUL, сегменты `..`/`.`,
 * обратный слэш, двоеточие в сегменте, зарезервированные имена Windows,
 * конечные пробелы/точки. Разделители нормализуются к POSIX `/`.
 */
export function canonicalizeManifestPath(path) {
  if (typeof path !== 'string' || path.length === 0) {
    throw new Error('путь из манифеста не должен быть пустым');
  }
  if (path.includes('\0')) {
    throw new Error('путь из манифеста не должен содержать NUL-символ');
  }
  if (isAbsolute(path) || path.startsWith('/')) {
    throw new Error('абсолютный путь в манифесте недопустим');
  }
  if (/^[a-zA-Z]:/.test(path)) {
    throw new Error('drive letter в манифесте недопустим');
  }
  if (path.startsWith('\\\\') || path.startsWith('//')) {
    throw new Error('UNC-префикс в манифесте недопустим');
  }

  const segments = path.replaceAll('\\', '/').split('/').filter((segment) => segment !== '');
  if (segments.length === 0) {
    throw new Error('путь из манифеста не должен быть пустым после нормализации');
  }

  for (const segment of segments) {
    if (segment === '.' || segment === '..') {
      throw new Error('сегменты "." и ".." в манифесте недопустимы');
    }
    // Управляющие символы (0x00-0x1F, 0x7F)
    if (/[\x00-\x1F\x7F]/.test(segment)) {
      throw new Error('управляющие символы в манифесте недопустимы');
    }
    if (segment.includes(':')) {
      throw new Error('двоеточие в манифесте недопустимо');
    }
    if (segment.endsWith(' ') || segment.endsWith('.')) {
      throw new Error('конечные пробелы и точки в имени сегмента недопустимы');
    }
    // Зарезервированные имена Windows (с расширением или без)
    const upper = segment.toUpperCase();
    const reserved = ['CON', 'PRN', 'AUX', 'NUL', 'COM1', 'COM2', 'COM3', 'COM4', 'COM5', 'COM6', 'COM7', 'COM8', 'COM9', 'LPT1', 'LPT2', 'LPT3', 'LPT4', 'LPT5', 'LPT6', 'LPT7', 'LPT8', 'LPT9'];
    const baseName = upper.includes('.') ? upper.split('.')[0] : upper;
    if (reserved.includes(baseName)) {
      throw new Error(`зарезервированное имя Windows в манифесте: ${segment}`);
    }
  }

  return segments.join('/');
}

function isAbsolute(path) {
  return path.startsWith('/') || /^[a-zA-Z]:[\\/]/.test(path);
}
