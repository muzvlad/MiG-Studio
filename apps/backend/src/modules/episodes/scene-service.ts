/**
 * Сервис сцен.
 *
 * Сцена — независимая единица производства: её связи с персонажами, ассетами и
 * каноническими версиями нормализованы, а удаление сцены не уничтожает сами
 * связанные сущности (ADR-039).
 *
 * Порядок удаления в одной транзакции: обнуление `jobs.scene_id` → удаление
 * сцены (каскад связей) → запись в журнал действий. Проверка блокирующих задач
 * выполняется до открытия транзакции, поэтому блокирующее состояние не меняется
 * частично.
 */
import { randomUUID } from 'node:crypto';

import type {
  SceneCreateRequest,
  SceneResponse,
  SceneUpdateRequest,
} from '@mig-studio/contracts';
import { withTransaction, type DatabaseClient } from '@mig-studio/database';

import type { Clock } from '../../infrastructure/clock.js';
import { toIsoTimestamp } from '../../infrastructure/clock.js';
import { DomainError } from '../domain-error.js';
import type { AuditModule } from '../audit/audit-module.js';
import type { JobDependencyRepository } from '../jobs/job-dependency-repository.js';
import type { CharacterStatusReader } from '../characters/character-repository.js';
import { requireActiveProject } from '../projects/project-access.js';
import type { ProjectStatusReader } from '../projects/project-repository.js';
import type { EpisodeRepository } from './episode-repository.js';
import type { SceneCharacterRepository } from './scene-character-repository.js';
import type { SceneRecord, SceneRepository } from './scene-repository.js';

/** Зависимости сервиса сцен. */
export interface SceneServiceOptions {
  readonly client: DatabaseClient;
  readonly scenes: SceneRepository;
  readonly sceneCharacters: SceneCharacterRepository;
  readonly episodes: EpisodeRepository;
  readonly characters: CharacterStatusReader;
  readonly jobs: JobDependencyRepository;
  readonly projects: ProjectStatusReader;
  readonly audit: AuditModule;
  readonly clock: Clock;
  /** Подменяемый генератор идентификатора для детерминированных тестов. */
  readonly generateId?: () => string;
}

/** Сервис сцен. */
export interface SceneService {
  /** Возвращает сцены эпизода. */
  listByEpisode(episodeId: string): SceneResponse[];
  /** Возвращает сцену. */
  get(sceneId: string): SceneResponse;
  /** Создаёт сцену в эпизоде. */
  create(episodeId: string, input: SceneCreateRequest): SceneResponse;
  /** Обновляет сцену. */
  update(sceneId: string, input: SceneUpdateRequest): SceneResponse;
  /** Удаляет сцену вместе с её связями. */
  remove(sceneId: string): void;
  /** Связывает персонажа со сценой. */
  linkCharacter(sceneId: string, characterId: string): void;
}

