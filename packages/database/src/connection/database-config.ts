/**
 * Конфигурация размещения базы данных и раскладка каталогов storage.
 *
 * Путь к файлу БД задаётся конфигурацией, а не жёстко зашитым в исходники:
 * пакет получает корень пользовательского storage (`MIG_STORAGE_ROOT`,
 * `ARCHITECTURE.md` §6.4) и сам выводит из него канонический путь
 * `<storageRoot>/database/mig-studio.db` (§4 «Схема» DATABASE_SCHEMA.md).
 */
import { mkdirSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';

/** Каталог файла базы данных внутри storage root. */
export const DATABASE_DIRECTORY_NAME = 'database';

/** Имя файла базы данных. */
export const DATABASE_FILE_NAME = 'mig-studio.db';

/**
 * Раскладка каталогов storage (`ARCHITECTURE.md` §4, `storage/README.md`).
 *
 * Каталоги создаются при первом обращении к базе: этап 1 их не создавал,
 * они появляются вместе с data foundation.
 */
export const STORAGE_DIRECTORIES = [
  'database',
  'projects',
  'assets',
  'cache',
  'renders',
  'quarantine',
  'temp',
] as const;

/** Конфигурация базы данных. */
export interface DatabaseConfig {
  /** Корень пользовательского storage (`MIG_STORAGE_ROOT`). */
  readonly storageRoot: string;
  /**
   * Явный путь к файлу БД. По умолчанию — `<storageRoot>/database/mig-studio.db`.
   * Нужен для нестандартного размещения и для изолированных проверок.
   */
  readonly databasePath?: string;
}

/** Возвращает абсолютный путь к файлу базы данных по конфигурации. */
export function resolveDatabasePath(config: DatabaseConfig): string {
  if (config.databasePath !== undefined) {
    return resolve(config.databasePath);
  }
  return resolve(join(config.storageRoot, DATABASE_DIRECTORY_NAME, DATABASE_FILE_NAME));
}

/**
 * Создаёт корень storage и каталоги документированной раскладки.
 *
 * Идемпотентна: существующие каталоги не изменяются.
 */
export function ensureStorageLayout(storageRoot: string): void {
  const root = resolve(storageRoot);
  mkdirSync(root, { recursive: true });
  for (const directory of STORAGE_DIRECTORIES) {
    mkdirSync(join(root, directory), { recursive: true });
  }
}

/**
 * Относительная метка файла БД для диагностики и интерфейса.
 *
 * Абсолютный путь пользователя во внешний интерфейс не попадает: если файл лежит
 * внутри storage root, возвращается относительный POSIX-путь, иначе — только имя файла.
 */
export function toDatabaseLabel(storageRoot: string, databasePath: string): string {
  const root = resolve(storageRoot);
  const target = resolve(databasePath);
  const relativePath = relative(root, target);

  const isOutsideRoot =
    relativePath === '' ||
    relativePath === '..' ||
    relativePath.startsWith(`..${sep}`) ||
    isAbsolute(relativePath);

  if (isOutsideRoot) {
    const segments = target.split(sep);
    return segments[segments.length - 1] ?? DATABASE_FILE_NAME;
  }

  return relativePath.split(sep).join('/');
}
