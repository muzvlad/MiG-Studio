/**
 * Сервис эпизодов.
 *
 * Эпизод — владелец собственной структуры каталогов и уникального номера внутри
 * проекта. Удаление доступно только для статуса `idea`; остальные эпизоды
 * архивируются, чтобы производственная история не исчезала (ADR-020).
 *
 * Удаление эпизода освобождает episode association у обычных ассетов и обнуляет
 * ссылки завершённых задач: сами задачи, их результаты и журнал сохраняются
 * (`docs/DATABASE_SCHEMA.md` §4.7).
 */
import { randomUUID } from 'node:crypto';

import type {
  EpisodeCreateRequest,
  EpisodeResponse,
  EpisodeUpdateRequest,
} from '@mig-studio/contracts';
import { withTransaction, type DatabaseClient } from '@mig-studio/database';

import type { Clock } from '../../infrastructure/clock.js';
import { toIsoTimestamp } from '../../infrastructure/clock.js';
import type { StorageLayout } from '../../infrastructure/storage-layout.js';
import { DomainError } from '../domain-error.js';
import type { AuditModule } from '../audit/audit-module.js';
import type { JobDependencyRepository } from '../jobs/job-dependency-repository.js';
import type { ActiveProfileReader } from '../projects/output-profile-repository.js';
import { requireActiveProject } from '../projects/project-access.js';
import type { ProjectStatusReader } from '../projects/project-repository.js';
import type { EpisodeAssetReferenceRepository } from './episode-asset-repository.js';
import type { EpisodeRecord, EpisodeRepository } from './episode-repository.js';

/** Зависимости сервиса эпизодов. */
export interface EpisodeServiceOptions {
  readonly client: DatabaseClient;
  readonly episodes: EpisodeRepository;
  readonly episodeAssets: EpisodeAssetReferenceRepository;
  readonly outputProfiles: ActiveProfileReader;
  readonly jobs: JobDependencyRepository;
  readonly projects: ProjectStatusReader;
  readonly audit: AuditModule;
  readonly clock: Clock;
  readonly storage: StorageLayout;
  /** Подменяемый генератор идентификатора для детерминированных тестов. */
  readonly generateId?: () => string;
}

/** Сервис эпизодов. */
export interface EpisodeService {
  /** Возвращает эпизоды проекта. */
  listByProject(projectId: string): EpisodeResponse[];
  /** Возвращает эпизод. */
  get(episodeId: string): EpisodeResponse;
  /** Создаёт эпизод. */
  create(projectId: string, input: EpisodeCreateRequest): EpisodeResponse;
  /** Обновляет эпизод. */
  update(episodeId: string, input: EpisodeUpdateRequest): EpisodeResponse;
  /** Архивирует эпизод. */
  archive(episodeId: string): EpisodeResponse;
  /** Удаляет эпизод в статусе `idea`. */
  remove(episodeId: string): void;
}

