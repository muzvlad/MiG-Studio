/**
 * Drizzle-реализация репозитория voice-моделей.
 */
import { and, asc, eq, isNull, or } from 'drizzle-orm';

import { voiceModels, type TransactionClient } from '@mig-studio/database';

import type {
  NewVoiceModelRecord,
  VoiceModelListFilter,
  VoiceModelRecord,
  VoiceModelRepository,
} from './voice-model-repository.js';

export function createVoiceModelRepository(): VoiceModelRepository {
  return {
    list(executor: TransactionClient, filter: VoiceModelListFilter): VoiceModelRecord[] {
      const conditions = [];
      if (filter.status !== undefined) {
        conditions.push(eq(voiceModels.status, filter.status));
      }
      if (filter.projectId !== undefined) {
        conditions.push(
          filter.includeGlobal
            ? or(eq(voiceModels.projectId, filter.projectId), isNull(voiceModels.projectId))
            : eq(voiceModels.projectId, filter.projectId),
        );
      }
      return executor
        .select()
        .from(voiceModels)
        .where(conditions.length === 0 ? undefined : and(...conditions))
        .orderBy(asc(voiceModels.name), asc(voiceModels.version))
        .all();
    },

    findById(executor: TransactionClient, voiceId: string): VoiceModelRecord | null {
      return executor.select().from(voiceModels).where(eq(voiceModels.id, voiceId)).get() ?? null;
    },

    insert(executor: TransactionClient, record: NewVoiceModelRecord): void {
      executor.insert(voiceModels).values(record).run();
    },

    update(
      executor: TransactionClient,
      voiceId: string,
      patch: Partial<{
        name: string;
        provider: VoiceModelRecord['provider'];
        language: string;
        version: string;
        modelFileName: string;
        voicesRootLabel: string;
        modelCardAssetId: string;
        datasetLicense: string;
        baseModel: string;
        trainingChainJson: string;
        commercialUseStatus: VoiceModelRecord['commercialUseStatus'];
        status: VoiceModelRecord['status'];
        updatedAt: number;
      }>,
    ): void {
      executor.update(voiceModels).set(patch).where(eq(voiceModels.id, voiceId)).run();
    },
  };
}
