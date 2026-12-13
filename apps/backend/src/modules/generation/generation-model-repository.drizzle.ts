/**
 * Drizzle-реализация репозитория реестра моделей генерации.
 */
import { and, asc, eq, isNull, or } from 'drizzle-orm';

import { generationModels, type TransactionClient } from '@mig-studio/database';

import type {
  GenerationModelListFilter,
  GenerationModelRecord,
  GenerationModelRepository,
  NewGenerationModelRecord,
} from './generation-model-repository.js';

export function createGenerationModelRepository(): GenerationModelRepository {
  return {
    list(
      executor: TransactionClient,
      filter: GenerationModelListFilter,
    ): GenerationModelRecord[] {
      const conditions = [];
      if (filter.status !== undefined) {
        conditions.push(eq(generationModels.status, filter.status));
      }
      if (filter.projectId !== undefined) {
        conditions.push(
          filter.includeGlobal
            ? or(eq(generationModels.projectId, filter.projectId), isNull(generationModels.projectId))
            : eq(generationModels.projectId, filter.projectId),
        );
      }
      return executor
        .select()
        .from(generationModels)
        .where(conditions.length === 0 ? undefined : and(...conditions))
        .orderBy(asc(generationModels.name), asc(generationModels.version))
        .all();
    },

    findById(executor: TransactionClient, modelId: string): GenerationModelRecord | null {
      return (
        executor.select().from(generationModels).where(eq(generationModels.id, modelId)).get() ?? null
      );
    },

    insert(executor: TransactionClient, record: NewGenerationModelRecord): void {
      executor.insert(generationModels).values(record).run();
    },

    update(
      executor: TransactionClient,
      modelId: string,
      patch: Partial<{
        name: string;
        version: string;
        modelFileName: string;
        licenseId: string;
        licenseSummary: string;
        sourceUrl: string;
        commercialUseStatus: GenerationModelRecord['commercialUseStatus'];
        status: GenerationModelRecord['status'];
        updatedAt: number;
      }>,
    ): void {
      executor.update(generationModels).set(patch).where(eq(generationModels.id, modelId)).run();
    },
  };
}
