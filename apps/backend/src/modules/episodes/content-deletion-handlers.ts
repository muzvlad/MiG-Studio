/**
 * Обработчики удаления сцены и эпизода через карантин.
 *
 * Обработчики владеют содержательной частью удаления: определяют корень
 * удаляемого содержимого, снимают и восстанавливают metadata сцены и эпизода
 * вместе со ссылками задач и ассетов. Файлы и журнал операции ведёт модуль
 * карантина (`docs/ARCHITECTURE.md` §6.1, ADR-052).
 *
 * Канонические материалы в workflow не попадают: удаление сцены снимает
 * ссылку `scene_canonical_references`, но не трогает сами канонические файлы
 * (TC-11-06, ADR-024).
 */
import type { TransactionClient } from '@mig-studio/database';

import { DomainError } from '../domain-error.js';
import type {
  DeletionMetadataHandler,
  DeletionTarget,
} from '../deletion/deletion-handler.js';
import { episodeRootPath, sceneRootPath } from '../deletion/deletion-roots.js';
import type { AuditModule } from '../audit/audit-module.js';
import type { JobDependencyRepository } from '../jobs/job-dependency-repository.js';
import type { ProjectStatusReader } from '../projects/project-repository.js';
import { requireActiveProject } from '../projects/project-access.js';
import type { EpisodeAssetReferenceRepository } from './episode-asset-repository.js';
import type { EpisodeRecord, EpisodeRepository } from './episode-repository.js';
import type { SceneCharacterRepository } from './scene-character-repository.js';
import type { SceneRecord, SceneRepository } from './scene-repository.js';

/** Снимок сцены для восстановления. */
interface SceneRestorePayload {
  readonly scene: SceneRecord;
  readonly characterLinks: readonly {
    readonly projectId: string;
    readonly sceneId: string;
    readonly characterId: string;
    readonly createdAt: number;
  }[];
  readonly jobIds: readonly string[];
}

/** Снимок эпизода для восстановления. */
interface EpisodeRestorePayload {
  readonly episode: EpisodeRecord;
  readonly scenes: readonly SceneRestorePayload[];
  readonly assetIds: readonly string[];
  readonly jobIds: readonly string[];
}

/** Зависимости обработчиков удаления сцены и эпизода. */
export interface ContentDeletionHandlerOptions {
  readonly episodes: EpisodeRepository;
  readonly scenes: SceneRepository;
  readonly sceneCharacters: SceneCharacterRepository;
  readonly episodeAssets: EpisodeAssetReferenceRepository;
  readonly jobs: JobDependencyRepository;
  readonly projects: ProjectStatusReader;
  readonly audit: AuditModule;
}

/** Создаёт обработчик удаления сцены. */
export function createSceneDeletionHandler(
  options: ContentDeletionHandlerOptions,
): DeletionMetadataHandler {
  return {
    entityType: 'scene',

    resolveTarget(executor: TransactionClient, entityId: string): DeletionTarget {
      const scene = options.scenes.findById(executor, entityId);
      if (scene === null) {
        throw new DomainError('NOT_FOUND');
      }
      return {
        projectId: scene.projectId,
        rootPath: sceneRootPath(scene.projectId, scene.id),
        scope: 'tree',
      };
    },

    preflight(executor: TransactionClient, entityId: string): void {
      const scene = options.scenes.findById(executor, entityId);
      if (scene === null) {
        throw new DomainError('NOT_FOUND');
      }
      requireActiveProject(options.projects, executor, scene.projectId);

      const blocking = options.jobs.findBySceneAndStatuses(executor, entityId, ['queued', 'running']);
      if (blocking.length > 0) {
        throw new DomainError('SCENE_DELETE_BLOCKED', {
          details: { blockingJobIds: blocking.map((job) => job.id) },
        });
      }
    },

    deleteMetadata(executor: TransactionClient, entityId: string): unknown {
      const scene = options.scenes.findById(executor, entityId);
      if (scene === null) {
        throw new DomainError('NOT_FOUND');
      }

      const payload: SceneRestorePayload = {
        scene,
        characterLinks: options.sceneCharacters.listByScene(executor, entityId),
        jobIds: options.jobs.listSceneJobIds(executor, entityId),
      };

      options.jobs.clearSceneReference(executor, entityId);
      options.sceneCharacters.deleteByScene(executor, entityId);
      options.scenes.delete(executor, entityId);

      options.audit.record(
        {
          projectId: scene.projectId,
          actor: 'local_user',
          action: 'scene.deleted',
          entityType: 'scene',
          entityId,
          summary: 'Сцена удалена',
        },
        executor,
      );

      return payload;
    },

    restoreMetadata(executor: TransactionClient, snapshot: unknown): void {
      const payload = parseScenePayload(snapshot);
      if (payload === null) {
        throw new DomainError('INTERNAL_ERROR');
      }

      options.scenes.insert(executor, payload.scene);
      for (const link of payload.characterLinks) {
        options.sceneCharacters.insert(executor, link);
      }
      for (const jobId of payload.jobIds) {
        options.jobs.restoreSceneReference(executor, jobId, payload.scene.id);
      }
    },

    describe(snapshot: unknown): string {
      const payload = parseScenePayload(snapshot);
      if (payload === null) {
        return '';
      }
      return payload.scene.title;
    },
  };
}

