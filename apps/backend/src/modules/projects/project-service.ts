/**
 * Сервис проектов: создание, чтение, обновление, архивирование и восстановление.
 *
 * Создание проекта — одна транзакция (`projects`, `project_bible`,
 * `production_settings`, два `output_profiles`, `audit_logs`,
 * `docs/DATABASE_SCHEMA.md` §6.1). Каталоги проекта создаются до commit; при
 * ошибке commit созданный пустой каталог удаляется.
 *
 * Архивирование (ADR-038) не удаляет данные: `running`-задача блокирует операцию,
 * `queued`-задачи отменяются в той же транзакции, а повторный вызов на уже
 * архивном проекте ничего не меняет.
 */
import { randomUUID } from 'node:crypto';

import type { ProjectCreateRequest, ProjectResponse, ProjectUpdateRequest } from '@mig-studio/contracts';
import { withTransaction, type DatabaseClient } from '@mig-studio/database';

import type { Clock } from '../../infrastructure/clock.js';
import { toIsoTimestamp } from '../../infrastructure/clock.js';
import type { StorageLayout } from '../../infrastructure/storage-layout.js';
import { DomainError } from '../domain-error.js';
import type { JobDependencyRepository } from '../jobs/job-dependency-repository.js';
import type { AuditModule } from '../audit/audit-module.js';
import type { BibleRepository } from './bible-repository.js';
import { assertProjectStatus } from './project-access.js';
import type { OutputProfileRepository } from './output-profile-repository.js';
import type { ProductionSettingsRepository } from './production-settings-repository.js';
import type { ProjectRecord, ProjectRepository } from './project-repository.js';
import {
  DEFAULT_BIBLE_METADATA,
  DEFAULT_BIBLE_SCRIPT_RULES,
  DEFAULT_BIBLE_VISUAL_STYLE,
  DEFAULT_OUTPUT_PROFILES,
  DEFAULT_PRODUCTION_SETTINGS,
} from './project-defaults.js';

/** Зависимости сервиса проектов. */
export interface ProjectServiceOptions {
  readonly client: DatabaseClient;
  readonly projects: ProjectRepository;
  readonly bible: BibleRepository;
  readonly productionSettings: ProductionSettingsRepository;
  readonly outputProfiles: OutputProfileRepository;
  readonly jobs: JobDependencyRepository;
  readonly audit: AuditModule;
  readonly clock: Clock;
  readonly storage: StorageLayout;
  /** Подменяемый генератор идентификатора для детерминированных тестов. */
  readonly generateId?: () => string;
}

/** Сервис проектов. */
export interface ProjectService {
  /** Возвращает все проекты. */
  list(): ProjectResponse[];
  /** Возвращает проект. */
  get(projectId: string): ProjectResponse;
  /** Создаёт проект вместе с Bible, Production Settings и профилями выдачи. */
  create(input: ProjectCreateRequest): ProjectResponse;
  /** Обновляет название и описание проекта. */
  update(projectId: string, input: ProjectUpdateRequest): ProjectResponse;
  /** Архивирует проект. */
  archive(projectId: string): ProjectResponse;
  /** Возвращает проекту активный статус. */
  unarchive(projectId: string): ProjectResponse;
}

