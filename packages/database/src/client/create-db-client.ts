/**
 * DB client поверх Drizzle ORM.
 *
 * Клиент создаётся из уже открытого соединения better-sqlite3 и не владеет им:
 * закрытие соединения — отдельная операция жизненного цикла.
 */
import type Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';

import { schema, type DatabaseSchema } from '../schema/index.js';

export type { DatabaseSchema };

/** Тип DB-клиента Drizzle поверх better-sqlite3 с полной схемой студии. */
export type DatabaseClient = BetterSQLite3Database<DatabaseSchema> & {
  /** Исходное соединение better-sqlite3. */
  readonly $client: Database.Database;
};

/**
 * Создаёт Drizzle-клиент для открытого соединения.
 *
 * Схема передаётся клиенту, поэтому типы relational-запросов выводятся из той же
 * схемы, что и DDL: рассогласовать их вручную невозможно.
 */
export function createDbClient(sqlite: Database.Database): DatabaseClient {
  return drizzle(sqlite, { schema });
}
