/**
 * Порт доступа к сценариям эпизода.
 *
 * Сценарий — ревизия текстового слоя эпизода: логлайн, синопсис и строки
 * сценария в его сценах. Lifecycle совпадает с каноническими версиями и
 * клипами: `draft → pending_approval → approved → archived`.
 *
 * Статус меняется условным UPDATE (`WHERE status = <ожидаемый>`): параллельная
 * операция не может проскочить между проверкой и записью.
 */
import type { ApprovalStatus } from '@mig-studio/shared';
import type { episodeScripts, TransactionClient } from '@mig-studio/database';

/** Строка таблицы `episode_scripts`. */
export type EpisodeScriptRecord = typeof episodeScripts.$inferSelect;

/** Значения для вставки строки `episode_scripts`. */
export type NewEpisodeScriptRecord = typeof episodeScripts.$inferInsert;

/** Порт сценариев эпизода. */
export interface EpisodeScriptRepository {
  /** Создаёт сценарий. */
  insert(executor: TransactionClient, record: NewEpisodeScriptRecord): void;
  /** Возвращает сценарий по идентификатору или `null`. */
  findById(executor: TransactionClient, scriptId: string): EpisodeScriptRecord | null;
  /**
   * Возвращает неархивированный сценарий эпизода или `null`.
   *
   * Неархивированный сценарий один на эпизод: partial unique index
   * `uq_episode_scripts_active` держит это свойство в самой БД.
   */
  findActiveByEpisode(
    executor: TransactionClient,
    episodeId: string,
  ): EpisodeScriptRecord | null;
  /** Обновляет сценарий. */
  update(
    executor: TransactionClient,
    scriptId: string,
    patch: {
      readonly title?: string;
      readonly logline?: string;
      readonly synopsis?: string;
      readonly updatedAt: number;
    },
  ): void;
  /** Переводит сценарий в новый статус. */
  updateStatus(
    executor: TransactionClient,
    scriptId: string,
    expectedStatus: ApprovalStatus,
    nextStatus: ApprovalStatus,
    timestamps: {
      readonly submittedAt?: number | null;
      readonly approvedAt?: number | null;
      readonly archivedAt?: number | null;
      readonly updatedAt: number;
    },
  ): boolean;
}
