/**
 * Порт доступа к таблице `production_settings`.
 *
 * Production Settings — самостоятельная проектная сущность (ADR-022): технические
 * параметры производства не хранятся в Bible.
 */
import type { MasterAspectRatio } from '@mig-studio/shared';
import type { productionSettings, TransactionClient } from '@mig-studio/database';

/** Строка таблицы `production_settings`. */
export type ProductionSettingsRecord = typeof productionSettings.$inferSelect;

/** Значения для вставки строки `production_settings`. */
export type NewProductionSettingsRecord = typeof productionSettings.$inferInsert;

/** Порт таблицы `production_settings`. */
export interface ProductionSettingsRepository {
  /** Создаёт технические настройки проекта. */
  insert(executor: TransactionClient, record: NewProductionSettingsRecord): void;
  /** Возвращает настройки проекта или `null`. */
  findByProject(executor: TransactionClient, projectId: string): ProductionSettingsRecord | null;
  /** Возвращает настройки всех проектов. */
  listAll(executor: TransactionClient): ProductionSettingsRecord[];
  /** Обновляет настройки проекта. */
  update(
    executor: TransactionClient,
    projectId: string,
    patch: {
      readonly fps?: number;
      readonly masterWidth?: number;
      readonly masterHeight?: number;
      readonly masterAspectRatio?: MasterAspectRatio;
      readonly renderSettingsJson?: string;
      readonly exportSettingsJson?: string;
      readonly productionSettingsJson?: string;
      readonly updatedAt: number;
    },
  ): void;
}