/** Создаёт сервис сцен. */
export function createSceneService(options: SceneServiceOptions): SceneService {
  const generateId = options.generateId ?? randomUUID;

  return {
    listByEpisode(episodeId: string): SceneResponse[] {
      return withTransaction(options.client, (tx) =>
        options.scenes.listByEpisode(tx, episodeId).map(toSceneResponse),
      );
    },

    get(sceneId: string): SceneResponse {
      return withTransaction(options.client, (tx) =>
        toSceneResponse(requireScene(options.scenes, tx, sceneId)),
      );
    },

    create(episodeId: string, input: SceneCreateRequest): SceneResponse {
      const now = options.clock.now();
      const sceneId = generateId();

      return withTransaction(options.client, (tx) => {
        const episode = requireEpisode(options.episodes, tx, episodeId);
        requireActiveProject(options.projects, tx, episode.projectId);

        const sortOrder =
          input.sortOrder ?? options.scenes.maxSortOrder(tx, episodeId) + 1;
        assertSortOrderIsFree(options.scenes, tx, episodeId, sortOrder, null);

        options.scenes.insert(tx, {
          id: sceneId,
          // `project_id` — denormalized scope key сцены (ADR-033): значение
          // копируется из эпизода, чтобы сцена не могла выйти за проект.
          projectId: episode.projectId,
          episodeId,
          sortOrder,
          title: input.title,
          description: input.description ?? '',
          durationSeconds: input.durationSeconds ?? 30,
          scriptText: input.scriptText ?? '',
          readinessStatus: input.readinessStatus ?? 'draft',
          notes: input.notes ?? '',
          metadataJson: JSON.stringify(input.metadata ?? {}),
          createdAt: now,
          updatedAt: now,
        });

        options.audit.record(
          {
            projectId: episode.projectId,
            actor: 'local_user',
            action: 'scene.created',
            entityType: 'scene',
            entityId: sceneId,
            summary: 'Сцена создана',
            details: { episodeId, sortOrder },
          },
          tx,
        );

        return {
          id: sceneId,
          projectId: episode.projectId,
          episodeId,
          sortOrder,
          title: input.title,
          description: input.description ?? '',
          durationSeconds: input.durationSeconds ?? 30,
          scriptText: input.scriptText ?? '',
          readinessStatus: input.readinessStatus ?? 'draft',
          notes: input.notes ?? '',
          metadata: input.metadata ?? {},
          createdAt: toIsoTimestamp(now),
          updatedAt: toIsoTimestamp(now),
        };
      });
    },

    update(sceneId: string, input: SceneUpdateRequest): SceneResponse {
      const now = options.clock.now();

      return withTransaction(options.client, (tx) => {
        const scene = requireScene(options.scenes, tx, sceneId);
        requireActiveProject(options.projects, tx, scene.projectId);

        if (input.sortOrder !== undefined && input.sortOrder !== scene.sortOrder) {
          assertSortOrderIsFree(options.scenes, tx, scene.episodeId, input.sortOrder, sceneId);
        }

        const changedFields: string[] = [];
        for (const field of [
          'sortOrder',
          'title',
          'description',
          'durationSeconds',
          'scriptText',
          'readinessStatus',
          'notes',
          'metadata',
        ] as const) {
          if (input[field] !== undefined) {
            changedFields.push(field);
          }
        }

        options.scenes.update(tx, sceneId, {
          ...(input.sortOrder === undefined ? {} : { sortOrder: input.sortOrder }),
          ...(input.title === undefined ? {} : { title: input.title }),
          ...(input.description === undefined ? {} : { description: input.description }),
          ...(input.durationSeconds === undefined
            ? {}
            : { durationSeconds: input.durationSeconds }),
          ...(input.scriptText === undefined ? {} : { scriptText: input.scriptText }),
          ...(input.readinessStatus === undefined
            ? {}
            : { readinessStatus: input.readinessStatus }),
          ...(input.notes === undefined ? {} : { notes: input.notes }),
          ...(input.metadata === undefined ? {} : { metadataJson: JSON.stringify(input.metadata) }),
          updatedAt: now,
        });

        options.audit.record(
          {
            projectId: scene.projectId,
            actor: 'local_user',
            action: 'scene.updated',
            entityType: 'scene',
            entityId: sceneId,
            summary: 'Сцена обновлена',
            details: { fields: changedFields },
          },
          tx,
        );

        return {
          ...toSceneResponse(scene),
          ...(input.sortOrder === undefined ? {} : { sortOrder: input.sortOrder }),
          ...(input.title === undefined ? {} : { title: input.title }),
          ...(input.description === undefined ? {} : { description: input.description }),
          ...(input.durationSeconds === undefined
            ? {}
            : { durationSeconds: input.durationSeconds }),
          ...(input.scriptText === undefined ? {} : { scriptText: input.scriptText }),
          ...(input.readinessStatus === undefined
            ? {}
            : { readinessStatus: input.readinessStatus }),
          ...(input.notes === undefined ? {} : { notes: input.notes }),
          ...(input.metadata === undefined ? {} : { metadata: input.metadata }),
          updatedAt: toIsoTimestamp(now),
        };
      });
    },

    remove(sceneId: string): void {
      const blocking = withTransaction(options.client, (tx) =>
        options.jobs.findBySceneAndStatuses(tx, sceneId, ['queued', 'running']),
      );
      if (blocking.length > 0) {
        throw new DomainError('SCENE_DELETE_BLOCKED', {
          details: { blockingJobIds: blocking.map((job) => job.id) },
        });
      }

      try {
        withTransaction(options.client, (tx) => {
          const scene = requireScene(options.scenes, tx, sceneId);
          requireActiveProject(options.projects, tx, scene.projectId);

          const running = options.jobs.findBySceneAndStatuses(tx, sceneId, [
            'queued',
            'running',
          ]);
          if (running.length > 0) {
            throw new DomainError('SCENE_DELETE_BLOCKED', {
              details: { blockingJobIds: running.map((job) => job.id) },
            });
          }

          options.jobs.clearSceneReference(tx, sceneId);
          options.scenes.delete(tx, sceneId);

          options.audit.record(
            {
              projectId: scene.projectId,
              actor: 'local_user',
              action: 'scene.deleted',
              entityType: 'scene',
              entityId: sceneId,
              summary: 'Сцена удалена',
            },
            tx,
          );
        });
      } catch (error: unknown) {
        if (error instanceof DomainError) {
          throw error;
        }
        throw new DomainError('SCENE_DELETE_FAILED', { cause: error });
      }
    },

    linkCharacter(sceneId: string, characterId: string): void {
      withTransaction(options.client, (tx) => {
        const scene = requireScene(options.scenes, tx, sceneId);
        requireActiveProject(options.projects, tx, scene.projectId);

        const character = options.characters.findById(tx, characterId);
        if (character === null) {
          throw new DomainError('NOT_FOUND');
        }

        // Связь не пересекает границу проектов (ADR-033): персонаж другого
        // проекта не может попасть в сцену.
        if (character.projectId !== scene.projectId) {
          throw new DomainError('CROSS_PROJECT_REFERENCE');
        }

        const existing = options.sceneCharacters.find(tx, sceneId, characterId);
        if (existing !== null) {
          return;
        }

        options.sceneCharacters.insert(tx, {
          projectId: scene.projectId,
          sceneId,
          characterId,
          createdAt: options.clock.now(),
        });

        options.audit.record(
          {
            projectId: scene.projectId,
            actor: 'local_user',
            action: 'scene.character_linked',
            entityType: 'scene',
            entityId: sceneId,
            summary: 'Персонаж связан со сценой',
            details: { characterId },
          },
          tx,
        );
      });
    },
  };
}

