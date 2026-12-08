/**
 * Реализация порта доступа к таблице `job_attempts` поверх Drizzle.
 */
import { and, desc, eq, isNull } from 'drizzle-orm';

import { jobAttempts, type TransactionClient } from '@mig-studio/database';
import type { JobAttemptStatus } from '@mig-studio/shared';

import type {
  JobAttemptRecord,
  JobAttemptRepository,
  NewJobAttemptRecord,
} from './job-attempt-repository.js';

/** Создаёт repository таблицы `job_attempts`. */
export function createJobAttemptRepository(): JobAttemptRepository {
  return {
    insert(executor: TransactionClient, record: NewJobAttemptRecord): JobAttemptRecord {
      executor.insert(jobAttempts).values(record).run();
      const created = executor
        .select()
        .from(jobAttempts)
        .where(eq(jobAttempts.id, record.id))
        .get();
      if (created === undefined) {
        throw new Error('попытка не сохранена');
      }
      return created;
    },

    findById(executor: TransactionClient, attemptId: string): JobAttemptRecord | null {
      return executor.select().from(jobAttempts).where(eq(jobAttempts.id, attemptId)).get() ?? null;
    },

    findCurrentByJob(executor: TransactionClient, jobId: string): JobAttemptRecord | null {
      return (
        executor
          .select()
          .from(jobAttempts)
          .where(eq(jobAttempts.jobId, jobId))
          .orderBy(desc(jobAttempts.seq))
          .get() ?? null
      );
    },

    listByJob(executor: TransactionClient, jobId: string): JobAttemptRecord[] {
      return executor
        .select()
        .from(jobAttempts)
        .where(eq(jobAttempts.jobId, jobId))
        .orderBy(desc(jobAttempts.seq))
        .all();
    },

    listByStatus(executor: TransactionClient, status: JobAttemptStatus): JobAttemptRecord[] {
      return executor
        .select()
        .from(jobAttempts)
        .where(eq(jobAttempts.status, status))
        .orderBy(desc(jobAttempts.seq))
        .all();
    },

    markRunning(
      executor: TransactionClient,
      attemptId: string,
      patch: {
        readonly workerId: string;
        readonly tempDir: string;
        readonly startedAt: number;
        readonly updatedAt: number;
      },
    ): void {
      executor
        .update(jobAttempts)
        .set({
          status: 'running',
          workerId: patch.workerId,
          tempDir: patch.tempDir,
          startedAt: patch.startedAt,
          updatedAt: patch.updatedAt,
        })
        .where(eq(jobAttempts.id, attemptId))
        .run();
    },

    requestCancel(
      executor: TransactionClient,
      attemptId: string,
      cancelRequestedAt: number,
      updatedAt: number,
    ): void {
      executor
        .update(jobAttempts)
        .set({ cancelRequestedAt, updatedAt })
        .where(eq(jobAttempts.id, attemptId))
        .run();
    },

    markFinished(
      executor: TransactionClient,
      attemptId: string,
      patch: {
        readonly status: Extract<
          JobAttemptStatus,
          'succeeded' | 'failed' | 'cancelled' | 'superseded'
        >;
        readonly finishedAt: number;
        readonly updatedAt: number;
      },
    ): void {
      executor
        .update(jobAttempts)
        .set({ status: patch.status, finishedAt: patch.finishedAt, updatedAt: patch.updatedAt })
        .where(eq(jobAttempts.id, attemptId))
        .run();
    },

    capturePublication(
      executor: TransactionClient,
      attemptId: string,
      patch: { readonly resultManifestJson: string; readonly updatedAt: number },
    ): boolean {
      const result = executor
        .update(jobAttempts)
        .set({
          status: 'publishing',
          resultManifestJson: patch.resultManifestJson,
          updatedAt: patch.updatedAt,
        })
        .where(
          and(
            eq(jobAttempts.id, attemptId),
            eq(jobAttempts.status, 'running'),
            isNull(jobAttempts.cancelRequestedAt),
          ),
        )
        .run();
      return result.changes === 1;
    },

    saveResultManifest(
      executor: TransactionClient,
      attemptId: string,
      patch: { readonly resultManifestJson: string; readonly updatedAt: number },
    ): void {
      executor
        .update(jobAttempts)
        .set({ resultManifestJson: patch.resultManifestJson, updatedAt: patch.updatedAt })
        .where(eq(jobAttempts.id, attemptId))
        .run();
    },
  };
}
