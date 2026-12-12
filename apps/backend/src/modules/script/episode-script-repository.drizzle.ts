/**
 * Реализация порта `episode_scripts` поверх Drizzle.
 */
import { and, eq, ne } from 'drizzle-orm';

import { episodeScripts, type TransactionClient } from '@mig-studio/database';
import type { ApprovalStatus } from '@mig-studio/shared';

import type {
  EpisodeScriptRecord,
  EpisodeScriptRepository,
  NewEpisodeScriptRecord,
} from './episode-script-repository.js';

/** Создаёт repository таблицы `episode_scripts`. */
export function createEpisodeScriptRepository(): EpisodeScriptRepository {
  return {
    insert(executor: TransactionClient, record: NewEpisodeScriptRecord): void {
      executor.insert(episodeScripts).values(record).run();
    },

    findById(executor: TransactionClient, scriptId: string): EpisodeScriptRecord | null {
      const row = executor
        .select()
        .from(episodeScripts)
        .where(eq(episodeScripts.id, scriptId))
        .get();
      return row ?? null;
    },

    findActiveByEpisode(
      executor: TransactionClient,
      episodeId: string,
    ): EpisodeScriptRecord | null {
      const row = executor
        .select()
        .from(episodeScripts)
        .where(and(eq(episodeScripts.episodeId, episodeId), ne(episodeScripts.status, 'archived')))
        .get();
      return row ?? null;
    },

    update(
      executor: TransactionClient,
      scriptId: string,
      patch: {
        readonly title?: string;
        readonly logline?: string;
        readonly synopsis?: string;
        readonly updatedAt: number;
      },
    ): void {
      const values: {
        title?: string;
        logline?: string;
        synopsis?: string;
        updatedAt: number;
      } = { updatedAt: patch.updatedAt };
      if (patch.title !== undefined) {
        values.title = patch.title;
      }
      if (patch.logline !== undefined) {
        values.logline = patch.logline;
      }
      if (patch.synopsis !== undefined) {
        values.synopsis = patch.synopsis;
      }
      executor.update(episodeScripts).set(values).where(eq(episodeScripts.id, scriptId)).run();
    },

    updateStatus(
      executor: TransactionClient,
      scriptId: string,
      expectedStatus: ApprovalStatus,
      nextStatus: ApprovalStatus,
      timestamps: {
        readonly submittedAt?: number | null;
        readonly approvedAt?: number | null;
        readonly archivedAt?: number | null;
        readonly updatedAt: number;
      },
    ): boolean {
      const values: {
        status: ApprovalStatus;
        submittedAt?: number | null;
        approvedAt?: number | null;
        archivedAt?: number | null;
        updatedAt: number;
      } = { status: nextStatus, updatedAt: timestamps.updatedAt };
      if (timestamps.submittedAt !== undefined) {
        values.submittedAt = timestamps.submittedAt;
      }
      if (timestamps.approvedAt !== undefined) {
        values.approvedAt = timestamps.approvedAt;
      }
      if (timestamps.archivedAt !== undefined) {
        values.archivedAt = timestamps.archivedAt;
      }

      const result = executor
        .update(episodeScripts)
        .set(values)
        .where(and(eq(episodeScripts.id, scriptId), eq(episodeScripts.status, expectedStatus)))
        .run();
      return result.changes > 0;
    },
  };
}
