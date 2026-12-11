/**
 * Канонизация относительных путей и их разрешение внутри storage root.
 *
 * Граница пакета (ADR-002, план §4.4): файловые инварианты не знают про SQL и
 * доменные таблицы. Единственное место, где появляется логика нормализации
 * путей и no-follow, — здесь; остальные модули используют эти функции и не
 * строят пути самостоятельно.
 *
 * Канонический путь — POSIX-путь без ведущего `/`, без `..`, без `.`, без
 * drive letter, без UNC-префикса и без NUL: эквивалентные формы не должны
 * порождать два разных представления одного файла (ADR-048).
 */
import { lstatSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';

import type { StorageRelativePath } from './storage-path.js';

/** Управляющие символы: NUL и прочие непечатаемые коды. */
const CONTROL_CHARACTER_PATTERN = /[\u0000-\u001F\u007F]/u;

/** Имена, зарезервированные Windows: такой файл нельзя создать. */
const WINDOWS_RESERVED_NAMES = new Set([
  'CON',
  'PRN',
  'AUX',
  'NUL',
  'COM1',
  'COM2',
  'COM3',
  'COM4',
  'COM5',
  'COM6',
  'COM7',
  'COM8',
  'COM9',
  'LPT1',
  'LPT2',
  'LPT3',
  'LPT4',
  'LPT5',
  'LPT6',
  'LPT7',
  'LPT8',
  'LPT9',
]);

/**
 * Проверяет, что имя зарезервировано операционной системой Windows.
 *
 * Windows резервирует `CON`, `PRN`, `AUX`, `NUL`, `COM1`–`COM9` и
 * `LPT1`–`LPT9` с любым расширением: `con.png` создать нельзя так же, как
 * `con`. Сравнение регистронезависимое и выполняется по основе имени — части
 * до первой точки.
 *
 * Правило действует на всех платформах: переносимость важнее разницы в
 * поведении операционных систем, а путь из import на Windows иначе падает с
 * непонятной ошибкой создания файла.
 */
export function isWindowsReservedName(name: string): boolean {
  const trimmed = name.replace(/[ .]+$/u, '');
  const dot = trimmed.indexOf('.');
  const base = dot === -1 ? trimmed : trimmed.slice(0, dot);
  return WINDOWS_RESERVED_NAMES.has(base.toUpperCase());
}

/** Ошибка канонизации пути. */
export class InvalidStoragePathError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidStoragePathError';
  }
}

/**
 * Приводит путь к канонической форме.
 *
 * Разделители приводятся к `/`, повторные разделители схлопываются. Запрещены:
 * абсолютные пути, `..` и `.` как сегменты, drive letter (`C:`), UNC-префикс
 * (`\\server\share`), NUL-символ, управляющие символы, `:` внутри сегмента
 * (alternate data stream в Windows), конечные пробелы или точки в имени
 * сегмента и зарезервированные имена Windows (с учётом расширения: `con.png`
 * запрещён так же, как `con`).
 *
 * Эквивалентные формы пути дают одну и ту же каноническую строку: `sub\a.png`
 * и `sub/a.png` не могут стать двумя разными файлами (ADR-048).
 */
export function canonicalizeRelativePath(path: string): StorageRelativePath {
  if (typeof path !== 'string' || path.length === 0) {
    throw new InvalidStoragePathError('путь не должен быть пустым');
  }
  if (path.includes('\0')) {
    throw new InvalidStoragePathError('путь не должен содержать NUL-символ');
  }
  if (isAbsolute(path) || path.startsWith('/')) {
    throw new InvalidStoragePathError('абсолютный путь недопустим');
  }
  if (/^[a-zA-Z]:/.test(path)) {
    throw new InvalidStoragePathError('drive letter в пути недопустим');
  }
  if (path.startsWith('\\\\') || path.startsWith('//')) {
    throw new InvalidStoragePathError('UNC-префикс в пути недопустим');
  }

  const segments = path.replaceAll('\\', '/').split('/').filter((segment) => segment !== '');
  if (segments.length === 0) {
    throw new InvalidStoragePathError('путь не должен быть пустым');
  }

  for (const segment of segments) {
    assertSegmentIsSafe(segment);
  }

  return segments.join('/') as StorageRelativePath;
}

