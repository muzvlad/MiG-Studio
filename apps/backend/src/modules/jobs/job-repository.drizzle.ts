/**
 * Реализация порта доступа к таблице `jobs` поверх Drizzle.
 */
import { and, asc, desc, eq, inArray, isNull, sql } from 'drizzle-orm';

import { jobs, type TransactionClient } from '@mig-studio/database';

import type { JobListFilter, JobRecord, JobRepository, NewJobRecord } from './job-repository.js';

/** Создаёт repository таблицы `jobs`. */
export function createJobRepository(): JobRepository {
  return {
    insert(executor: TransactionClient, record: NewJobRecord): void {
      executor.insert(jobs).values(record).run();
    },

    findById(executor: TransactionClient, jobId: string): JobRecord | null {
      return executor.select().from(jobs).where(eq(jobs.id, jobId)).get() ?? null;
    },

    findByIdempotencyKey(
      executor: TransactionClient,
      type: string,
      idempotencyKey: string,
    ): JobRecord | null {
      return (
        executor
          .select()
          .from(jobs)
          .where(and(eq(jobs.type, type), eq(jobs.idempotencyKey, idempotencyKey)))
          .get() ?? null
      );
    },

    list(executor: TransactionClient, filter: JobListFilter): JobRecord[] {
      const conditions = [];
      if (filter.projectId !== undefined) {
        conditions.push(eq(jobs.projectId, filter.projectId));
      }
      if (filter.status !== undefined) {
        conditions.push(eq(jobs.status, filter.status));
      }
      if (filter.type !== undefined) {
        conditions.push(eq(jobs.type, filter.type));
      }

      const query = executor
        .select()
        .from(jobs)
        .where(conditions.length === 0 ? undefined : and(...conditions))
        // Вторичная сортировка по id делает порядок однозначным при равных
        // `created_at`: страницы выборки не пересекаются.
        .orderBy(desc(jobs.createdAt), desc(jobs.id));

      // Лимит применяется в SQL: таблица `jobs` растёт с каждой задачей, а
      // чтение всей таблицы ради нескольких строк — лишняя работа диска.
      if (filter.limit !== undefined) {
        return query.limit(filter.limit).all();
      }
      return query.all();
    },

    listCompletedByScene(
      executor: TransactionClient,
      sceneId: string,
      type: string,
    ): JobRecord[] {
      return executor
        .select()
        .from(jobs)
        .where(
          and(
            eq(jobs.sceneId, sceneId),
            eq(jobs.type, type),
            eq(jobs.status, 'completed'),
          ),
        )
        .orderBy(desc(jobs.finishedAt), desc(jobs.id))
        .all();
    },

    listCompletedBySceneIds(
      executor: TransactionClient,
      sceneIds: readonly string[],
      type: string,
    ): JobRecord[] {
      if (sceneIds.length === 0) {
        return [];
      }
      return executor
        .select()
        .from(jobs)
        .where(
          and(
            inArray(jobs.sceneId, [...sceneIds]),
            eq(jobs.type, type),
            eq(jobs.status, 'completed'),
          ),
        )
        .orderBy(desc(jobs.finishedAt), desc(jobs.id))
        .all();
    },

    listQueuedByTypes(executor: TransactionClient, types: readonly string[]): JobRecord[] {
      if (types.length === 0) {
        return [];
      }
      return executor
        .select()
        .from(jobs)
        .where(and(eq(jobs.status, 'queued'), inArray(jobs.type, [...types])))
        .orderBy(asc(jobs.createdAt))
        .all();
    },

    markRunning(
      executor: TransactionClient,
      jobId: string,
      patch: {
        readonly workerId: string;
        readonly protocolVersion: string;
        readonly startedAt: number;
        readonly heartbeatAt: number;
      },
    ): number {
      const result = executor
        .update(jobs)
        .set({
          status: 'running',
          workerId: patch.workerId,
          protocolVersion: patch.protocolVersion,
          startedAt: patch.startedAt,
          heartbeatAt: patch.heartbeatAt,
        })
        .where(
          and(
            eq(jobs.id, jobId),
            eq(jobs.status, 'queued'),
            isNull(jobs.cancelRequestedAt),
          ),
        )
        .run();
      return result.changes ?? 0;
    },

    setProgress(executor: TransactionClient, jobId: string, progress: number): void {
      executor.update(jobs).set({ progress }).where(eq(jobs.id, jobId)).run();
    },

    setHeartbeat(executor: TransactionClient, jobId: string, heartbeatAt: number): void {
      executor.update(jobs).set({ heartbeatAt }).where(eq(jobs.id, jobId)).run();
    },

    incrementAttempts(executor: TransactionClient, jobId: string): void {
      executor
        .update(jobs)
        .set({ attempts: sql`${jobs.attempts} + 1` })
        .where(eq(jobs.id, jobId))
        .run();
    },

    requestCancel(executor: TransactionClient, jobId: string, cancelRequestedAt: number): void {
      executor
        .update(jobs)
        .set({ cancelRequestedAt })
        .where(eq(jobs.id, jobId))
        .run();
    },

    complete(
      executor: TransactionClient,
      jobId: string,
      patch: { readonly outputJson: string; readonly finishedAt: number },
    ): number {
      const result = executor
        .update(jobs)
        .set({
          status: 'completed',
          progress: 100,
          outputJson: patch.outputJson,
          finishedAt: patch.finishedAt,
        })
        .where(and(eq(jobs.id, jobId), isNull(jobs.cancelRequestedAt)))
        .run();
      return result.changes ?? 0;
    },

    fail(
      executor: TransactionClient,
      jobId: string,
      patch: {
        readonly errorCode: string;
        readonly errorMessage: string;
        readonly finishedAt: number;
      },
    ): void {
      executor
        .update(jobs)
        .set({
          status: 'failed',
          errorCode: patch.errorCode,
          errorMessage: patch.errorMessage,
          finishedAt: patch.finishedAt,
        })
        .where(eq(jobs.id, jobId))
        .run();
    },

    markCancelled(executor: TransactionClient, jobId: string, finishedAt: number): void {
      executor
        .update(jobs)
        .set({ status: 'cancelled', finishedAt })
        .where(eq(jobs.id, jobId))
        .run();
    },

    requeue(executor: TransactionClient, jobId: string): void {
      executor
        .update(jobs)
        .set({
          status: 'queued',
          workerId: null,
          protocolVersion: null,
          heartbeatAt: null,
          errorCode: null,
          errorMessage: null,
        })
        .where(eq(jobs.id, jobId))
        .run();
    },
  };
}
