/**
 * Политика хранения журналов.
 *
 * Срок хранения `job_logs` и `audit_logs` хранится в `app_settings` и не зашит
 * в код: владелец студии может изменить его без правки кода. Значение по
 * умолчанию — 180 дней (ADR-057).
 */
import { eq } from 'drizzle-orm';

import { appSettings, type TransactionClient } from '@mig-studio/database';

/** Ключ настройки политики хранения журналов. */
export const LOG_RETENTION_SETTING_KEY = 'log_retention_days';

/** Ключ настройки последнего запуска очистки журналов. */
export const LOG_RETENTION_LAST_RUN_SETTING_KEY = 'log_retention_last_run';

/** Срок хранения журналов по умолчанию, в днях. */
export const DEFAULT_LOG_RETENTION_DAYS = 180;

/** Политика хранения журналов. */
export interface LogRetentionPolicy {
  /** Срок хранения записей журналов в днях. */
  readonly retentionDays: number;
}

/** Порт чтения политики хранения журналов. */
export interface LogRetentionPolicyRepository {
  /**
   * Возвращает политику хранения.
   *
   * Настройка отсутствует — действует значение по умолчанию: журналы растут
   * годами, и молчаливое отсутствие политики привело бы к бесконечному росту
   * базы.
   */
  read(executor: TransactionClient): LogRetentionPolicy;
}

/** Создаёт repository политики хранения журналов поверх `app_settings`. */
export function createLogRetentionPolicyRepository(): LogRetentionPolicyRepository {
  return {
    read(executor: TransactionClient): LogRetentionPolicy {
      const row = executor
        .select()
        .from(appSettings)
        .where(eq(appSettings.key, LOG_RETENTION_SETTING_KEY))
        .get();

      if (row === undefined) {
        return { retentionDays: DEFAULT_LOG_RETENTION_DAYS };
      }

      const retentionDays = parseRetentionDays(row.valueJson);
      return {
        retentionDays: retentionDays ?? DEFAULT_LOG_RETENTION_DAYS,
      };
    },
  };
}

/** Разбирает значение настройки в число дней. */
function parseRetentionDays(valueJson: string): number | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(valueJson) as unknown;
  } catch {
    return null;
  }

  if (typeof parsed !== 'number' || !Number.isInteger(parsed) || parsed <= 0) {
    return null;
  }

  return parsed;
}
