/**
 * Реализация порта доступа к таблице `job_logs` поверх Drizzle.
 */
import { and, desc, eq, lt } from 'drizzle-orm';

import { jobLogs, type TransactionClient } from '@mig-studio/database';

import type {
  JobLogListOptions,
  JobLogRecord,
  JobLogRepository,
  NewJobLogRecord,
} from './job-log-repository.js';

/** Создаёт repository таблицы `job_logs`. */
export function createJobLogRepository(): JobLogRepository {
  return {
    append(executor: TransactionClient, record: NewJobLogRecord): void {
      executor.insert(jobLogs).values(record).run();
    },

    listByJob(
      executor: TransactionClient,
      jobId: string,
      options?: JobLogListOptions,
    ): JobLogRecord[] {
      const conditions = [eq(jobLogs.jobId, jobId)];
      if (options?.before !== undefined) {
        conditions.push(lt(jobLogs.id, options.before));
      }

      // Последние записи выбираются обратным порядком и ограничиваются в
      // SQL: журнал задачи растёт построчно, а читать его целиком не нужно.
      // Ответ разворачивается обратно — вызывающий видит записи по возрастанию
      // идентификатора, как и раньше.
      const query = executor
        .select()
        .from(jobLogs)
        .where(and(...conditions))
        .orderBy(desc(jobLogs.id));

      const rows = options?.limit === undefined ? query.all() : query.limit(options.limit).all();
      return rows.reverse();
    },
  };
}
