/**
 * Реализация порта `production_settings` поверх Drizzle.
 */
import { eq } from 'drizzle-orm';

import { productionSettings, type TransactionClient } from '@mig-studio/database';
import type { MasterAspectRatio } from '@mig-studio/shared';

import type {
  NewProductionSettingsRecord,
  ProductionSettingsRecord,
  ProductionSettingsRepository,
} from './production-settings-repository.js';

/** Создаёт repository таблицы `production_settings`. */
export function createProductionSettingsRepository(): ProductionSettingsRepository {
  return {
    insert(executor: TransactionClient, record: NewProductionSettingsRecord): void {
      executor.insert(productionSettings).values(record).run();
    },

    findByProject(
      executor: TransactionClient,
      projectId: string,
    ): ProductionSettingsRecord | null {
      const row = executor
        .select()
        .from(productionSettings)
        .where(eq(productionSettings.projectId, projectId))
        .get();
      return row ?? null;
    },

    listAll(executor: TransactionClient): ProductionSettingsRecord[] {
      return executor.select().from(productionSettings).all();
    },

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
    ): void {
      const values: {
        fps?: number;
        masterWidth?: number;
        masterHeight?: number;
        masterAspectRatio?: MasterAspectRatio;
        renderSettingsJson?: string;
        exportSettingsJson?: string;
        productionSettingsJson?: string;
        updatedAt: number;
      } = { updatedAt: patch.updatedAt };
      if (patch.fps !== undefined) {
        values.fps = patch.fps;
      }
      if (patch.masterWidth !== undefined) {
        values.masterWidth = patch.masterWidth;
      }
      if (patch.masterHeight !== undefined) {
        values.masterHeight = patch.masterHeight;
      }
      if (patch.masterAspectRatio !== undefined) {
        values.masterAspectRatio = patch.masterAspectRatio;
      }
      if (patch.renderSettingsJson !== undefined) {
        values.renderSettingsJson = patch.renderSettingsJson;
      }
      if (patch.exportSettingsJson !== undefined) {
        values.exportSettingsJson = patch.exportSettingsJson;
      }
      if (patch.productionSettingsJson !== undefined) {
        values.productionSettingsJson = patch.productionSettingsJson;
      }
      executor
        .update(productionSettings)
        .set(values)
        .where(eq(productionSettings.projectId, projectId))
        .run();
    },
  };
}
