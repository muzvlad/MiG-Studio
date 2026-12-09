/**
 * Реализация порта снятия ссылки ассета на эпизод поверх Drizzle.
 */
import { eq } from 'drizzle-orm';

import { assets, type TransactionClient } from '@mig-studio/database';

import type { EpisodeAssetReferenceRepository } from './episode-asset-repository.js';

/** Создаёт repository снятия ссылки ассета на эпизод. */
export function createEpisodeAssetReferenceRepository(): EpisodeAssetReferenceRepository {
  return {
    clearEpisodeReference(executor: TransactionClient, episodeId: string): void {
      executor.update(assets).set({ episodeId: null }).where(eq(assets.episodeId, episodeId)).run();
    },

    listEpisodeAssetIds(executor: TransactionClient, episodeId: string): string[] {
      return executor
        .select({ id: assets.id })
        .from(assets)
        .where(eq(assets.episodeId, episodeId))
        .all()
        .map((row) => row.id);
    },

    restoreEpisodeReference(
      executor: TransactionClient,
      assetId: string,
      episodeId: string,
    ): void {
      executor.update(assets).set({ episodeId }).where(eq(assets.id, assetId)).run();
    },
  };
}
