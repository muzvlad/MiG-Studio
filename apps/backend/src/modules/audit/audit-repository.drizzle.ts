/**
 * Реализация порта чтения журнала действий поверх Drizzle.
 */
import { desc, eq } from 'drizzle-orm';

import { auditLogs, type TransactionClient } from '@mig-studio/database';

import type { AuditListFilter, AuditRecord, AuditRepository } from './audit-repository.js';

/** Создаёт repository чтения журнала действий. */
export function createAuditRepository(): AuditRepository {
  return {
    listRecent(executor: TransactionClient, filter: AuditListFilter): AuditRecord[] {
      const base = executor.select().from(auditLogs);
      const scoped =
        filter.projectId === null
          ? base
          : base.where(eq(auditLogs.projectId, filter.projectId));

      return scoped.orderBy(desc(auditLogs.createdAt)).limit(filter.limit).all();
    },
  };
}
