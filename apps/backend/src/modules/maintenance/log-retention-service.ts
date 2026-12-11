/**
 * Очистка старых записей журналов.
 *
 * `job_logs` и `audit_logs` пополняются постоянно: каждый прогресс worker'а и
 * каждое доменное действие оставляют строку. Без процедуры очистки база и её
 * бэкапы растут годами, а индексы журналов растут вместе с ними.
 *
 * Журнал операций удаления и карантина ротации не подлежит: по правилу
 * `docs/DATABASE_SCHEMA.md` §4.20 эти записи хранятся бессрочно — по ним
 * восстанавливается история того, что было с содержимым пользователя.
 */
import { withTransaction, type DatabaseClient, type TransactionClient } from '@mig-studio/database';

import type { LogRetentionPolicyRepository } from './log-retention-policy-repository.js';

/**
 * Префиксы действий журнала, которые не удаляются.
 *
 * Все действия удаления и карантина начинаются с `deletion.` — правило
 * задаётся префиксом, поэтому новое действие в этой группе не требует
 * изменения кода очистки.
 */
export const PROTECTED_AUDIT_ACTION_PREFIXES: readonly string[] = ['deletion.'];

/** Порт удаления старых записей журналов. */
export interface LogPruneRepository {
  /** Удаляет записи журнала задач старше отсечки; возвращает число удалённых. */
  pruneJobLogs(executor: TransactionClient, cutoff: number): number;
  /**
   * Удаляет записи журнала действий старше отсечки.
   *
   * Записи защищённых действий сохраняются. Возвращает число удалённых.
   */
  pruneAuditLogs(
    executor: TransactionClient,
    cutoff: number,
    protectedActionPrefixes: readonly string[],
  ): number;
}

/** Отчёт очистки журналов. */
export interface LogPruneReport {
  /** Удалено записей журнала задач. */
  readonly removedJobLogs: number;
  /** Удалено записей журнала действий. */
  readonly removedAuditLogs: number;
  /** Отсечка по времени: записи старше неё удалены. */
  readonly cutoff: number;
  /** Срок хранения, применённый к журналам, в днях. */
  readonly retentionDays: number;
}

/** Служба очистки журналов. */
export interface LogRetentionService {
  /** Удаляет записи журналов старше срока хранения. */
  prune(now: number): LogPruneReport;
}

/** Зависимости службы очистки журналов. */
export interface LogRetentionServiceOptions {
  readonly client: DatabaseClient;
  readonly policy: LogRetentionPolicyRepository;
  readonly logs: LogPruneRepository;
}

/**
 * Создаёт службу очистки журналов.
 *
 * Чтение политики и удаление записей выполняются одной транзакцией: срок
 * хранения и факт очистки не могут разойтись.
 */
export function createLogRetentionService(
  options: LogRetentionServiceOptions,
): LogRetentionService {
  return {
    prune(now: number): LogPruneReport {
      return withTransaction(options.client, (tx) => {
        const policy = options.policy.read(tx);
        const cutoff = now - policy.retentionDays * 24 * 60 * 60 * 1000;

        const removedJobLogs = options.logs.pruneJobLogs(tx, cutoff);
        const removedAuditLogs = options.logs.pruneAuditLogs(
          tx,
          cutoff,
          PROTECTED_AUDIT_ACTION_PREFIXES,
        );

        return {
          removedJobLogs,
          removedAuditLogs,
          cutoff,
          retentionDays: policy.retentionDays,
        };
      });
    },
  };
}
