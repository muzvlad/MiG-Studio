/**
 * Миграционный контур.
 *
 * Миграции хранятся в репозитории (`packages/database/drizzle`), применяются
 * последовательно, а применённые фиксируются в metadata-таблице Drizzle
 * (`__drizzle_migrations`, §9.3 правило 2 DATABASE_SCHEMA.md).
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type Database from 'better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';

import type { DatabaseClient } from '../client/create-db-client.js';

/** Имя metadata-таблицы Drizzle. */
export const MIGRATIONS_TABLE_NAME = '__drizzle_migrations';

/**
 * Каталог с версионируемыми миграциями.
 *
 * Путь выводится из расположения модуля: и в `src`, и в собранном `dist` каталог
 * миграций находится на одном уровень выше, поэтому путь одинаков.
 */
export function resolveMigrationsFolder(): string {
  return fileURLToPath(new URL('../../drizzle', import.meta.url));
}

/** Применённая миграция. */
export interface AppliedMigration {
  /** Хеш содержимого миграции. */
  readonly hash: string;
  /** Момент применения, Unix epoch в миллисекундах. */
  readonly createdAt: number;
}

/**
 * Возвращает список применённых миграций в порядке применения.
 *
 * Пустой список означает, что база ещё не мигрирована.
 */
export function listAppliedMigrations(sqlite: Database.Database): AppliedMigration[] {
  const tableExists = sqlite
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
    .get(MIGRATIONS_TABLE_NAME);

  if (tableExists === undefined) {
    return [];
  }

  const rows = sqlite
    .prepare(`SELECT hash, created_at FROM ${MIGRATIONS_TABLE_NAME} ORDER BY id ASC`)
    .all() as Array<{ hash: string; created_at: number }>;

  return rows.map((row) => ({ hash: row.hash, createdAt: row.created_at }));
}

/**
 * Возвращает теги миграций, объявленные в журнале Drizzle, в порядке следования.
 */
export function listMigrationTags(migrationsFolder: string): string[] {
  const journalPath = join(migrationsFolder, 'meta', '_journal.json');
  const journal = JSON.parse(readFileSync(journalPath, 'utf8')) as {
    entries?: Array<{ idx: number; tag: string }>;
  };
  const entries = [...(journal.entries ?? [])].sort((left, right) => left.idx - right.idx);
  return entries.map((entry) => entry.tag);
}

/**
 * Возвращает имя последней применённой миграции.
 *
 * `null` означает, что миграции ещё не применялись.
 */
export function resolveAppliedSchemaVersion(sqlite: Database.Database): string | null {
  const applied = listAppliedMigrations(sqlite);
  if (applied.length === 0) {
    return null;
  }

  const tags = listMigrationTags(resolveMigrationsFolder());
  const lastHash = applied[applied.length - 1]?.hash;
  if (lastHash === undefined) {
    return null;
  }

  // Хеш миграции вычисляется Drizzle по содержимому файла, поэтому сопоставление
  // тега выполняется по самому журналу: применённая версия — последний тег журнала,
  // если число применённых миграций совпадает с числом записей в журнале.
  if (applied.length === tags.length) {
    return tags[tags.length - 1] ?? null;
  }

  return `applied:${applied.length}`;
}

/** Параметры применения миграций. */
export interface RunMigrationsOptions {
  /** Каталог миграций. По умолчанию — `packages/database/drizzle`. */
  readonly migrationsFolder?: string;
}

/**
 * Применяет миграции к базе данных.
 *
 * Повторный запуск безопасен: уже применённые миграции повторно не выполняются.
 * Ошибка миграции прерывает применение и откатывает текущую транзакцию —
 * база остаётся в согласованном состоянии.
 *
 * Проверка внешних ключей на время применения выключается: SQLite не умеет
 * менять её внутри транзакции, а пересборка таблицы (смена внешних ключей)
 * выполняется через `DROP TABLE`, который иначе неявным `DELETE FROM` удалил
 * бы строки зависимых таблиц. После применения целостность проверяется
 * отдельно — `PRAGMA foreign_key_check`.
 */
export function runMigrations(
  client: DatabaseClient,
  options: RunMigrationsOptions = {},
): void {
  const migrationsFolder = options.migrationsFolder ?? resolveMigrationsFolder();
  const sqlite = client.$client;

  const foreignKeysEnabled = sqlite.pragma('foreign_keys', { simple: true }) === 1;
  if (foreignKeysEnabled) {
    sqlite.pragma('foreign_keys = OFF');
  }

  try {
    migrate(client, { migrationsFolder });
  } finally {
    if (foreignKeysEnabled) {
      sqlite.pragma('foreign_keys = ON');
    }
  }

  const violations = sqlite.pragma('foreign_key_check') as Array<Record<string, unknown>>;
  if (violations.length > 0) {
    throw new Error(
      `после миграции нарушены внешние ключи: ${violations.length} нарушений`,
    );
  }
}

/**
 * Проверяет наличие каталога миграций.
 *
 * Используется рабочими скриптами: отсутствие каталога означает, что пакет
 * собран или скопирован неполностью, и это нужно сообщить явно.
 */
export function assertMigrationsFolder(migrationsFolder: string): void {
  const entries = readdirSync(migrationsFolder);
  if (!entries.some((entry) => entry.endsWith('.sql'))) {
    throw new Error(`в каталоге миграций ${migrationsFolder} нет ни одного SQL-файла`);
  }
}
