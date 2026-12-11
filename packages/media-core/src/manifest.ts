/**
 * Построение манифеста удаляемого содержимого.
 *
 * Граница пакета (ADR-002, план §4.4): манифест — файловый инвариант, общий для
 * любого workflow удаления. Модуль не знает про доменные таблицы: он получает
 * корень в storage и возвращает построчный список файлов с индивидуальными
 * SHA-256 и размерами (`docs/ARCHITECTURE.md` §8.4.2).
 *
 * Обход выполняется по `lstat`: символическая ссылка не является файлом
 * манифеста и её назначение никогда не читается. Каталоги в манифест не
 * входят, порядок записей детерминирован (сортировка по относительному пути).
 *
 * Исчезновение файла — это факт, а не сбой: антивирус или параллельная
 * операция могут убрать файл между проверкой и чтением. Такой файл не
 * попадает в манифест, а его путь фиксируется в `missingPaths`. Операция
 * удаления сообщает пользователю, что файл уже отсутствует, и не падает в
 * `500` (`docs/reports/CODE_REVIEW_2026-12-10.md` §3.5).
 */
import { lstatSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { hashFile } from './hashing.js';
import { assertNoFollow, canonicalizeRelativePath, resolveStoragePath } from './paths.js';

/** Корень удаления непригоден для построения манифеста. */
export class InvalidManifestRootError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidManifestRootError';
  }
}

/** Запись манифеста: один файл. */
export interface ManifestFileEntry {
  /** Канонический относительный путь файла внутри корня. */
  readonly relativePath: string;
  /** Размер файла в байтах. */
  readonly sizeBytes: number;
  /** Индивидуальный SHA-256 файла. */
  readonly checksumSha256: string;
}

/**
 * Состояние пути, прочитанное без перехода по ссылкам.
 *
 * Отдельный тип нужен файловой системе манифеста: тесты подменяют обход и
 * считают обращения к файловой системе, не подменяя её поведение.
 */
export interface ManifestPathStats {
  /** Является ли путь каталогом. */
  readonly isDirectory: boolean;
  /** Является ли путь обычным файлом. */
  readonly isFile: boolean;
  /** Является ли путь символической ссылкой. */
  readonly isSymbolicLink: boolean;
  /** Размер файла в байтах. */
  readonly sizeBytes: number;
}

/**
 * Файловая система обхода манифеста.
 *
 * Подменяется в тестах: реальный обход на живой файловой системе не позволяет
 * детерминированно воспроизвести исчезновение файла в середине обхода и
 * посчитать число обращений к диску.
 */
export interface ManifestFileSystem {
  /**
   * Перечисляет имена детей каталога.
   *
   * @returns имена детей или `null`, если каталог исчез
   */
  readDirectory(absolutePath: string): readonly string[] | null;
  /**
   * Читает состояние пути.
   *
   * @returns состояние пути или `null`, если путь исчез
   */
  statPath(absolutePath: string): ManifestPathStats | null;
}

/** Построенный манифест корня удаления. */
export interface BuiltManifest {
  /** Записи манифеста в детерминированном порядке. */
  readonly entries: readonly ManifestFileEntry[];
  /** Суммарный размер файлов манифеста. */
  readonly totalBytes: number;
  /** Относительные пути symlink'ов, пропущенных при обходе. */
  readonly skippedSymlinks: readonly string[];
  /** Относительные пути записей, которые не являются обычными файлами. */
  readonly skippedSpecialEntries: readonly string[];
  /** Относительные пути файлов, появившихся в корне после построения манифеста. */
  readonly foreignEntries: readonly string[];
  /** Относительные пути файлов, исчезнувших во время построения манифеста. */
  readonly missingPaths: readonly string[];
}

