/**
 * Реализация порта зависимостей домена от задач поверх Drizzle.
 */
import { and, eq, inArray } from 'drizzle-orm';

import { jobs, type TransactionClient } from '@mig-studio/database';
import type { JobStatus } from '@mig-studio/shared';

import type { JobDependencyRecord, JobDependencyRepository } from './job-dependency-repository.js';

/** Создаёт repository зависимостей домена от задач. */
export function createJobDependencyRepository(): JobDependencyRepository {
  return {
    findByProjectAndStatuses(
      executor: TransactionClient,
      projectId: string,
      statuses: readonly JobStatus[],
    ): JobDependencyRecord[] {
      if (statuses.length === 0) {
        return [];
      }
      return executor
        .select()
        .from(jobs)
        .where(and(eq(jobs.projectId, projectId), inArray(jobs.status, [...statuses])))
        .all();
    },

    findBySceneAndStatuses(
      executor: TransactionClient,
      sceneId: string,
      statuses: readonly JobStatus[],
    ): JobDependencyRecord[] {
      if (statuses.length === 0) {
        return [];
      }
      return executor
        .select()
        .from(jobs)
        .where(and(eq(jobs.sceneId, sceneId), inArray(jobs.status, [...statuses])))
        .all();
    },

    findByEpisodeAndStatuses(
      executor: TransactionClient,
      episodeId: string,
      statuses: readonly JobStatus[],
    ): JobDependencyRecord[] {
      if (statuses.length === 0) {
        return [];
      }
      return executor
        .select()
        .from(jobs)
        .where(and(eq(jobs.episodeId, episodeId), inArray(jobs.status, [...statuses])))
        .all();
    },

    cancelQueuedByProject(
      executor: TransactionClient,
      projectId: string,
      cancelledAt: number,
    ): JobDependencyRecord[] {
      const queued = executor
        .select()
        .from(jobs)
        .where(and(eq(jobs.projectId, projectId), eq(jobs.status, 'queued')))
        .all();

      if (queued.length === 0) {
        return [];
      }

      executor
        .update(jobs)
        .set({ status: 'cancelled', cancelRequestedAt: cancelledAt, finishedAt: cancelledAt })
        .where(and(eq(jobs.projectId, projectId), eq(jobs.status, 'queued')))
        .run();

      return queued;
    },

    clearSceneReference(executor: TransactionClient, sceneId: string): void {
      executor.update(jobs).set({ sceneId: null }).where(eq(jobs.sceneId, sceneId)).run();
    },

    clearEpisodeReference(executor: TransactionClient, episodeId: string): void {
      executor.update(jobs).set({ episodeId: null }).where(eq(jobs.episodeId, episodeId)).run();
    },
  };
}
