/**
 * Transaction helpers.
 *
 * Транзакция открывается в модуле и ограничивается одной операцией; HTTP-слой
 * транзакцию не открывает (`IMPLEMENTATION_PLAN.md` §6.1). Транзакция передаётся
 * явно: вложенный вызов получает уже открытую транзакцию и использует её же,
 * поэтому составная операция остаётся одной транзакцией.
 */
import type { RunResult } from 'better-sqlite3';
import { type ExtractTablesWithRelations } from 'drizzle-orm/relations';
import { type SQLiteTransaction } from 'drizzle-orm/sqlite-core';

import type { DatabaseSchema } from '../client/create-db-client.js';

/** Транзакционный клиент Drizzle поверх better-sqlite3. */
export type TransactionClient = SQLiteTransaction<
  'sync',
  RunResult,
  DatabaseSchema,
  ExtractTablesWithRelations<DatabaseSchema>
>;

/**
 * Объект, способный открыть транзакцию: клиент базы или уже открытая транзакция.
 *
 * Передача транзакции в `withTransaction` вместо клиента — это и есть правило
 * «вложенные вызовы используют одну транзакцию»: вложенный вызов не открывает
 * независимую транзакцию, а продолжает внешнюю.
 *
 * Важно: Drizzle/better-sqlite3 в текущей конфигурации не используют SAVEPOINT,
 * поэтому ошибка во вложенном вызове откатывает всю внешнюю транзакцию. Это
 * зафиксировано тестом, чтобы не строить на ложном предположении о частичном
 * rollback.
 */
export interface TransactionExecutor {
  transaction<T>(operation: (tx: TransactionClient) => T): T;
}

/**
 * Выполняет операцию в транзакции.
 *
 * Ошибка внутри операции откатывает транзакцию и пробрасывается наружу:
 * частично применённых изменений не остаётся.
 */
export function withTransaction<T>(
  executor: TransactionExecutor,
  operation: (tx: TransactionClient) => T,
): T {
  return executor.transaction((tx) => operation(tx));
}
