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
}

/**
 * Строит манифест содержимого каталога.
 *
 * @throws InvalidStoragePathError путь корня неканоничен или выходит за storage
 */
export async function buildDeletionManifest(
  options: BuildManifestOptions,
): Promise<BuiltManifest> {
  const rootRelative = canonicalizeRelativePath(options.rootPath);
  const rootAbsolute = resolveStoragePath(options.storageRoot, rootRelative);
  assertNoFollow(rootAbsolute);

  const rootStats = lstatSync(rootAbsolute);
  if (!rootStats.isDirectory()) {
    throw new InvalidManifestRootError('корень удаления не является каталогом');
  }

  const entries: ManifestFileEntry[] = [];
  const skippedSymlinks: string[] = [];
  const skippedSpecialEntries: string[] = [];

  if (options.onlyFiles === undefined) {
    await collectDirectory(rootAbsolute, '', entries, skippedSymlinks, skippedSpecialEntries);
  } else {
    for (const relativePath of options.onlyFiles) {
      const canonical = canonicalizeRelativePath(relativePath);
      const fileAbsolute = resolveStoragePath(options.storageRoot, `${rootRelative}/${canonical}`);
      assertNoFollow(fileAbsolute);

      const stats = lstatSync(fileAbsolute);
      if (stats.isSymbolicLink()) {
        skippedSymlinks.push(canonical);
        continue;
      }
      if (!stats.isFile()) {
        skippedSpecialEntries.push(canonical);
        continue;
      }

      entries.push({
        relativePath: canonical,
        sizeBytes: stats.size,
        checksumSha256: await hashFile(fileAbsolute),
      });
    }
  }

  entries.sort((left, right) => (left.relativePath < right.relativePath ? -1 : 1));

  const totalBytes = entries.reduce((sum, entry) => sum + entry.sizeBytes, 0);

  return {
    entries,
    totalBytes,
    skippedSymlinks,
    skippedSpecialEntries,
    foreignEntries: collectForeignEntries(rootAbsolute, entries),
  };
}

/** Собирает содержимое каталога рекурсивно. */
async function collectDirectory(
  directoryAbsolute: string,
  prefix: string,
  entries: ManifestFileEntry[],
  skippedSymlinks: string[],
  skippedSpecialEntries: string[],
): Promise<void> {
  const children = readdirSync(directoryAbsolute, { withFileTypes: true });

  for (const child of children) {
    const childRelative = prefix === '' ? child.name : `${prefix}/${child.name}`;
    const childAbsolute = join(directoryAbsolute, child.name);
    const stats = lstatSync(childAbsolute);

    if (stats.isSymbolicLink()) {
      skippedSymlinks.push(childRelative);
      continue;
    }

    if (stats.isDirectory()) {
      await collectDirectory(childAbsolute, childRelative, entries, skippedSymlinks, skippedSpecialEntries);
      continue;
    }

    if (!stats.isFile()) {
      skippedSpecialEntries.push(childRelative);
      continue;
    }

    entries.push({
      relativePath: canonicalizeRelativePath(childRelative),
      sizeBytes: stats.size,
      checksumSha256: await hashFile(childAbsolute),
    });
  }
}

/**
 * Находит файлы корня, не вошедшие в манифест.
 *
 * Такие файлы не перемещаются и не удаляются никогда: каталог остаётся на
 * месте, а факт фиксируется событием `DELETE_SOURCE_NOT_EMPTY`.
 */
function collectForeignEntries(
  rootAbsolute: string,
  entries: readonly ManifestFileEntry[],
): string[] {
  const known = new Set(entries.map((entry) => entry.relativePath));
  const foreign: string[] = [];

  const walk = (directoryAbsolute: string, prefix: string): void => {
    for (const child of readdirSync(directoryAbsolute, { withFileTypes: true })) {
      const childRelative = prefix === '' ? child.name : `${prefix}/${child.name}`;
      const childAbsolute = join(directoryAbsolute, child.name);
      const stats = lstatSync(childAbsolute);

      if (stats.isSymbolicLink()) {
        continue;
      }
      if (stats.isDirectory()) {
        walk(childAbsolute, childRelative);
        continue;
      }
      if (!stats.isFile()) {
        continue;
      }
      if (!known.has(childRelative)) {
        foreign.push(childRelative);
      }
    }
  };

  walk(rootAbsolute, '');
  foreign.sort((left, right) => (left < right ? -1 : 1));
  return foreign;
}
