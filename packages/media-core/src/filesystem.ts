/**
 * Файловые операции публикации, перемещения и удаления.
 *
 * Граница пакета (ADR-002, план §4.4): это единственное место, где backend
 * перемещает и удаляет файлы. Перемещение выполняется rename в пределах
 * одного тома; существующий файл не перезаписывается — иначе результат
 * другой попытки был бы уничтожен (ADR-047).
 *
 * Каждая операция с файлом проверяет no-follow по всем компонентам пути
 * (ADR-048): символическая ссылка в любом компоненте делает операцию
 * небезопасной.
 */
import { constants, copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, renameSync, rmSync, statfsSync, unlinkSync, type Dirent, type Stats } from 'node:fs';
import { lstat as lstatAsync, readdir as readdirAsync } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { assertNoFollow, canonicalizeRelativePath, resolveStoragePath } from './paths.js';

/** Ошибка файловой операции публикации. */
export class FileOperationError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'FileOperationError';
  }
}

/**
 * Перемещает файл атомарно.
 *
 * Исходный и целевой пути должны находиться на одном томе: `rename` иначе
 * завершится ошибкой `EXDEV`. Целевой файл не перезаписывается — это
 * гарантия того, что результат другой попытки не будет уничтожен.
 */
export function atomicMove(source: string, destination: string): void {
  assertNoFollow(source);
  assertNoFollow(destination);

  if (!existsSync(source)) {
    throw new FileOperationError('исходный файл не найден');
  }
  if (existsSync(destination)) {
    throw new FileOperationError('целевой файл уже существует');
  }

  mkdirSync(dirname(destination), { recursive: true });

  try {
    renameSync(source, destination);
  } catch (error: unknown) {
    throw new FileOperationError('перемещение файла не выполнено', { cause: error });
  }
}

/**
 * Удаляет каталог с его содержимым.
 *
 * Используется для temp-каталога попытки: незавершённые файлы не переиспользуются
 * следующей попыткой (ADR-034, §10.5.6).
 */
export function removeDirectory(directory: string): void {
  rmSync(directory, { recursive: true, force: true });
}

/**
 * Удаляет отдельный файл.
 *
 * Файл должен существовать и не быть символической ссылкой: удаление по
 * no-follow проверяется по всем компонентам пути (ADR-048).
 */
export function removeFile(path: string): void {
  assertNoFollow(path);

  let stats: ReturnType<typeof lstatSync>;
  try {
    stats = lstatSync(path);
  } catch (error: unknown) {
    throw new FileOperationError('файл не найден', { cause: error });
  }

  if (stats.isSymbolicLink()) {
    throw new FileOperationError('символическая ссылка не удаляется');
  }
  if (!stats.isFile()) {
    throw new FileOperationError('путь не является обычным файлом');
  }

  try {
    unlinkSync(path);
  } catch (error: unknown) {
    throw new FileOperationError('удаление файла не выполнено', { cause: error });
  }
}

/** Возвращает признак существования пути. */
export function pathExists(path: string): boolean {
  return existsSync(path);
}

/**
 * Копирует файл, не перезаписывая существующий.
 *
 * Используется при переводе материала в канонический уровень доверия: копия
 * создаётся до фиксации metadata, поэтому исходный файл остаётся на месте, а
 * уже существующий файл назначения никогда не затирается.
 */
export function copyFileExclusive(source: string, destination: string): void {
  assertNoFollow(source);
  assertNoFollow(destination);

  if (!existsSync(source)) {
    throw new FileOperationError('исходный файл не найден');
  }
  if (existsSync(destination)) {
    throw new FileOperationError('целевой файл уже существует');
  }

  mkdirSync(dirname(destination), { recursive: true });

  try {
    copyFileSync(source, destination, constants.COPYFILE_EXCL);
  } catch (error: unknown) {
    throw new FileOperationError('копирование файла не выполнено', { cause: error });
  }
}

/**
 * Удаляет каталог, только если он существует и пуст.
 *
 * Непустой каталог остаётся на месте: посторонние файлы не удаляются никогда
 * (`docs/ARCHITECTURE.md` §8.4.2).
 */
export function removeDirectoryIfEmpty(path: string): boolean {
  if (!existsSync(path)) {
    return true;
  }

  const stats = lstatSync(path);
  if (!stats.isDirectory() || stats.isSymbolicLink()) {
    return false;
  }

  try {
    rmSync(path, { recursive: false });
  } catch {
    return false;
  }
  return true;
}

/**
 * Удаляет дерево каталогов, в котором не осталось файлов.
 *
 * Используется после перемещения содержимого в карантин: на месте остаются
 * только пустые каталоги. Файлы не удаляются никогда: каталог с посторонним
 * содержимым остаётся на месте целиком (`docs/ARCHITECTURE.md` §8.4.2).
 */
export function removeEmptyDirectoryTree(path: string): boolean {
  if (!existsSync(path)) {
    return true;
  }

  const stats = lstatSync(path);
  if (!stats.isDirectory() || stats.isSymbolicLink()) {
    return false;
  }

  for (const child of readdirSync(path)) {
    removeEmptyDirectoryTree(join(path, child));
  }

  if (readdirSync(path).length > 0) {
    return false;
  }

  try {
    rmSync(path, { recursive: false });
  } catch {
    return false;
  }
  return true;
}

