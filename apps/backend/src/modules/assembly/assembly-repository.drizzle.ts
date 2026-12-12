/**
 * Реализации портов монтажных таблиц поверх Drizzle.
 */
import { eq, inArray } from 'drizzle-orm';

import { episodeAudioTracks, episodeTransitions, type TransactionClient } from '@mig-studio/database';

import type {
  EpisodeAudioTrackRecord,
  EpisodeAudioTrackRepository,
  EpisodeTransitionRecord,
  EpisodeTransitionRepository,
  NewEpisodeAudioTrackRecord,
  NewEpisodeTransitionRecord,
} from './assembly-repository.js';

/** Создаёт repository таблицы `episode_transitions`. */
export function createEpisodeTransitionRepository(): EpisodeTransitionRepository {
  return {
    upsert(executor: TransactionClient, record: NewEpisodeTransitionRecord): void {
      executor
        .insert(episodeTransitions)
        .values(record)
        .onConflictDoUpdate({
          target: episodeTransitions.sceneId,
          set: {
            type: record.type,
            durationMs: record.durationMs,
            updatedAt: record.updatedAt,
          },
        })
        .run();
    },

    findByScene(
      executor: TransactionClient,
      sceneId: string,
    ): EpisodeTransitionRecord | null {
      const row = executor
        .select()
        .from(episodeTransitions)
        .where(eq(episodeTransitions.sceneId, sceneId))
        .get();
      return row ?? null;
    },

    listBySceneIds(
      executor: TransactionClient,
      sceneIds: readonly string[],
    ): EpisodeTransitionRecord[] {
      if (sceneIds.length === 0) {
        return [];
      }
      return executor
        .select()
        .from(episodeTransitions)
        .where(inArray(episodeTransitions.sceneId, [...sceneIds]))
        .all();
    },

    delete(executor: TransactionClient, sceneId: string): void {
      executor
        .delete(episodeTransitions)
        .where(eq(episodeTransitions.sceneId, sceneId))
        .run();
    },
  };
}

/** Создаёт repository таблицы `episode_audio_tracks`. */
export function createEpisodeAudioTrackRepository(): EpisodeAudioTrackRepository {
  return {
    insert(executor: TransactionClient, record: NewEpisodeAudioTrackRecord): void {
      executor.insert(episodeAudioTracks).values(record).run();
    },

    findById(executor: TransactionClient, trackId: string): EpisodeAudioTrackRecord | null {
      const row = executor
        .select()
        .from(episodeAudioTracks)
        .where(eq(episodeAudioTracks.id, trackId))
        .get();
      return row ?? null;
    },

    listByEpisode(executor: TransactionClient, episodeId: string): EpisodeAudioTrackRecord[] {
      return executor
        .select()
        .from(episodeAudioTracks)
        .where(eq(episodeAudioTracks.episodeId, episodeId))
        .all();
    },

    update(
      executor: TransactionClient,
      trackId: string,
      patch: {
        readonly name?: string;
        readonly kind?: 'music' | 'sound_effects';
        readonly assetId?: string;
        readonly startMs?: number;
        readonly volume?: number;
        readonly muted?: boolean;
        readonly updatedAt: number;
      },
    ): void {
      const values: {
        name?: string;
        kind?: 'music' | 'sound_effects';
        assetId?: string;
        startMs?: number;
        volume?: number;
        muted?: number;
        updatedAt: number;
      } = { updatedAt: patch.updatedAt };
      if (patch.name !== undefined) {
        values.name = patch.name;
      }
      if (patch.kind !== undefined) {
        values.kind = patch.kind;
      }
      if (patch.assetId !== undefined) {
        values.assetId = patch.assetId;
      }
      if (patch.startMs !== undefined) {
        values.startMs = patch.startMs;
      }
      if (patch.volume !== undefined) {
        values.volume = patch.volume;
      }
      if (patch.muted !== undefined) {
        values.muted = patch.muted ? 1 : 0;
      }
      executor.update(episodeAudioTracks).set(values).where(eq(episodeAudioTracks.id, trackId)).run();
    },

    delete(executor: TransactionClient, trackId: string): void {
      executor.delete(episodeAudioTracks).where(eq(episodeAudioTracks.id, trackId)).run();
    },
  };
}
