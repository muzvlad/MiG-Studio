/**
 * Порт доступа к таблице `job_logs`.
 *
 * Журнал задачи — append-only: записи только добавляются, существующие не
 * изменяются (`docs/DATABASE_SCHEMA.md` §4.13).
 */
import type { jobLogs, TransactionClient } from '@mig-studio/database';

/** Строка таблицы `job_logs`. */
export type JobLogRecord = typeof jobLogs.$inferSelect;

/** Значения для вставки строки `job_logs`. */
export type NewJobLogRecord = typeof jobLogs.$inferInsert;

/** Параметры выборки страницы журнала задачи. */
export interface JobLogListOptions {
  /** Предел числа записей в странице. */
  readonly limit?: number;
  /** Курсор: читать записи старше указанного идентификатора. */
  readonly before?: number;
}

/** Порт таблицы `job_logs`. */
export interface JobLogRepository {
  /** Добавляет запись в журнал. */
  append(executor: TransactionClient, record: NewJobLogRecord): void;
  /**
   * Возвращает записи журнала задачи, старые — первыми.
   *
   * Предел и курсор применяются в SQL: журнал растёт построчно, а странице
   * нужны последние записи, а не весь журнал задачи (ADR-059).
   */
  listByJob(
    executor: TransactionClient,
    jobId: string,
    options?: JobLogListOptions,
  ): JobLogRecord[];
}
