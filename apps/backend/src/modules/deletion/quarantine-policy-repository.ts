/**
 * Политика хранения карантина.
 *
 * Срок хранения и квота хранятся в `app_settings.quarantine_policy` и не зашиты
 * в код (`docs/DATABASE_SCHEMA.md` §6.11, ADR-046). Пока владелец не
 * подтвердил числовое значение срока, записи нет — и автоочистка не выполняется.
 */
import { eq } from 'drizzle-orm';

import { appSettings, type TransactionClient } from '@mig-studio/database';

/** Ключ настройки политики карантина. */
export const QUARANTINE_POLICY_SETTING_KEY = 'quarantine_policy';

/** Политика хранения карантина. */
export interface QuarantinePolicy {
  /** Срок хранения payload в днях. */
  readonly retentionDays: number;
  /** Квота карантина в байтах; `null` — квота не задана. */
  readonly quotaBytes: number | null;
  /** Интервал плановой очистки в минутах. */
  readonly cleanupIntervalMinutes: number;
}

/** Порт чтения политики карантина. */
export interface QuarantinePolicyRepository {
  /** Возвращает политику или `null`, если она не настроена. */
  read(executor: TransactionClient): QuarantinePolicy | null;
}

/** Создаёт repository политики карантина поверх `app_settings`. */
export function createQuarantinePolicyRepository(): QuarantinePolicyRepository {
  return {
    read(executor: TransactionClient): QuarantinePolicy | null {
      const row = executor
        .select()
        .from(appSettings)
        .where(eq(appSettings.key, QUARANTINE_POLICY_SETTING_KEY))
        .get();

      if (row === undefined) {
        return null;
      }

      return parsePolicy(row.valueJson);
    },
  };
}

/** Разбирает значение настройки в политику карантина. */
function parsePolicy(valueJson: string): QuarantinePolicy | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(valueJson) as unknown;
  } catch {
    return null;
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return null;
  }

  const record = parsed as Record<string, unknown>;
  const retentionDays = record['retentionDays'];
  if (typeof retentionDays !== 'number' || !Number.isInteger(retentionDays) || retentionDays <= 0) {
    return null;
  }

  const quotaBytes = record['quotaBytes'];
  const cleanupIntervalMinutes = record['cleanupIntervalMinutes'];

  return {
    retentionDays,
    quotaBytes:
      typeof quotaBytes === 'number' && Number.isInteger(quotaBytes) && quotaBytes > 0
        ? quotaBytes
        : null,
    cleanupIntervalMinutes:
      typeof cleanupIntervalMinutes === 'number' &&
      Number.isInteger(cleanupIntervalMinutes) &&
      cleanupIntervalMinutes > 0
        ? cleanupIntervalMinutes
        : 360,
  };
}