/**
 * Возвращает число свободных байт на томе, где расположен путь.
 *
 * Используется preflight карантина: карантин не освобождает место за счёт
 * чужого payload, поэтому нехватка места отклоняет удаление до его начала
 * (ADR-046).
 */
export function freeSpaceBytes(path: string): number {
  const stats = statfsSync(path);
  return stats.bavail * stats.bsize;
}

/** Файл в дереве каталогов storage. */
export interface StorageFileEntry {
  /** Путь файла относительно корня обхода. */
  readonly relativePath: string;
  /** Размер файла в байтах. */
  readonly sizeBytes: number;
  /** Время последнего изменения файла в миллисекундах epoch. */
  readonly modifiedAt: number;
}

/**
 * Перечисляет файлы дерева каталогов внутри storage.
 *
 * Обход выполняется по `lstat`: символические ссылки и специальные файлы не
 * перечисляются — их назначение не читается, а путь не является файлом
 * (ADR-048). Порядок записей детерминирован (сортировка по пути).
 */
export function listStorageFiles(storageRoot: string, rootPath: string): StorageFileEntry[] {
  const rootRelative = canonicalizeRelativePath(rootPath);
  const rootAbsolute = resolveStoragePath(storageRoot, rootRelative);
  assertNoFollow(rootAbsolute);

  if (!existsSync(rootAbsolute)) {
    return [];
  }

  const entries: StorageFileEntry[] = [];
  walk(rootAbsolute, '', entries);
  entries.sort((left, right) => (left.relativePath < right.relativePath ? -1 : 1));
  return entries;
}

/** Обходит каталог и собирает обычные файлы. */
function walk(directoryAbsolute: string, prefix: string, entries: StorageFileEntry[]): void {
  for (const child of readdirSync(directoryAbsolute, { withFileTypes: true })) {
    const childRelative = prefix === '' ? child.name : `${prefix}/${child.name}`;
    const childAbsolute = join(directoryAbsolute, child.name);
    const stats = lstatSync(childAbsolute);

    if (stats.isSymbolicLink()) {
      continue;
    }

    if (stats.isDirectory()) {
      walk(childAbsolute, childRelative, entries);
      continue;
    }

    if (!stats.isFile()) {
      continue;
    }

    entries.push({
      relativePath: childRelative,
      sizeBytes: stats.size,
      modifiedAt: stats.mtimeMs,
    });
  }
}

/**
 * Перечисляет файлы дерева каталогов внутри storage без блокировки event loop.
 *
 * Обход асинхронный: десятки тысяч файлов не останавливают обработку других
 * запросов. Файл, исчезнувший во время обхода, пропускается — параллельное
 * удаление не роняет диагностику (ADR-057).
 *
 * Символические ссылки и специальные файлы не перечисляются: их назначение
 * не читается, а путь не является файлом (ADR-048).
 */
export async function listStorageFilesAsync(
  storageRoot: string,
  rootPath: string,
): Promise<StorageFileEntry[]> {
  const rootRelative = canonicalizeRelativePath(rootPath);
  const rootAbsolute = resolveStoragePath(storageRoot, rootRelative);
  assertNoFollow(rootAbsolute);

  const entries: StorageFileEntry[] = [];
  await walkAsync(rootAbsolute, '', entries);
  entries.sort((left, right) => (left.relativePath < right.relativePath ? -1 : 1));
  return entries;
}

/** Обходит каталог асинхронно и собирает обычные файлы. */
async function walkAsync(
  directoryAbsolute: string,
  prefix: string,
  entries: StorageFileEntry[],
): Promise<void> {
  let children: Dirent[];
  try {
    children = await readdirAsync(directoryAbsolute, { withFileTypes: true });
  } catch (error: unknown) {
    // Каталог исчез или оказался недоступен: обход продолжается, а потерянный
    // путь не приводит к отказу диагностики.
    if (isMissingPathError(error)) {
      return;
    }
    throw error;
  }

  for (const child of children) {
    const childRelative = prefix === '' ? child.name : `${prefix}/${child.name}`;
    const childAbsolute = join(directoryAbsolute, child.name);

    if (child.isSymbolicLink()) {
      continue;
    }

    if (child.isDirectory()) {
      await walkAsync(childAbsolute, childRelative, entries);
      continue;
    }

    let stats: Stats;
    try {
      stats = await lstatAsync(childAbsolute);
    } catch (error: unknown) {
      if (isMissingPathError(error)) {
        continue;
      }
      throw error;
    }

    if (stats.isSymbolicLink() || !stats.isFile()) {
      continue;
    }

    entries.push({
      relativePath: childRelative,
      sizeBytes: stats.size,
      modifiedAt: stats.mtimeMs,
    });
  }
}

/** Проверяет, что путь исчез: `ENOENT` или `ENOTDIR`. */
function isMissingPathError(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException | null)?.code;
  return code === 'ENOENT' || code === 'ENOTDIR';
}