/** Параметры построения манифеста. */
export interface BuildManifestOptions {
  /** Корень storage. */
  readonly storageRoot: string;
  /** Канонический относительный путь удаляемого корня. */
  readonly rootPath: string;
  /**
   * Ограничить манифест перечисленными файлами.
   *
   * Используется для `scope = 'file'`: состав удаления задаётся `stored_path`
   * сущности, а не обходом каталога. Файлы, не перечисленные здесь, в манифест
   * не попадают и не удаляются никогда.
   */
  readonly onlyFiles?: readonly string[];
  /** Подменяемая файловая система обхода: используется в тестах. */
  readonly fileSystem?: ManifestFileSystem;
}

/**
 * Строит манифест содержимого каталога.
 *
 * @throws InvalidStoragePathError путь корня неканоничен или выходит за storage
 * @throws InvalidManifestRootError корень удаления исчез или не является каталогом
 */
export async function buildDeletionManifest(
  options: BuildManifestOptions,
): Promise<BuiltManifest> {
  const fileSystem = options.fileSystem ?? DEFAULT_FILE_SYSTEM;
  const rootRelative = canonicalizeRelativePath(options.rootPath);
  const rootAbsolute = resolveStoragePath(options.storageRoot, rootRelative);
  assertNoFollow(rootAbsolute);

  const rootStats = fileSystem.statPath(rootAbsolute);
  if (rootStats === null) {
    throw new InvalidManifestRootError('корень удаления не найден');
  }
  if (!rootStats.isDirectory) {
    throw new InvalidManifestRootError('корень удаления не является каталогом');
  }

  const entries: ManifestFileEntry[] = [];
  const skippedSymlinks: string[] = [];
  const skippedSpecialEntries: string[] = [];
  const missingPaths: string[] = [];
  const directories: DirectorySnapshot[] = [];

  if (options.onlyFiles === undefined) {
    await collectDirectory(
      fileSystem,
      rootAbsolute,
      '',
      entries,
      skippedSymlinks,
      skippedSpecialEntries,
      missingPaths,
      directories,
    );
  } else {
    for (const relativePath of options.onlyFiles) {
      const canonical = canonicalizeRelativePath(relativePath);
      const fileAbsolute = resolveStoragePath(options.storageRoot, `${rootRelative}/${canonical}`);
      assertNoFollow(fileAbsolute);

      const stats = fileSystem.statPath(fileAbsolute);
      if (stats === null) {
        missingPaths.push(canonical);
        continue;
      }
      if (stats.isSymbolicLink) {
        skippedSymlinks.push(canonical);
        continue;
      }
      if (!stats.isFile) {
        skippedSpecialEntries.push(canonical);
        continue;
      }

      const checksum = await hashFileSafe(fileAbsolute);
      if (checksum === null) {
        missingPaths.push(canonical);
        continue;
      }

      entries.push({
        relativePath: canonical,
        sizeBytes: stats.sizeBytes,
        checksumSha256: checksum,
      });
    }
  }

  entries.sort((left, right) => (left.relativePath < right.relativePath ? -1 : 1));
  missingPaths.sort((left, right) => (left < right ? -1 : 1));

  const totalBytes = entries.reduce((sum, entry) => sum + entry.sizeBytes, 0);

  return {
    entries,
    totalBytes,
    skippedSymlinks,
    skippedSpecialEntries,
    foreignEntries: collectForeignEntries(fileSystem, directories),
    missingPaths,
  };
}

/** Снимок каталога, снятый во время обхода. */
interface DirectorySnapshot {
  /** Абсолютный путь каталога. */
  readonly absolutePath: string;
  /** Относительный путь каталога внутри корня. */
  readonly prefix: string;
  /** Имена детей, встреченных при обходе. */
  readonly names: readonly string[];
}

/**
 * Собирает содержимое каталога рекурсивно.
 *
 * Каждый файл читается один раз: `lstat` вызывается ровно один раз на файл, а
 * каталог перечисляется повторно только для сравнения состава — без `lstat` и
 * без рекурсии. Второй полный обход дерева не выполняется.
 */
