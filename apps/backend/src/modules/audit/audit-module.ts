/**
 * Запись пользовательских действий в `audit_logs`.
 *
 * Модуль не открывает собственную транзакцию: вызывающий код передаёт либо
 * DB-клиент, либо уже открытую транзакцию, и запись становится частью той же
 * операции. Ошибка записи пробрасывается наружу — транзакция вызывающего
 * откатывается, а не остаётся с частичными изменениями.
 *
 * Perimeter не вызывает audit: отклонённый запрос не является действием
 * пользователя. Health и version — технический опрос, они тоже не пишут журнал.
 */
import { randomUUID } from 'node:crypto';

import {
  auditLogs,
  withTransaction,
  type DatabaseClient,
  type TransactionClient,
} from '@mig-studio/database';

import type { Clock } from '../../infrastructure/clock.js';
import type { AuditEvent } from './audit-events.js';
import type { AuditListFilter, AuditRecord, AuditRepository } from './audit-repository.js';

/** Клиент или открытая транзакция, способная выполнить вставку. */
export type AuditExecutor = DatabaseClient | TransactionClient;

export interface AuditModuleOptions {
  readonly client: DatabaseClient;
  readonly clock: Clock;
  /** Порт чтения журнала: используется обзором производства. */
  readonly repository: AuditRepository;
  /** Подменяемый генератор идентификатора для детерминированных тестов. */
  readonly generateId?: () => string;
}

export interface AuditModule {
  /**
   * Записывает событие.
   *
   * `executor` по умолчанию — DB-клиент модуля. Передача транзакции включает
   * запись в составную операцию вызывающего кода.
   */
  record(event: AuditEvent, executor?: AuditExecutor): void;
  /** Возвращает последние записи журнала от новых к старым. */
  listRecent(filter: AuditListFilter): AuditRecord[];
}

export function createAuditModule(options: AuditModuleOptions): AuditModule {
  const generateId = options.generateId ?? randomUUID;

  return {
    record(event: AuditEvent, executor: AuditExecutor = options.client): void {
      executor
        .insert(auditLogs)
        .values({
          id: generateId(),
          projectId: event.projectId ?? null,
          actor: event.actor,
          action: event.action,
          entityType: event.entityType,
          entityId: event.entityId ?? null,
          summary: event.summary,
          detailsJson: serializeDetails(event.details),
          createdAt: options.clock.now(),
        })
        .run();
    },

    listRecent(filter: AuditListFilter): AuditRecord[] {
      return withTransaction(options.client, (tx) => options.repository.listRecent(tx, filter));
    },
  };
}

/**
 * Сериализует детали.
 *
 * Контракт `audit_logs.details_json` требует JSON-объект. Массив или
 * примитив — ошибка вызывающего кода, а не повод записать неверную строку.
 */
function serializeDetails(details: Readonly<Record<string, unknown>> | undefined): string {
  if (details === undefined) {
    return '{}';
  }
  if (typeof details !== 'object' || details === null || Array.isArray(details)) {
    throw new Error('audit details обязаны быть JSON-объектом');
  }
  return JSON.stringify(details);
}
