/**
 * Порт чтения журнала действий.
 *
 * Запись ведёт модуль `audit`; чтение требуется обзору производства, который
 * показывает последние изменения проекта (`docs/ARCHITECTURE.md` §5.4).
 */
import type { auditLogs, TransactionClient } from '@mig-studio/database';
import type { AuditEntityType } from '@mig-studio/shared';

/** Строка таблицы `audit_logs`. */
export type AuditRecord = typeof auditLogs.$inferSelect;

/** Фильтр чтения журнала действий. */
export interface AuditListFilter {
  /** Проект; `null` — записи всех проектов и системные записи. */
  readonly projectId: string | null;
  /** Максимальное число возвращаемых записей. */
  readonly limit: number;
}

/** Порт чтения журнала действий. */
export interface AuditRepository {
  /** Возвращает последние записи журнала от новых к старым. */
  listRecent(executor: TransactionClient, filter: AuditListFilter): AuditRecord[];
}

/** Тип сущности журнала в безопасном виде для API. */
export type { AuditEntityType };