/**
 * Сравнивает два канонических пути с учётом регистрозависимости платформы.
 *
 * На Windows сравнение регистронезависимое: `sub/A.png` и `sub/a.png` — один и
 * тот же файл, поэтому две записи манифеста для них недопустимы (ADR-048).
 */
export function compareStoragePaths(left: string, right: string): number {
  const normalizedLeft = process.platform === 'win32' ? left.toLowerCase() : left;
  const normalizedRight = process.platform === 'win32' ? right.toLowerCase() : right;

  if (normalizedLeft < normalizedRight) {
    return -1;
  }
  if (normalizedLeft > normalizedRight) {
    return 1;
  }
  return 0;
}

/** Проверяет, что сегмент пути безопасен для файловой системы. */
function assertSegmentIsSafe(segment: string): void {
  if (segment === '.' || segment === '..') {
    throw new InvalidStoragePathError('сегменты "." и ".." в пути недопустимы');
  }
  if (CONTROL_CHARACTER_PATTERN.test(segment)) {
    throw new InvalidStoragePathError('управляющие символы в пути недопустимы');
  }
  if (segment.includes(':')) {
    throw new InvalidStoragePathError('двоеточие в пути недопустимо');
  }
  if (segment.endsWith(' ') || segment.endsWith('.')) {
    throw new InvalidStoragePathError('конечные пробелы и точки в имени сегмента недопустимы');
  }
  if (isWindowsReservedName(segment)) {
    throw new InvalidStoragePathError('имя сегмента зарезервировано операционной системой');
  }
}

/**
 * Разрешает относительный путь внутри storage root.
 *
 * Возвращается абсолютный путь; выход за пределы storage root невозможен:
 * канонический путь не содержит `..`, а дополнительная проверка результата
 * страхует от ошибок самого разрешения.
 */
export function resolveStoragePath(storageRoot: string, relativePath: string): string {
  if (typeof storageRoot !== 'string' || storageRoot.length === 0) {
    throw new InvalidStoragePathError('storage root не должен быть пустым');
  }

  const canonical = canonicalizeRelativePath(relativePath);
  const root = resolve(storageRoot);
  const target = resolve(root, canonical.replaceAll('/', sep));

  const prefix = root.endsWith(sep) ? root : `${root}${sep}`;
  if (!target.startsWith(prefix)) {
    throw new InvalidStoragePathError('путь выходит за пределы storage root');
  }

  return target;
}

/**
 * Возвращает относительный путь файла относительно storage root.
 *
 * Используется для построения ссылок на результат: наружу выдаётся
 * относительный путь, а не абсолютный путь файловой системы.
 */
export function toStorageRelativePath(storageRoot: string, absolutePath: string): StorageRelativePath {
  const root = resolve(storageRoot);
  const target = resolve(absolutePath);
  const value = relative(root, target);
  if (value.length === 0 || value.startsWith('..') || isAbsolute(value)) {
    throw new InvalidStoragePathError('путь выходит за пределы storage root');
  }
  return canonicalizeRelativePath(value);
}

/**
 * Проверяет, что путь не является ссылкой.
 *
 * Проверяются все существующие сегменты пути: symlink в любом из них делает
 * последующую файловую операцию небезопасной. Несуществующий путь считается
 * безопасным — создавать его разрешено, но проверять после создания нужно
 * повторно.
 */
export function assertNoFollow(path: string): void {
  const target = resolve(path);
  const segments: string[] = [];
  let current = target;

  while (true) {
    segments.unshift(current);
    const parent = resolve(current, '..');
    if (parent === current) {
      break;
    }
    current = parent;
  }

  for (const segment of segments) {
    let stats: ReturnType<typeof lstatSync>;
    try {
      stats = lstatSync(segment);
    } catch {
      continue;
    }
    if (stats.isSymbolicLink()) {
      throw new InvalidStoragePathError('путь проходит через символическую ссылку');
    }
  }
}
