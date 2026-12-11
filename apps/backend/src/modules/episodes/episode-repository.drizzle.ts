/**
 * Реализация порта `episodes` поверх Drizzle.
 */
import { and, eq, or, sql } from 'drizzle-orm';

import { episodes, type TransactionClient } from '@mig-studio/database';
import type { EpisodeStatus } from '@mig-studio/shared';

import type {
  EpisodeRecord,
  EpisodeRepository,
  NewEpisodeRecord,
} from './episode-repository.js';

/** Создаёт repository таблицы `episodes`. */
export function createEpisodeRepository(): EpisodeRepository {
  return {
    insert(executor: TransactionClient, record: NewEpisodeRecord): void {
      executor.insert(episodes).values(record).run();
    },

    findById(executor: TransactionClient, episodeId: string): EpisodeRecord | null {
      const row = executor
        .select()
        .from(episodes)
        .where(eq(episodes.id, episodeId))
        .get();
      return row ?? null;
    },

    findByNumber(
      executor: TransactionClient,
      projectId: string,
      episodeNumber: number,
    ): EpisodeRecord | null {
      const row = executor
        .select()
        .from(episodes)
        .where(
          and(
            eq(episodes.projectId, projectId),
            eq(episodes.episodeNumber, episodeNumber),
          ),
        )
        .get();
      return row ?? null;
    },

    listByProject(executor: TransactionClient, projectId: string): EpisodeRecord[] {
      return executor
        .select()
        .from(episodes)
        .where(eq(episodes.projectId, projectId))
        .all();
    },

    countByProfileRole(
      executor: TransactionClient,
      projectId: string,
      role: string,
    ): number {
      const row = executor
        .select({ count: sql<number>`count(*)` })
        .from(episodes)
        .where(
          and(
            eq(episodes.projectId, projectId),
            or(eq(episodes.primaryProfileRole, role), eq(episodes.secondaryProfileRole, role)),
          ),
        )
        .get();
      return row?.count ?? 0;
    },

    update(
      executor: TransactionClient,
      episodeId: string,
      patch: {
        readonly episodeNumber?: number;
        readonly title?: string;
        readonly description?: string;
        readonly status?: EpisodeStatus;
        readonly targetDurationSeconds?: number;
        readonly primaryProfileRole?: string;
        readonly secondaryProfileRole?: string;
        readonly updatedAt: number;
      },
    ): void {
      const values: {
        episodeNumber?: number;
        title?: string;
        description?: string;
        status?: EpisodeStatus;
        targetDurationSeconds?: number;
        primaryProfileRole?: string;
        secondaryProfileRole?: string;
        updatedAt: number;
      } = { updatedAt: patch.updatedAt };
      if (patch.episodeNumber !== undefined) {
        values.episodeNumber = patch.episodeNumber;
      }
      if (patch.title !== undefined) {
        values.title = patch.title;
      }
      if (patch.description !== undefined) {
        values.description = patch.description;
      }
      if (patch.status !== undefined) {
        values.status = patch.status;
      }
      if (patch.targetDurationSeconds !== undefined) {
        values.targetDurationSeconds = patch.targetDurationSeconds;
      }
      if (patch.primaryProfileRole !== undefined) {
        values.primaryProfileRole = patch.primaryProfileRole;
      }
      if (patch.secondaryProfileRole !== undefined) {
        values.secondaryProfileRole = patch.secondaryProfileRole;
      }
      executor.update(episodes).set(values).where(eq(episodes.id, episodeId)).run();
    },

    delete(executor: TransactionClient, episodeId: string): void {
      executor.delete(episodes).where(eq(episodes.id, episodeId)).run();
    },

    listIds(executor: TransactionClient): string[] {
      return executor.select({ id: episodes.id }).from(episodes).all().map((row) => row.id);
    },
  };
}