/** Создаёт сервис эпизодов. */
export function createEpisodeService(options: EpisodeServiceOptions): EpisodeService {
  const generateId = options.generateId ?? randomUUID;

  return {
    listByProject(projectId: string): EpisodeResponse[] {
      return withTransaction(options.client, (tx) =>
        options.episodes.listByProject(tx, projectId).map(toEpisodeResponse),
      );
    },

    get(episodeId: string): EpisodeResponse {
      return withTransaction(options.client, (tx) =>
        toEpisodeResponse(requireEpisode(options.episodes, tx, episodeId)),
      );
    },

    create(projectId: string, input: EpisodeCreateRequest): EpisodeResponse {
      const now = options.clock.now();
      const episodeId = generateId();
      const status = input.status ?? 'idea';
      const primaryProfileRole = input.primaryProfileRole ?? 'master';
      const secondaryProfileRole = input.secondaryProfileRole ?? 'adapted';

      try {
        return withTransaction(options.client, (tx) => {
          requireActiveProject(options.projects, tx, projectId);

          const sameNumber = options.episodes.findByNumber(tx, projectId, input.episodeNumber);
          if (sameNumber !== null) {
            throw new DomainError('EPISODE_NUMBER_CONFLICT');
          }

          requireActiveProfile(options.outputProfiles, tx, projectId, primaryProfileRole);
          requireActiveProfile(options.outputProfiles, tx, projectId, secondaryProfileRole);

          options.episodes.insert(tx, {
            id: episodeId,
            projectId,
            episodeNumber: input.episodeNumber,
            title: input.title,
            description: input.description ?? '',
            status,
            targetDurationSeconds: input.targetDurationSeconds ?? 180,
            primaryProfileRole,
            secondaryProfileRole,
            createdAt: now,
            updatedAt: now,
          });

          options.storage.createEpisodeDirectory(projectId, episodeId);

          options.audit.record(
            {
              projectId,
              actor: 'local_user',
              action: 'episode.created',
              entityType: 'episode',
              entityId: episodeId,
              summary: 'Эпизод создан',
              details: { episodeNumber: input.episodeNumber },
            },
            tx,
          );

          return {
            id: episodeId,
            projectId,
            episodeNumber: input.episodeNumber,
            title: input.title,
            description: input.description ?? '',
            status,
            targetDurationSeconds: input.targetDurationSeconds ?? 180,
            primaryProfileRole,
            secondaryProfileRole,
            createdAt: toIsoTimestamp(now),
            updatedAt: toIsoTimestamp(now),
          };
        });
      } catch (error: unknown) {
        options.storage.removeEpisodeDirectory(projectId, episodeId);
        throw error;
      }
    },

    update(episodeId: string, input: EpisodeUpdateRequest): EpisodeResponse {
      const now = options.clock.now();

      return withTransaction(options.client, (tx) => {
        const episode = requireEpisode(options.episodes, tx, episodeId);
        requireActiveProject(options.projects, tx, episode.projectId);

        if (input.episodeNumber !== undefined && input.episodeNumber !== episode.episodeNumber) {
          const sameNumber = options.episodes.findByNumber(
            tx,
            episode.projectId,
            input.episodeNumber,
          );
          if (sameNumber !== null) {
            throw new DomainError('EPISODE_NUMBER_CONFLICT');
          }
        }

        const primaryProfileRole = input.primaryProfileRole ?? episode.primaryProfileRole;
        const secondaryProfileRole = input.secondaryProfileRole ?? episode.secondaryProfileRole;
        requireActiveProfile(options.outputProfiles, tx, episode.projectId, primaryProfileRole);
        requireActiveProfile(options.outputProfiles, tx, episode.projectId, secondaryProfileRole);

        const changedFields: string[] = [];
        for (const field of [
          'episodeNumber',
          'title',
          'description',
          'status',
          'targetDurationSeconds',
          'primaryProfileRole',
          'secondaryProfileRole',
        ] as const) {
          if (input[field] !== undefined) {
            changedFields.push(field);
          }
        }

        options.episodes.update(tx, episodeId, {
          ...(input.episodeNumber === undefined ? {} : { episodeNumber: input.episodeNumber }),
          ...(input.title === undefined ? {} : { title: input.title }),
          ...(input.description === undefined ? {} : { description: input.description }),
          ...(input.status === undefined ? {} : { status: input.status }),
          ...(input.targetDurationSeconds === undefined
            ? {}
            : { targetDurationSeconds: input.targetDurationSeconds }),
          ...(input.primaryProfileRole === undefined
            ? {}
            : { primaryProfileRole: input.primaryProfileRole }),
          ...(input.secondaryProfileRole === undefined
            ? {}
            : { secondaryProfileRole: input.secondaryProfileRole }),
          updatedAt: now,
        });

        options.audit.record(
          {
            projectId: episode.projectId,
            actor: 'local_user',
            action: 'episode.updated',
            entityType: 'episode',
            entityId: episodeId,
            summary: 'Эпизод обновлён',
            details: { fields: changedFields },
          },
          tx,
        );

        return {
          ...toEpisodeResponse(episode),
          ...(input.episodeNumber === undefined ? {} : { episodeNumber: input.episodeNumber }),
          ...(input.title === undefined ? {} : { title: input.title }),
          ...(input.description === undefined ? {} : { description: input.description }),
          ...(input.status === undefined ? {} : { status: input.status }),
          ...(input.targetDurationSeconds === undefined
            ? {}
            : { targetDurationSeconds: input.targetDurationSeconds }),
          ...(input.primaryProfileRole === undefined
            ? {}
            : { primaryProfileRole: input.primaryProfileRole }),
          ...(input.secondaryProfileRole === undefined
            ? {}
            : { secondaryProfileRole: input.secondaryProfileRole }),
          updatedAt: toIsoTimestamp(now),
        };
      });
    },

    archive(episodeId: string): EpisodeResponse {
      const now = options.clock.now();

      return withTransaction(options.client, (tx) => {
        const episode = requireEpisode(options.episodes, tx, episodeId);
        requireActiveProject(options.projects, tx, episode.projectId);

        if (episode.status === 'archived') {
          return toEpisodeResponse(episode);
        }

        options.episodes.update(tx, episodeId, { status: 'archived', updatedAt: now });

        options.audit.record(
          {
            projectId: episode.projectId,
            actor: 'local_user',
            action: 'episode.archived',
            entityType: 'episode',
            entityId: episodeId,
            summary: 'Эпизод архивирован',
          },
          tx,
        );

        return {
          ...toEpisodeResponse(episode),
          status: 'archived',
          updatedAt: toIsoTimestamp(now),
        };
      });
    },

    remove(episodeId: string): void {
      const blocking = withTransaction(options.client, (tx) =>
        options.jobs.findByEpisodeAndStatuses(tx, episodeId, ['queued', 'running']),
      );
      if (blocking.length > 0) {
        throw new DomainError('EPISODE_DELETE_BLOCKED', {
          details: { blockingJobIds: blocking.map((job) => job.id) },
        });
      }

      let projectId: string | null = null;

      try {
        withTransaction(options.client, (tx) => {
          const episode = requireEpisode(options.episodes, tx, episodeId);
          projectId = episode.projectId;
          requireActiveProject(options.projects, tx, episode.projectId);

          if (episode.status !== 'idea') {
            throw new DomainError('EPISODE_DELETE_NOT_ALLOWED');
          }

          const running = options.jobs.findByEpisodeAndStatuses(tx, episodeId, [
            'queued',
            'running',
          ]);
          if (running.length > 0) {
            throw new DomainError('EPISODE_DELETE_BLOCKED', {
              details: { blockingJobIds: running.map((job) => job.id) },
            });
          }

          options.jobs.clearEpisodeReference(tx, episodeId);
          options.episodeAssets.clearEpisodeReference(tx, episodeId);
          options.episodes.delete(tx, episodeId);

          options.audit.record(
            {
              projectId: episode.projectId,
              actor: 'local_user',
              action: 'episode.deleted',
              entityType: 'episode',
              entityId: episodeId,
              summary: 'Эпизод удалён',
            },
            tx,
          );
        });
      } catch (error: unknown) {
        if (error instanceof DomainError) {
          throw error;
        }
        throw new DomainError('EPISODE_DELETE_FAILED', { cause: error });
      }

      if (projectId !== null) {
        options.storage.removeEpisodeDirectory(projectId, episodeId);
      }
    },
  };
}

