/**
 * Порт доступа к таблице `jobs`.
 *
 * Repository скрывает SQL-выражения и не выходит за свою доменную таблицу
 * (`docs/ARCHITECTURE.md` §6.1, ADR-052). Методы принимают `TransactionClient`:
 * транзакцию открывает модуль, поэтому чтение и запись одной операции видят
 * одинаковое состояние.
 */
import type { JobStatus } from '@mig-studio/shared';
import type { jobs, TransactionClient } from '@mig-studio/database';

/** Строка таблицы `jobs`. */
export type JobRecord = typeof jobs.$inferSelect;

/** Значения для вставки строки `jobs`. */
export type NewJobRecord = typeof jobs.$inferInsert;

/** Фильтр списка задач. */
export interface JobListFilter {
  readonly projectId?: string;
  readonly status?: JobStatus;
  readonly type?: string;
  /** Предел числа строк; по умолчанию — без ограничения. */
  readonly limit?: number;
}

/** Порт таблицы `jobs`. */
export interface JobRepository {
  /** Создаёт задачу. */
  insert(executor: TransactionClient, record: NewJobRecord): void;
  /** Возвращает задачу или `null`. */
  findById(executor: TransactionClient, jobId: string): JobRecord | null;
  /**
   * Возвращает задачу с тем же типом и ключом идемпотентности или `null`.
   *
   * Повторная постановка с тем же ключом возвращает существующую задачу, а не
   * создаёт вторую (`uq_jobs_idempotency`).
   */
  findByIdempotencyKey(
    executor: TransactionClient,
    type: string,
    idempotencyKey: string,
  ): JobRecord | null;
  /** Возвращает задачи по фильтру, свежие — первыми. */
  list(executor: TransactionClient, filter: JobListFilter): JobRecord[];
  /**
   * Возвращает завершённые задачи указанного типа для сцены, свежие — первыми.
   *
   * Сборка эпизода ищет готовый рендер кадра: без него монтажный таймлайн
   * не знает, какой файл попадёт в эпизод (ADR-063). Задач у сцены может
   * быть несколько — в том числе рендеры в других профилях выдачи, поэтому
   * список возвращается целиком, а решение принимает доменный слой.
   */
  listCompletedByScene(
    executor: TransactionClient,
    sceneId: string,
    type: string,
  ): JobRecord[];
  /**
   * Возвращает завершённые задачи указанного типа по списку сцен.
   *
   * Список сцен читается одним запросом: монтаж и контроль качества
   * спрашивают кандидатов рендера для всех сцен эпизода сразу, и обход по
   * сценам дал бы N+1 на каждом чтении таймлайна (ADR-064, REQ-49).
   */
  listCompletedBySceneIds(
    executor: TransactionClient,
    sceneIds: readonly string[],
    type: string,
  ): JobRecord[];
  /** Возвращает задачи в очереди указанных типов, самые старые — первыми. */
  listQueuedByTypes(executor: TransactionClient, types: readonly string[]): JobRecord[];
  /** Переводит задачу в `running` и фиксирует назначенного worker'а.
   *
   * Перевод выполняется только если задача в `queued` и не отменена.
   * Возвращает число изменённых строк (0 — задача уже не в `queued` или отменена). */
  markRunning(
    executor: TransactionClient,
    jobId: string,
    patch: {
      readonly workerId: string;
      readonly protocolVersion: string;
      readonly startedAt: number;
      readonly heartbeatAt: number;
    },
  ): number;
  /** Обновляет прогресс задачи. */
  setProgress(executor: TransactionClient, jobId: string, progress: number): void;
  /** Фиксирует время последнего heartbeat. */
  setHeartbeat(executor: TransactionClient, jobId: string, heartbeatAt: number): void;
  /** Увеличивает число выделенных попыток. */
  incrementAttempts(executor: TransactionClient, jobId: string): void;
  /** Фиксирует запрос отмены. */
  requestCancel(executor: TransactionClient, jobId: string, cancelRequestedAt: number): void;
  /** Фиксирует успешное завершение задачи.
   *
   * Перевод выполняется только если задача не отменена.
   * Возвращает число изменённых строк (0 — задача отменена или уже терминальная). */
  complete(
    executor: TransactionClient,
    jobId: string,
    patch: { readonly outputJson: string; readonly finishedAt: number },
  ): number;
  /** Фиксирует отказ задачи с машинным кодом. */
  fail(
    executor: TransactionClient,
    jobId: string,
    patch: {
      readonly errorCode: string;
      readonly errorMessage: string;
      readonly finishedAt: number;
    },
  ): void;
  /** Фиксирует отмену задачи. */
  markCancelled(executor: TransactionClient, jobId: string, finishedAt: number): void;
  /**
   * Возвращает задачу в очередь для повторной попытки.
   *
   * Worker текущей попытки больше не назначен: `worker_id` и
   * `protocol_version` очищаются, heartbeat сбрасывается.
   */
  requeue(executor: TransactionClient, jobId: string): void;
}
