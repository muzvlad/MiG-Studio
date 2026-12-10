/**
 * Сервис обзора производства (Stage 10).
 *
 * Обзор собирается на сервере: клиент не сходит по пяти ресурсам и не склеивает
 * их у себя. Сервис читает проект, эпизоды, журнал действий, задачи и статусы
 * инструментов и возвращает один безопасный ответ (`docs/ARCHITECTURE.md` §5.4).
 *
 * Модуль ничего не меняет: обзор — операция чтения, поэтому `audit_logs` не
 * пополняется.
 */
import type {
  DashboardChange,
  DashboardJob,
  DashboardResponse,
  IntegrationStatusResponse,
} from '@mig-studio/contracts';
import { withTransaction, type DatabaseClient, type TransactionClient } from '@mig-studio/database';

import { toIsoTimestamp } from '../../infrastructure/clock.js';
import type { AuditModule } from '../audit/audit-module.js';
import type { ProjectRecord } from '../projects/project-repository.js';

/** Число последних изменений, попадающих в обзор. */
const RECENT_CHANGES_LIMIT = 8;

/** Число последних задач, попадающих в обзор. */
const RECENT_JOBS_LIMIT = 5;

/** Узкий порт чтения проекта. */
export interface DashboardProjectReader {
  /** Возвращает проект или `null`. */
  findById(executor: TransactionClient, projectId: string): ProjectRecord | null;
}

/** Узкий порт чтения эпизодов проекта. */
export interface DashboardEpisodeReader {
  /** Возвращает эпизоды проекта. */
  listByProject(executor: TransactionClient, projectId: string): readonly { readonly id: string }[];
}

/** Узкий порт чтения задач проекта. */
export interface DashboardJobReader {
  /** Возвращает задачи по фильтру, свежие — первыми. */
  list(
    executor: TransactionClient,
    filter: { readonly projectId?: string; readonly limit?: number },
  ): readonly {
    readonly id: string;
    readonly type: string;
    readonly status: string;
    readonly errorCode: string | null;
    readonly createdAt: number;
    readonly finishedAt: number | null;
  }[];
}

/** Узкий порт чтения статусов инструментов. */
export interface DashboardToolStatusReader {
  /** Возвращает статусы инструментов студии. */
  list(): readonly IntegrationStatusResponse[];
}

/** Зависимости сервиса обзора. */
export interface DashboardServiceOptions {
  readonly client: DatabaseClient;
  readonly projects: DashboardProjectReader;
  readonly episodes: DashboardEpisodeReader;
  readonly jobs: DashboardJobReader;
  readonly audit: AuditModule;
  readonly tools: DashboardToolStatusReader;
}

/** Сервис обзора производства. */
export interface DashboardService {
  /** Собирает обзор выбранного проекта. */
  get(projectId: string | null): DashboardResponse;
}

/** Создаёт сервис обзора производства. */
export function createDashboardService(options: DashboardServiceOptions): DashboardService {
  return {
    get(projectId: string | null): DashboardResponse {
      if (projectId === null) {
        return {
          project: null,
          episodeCount: 0,
          recentChanges: [],
          jobs: [],
          toolStatus: [...options.tools.list()],
        };
      }

      const snapshot = withTransaction(options.client, (tx) => {
        const project = options.projects.findById(tx, projectId);
        const episodes = options.episodes.listByProject(tx, projectId);
        const jobs = options.jobs.list(tx, { projectId, limit: RECENT_JOBS_LIMIT });

        return {
          project,
          episodeCount: episodes.length,
          jobs: jobs.map(
            (job): DashboardJob => ({
              id: job.id,
              type: job.type,
              status: job.status as DashboardJob['status'],
              errorCode: job.errorCode,
              createdAt: toIsoTimestamp(job.createdAt),
              finishedAt: job.finishedAt === null ? null : toIsoTimestamp(job.finishedAt),
            }),
          ),
        };
      });

      const changes = options.audit.listRecent({
        projectId,
        limit: RECENT_CHANGES_LIMIT,
      });

      return {
        project:
          snapshot.project === null
            ? null
            : {
                id: snapshot.project.id,
                name: snapshot.project.name,
                description: snapshot.project.description,
                status: snapshot.project.status,
                createdAt: toIsoTimestamp(snapshot.project.createdAt),
                updatedAt: toIsoTimestamp(snapshot.project.updatedAt),
              },
        episodeCount: snapshot.episodeCount,
        recentChanges: changes.map(
          (change): DashboardChange => ({
            id: change.id,
            action: change.action,
            entityType: change.entityType,
            entityId: change.entityId,
            summary: change.summary,
            createdAt: toIsoTimestamp(change.createdAt),
          }),
        ),
        jobs: snapshot.jobs,
        toolStatus: [...options.tools.list()],
      };
    },
  };
}
