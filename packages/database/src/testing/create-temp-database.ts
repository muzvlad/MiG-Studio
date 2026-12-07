/**
 * Тестовая инфраструктура пакета.
 *
 * Каждый тест, работающий с файловой системой, получает отдельный временный
 * storage root и отдельную временную базу: тесты не делят состояние и не пишут
 * в рабочую студию (`IMPLEMENTATION_PLAN.md` §9.7, §10.7).
 *
 * Тесты работают с реальными файлами SQLite, а не с mock-драйвером: проверка
 * должна подтверждать поведение настоящей БД.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { openStorageConnection, type ManagedConnection } from '../connection/open-connection.js';
import { runMigrations } from '../migrations/run-migrations.js';

/** Изолированная временная база данных. */
export interface TemporaryDatabase {
  /** Временный корень storage. */
  readonly storageRoot: string;
  /** Путь к файлу временной базы данных. */
  readonly databasePath: string;
  /** Открытое подключение к временной базе. */
  readonly connection: ManagedConnection;
  /** Закрывает подключение и удаляет временный каталог. Повторный вызов безопасен. */
  cleanup(): void;
}

/** Параметры создания временной базы данных. */
export interface CreateTemporaryDatabaseOptions {
  /**
   * Применить миграции сразу после открытия. По умолчанию `true`:
   * большинству тестов нужна готовая схема.
   */
  readonly migrate?: boolean;
  /** Префикс имени временного каталога. */
  readonly prefix?: string;
}

/**
 * Создаёт изолированную временную базу данных с применёнными миграциями.
 */
export function createTemporaryDatabase(
  options: CreateTemporaryDatabaseOptions = {},
): TemporaryDatabase {
  const prefix = options.prefix ?? 'mig-studio-db-test-';
  const storageRoot = mkdtempSync(join(tmpdir(), prefix));

  const connection = openStorageConnection({ storageRoot });

  if (options.migrate ?? true) {
    runMigrations(connection.client);
  }

  let cleaned = false;

  return {
    storageRoot,
    databasePath: connection.databasePath,
    connection,
    cleanup(): void {
      if (cleaned) {
        return;
      }
      cleaned = true;
      connection.close();
      rmSync(storageRoot, { recursive: true, force: true });
    },
  };
}
