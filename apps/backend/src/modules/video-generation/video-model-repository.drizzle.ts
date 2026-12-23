/**
 * Drizzle-реализация порта реестра видеомоделей.
 */
import { and, asc, eq, isNull, or } from 'drizzle-orm';

import { videoModels, type TransactionClient } from '@mig-studio/database';

import type {
  VideoModelListFilter,
  VideoModelRecord,
  VideoModelRepository,
  NewVideoModelRecord,
} from './video-model-repository.js';

/** Создаёт репозиторий реестра видеомоделей. */
export function createVideoModelRepository(): VideoModelRepository {
  return {
    list(
      executor: TransactionClient,
      filter: VideoModelListFilter,
    ): VideoModelRecord[] {
      const conditions = [];
      if (filter.status !== undefined) {
        conditions.push(eq(videoModels.status, filter.status));
      }
      if (filter.projectId !== undefined) {
        conditions.push(
          filter.includeGlobal
            ? or(eq(videoModels.projectId, filter.projectId), isNull(videoModels.projectId))
            : eq(videoModels.projectId, filter.projectId),
        );
      }
      return executor
        .select()
        .from(videoModels)
        .where(conditions.length === 0 ? undefined : and(...conditions))
        .orderBy(asc(videoModels.name), asc(videoModels.version))
        .all();
    },

    findById(executor: TransactionClient, modelId: string): VideoModelRecord | null {
      return (
        executor.select().from(videoModels).where(eq(videoModels.id, modelId)).get() ?? null
      );
    },

    insert(executor: TransactionClient, record: NewVideoModelRecord): void {
      executor.insert(videoModels).values(record).run();
    },

    update(
      executor: TransactionClient,
      modelId: string,
      patch: Partial<{
        name: string;
        version: string;
        diffusionModelFileName: string;
        diffusionModelSizeBytes: number;
        diffusionModelSha256: string;
        textEncoderFileName: string;
        textEncoderSizeBytes: number;
        textEncoderSha256: string;
        vaeFileName: string;
        vaeSizeBytes: number;
        vaeSha256: string;
        licenseId: string;
        licenseSummary: string;
        sourceUrl: string;
        commercialUseStatus: VideoModelRecord['commercialUseStatus'];
        status: VideoModelRecord['status'];
        updatedAt: number;
      }>,
    ): void {
      executor.update(videoModels).set(patch).where(eq(videoModels.id, modelId)).run();
    },
  };
}
