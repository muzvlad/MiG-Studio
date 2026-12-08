/**
 * Реализация порта доступа к таблице `job_logs` поверх Drizzle.
 */
import { asc, eq } from 'drizzle-orm';

import { jobLogs, type TransactionClient } from '@mig-studio/database';

import type { JobLogRecord, JobLogRepository, NewJobLogRecord } from './job-log-repository.js';

/** Создаёт repository таблицы `job_logs`. */
export function createJobLogRepository(): JobLogRepository {
  return {
    append(executor: TransactionClient, record: NewJobLogRecord): void {
      executor.insert(jobLogs).values(record).run();
    },

    listByJob(executor: TransactionClient, jobId: string): JobLogRecord[] {
      return executor
        .select()
        .from(jobLogs)
        .where(eq(jobLogs.jobId, jobId))
        .orderBy(asc(jobLogs.id))
        .all();
    },
  };
}