/** Проверяет, что порядковый номер свободен в эпизоде. */
function assertSortOrderIsFree(
  repository: SceneRepository,
  executor: Parameters<SceneRepository['listByEpisode']>[0],
  episodeId: string,
  sortOrder: number,
  ignoredSceneId: string | null,
): void {
  const conflict = repository
    .listByEpisode(executor, episodeId)
    .find((scene) => scene.sortOrder === sortOrder && scene.id !== ignoredSceneId);

  if (conflict !== undefined) {
    throw new DomainError('SCENE_ORDER_CONFLICT');
  }
}

/** Возвращает сцену или отказывает с `404`. */
function requireScene(
  repository: SceneRepository,
  executor: Parameters<SceneRepository['findById']>[0],
  sceneId: string,
): SceneRecord {
  const scene = repository.findById(executor, sceneId);
  if (scene === null) {
    throw new DomainError('NOT_FOUND');
  }
  return scene;
}

/** Возвращает эпизод или отказывает с `404`. */
function requireEpisode(
  repository: EpisodeRepository,
  executor: Parameters<EpisodeRepository['findById']>[0],
  episodeId: string,
): { readonly projectId: string } {
  const episode = repository.findById(executor, episodeId);
  if (episode === null) {
    throw new DomainError('NOT_FOUND');
  }
  return episode;
}

/** Преобразует строку сцены в ответ API. */
export function toSceneResponse(scene: SceneRecord): SceneResponse {
  return {
    id: scene.id,
    projectId: scene.projectId,
    episodeId: scene.episodeId,
    sortOrder: scene.sortOrder,
    title: scene.title,
    description: scene.description,
    durationSeconds: scene.durationSeconds,
    scriptText: scene.scriptText,
    readinessStatus: scene.readinessStatus,
    notes: scene.notes,
    metadata: parseJsonObject(scene.metadataJson),
    createdAt: toIsoTimestamp(scene.createdAt),
    updatedAt: toIsoTimestamp(scene.updatedAt),
  };
}

/** Разбирает JSON-объект сцены. */
function parseJsonObject(json: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(json);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new DomainError('INTERNAL_ERROR');
  }
  return parsed as Record<string, unknown>;
}