/** Проверяет, что в проекте есть активный профиль требуемой роли. */
function requireActiveProfile(
  reader: ActiveProfileReader,
  executor: Parameters<ActiveProfileReader['findActiveByRole']>[0],
  projectId: string,
  role: string,
): void {
  const profile = reader.findActiveByRole(executor, projectId, role);
  if (profile === null) {
    throw new DomainError('OUTPUT_PROFILE_ROLE_MISSING');
  }
}

/** Возвращает эпизод или отказывает с `404`. */
function requireEpisode(
  repository: EpisodeRepository,
  executor: Parameters<EpisodeRepository['findById']>[0],
  episodeId: string,
): EpisodeRecord {
  const episode = repository.findById(executor, episodeId);
  if (episode === null) {
    throw new DomainError('NOT_FOUND');
  }
  return episode;
}

/** Преобразует строку эпизода в ответ API. */
export function toEpisodeResponse(episode: EpisodeRecord): EpisodeResponse {
  return {
    id: episode.id,
    projectId: episode.projectId,
    episodeNumber: episode.episodeNumber,
    title: episode.title,
    description: episode.description,
    status: episode.status,
    targetDurationSeconds: episode.targetDurationSeconds,
    primaryProfileRole: episode.primaryProfileRole,
    secondaryProfileRole: episode.secondaryProfileRole,
    createdAt: toIsoTimestamp(episode.createdAt),
    updatedAt: toIsoTimestamp(episode.updatedAt),
  };
}
