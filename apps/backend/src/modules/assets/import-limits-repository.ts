/**
 * Лимиты импорта ассетов.
 *
 * Значения хранятся в `app_settings.import_limits` и не зашиты в код: лимит
 * 1 ГБ на файл и 5 ГБ на пакет — значения по умолчанию, а не требование
 * (`docs/ARCHITECTURE.md` §8.2).
 */
import { eq } from 'drizzle-orm';

import { appSettings, type TransactionClient } from '@mig-studio/database';
import type { AssetImportLimits } from '@mig-studio/contracts';

/** Ключ настройки лимитов импорта. */
export const IMPORT_LIMITS_SETTING_KEY = 'import_limits';

/** Лимит одного файла по умолчанию: 1 ГБ. */
export const DEFAULT_MAX_FILE_BYTES = 1024 * 1024 * 1024;

/** Лимит пакета по умолчанию: 5 ГБ. */
export const DEFAULT_MAX_BATCH_BYTES = 5 * 1024 * 1024 * 1024;

/** Порт чтения лимитов импорта. */
export interface ImportLimitsRepository {
  /** Возвращает действующие лимиты импорта. */
  read(executor: TransactionClient): AssetImportLimits;
}

/** Создаёт repository лимитов импорта поверх `app_settings`. */
export function createImportLimitsRepository(): ImportLimitsRepository {
  return {
    read(executor: TransactionClient): AssetImportLimits {
      const row = executor
        .select()
        .from(appSettings)
        .where(eq(appSettings.key, IMPORT_LIMITS_SETTING_KEY))
        .get();

      if (row === undefined) {
        return { maxFileBytes: DEFAULT_MAX_FILE_BYTES, maxBatchBytes: DEFAULT_MAX_BATCH_BYTES };
      }

      const parsed = parseLimits(row.valueJson);
      return parsed ?? { maxFileBytes: DEFAULT_MAX_FILE_BYTES, maxBatchBytes: DEFAULT_MAX_BATCH_BYTES };
    },
  };
}

/** Разбирает значение настройки в лимиты импорта. */
function parseLimits(valueJson: string): AssetImportLimits | null {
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
  const maxFileBytes = record['maxFileBytes'];
  const maxBatchBytes = record['maxBatchBytes'];

  if (
    typeof maxFileBytes !== 'number' ||
    !Number.isInteger(maxFileBytes) ||
    maxFileBytes <= 0 ||
    typeof maxBatchBytes !== 'number' ||
    !Number.isInteger(maxBatchBytes) ||
    maxBatchBytes <= 0
  ) {
    return null;
  }

  return { maxFileBytes, maxBatchBytes };
}
