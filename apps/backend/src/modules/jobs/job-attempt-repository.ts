/**
 * Порт доступа к таблице `job_attempts`.
 *
 * Попытка — адресуемая сущность, а не счётчик в сообщении: без строки попытки
 * невозможно отличить текущего worker'а от предыдущей попытки (ADR-043).
 * `seq` — глобально монотонный fencing token, он никогда не переиспользуется.
 */
import type { JobAttemptStatus } from '@mig-studio/shared';
import type { jobAttempts, TransactionClient } from '@mig-studio/database';

/** Строка таблицы `job_attempts`. */
export type JobAttemptRecord = typeof jobAttempts.$inferSelect;

/** Значения для вставки строки `job_attempts`. */
export type NewJobAttemptRecord = typeof jobAttempts.$inferInsert;

/** Порт таблицы `job_attempts`. */
export interface JobAttemptRepository {
  /**
   * Создаёт попытку и возвращает её строку.
   *
   * Вызывающий код читает `seq` из возвращённой строки: это fencing token,
   * который backend передаёт worker'у и проверяет в каждом сообщении.
   */
  insert(executor: TransactionClient, record: NewJobAttemptRecord): JobAttemptRecord;
  /** Возвращает попытку по идентификатору или `null`. */
  findById(executor: TransactionClient, attemptId: string): JobAttemptRecord | null;
  /**
   * Возвращает текущую попытку задачи или `null`.
   *
   * Текущая попытка — строка с максимальным `seq` **в пределах задачи**;
   * глобальный максимум по базе использовать нельзя (TC-14-18).
   */
  findCurrentByJob(executor: TransactionClient, jobId: string): JobAttemptRecord | null;
  /** Возвращает попытки задачи, свежие — первыми. */
  listByJob(executor: TransactionClient, jobId: string): JobAttemptRecord[];
  /** Возвращает попытки в указанном статусе. */
  listByStatus(executor: TransactionClient, status: JobAttemptStatus): JobAttemptRecord[];
  /** Переводит попытку в `running` и фиксирует её temp-каталог. */
  markRunning(
    executor: TransactionClient,
    attemptId: string,
    patch: {
      readonly workerId: string;
      readonly tempDir: string;
      readonly startedAt: number;
      readonly updatedAt: number;
    },
  ): void;
  /** Фиксирует запрос отмены попытки. */
  requestCancel(
    executor: TransactionClient,
    attemptId: string,
    cancelRequestedAt: number,
    updatedAt: number,
  ): void;
  /** Переводит попытку в терминальный статус. */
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
  ): void;
  /**
   * Захватывает право на публикацию.
   *
   * Условный `UPDATE ... WHERE id = ? AND status = 'running' AND
   * cancel_requested_at IS NULL` — единственный источник права публикации
   * (ADR-047). Возвращает `false`, если право не получено.
   */
  capturePublication(
    executor: TransactionClient,
    attemptId: string,
    patch: { readonly resultManifestJson: string; readonly updatedAt: number },
  ): boolean;
  /** Сохраняет durable-манифест публикации без смены статуса. */
  saveResultManifest(
    executor: TransactionClient,
    attemptId: string,
    patch: { readonly resultManifestJson: string; readonly updatedAt: number },
  ): void;
}
