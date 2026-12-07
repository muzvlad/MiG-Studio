/**
 * Подключение к SQLite и его жизненный цикл.
 *
 * Значения PRAGMA взяты из `docs/DATABASE_SCHEMA.md` §1 и применяются при каждом
 * открытии соединения, а не только при миграции (§9.3 правило 3):
 *
 * - `foreign_keys = ON`;
 * - `journal_mode = WAL`;
 * - `busy_timeout = 5000`;
 * - `synchronous = NORMAL`.
 */
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

import Database from 'better-sqlite3';

import { createDbClient, type DatabaseClient } from '../client/create-db-client.js';

import {
  ensureStorageLayout,
  resolveDatabasePath,
  toDatabaseLabel,
  type DatabaseConfig,
} from './database-config.js';

/** Значения PRAGMA, зафиксированные документацией схемы. */
export const SQLITE_PRAGMAS = {
  foreignKeys: 'ON',
  journalMode: 'WAL',
  busyTimeout: 5000,
  synchronous: 'NORMAL',
} as const;

/** Ошибка подключения или применения PRAGMA. */
export class DatabaseConnectionError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = 'DatabaseConnectionError';
  }
}

/**
 * Управляемое подключение к базе данных.
 *
 * Пакет не создаёт глобальный singleton: соединение принадлежит вызывающему коду
 * (в студии — composition root backend'а) и закрывается явно.
 */
export interface ManagedConnection {
  /** Абсолютный путь к файлу базы данных. */
  readonly databasePath: string;
  /** Относительная метка файла для диагностики и интерфейса. */
  readonly databaseLabel: string;
  /** Соединение better-sqlite3. */
  readonly sqlite: Database.Database;
  /** Drizzle-клиент поверх этого соединения. */
  readonly client: DatabaseClient;
  /** Признак открытого соединения. */
  readonly isOpen: boolean;
  /** Закрывает соединение. Повторный вызов безопасен. */
  close(): void;
}

/** Параметры открытия подключения. */
export interface OpenConnectionOptions {
  /** Конфигурация размещения базы данных. */
  readonly config: DatabaseConfig;
  /**
   * Создавать каталог файла БД, если он отсутствует. По умолчанию `true`:
   * база данных — локальный файл, отсутствие каталога не является ошибкой.
   */
  readonly createDirectory?: boolean;
}

/**
 * Применяет документированные PRAGMA к открытому соединению.
 *
 * Порядок важен: `journal_mode` переводит базу в WAL до установки `synchronous`,
 * иначе SQLite отклонит смену уровня синхронизации внутри транзакции.
 */
function applyPragmas(sqlite: Database.Database): void {
  sqlite.pragma(`foreign_keys = ${SQLITE_PRAGMAS.foreignKeys}`);
  sqlite.pragma(`busy_timeout = ${SQLITE_PRAGMAS.busyTimeout}`);

  const journalMode = sqlite.pragma(`journal_mode = ${SQLITE_PRAGMAS.journalMode}`, { simple: true });
  if (journalMode !== 'wal') {
    throw new DatabaseConnectionError(
      `не удалось включить режим журнала WAL, получено: ${String(journalMode)}`,
    );
  }

  sqlite.pragma(`synchronous = ${SQLITE_PRAGMAS.synchronous}`);
}

/**
 * Открывает подключение к базе данных и готовит его к работе.
 *
 * Ошибки открытия и применения PRAGMA приводят к закрытию частично открытого
 * соединения: утечки соединений не остаётся.
 */
export function openDatabaseConnection(options: OpenConnectionOptions): ManagedConnection {
  const databasePath = resolveDatabasePath(options.config);
  const createDirectory = options.createDirectory ?? true;

  if (createDirectory) {
    try {
      mkdirSync(dirname(databasePath), { recursive: true });
    } catch (error: unknown) {
      throw new DatabaseConnectionError('не удалось создать каталог файла базы данных', {
        cause: error,
      });
    }
  }

  let sqlite: Database.Database;
  try {
    sqlite = new Database(databasePath, { timeout: SQLITE_PRAGMAS.busyTimeout });
  } catch (error: unknown) {
    throw new DatabaseConnectionError('не удалось открыть базу данных', { cause: error });
  }

  try {
    applyPragmas(sqlite);
  } catch (error: unknown) {
    sqlite.close();
    throw error instanceof DatabaseConnectionError
      ? error
      : new DatabaseConnectionError('не удалось применить PRAGMA к базе данных', { cause: error });
  }

  let closed = false;

  return {
    databasePath,
    databaseLabel: toDatabaseLabel(options.config.storageRoot, databasePath),
    sqlite,
    client: createDbClient(sqlite),
    get isOpen(): boolean {
      return !closed;
    },
    close(): void {
      if (closed) {
        return;
      }
      closed = true;
      sqlite.close();
    },
  };
}

/**
 * Открывает подключение и создаёт документированную раскладку каталогов storage.
 *
 * Функция используется рабочим сценарием (`npm run migrate`, `npm run db:seed`)
 * и тестовой инфраструктурой; обычное открытие базы каталоги не создаёт.
 */
export function openStorageConnection(config: DatabaseConfig): ManagedConnection {
  ensureStorageLayout(config.storageRoot);
  return openDatabaseConnection({ config });
}