/** Создаёт сервис проектов. */
export function createProjectService(options: ProjectServiceOptions): ProjectService {
  const generateId = options.generateId ?? randomUUID;

  return {
    list(): ProjectResponse[] {
      return withTransaction(options.client, (tx) =>
        options.projects.list(tx).map(toProjectResponse),
      );
    },

    get(projectId: string): ProjectResponse {
      return withTransaction(options.client, (tx) => {
        const project = requireProject(options.projects, tx, projectId);
        return toProjectResponse(project);
      });
    },

    create(input: ProjectCreateRequest): ProjectResponse {
      const now = options.clock.now();
      const projectId = generateId();
      const name = input.name;
      const description = input.description ?? '';

      try {
        return withTransaction(options.client, (tx) => {
          options.projects.insert(tx, {
            id: projectId,
            name,
            description,
            status: 'active',
            createdAt: now,
            updatedAt: now,
          });

          options.bible.insert(tx, {
            id: generateId(),
            projectId,
            visualStyleJson: JSON.stringify(DEFAULT_BIBLE_VISUAL_STYLE),
            scriptRulesJson: JSON.stringify(DEFAULT_BIBLE_SCRIPT_RULES),
            metadataJson: JSON.stringify(DEFAULT_BIBLE_METADATA),
            createdAt: now,
            updatedAt: now,
          });

          options.productionSettings.insert(tx, {
            id: generateId(),
            projectId,
            fps: DEFAULT_PRODUCTION_SETTINGS.fps,
            masterWidth: DEFAULT_PRODUCTION_SETTINGS.masterWidth,
            masterHeight: DEFAULT_PRODUCTION_SETTINGS.masterHeight,
            masterAspectRatio: DEFAULT_PRODUCTION_SETTINGS.masterAspectRatio,
            renderSettingsJson: JSON.stringify(DEFAULT_PRODUCTION_SETTINGS.renderSettings),
            exportSettingsJson: JSON.stringify(DEFAULT_PRODUCTION_SETTINGS.exportSettings),
            productionSettingsJson: JSON.stringify(DEFAULT_PRODUCTION_SETTINGS.productionSettings),
            createdAt: now,
            updatedAt: now,
          });

          for (const profile of DEFAULT_OUTPUT_PROFILES) {
            options.outputProfiles.insert(tx, {
              id: generateId(),
              projectId,
              role: profile.role,
              name: profile.name,
              aspectRatio: profile.aspectRatio,
              width: profile.width,
              height: profile.height,
              exportContainer: profile.exportContainer,
              codec: profile.codec,
              bitrate: profile.bitrate,
              subtitleSettingsJson: JSON.stringify(profile.subtitleSettings),
              reframePolicyJson: JSON.stringify(profile.reframePolicy),
              revision: 1,
              status: 'active',
              createdAt: now,
              updatedAt: now,
            });
          }

          options.storage.createProjectDirectories(projectId);

          options.audit.record(
            {
              projectId,
              actor: 'local_user',
              action: 'project.created',
              entityType: 'project',
              entityId: projectId,
              summary: 'Проект создан',
            },
            tx,
          );

          return {
            id: projectId,
            name,
            description,
            status: 'active',
            createdAt: toIsoTimestamp(now),
            updatedAt: toIsoTimestamp(now),
          };
        });
      } catch (error: unknown) {
        options.storage.removeProjectDirectory(projectId);
        throw error;
      }
    },

    update(projectId: string, input: ProjectUpdateRequest): ProjectResponse {
      const now = options.clock.now();

      return withTransaction(options.client, (tx) => {
        const project = requireProject(options.projects, tx, projectId);
        assertProjectStatus(project.status);

        const changedFields: string[] = [];
        if (input.name !== undefined) {
          changedFields.push('name');
        }
        if (input.description !== undefined) {
          changedFields.push('description');
        }

        options.projects.update(tx, projectId, {
          ...(input.name === undefined ? {} : { name: input.name }),
          ...(input.description === undefined ? {} : { description: input.description }),
          updatedAt: now,
        });

        options.audit.record(
          {
            projectId,
            actor: 'local_user',
            action: 'project.updated',
            entityType: 'project',
            entityId: projectId,
            summary: 'Проект обновлён',
            details: { fields: changedFields },
          },
          tx,
        );

        return {
          ...toProjectResponse(project),
          ...(input.name === undefined ? {} : { name: input.name }),
          ...(input.description === undefined ? {} : { description: input.description }),
          updatedAt: toIsoTimestamp(now),
        };
      });
    },

    archive(projectId: string): ProjectResponse {
      const blocking = withTransaction(options.client, (tx) =>
        options.jobs.findByProjectAndStatuses(tx, projectId, ['running']),
      );
      if (blocking.length > 0) {
        throw new DomainError('PROJECT_ARCHIVE_BLOCKED', {
          details: { blockingJobIds: blocking.map((job) => job.id) },
        });
      }

      const now = options.clock.now();

      return withTransaction(options.client, (tx) => {
        const project = requireProject(options.projects, tx, projectId);
        if (project.status === 'archived') {
          return toProjectResponse(project);
        }

        const running = options.jobs.findByProjectAndStatuses(tx, projectId, ['running']);
        if (running.length > 0) {
          throw new DomainError('PROJECT_ARCHIVE_BLOCKED', {
            details: { blockingJobIds: running.map((job) => job.id) },
          });
        }

        const cancelled = options.jobs.cancelQueuedByProject(tx, projectId, now);

        options.projects.updateStatus(tx, projectId, 'archived', now);

        options.audit.record(
          {
            projectId,
            actor: 'local_user',
            action: 'project.archived',
            entityType: 'project',
            entityId: projectId,
            summary: 'Проект архивирован',
          },
          tx,
        );

        for (const job of cancelled) {
          options.audit.record(
            {
              projectId,
              actor: 'local_user',
              action: 'job.cancelled',
              entityType: 'job',
              entityId: job.id,
              summary: 'Задача отменена при архивировании проекта',
              details: { reason: 'project_archived' },
            },
            tx,
          );
        }

        return {
          ...toProjectResponse(project),
          status: 'archived',
          updatedAt: toIsoTimestamp(now),
        };
      });
    },

    unarchive(projectId: string): ProjectResponse {
      const now = options.clock.now();

      return withTransaction(options.client, (tx) => {
        const project = requireProject(options.projects, tx, projectId);
        if (project.status === 'active') {
          return toProjectResponse(project);
        }

        options.projects.updateStatus(tx, projectId, 'active', now);

        options.audit.record(
          {
            projectId,
            actor: 'local_user',
            action: 'project.unarchived',
            entityType: 'project',
            entityId: projectId,
            summary: 'Проект возвращён в работу',
          },
          tx,
        );

        return {
          ...toProjectResponse(project),
          status: 'active',
          updatedAt: toIsoTimestamp(now),
        };
      });
    },
  };
}

/** Возвращает проект или отказывает с `404`. */
export function requireProject(
  repository: ProjectRepository,
  executor: Parameters<ProjectRepository['findById']>[0],
  projectId: string,
): ProjectRecord {
  const project = repository.findById(executor, projectId);
  if (project === null) {
    throw new DomainError('NOT_FOUND');
  }
  return project;
}

/** Преобразует строку проекта в ответ API. */
export function toProjectResponse(project: ProjectRecord): ProjectResponse {
  return {
    id: project.id,
    name: project.name,
    description: project.description,
    status: project.status,
    createdAt: toIsoTimestamp(project.createdAt),
    updatedAt: toIsoTimestamp(project.updatedAt),
  };
}
