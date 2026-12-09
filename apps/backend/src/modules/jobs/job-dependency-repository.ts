/**
 * Порт зависимостей домена от задач.
 *
 * Доменным правилам архивирования проекта и удаления эпизода/сцены нужно знать,
 * есть ли у сущности активные задачи (`queued`/`running`). Job Manager появляется
 * на этапе 5, поэтому на этапе 4 доступен только узкий порт чтения и отмены:
 * модуль домена не управляет выполнением задач, он лишь проверяет блокирующее
 * состояние и отменяет queued-задачи в своей транзакции.
 */
import type { JobStatus } from '@mig-studio/shared';
import type { jobs, TransactionClient } from '@mig-studio/database';

/** Строка таблицы `jobs` в объёме порта зависимостей. */
export type JobDependencyRecord = typeof jobs.$inferSelect;

/** Порт зависимостей домена от задач. */
export interface JobDependencyRepository {
  /** Возвращает задачи проекта с указанными статусами. */
  findByProjectAndStatuses(
    executor: TransactionClient,
    projectId: string,
    statuses: readonly JobStatus[],
  ): JobDependencyRecord[];
  /** Возвращает задачи сцены с указанными статусами. */
  findBySceneAndStatuses(
    executor: TransactionClient,
    sceneId: string,
    statuses: readonly JobStatus[],
  ): JobDependencyRecord[];
  /** Возвращает задачи эпизода с указанными статусами. */
  findByEpisodeAndStatuses(
    executor: TransactionClient,
    episodeId: string,
    statuses: readonly JobStatus[],
  ): JobDependencyRecord[];
  /** Отменяет queued-задачи проекта и возвращает отменённые строки. */
  cancelQueuedByProject(
    executor: TransactionClient,
    projectId: string,
    cancelledAt: number,
  ): JobDependencyRecord[];
  /** Обнуляет ссылку `scene_id` у завершённых задач сцены. */
  clearSceneReference(executor: TransactionClient, sceneId: string): void;
  /** Обнуляет ссылку `episode_id` у задач эпизода. */
  clearEpisodeReference(executor: TransactionClient, episodeId: string): void;
  /** Возвращает идентификаторы задач, ссылающихся на сцену. */
  listSceneJobIds(executor: TransactionClient, sceneId: string): string[];
  /** Возвращает идентификаторы задач, ссылающихся на эпизод. */
  listEpisodeJobIds(executor: TransactionClient, episodeId: string): string[];
  /** Восстанавливает ссылку задачи на сцену. */
  restoreSceneReference(executor: TransactionClient, jobId: string, sceneId: string): void;
  /** Восстанавливает ссылку задачи на эпизод. */
  restoreEpisodeReference(executor: TransactionClient, jobId: string, episodeId: string): void;
}
