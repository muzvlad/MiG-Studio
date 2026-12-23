/**
 * Порт реестра вариантов видео.
 *
 * Вариант — клип, полученный одной попыткой генерации. Он помнит модель,
 * параметры, seed и решение пользователя, поэтому по нему можно понять, как
 * получен конкретный клип, не читая журнал задачи.
 */
import type { TransactionClient, videoVariants } from '@mig-studio/database';
import type { VideoVariantDecision } from '@mig-studio/shared';

/** Строка таблицы `video_variants`. */
export type VideoVariantRecord = typeof videoVariants.$inferSelect;

/** Значения для вставки строки `video_variants`. */
export type NewVideoVariantRecord = typeof videoVariants.$inferInsert;

/** Параметры выборки вариантов видео. */
export interface VideoVariantListFilter {
  readonly projectId?: string;
  readonly sceneId?: string;
  readonly decision?: VideoVariantDecision;
}

/** Порт реестра вариантов видео. */
export interface VideoVariantRepository {
  list(executor: TransactionClient, filter: VideoVariantListFilter): VideoVariantRecord[];
  findById(executor: TransactionClient, variantId: string): VideoVariantRecord | null;
  findByJobId(executor: TransactionClient, jobId: string): VideoVariantRecord | null;
  insert(executor: TransactionClient, record: NewVideoVariantRecord): void;
  update(
    executor: TransactionClient,
    variantId: string,
    patch: Partial<{
      decision: VideoVariantDecision;
      assetId: string | null;
      updatedAt: number;
    }>,
  ): void;
}
