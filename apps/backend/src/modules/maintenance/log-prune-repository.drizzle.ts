/**
 * Реализация порта очистки журналов поверх Drizzle.
 */
import { and, lt, not, sql } from 'drizzle-orm';

import { auditLogs, jobLogs, type TransactionClient } from '@mig-studio/database';

import type { LogPruneRepository } from './log-retention-service.js';

/** Создаёт repository очистки журналов. */
export function createLogPruneRepository(): LogPruneRepository {
  return {
    pruneJobLogs(executor: TransactionClient, cutoff: number): number {
      const result = executor
        .delete(jobLogs)
        .where(lt(jobLogs.createdAt, cutoff))
        .run();
      return result.changes;
    },

    pruneAuditLogs(
      executor: TransactionClient,
      cutoff: number,
      protectedActionPrefixes: readonly string[],
    ): number {
      const conditions = [lt(auditLogs.createdAt, cutoff)];
      for (const prefix of protectedActionPrefixes) {
        // Префикс сравнивается буквально: спецсимволы LIKE экранируются, а
        // символ экранирования объявляется явно, иначе `\` не работал бы.
        conditions.push(
          not(
            sql`${auditLogs.action} LIKE ${`${escapeLikePattern(prefix)}%`} ESCAPE '\\'`,
          ),
        );
      }

      const result = executor
        .delete(auditLogs)
        .where(and(...conditions))
        .run();
      return result.changes;
    },
  };
}

/** Экранирует спецсимволы шаблона LIKE. */
function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}
