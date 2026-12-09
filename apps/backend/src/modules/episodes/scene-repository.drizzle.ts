/**
 * Реализация порта `scenes` поверх Drizzle.
 */
import { eq, max } from 'drizzle-orm';

import { scenes, type TransactionClient } from '@mig-studio/database';
import type { SceneReadinessStatus } from '@mig-studio/shared';

import type {
  NewSceneRecord,
  SceneRecord,
  SceneRepository,
} from './scene-repository.js';

/** Создаёт repository таблицы `scenes`. */
export function createSceneRepository(): SceneRepository {
  return {
    insert(executor: TransactionClient, record: NewSceneRecord): void {
      executor.insert(scenes).values(record).run();
    },

    findById(executor: TransactionClient, sceneId: string): SceneRecord | null {
      const row = executor
        .select()
        .from(scenes)
        .where(eq(scenes.id, sceneId))
        .get();
      return row ?? null;
    },

    listByEpisode(executor: TransactionClient, episodeId: string): SceneRecord[] {
      return executor
        .select()
        .from(scenes)
        .where(eq(scenes.episodeId, episodeId))
        .all();
    },

    maxSortOrder(executor: TransactionClient, episodeId: string): number {
      const row = executor
        .select({ value: max(scenes.sortOrder) })
        .from(scenes)
        .where(eq(scenes.episodeId, episodeId))
        .get();
      return row?.value ?? -1;
    },

    update(
      executor: TransactionClient,
      sceneId: string,
      patch: {
        readonly sortOrder?: number;
        readonly title?: string;
        readonly description?: string;
        readonly durationSeconds?: number;
        readonly scriptText?: string;
        readonly readinessStatus?: SceneReadinessStatus;
        readonly notes?: string;
        readonly metadataJson?: string;
        readonly updatedAt: number;
      },
    ): void {
      const values: {
        sortOrder?: number;
        title?: string;
        description?: string;
        durationSeconds?: number;
        scriptText?: string;
        readinessStatus?: SceneReadinessStatus;
        notes?: string;
        metadataJson?: string;
        updatedAt: number;
      } = { updatedAt: patch.updatedAt };
      if (patch.sortOrder !== undefined) {
        values.sortOrder = patch.sortOrder;
      }
      if (patch.title !== undefined) {
        values.title = patch.title;
      }
      if (patch.description !== undefined) {
        values.description = patch.description;
      }
      if (patch.durationSeconds !== undefined) {
        values.durationSeconds = patch.durationSeconds;
      }
      if (patch.scriptText !== undefined) {
        values.scriptText = patch.scriptText;
      }
      if (patch.readinessStatus !== undefined) {
        values.readinessStatus = patch.readinessStatus;
      }
      if (patch.notes !== undefined) {
        values.notes = patch.notes;
      }
      if (patch.metadataJson !== undefined) {
        values.metadataJson = patch.metadataJson;
      }
      executor.update(scenes).set(values).where(eq(scenes.id, sceneId)).run();
    },

    delete(executor: TransactionClient, sceneId: string): void {
      executor.delete(scenes).where(eq(scenes.id, sceneId)).run();
    },

    listIds(executor: TransactionClient): string[] {
      return executor.select({ id: scenes.id }).from(scenes).all().map((row) => row.id);
    },
  };
}