/** Создаёт обработчик удаления эпизода. */
export function createEpisodeDeletionHandler(
  options: ContentDeletionHandlerOptions,
): DeletionMetadataHandler {
  return {
    entityType: 'episode',

    resolveTarget(executor: TransactionClient, entityId: string): DeletionTarget {
      const episode = options.episodes.findById(executor, entityId);
      if (episode === null) {
        throw new DomainError('NOT_FOUND');
      }
      return {
        projectId: episode.projectId,
        rootPath: episodeRootPath(episode.projectId, episode.id),
        scope: 'tree',
      };
    },

    preflight(executor: TransactionClient, entityId: string): void {
      const episode = options.episodes.findById(executor, entityId);
      if (episode === null) {
        throw new DomainError('NOT_FOUND');
      }
      requireActiveProject(options.projects, executor, episode.projectId);

      if (episode.status !== 'idea') {
        throw new DomainError('EPISODE_DELETE_NOT_ALLOWED');
      }

      const blocking = options.jobs.findByEpisodeAndStatuses(executor, entityId, [
        'queued',
        'running',
      ]);
      if (blocking.length > 0) {
        throw new DomainError('EPISODE_DELETE_BLOCKED', {
          details: { blockingJobIds: blocking.map((job) => job.id) },
        });
      }
    },

    deleteMetadata(executor: TransactionClient, entityId: string): unknown {
      const episode = options.episodes.findById(executor, entityId);
      if (episode === null) {
        throw new DomainError('NOT_FOUND');
      }

      const scenes = options.scenes.listByEpisode(executor, entityId);
      const payload: EpisodeRestorePayload = {
        episode,
        scenes: scenes.map((scene) => ({
          scene,
          characterLinks: options.sceneCharacters.listByScene(executor, scene.id),
          jobIds: options.jobs.listSceneJobIds(executor, scene.id),
        })),
        assetIds: options.episodeAssets.listEpisodeAssetIds(executor, entityId),
        jobIds: options.jobs.listEpisodeJobIds(executor, entityId),
      };

      for (const scene of scenes) {
        options.jobs.clearSceneReference(executor, scene.id);
        options.sceneCharacters.deleteByScene(executor, scene.id);
        options.scenes.delete(executor, scene.id);
      }
      options.jobs.clearEpisodeReference(executor, entityId);
      options.episodeAssets.clearEpisodeReference(executor, entityId);
      options.episodes.delete(executor, entityId);

      options.audit.record(
        {
          projectId: episode.projectId,
          actor: 'local_user',
          action: 'episode.deleted',
          entityType: 'episode',
          entityId,
          summary: 'Эпизод удалён',
        },
        executor,
      );

      return payload;
    },

    restoreMetadata(executor: TransactionClient, snapshot: unknown): void {
      const payload = parseEpisodePayload(snapshot);
      if (payload === null) {
        throw new DomainError('INTERNAL_ERROR');
      }

      options.episodes.insert(executor, payload.episode);
      for (const scene of payload.scenes) {
        options.scenes.insert(executor, scene.scene);
        for (const link of scene.characterLinks) {
          options.sceneCharacters.insert(executor, link);
        }
        for (const jobId of scene.jobIds) {
          options.jobs.restoreSceneReference(executor, jobId, scene.scene.id);
        }
      }
      for (const assetId of payload.assetIds) {
        options.episodeAssets.restoreEpisodeReference(executor, assetId, payload.episode.id);
      }
      for (const jobId of payload.jobIds) {
        options.jobs.restoreEpisodeReference(executor, jobId, payload.episode.id);
      }
    },

    describe(snapshot: unknown): string {
      const payload = parseEpisodePayload(snapshot);
      if (payload === null) {
        return '';
      }
      return payload.episode.title;
    },
  };
}

/** Разбирает снимок сцены. */
function parseScenePayload(snapshot: unknown): SceneRestorePayload | null {
  if (typeof snapshot !== 'object' || snapshot === null) {
    return null;
  }

  const record = snapshot as { readonly scene?: unknown };
  if (typeof record.scene !== 'object' || record.scene === null) {
    return null;
  }

  const scene = record.scene as SceneRecord;
  if (typeof scene.id !== 'string') {
    return null;
  }

  const raw = snapshot as {
    readonly characterLinks?: unknown;
    readonly jobIds?: unknown;
  };

  return {
    scene,
    characterLinks: Array.isArray(raw.characterLinks)
      ? (raw.characterLinks as SceneRestorePayload['characterLinks'])
      : [],
    jobIds: Array.isArray(raw.jobIds) ? (raw.jobIds as string[]) : [],
  };
}

/** Разбирает снимок эпизода. */
function parseEpisodePayload(snapshot: unknown): EpisodeRestorePayload | null {
  if (typeof snapshot !== 'object' || snapshot === null) {
    return null;
  }

  const record = snapshot as { readonly episode?: unknown };
  if (typeof record.episode !== 'object' || record.episode === null) {
    return null;
  }

  const episode = record.episode as EpisodeRecord;
  if (typeof episode.id !== 'string') {
    return null;
  }

  const raw = snapshot as {
    readonly scenes?: unknown;
    readonly assetIds?: unknown;
    readonly jobIds?: unknown;
  };

  const scenes = Array.isArray(raw.scenes)
    ? raw.scenes
        .map((scene) => parseScenePayload(scene))
        .filter((scene): scene is SceneRestorePayload => scene !== null)
    : [];

  return {
    episode,
    scenes,
    assetIds: Array.isArray(raw.assetIds) ? (raw.assetIds as string[]) : [],
    jobIds: Array.isArray(raw.jobIds) ? (raw.jobIds as string[]) : [],
  };
}
