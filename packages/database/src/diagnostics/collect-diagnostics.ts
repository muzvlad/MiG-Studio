/**
 * Диагностика базы данных.
 *
 * Показывает техническое состояние: версию SQLite, версию схемы, состояние
 * подключения, значения PRAGMA и результаты проверок целостности.
 *
 * Данные пользователя не раскрываются: в отчёт попадают имена таблиц и имена
 * ограничений, но не значения строк. Абсолютный путь к файлу БД наружу не
 * выдаётся — используется относительная метка внутри storage root.
 */
import type Database from 'better-sqlite3';

import { resolveAppliedSchemaVersion } from '../migrations/run-migrations.js';

/** Нарушение ссылочной целостности, найденное `PRAGMA foreign_key_check`. */
export interface ForeignKeyViolation {
  /** Таблица, в которой обнаружено нарушение. */
  readonly table: string;
  /** Родительская таблица, на которую не найдена ссылка. */
  readonly parentTable: string;
}

/** Снимок PRAGMA-состояния соединения. */
export interface DatabasePragmaState {
  /** `foreign_keys`: 1 — включены. */
  readonly foreignKeys: number;
  /** `journal_mode`: ожидается `wal`. */
  readonly journalMode: string;
  /** `busy_timeout` в миллисекундах. */
  readonly busyTimeout: number;
  /** `synchronous`: 1 — NORMAL. */
  readonly synchronous: number;
}

/** Результат диагностики базы данных. */
export interface DatabaseDiagnostics {
  /** Относительная метка файла БД внутри storage root. */
  readonly databaseLabel: string;
  /** Версия встроенной копии SQLite. */
  readonly sqliteVersion: string;
  /** Тег последней применённой миграции; `null`, если миграций ещё не было. */
  readonly schemaVersion: string | null;
  /** Число применённых миграций. */
  readonly appliedMigrations: number;
  /** Состояние соединения на момент снятия диагностики. */
  readonly connectionState: 'open' | 'closed';
  /** Значения PRAGMA. */
  readonly pragmas: DatabasePragmaState;
  /** Результат `PRAGMA integrity_check`: `ok` либо описание проблемы. */
  readonly integrityCheck: string;
  /** Нарушения, найденные `PRAGMA foreign_key_check`. */
  readonly foreignKeyViolations: readonly ForeignKeyViolation[];
  /** Итоговый признак здоровья базы. */
  readonly healthy: boolean;
}

/** Параметры снятия диагностики. */
export interface CollectDiagnosticsOptions {
  /** Относительная метка файла БД. */
  readonly databaseLabel: string;
}

/**
 * Снимает диагностику базы данных.
 *
 * Функция не бросает исключений из-за повреждённой базы: проблема отражается
 * в результате диагностики, а не теряется вместе с ошибкой опроса.
 */
export function collectDatabaseDiagnostics(
  sqlite: Database.Database,
  options: CollectDiagnosticsOptions,
): DatabaseDiagnostics {
  const sqliteVersionRow = sqlite.prepare('SELECT sqlite_version() AS version').get() as
    | { version: string }
    | undefined;

  const pragmas: DatabasePragmaState = {
    foreignKeys: sqlite.pragma('foreign_keys', { simple: true }) as number,
    journalMode: String(sqlite.pragma('journal_mode', { simple: true })),
    busyTimeout: sqlite.pragma('busy_timeout', { simple: true }) as number,
    synchronous: sqlite.pragma('synchronous', { simple: true }) as number,
  };

  const integrityRows = sqlite.pragma('integrity_check') as Array<{ integrity_check: string }>;
  const integrityCheck =
    integrityRows.length === 1 && integrityRows[0]?.integrity_check === 'ok'
      ? 'ok'
      : integrityRows.map((row) => row.integrity_check).join('; ');

  const foreignKeyRows = sqlite.pragma('foreign_key_check') as Array<{
    table: string;
    parent: string;
  }>;
  const foreignKeyViolations: ForeignKeyViolation[] = foreignKeyRows.map((row) => ({
    table: row.table,
    parentTable: row.parent,
  }));

  const appliedMigrations = sqlite
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = '__drizzle_migrations'")
    .get();

  const schemaVersion =
    appliedMigrations === undefined ? null : resolveAppliedSchemaVersion(sqlite);

  const healthy =
    integrityCheck === 'ok' &&
    foreignKeyViolations.length === 0 &&
    pragmas.foreignKeys === 1 &&
    pragmas.journalMode === 'wal';

  return {
    databaseLabel: options.databaseLabel,
    sqliteVersion: sqliteVersionRow?.version ?? 'unknown',
    schemaVersion,
    appliedMigrations: schemaVersion === null ? 0 : countAppliedMigrations(sqlite),
    connectionState: sqlite.open ? 'open' : 'closed',
    pragmas,
    integrityCheck,
    foreignKeyViolations,
    healthy,
  };
}

/** Считает применённые миграции. */
function countAppliedMigrations(sqlite: Database.Database): number {
  const row = sqlite.prepare('SELECT COUNT(*) AS count FROM __drizzle_migrations').get() as
    | { count: number }
    | undefined;
  return row?.count ?? 0;
}