async function collectDirectory(
  fileSystem: ManifestFileSystem,
  directoryAbsolute: string,
  prefix: string,
  entries: ManifestFileEntry[],
  skippedSymlinks: string[],
  skippedSpecialEntries: string[],
  missingPaths: string[],
  directories: DirectorySnapshot[],
): Promise<void> {
  const names = fileSystem.readDirectory(directoryAbsolute);
  if (names === null) {
    if (prefix === '') {
      throw new InvalidManifestRootError('корень удаления исчез во время обхода');
    }
    missingPaths.push(prefix);
    return;
  }

  directories.push({ absolutePath: directoryAbsolute, prefix, names });

  for (const name of names) {
    const childRelative = prefix === '' ? name : `${prefix}/${name}`;
    const childAbsolute = join(directoryAbsolute, name);
    const stats = fileSystem.statPath(childAbsolute);

    if (stats === null) {
      missingPaths.push(childRelative);
      continue;
    }

    if (stats.isSymbolicLink) {
      skippedSymlinks.push(childRelative);
      continue;
    }

    if (stats.isDirectory) {
      await collectDirectory(
        fileSystem,
        childAbsolute,
        childRelative,
        entries,
        skippedSymlinks,
        skippedSpecialEntries,
        missingPaths,
        directories,
      );
      continue;
    }

    if (!stats.isFile) {
      skippedSpecialEntries.push(childRelative);
      continue;
    }

    const checksum = await hashFileSafe(childAbsolute);
    if (checksum === null) {
      missingPaths.push(childRelative);
      continue;
    }

    entries.push({
      relativePath: canonicalizeRelativePath(childRelative),
      sizeBytes: stats.sizeBytes,
      checksumSha256: checksum,
    });
  }
}

/**
 * Находит файлы корня, не вошедшие в манифест.
 *
 * Такие файлы не перемещаются и не удаляются никогда: каталог остаётся на
 * месте, а факт фиксируется событием `DELETE_SOURCE_NOT_EMPTY`.
 *
 * Состав каталогов сравнивается по снимкам обхода: файл, появившийся после
 * того, как каталог был перечислен, в манифест не попадает. Повторное
 * перечисление не читает состояние файлов — `lstat` на каждый файл выполняется
 * ровно один раз.
 */
function collectForeignEntries(
  fileSystem: ManifestFileSystem,
  directories: readonly DirectorySnapshot[],
): string[] {
  const foreign = new Set<string>();

  for (const directory of directories) {
    const current = fileSystem.readDirectory(directory.absolutePath);
    if (current === null) {
      continue;
    }
    const known = new Set(directory.names);
    for (const name of current) {
      if (known.has(name)) {
        continue;
      }
      foreign.add(directory.prefix === '' ? name : `${directory.prefix}/${name}`);
    }
  }

  return [...foreign].sort((left, right) => (left < right ? -1 : 1));
}

/**
 * Считает SHA-256 файла, переживая исчезновение файла.
 *
 * @returns хеш файла или `null`, если файл исчез до завершения чтения
 */
async function hashFileSafe(path: string): Promise<string | null> {
  try {
    return await hashFile(path);
  } catch (error: unknown) {
    if (isMissingError(error)) {
      return null;
    }
    throw error;
  }
}

/** Проверяет, что ошибка означает исчезновение пути. */
function isMissingError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  const code = (error as { readonly code?: unknown }).code;
  return code === 'ENOENT' || code === 'ENOTDIR';
}

/** Файловая система манифеста по умолчанию: реальные `readdir` и `lstat`. */
const DEFAULT_FILE_SYSTEM: ManifestFileSystem = {
  readDirectory(absolutePath: string): readonly string[] | null {
    try {
      return readdirSync(absolutePath);
    } catch (error: unknown) {
      if (isMissingError(error)) {
        return null;
      }
      throw error;
    }
  },

  statPath(absolutePath: string): ManifestPathStats | null {
    try {
      const stats = lstatSync(absolutePath);
      return {
        isDirectory: stats.isDirectory(),
        isFile: stats.isFile(),
        isSymbolicLink: stats.isSymbolicLink(),
        sizeBytes: stats.size,
      };
    } catch (error: unknown) {
      if (isMissingError(error)) {
        return null;
      }
      throw error;
    }
  },
};
