/**
 * Минимальный репозиторий app_settings для внутренних сервисов.
 *
 * Нужен Stage 9 для чтения tool_paths/import limits без публичного API.
 */
import { eq } from 'drizzle-orm';

import { appSettings, type TransactionClient } from '@mig-studio/database';

export interface AppSettingsRepository {
  getJson<T>(executor: TransactionClient, key: string): T | null;
  setJson(executor: TransactionClient, key: string, value: unknown, updatedAt: number): void;
}

export function createAppSettingsRepository(): AppSettingsRepository {
  return {
    getJson<T>(executor: TransactionClient, key: string): T | null {
      const row = executor.select().from(appSettings).where(eq(appSettings.key, key)).get();
      if (!row) return null;
      try {
        return JSON.parse(row.valueJson) as T;
      } catch {
        return null;
      }
    },

    setJson(executor: TransactionClient, key: string, value: unknown, updatedAt: number): void {
      const valueJson = JSON.stringify(value);
      executor
        .insert(appSettings)
        .values({ key, valueJson, updatedAt })
        .onConflictDoUpdate({ target: appSettings.key, set: { valueJson, updatedAt } })
        .run();
    },
  };
}
