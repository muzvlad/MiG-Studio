/**
 * Drizzle-реализация порта реестра вариантов видео.
 */
import { and, asc, eq } from 'drizzle-orm';

import { videoVariants, type TransactionClient } from '@mig-studio/database';

import type {
  NewVideoVariantRecord,
  VideoVariantListFilter,
  VideoVariantRecord,
  VideoVariantRepository,
} from './video-variant-repository.js';

/** Создаёт репозиторий реестра вариантов видео. */
export function createVideoVariantRepository(): VideoVariantRepository {
  return {
    list(
      executor: TransactionClient,
      filter: VideoVariantListFilter,
    ): VideoVariantRecord[] {
      const conditions = [];
      if (filter.projectId !== undefined) {
        conditions.push(eq(videoVariants.projectId, filter.projectId));
      }
      if (filter.sceneId !== undefined) {
        conditions.push(eq(videoVariants.sceneId, filter.sceneId));
      }
      if (filter.decision !== undefined) {
        conditions.push(eq(videoVariants.decision, filter.decision));
      }
      return executor
        .select()
        .from(videoVariants)
        .where(conditions.length === 0 ? undefined : and(...conditions))
        .orderBy(asc(videoVariants.createdAt))
        .all();
    },

    findById(executor: TransactionClient, variantId: string): VideoVariantRecord | null {
      return (
        executor.select().from(videoVariants).where(eq(videoVariants.id, variantId)).get() ?? null
      );
    },

    findByJobId(executor: TransactionClient, jobId: string): VideoVariantRecord | null {
      return (
        executor.select().from(videoVariants).where(eq(videoVariants.jobId, jobId)).get() ?? null
      );
    },

    insert(executor: TransactionClient, record: NewVideoVariantRecord): void {
      executor.insert(videoVariants).values(record).run();
    },

    update(
      executor: TransactionClient,
      variantId: string,
      patch: Partial<{
        decision: VideoVariantRecord['decision'];
        assetId: string | null;
        updatedAt: number;
      }>,
    ): void {
      executor.update(videoVariants).set(patch).where(eq(videoVariants.id, variantId)).run();
    },
  };
}
