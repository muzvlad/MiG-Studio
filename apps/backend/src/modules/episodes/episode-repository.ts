/**
 * Порт доступа к таблице `episodes`.
 */
import type { EpisodeStatus } from '@mig-studio/shared';
import type { episodes, TransactionClient } from '@mig-studio/database';

/** Строка таблицы `episodes`. */
export type EpisodeRecord = typeof episodes.$inferSelect;

/** Значения для вставки строки `episodes`. */
export type NewEpisodeRecord = typeof episodes.$inferInsert;

/** Порт таблицы `episodes`. */
export interface EpisodeRepository {
  /** Создаёт эпизод. */
  insert(executor: TransactionClient, record: NewEpisodeRecord): void;
  /** Возвращает эпизод или `null`. */
  findById(executor: TransactionClient, episodeId: string): EpisodeRecord | null;
  /** Возвращает эпизод с заданным номером в проекте или `null`. */
  findByNumber(
    executor: TransactionClient,
    projectId: string,
    episodeNumber: number,
  ): EpisodeRecord | null;
  /** Возвращает эпизоды проекта. */
  listByProject(executor: TransactionClient, projectId: string): EpisodeRecord[];
  /**
   * Считает эпизоды проекта, ссылающиеся на роль профиля выдачи.
   *
   * Роль, а не профиль: эпизод хранит роль (`primary_profile_role`,
   * `secondary_profile_role`), а активный профиль роли в проекте один.
   * Подсчёт выполняется в SQL, чтобы проверка использования профиля не
   * читала всю коллекцию эпизодов (ADR-058).
   */
  countByProfileRole(
    executor: TransactionClient,
    projectId: string,
    role: string,
  ): number;
  /** Обновляет эпизод. */
  update(
    executor: TransactionClient,
    episodeId: string,
    patch: {
      readonly episodeNumber?: number;
      readonly title?: string;
      readonly description?: string;
      readonly status?: EpisodeStatus;
      readonly targetDurationSeconds?: number;
      readonly primaryProfileRole?: string;
      readonly secondaryProfileRole?: string;
      readonly updatedAt: number;
    },
  ): void;
  /** Удаляет эпизод; сцены эпизода удаляются каскадом. */
  delete(executor: TransactionClient, episodeId: string): void;
  /**
   * Возвращает идентификаторы всех эпизодов студии.
   *
   * Используется диагностикой хранилища: каталог эпизода без строки
   * `episodes` не имеет владельца (TC-09-10).
   */
  listIds(executor: TransactionClient): string[];
}
