/**
 * Страховочная копия базы данных.
 *
 * Копия создаётся через SQLite backup API, а не копированием файла: активная база
 * может находиться в режиме WAL, и простое копирование `.db` не гарантирует
 * согласованный снимок (`docs/DATABASE_SCHEMA.md` §9).
 *
 * Модуль не реализует политику production-backup: целевой диск и срок хранения
 * не утверждены владельцем. Здесь только локальная страховка перед миграцией.
 */
import { existsSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import Database from 'better-sqlite3';

import type { ManagedConnection } from './open-connection.js';

/** Каталог локальных страховочных копий внутри `storage/database`. */
export const BACKUP_DIRECTORY_NAME = 'backups';

/** Результат создания страховочной копии. */
export interface DatabaseBackupResult {
  /** Абсолютный путь к созданной копии. */
  readonly backupPath: string;
  /** Число страниц в копии. */
  readonly pageCount: number;
  /** Результат `PRAGMA integrity_check` по копии. */
  readonly integrityCheck: string;
}

/** Параметры создания страховочной копии. */
export interface CreateDatabaseBackupOptions {
  /** Каталог, в который помещается копия. */
  readonly backupDirectory: string;
  /**
   * Префикс имени файла копии. По умолчанию `mig-studio`.
   */
  readonly fileNamePrefix?: string;
}

/**
 * Формирует имя файла копии с меткой времени.
 *
 * Метка времени записывается в ISO-формате с заменой разделителей: имя файла
 * остаётся безопасным для любой файловой системы.
 */
function buildBackupFileName(prefix: string, timestamp: Date): string {
  const stamp = timestamp.toISOString().replace(/[:.]/g, '-');
  return `${prefix}-${stamp}.db`;
}

/**
 * Создаёт страховочную копию базы данных и проверяет её открытием.
 *
 * Копия считается пригодной только после того, как она открыта отдельным
 * соединением и прошла `integrity_check`: непригодная копия удаляется, чтобы
 * ошибочный файл не выглядел рабочим резервным экземпляром.
 */
export async function createDatabaseBackup(
  connection: ManagedConnection,
  options: CreateDatabaseBackupOptions,
): Promise<DatabaseBackupResult> {
  const prefix = options.fileNamePrefix ?? 'mig-studio';
  mkdirSync(options.backupDirectory, { recursive: true });

  const backupPath = join(options.backupDirectory, buildBackupFileName(prefix, new Date()));

  await connection.sqlite.backup(backupPath);

  let verify: Database.Database | null = null;
  try {
    verify = new Database(backupPath, { readonly: true, fileMustExist: true });
    const integrityCheck = String(verify.pragma('integrity_check', { simple: true }));
    const pageCount = Number(verify.pragma('page_count', { simple: true }));

    if (integrityCheck !== 'ok') {
      throw new Error(`integrity_check копии вернул «${integrityCheck}»`);
    }

    return { backupPath, pageCount, integrityCheck };
  } catch (error: unknown) {
    rmSync(backupPath, { force: true });
    throw new Error(
      `страховочная копия не прошла проверку открытием: ${
        error instanceof Error ? error.message : String(error)
      }`,
      { cause: error },
    );
  } finally {
    verify?.close();
    // Проверка открытием в режиме WAL оставляет рядом с копией служебные файлы.
    // Копия должна оставаться одним самодостаточным файлом.
    rmSync(`${backupPath}-wal`, { force: true });
    rmSync(`${backupPath}-shm`, { force: true });
  }
}

/**
 * Проверяет наличие файла базы данных.
 *
 * Используется перед миграцией: backup делается только для существующей базы.
 */
export function databaseFileExists(databasePath: string): boolean {
  return existsSync(databasePath);
}
