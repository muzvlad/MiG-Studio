/**
 * Типы событий журнала действий.
 *
 * Событие описывает уже произошедшее действие и содержит только безопасные
 * данные: `details` — JSON-объект без секретов, абсолютных путей и stack trace.
 * Поле `entityType` ограничено значением `audit_logs.entity_type` (§4.15).
 */
import type { AuditEntityType } from '@mig-studio/shared';

export interface AuditEvent {
  /** Проект, к которому относится действие; `null` для системных записей. */
  readonly projectId?: string | null;
  /** Автор действия: `local_user` или ключ интеграции. */
  readonly actor: string;
  /** Машинное имя действия, например `project.created`. */
  readonly action: string;
  /** Тип сущности из ограниченного списка `audit_logs.entity_type`. */
  readonly entityType: AuditEntityType;
  /** Идентификатор сущности, если действие относится к конкретной записи. */
  readonly entityId?: string | null;
  /** Краткое человекочитаемое описание действия. */
  readonly summary: string;
  /** Безопасные машинные детали; по умолчанию пустой объект. */
  readonly details?: Readonly<Record<string, unknown>>;
}
