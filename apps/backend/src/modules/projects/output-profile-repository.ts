/**
 * Порт доступа к таблице `output_profiles`.
 *
 * Профиль выдачи — проектная сущность (ADR-032): он не является подразделом
 * Production Settings, поэтому читается и меняется отдельным repository.
 */
import type {
  OutputProfileAspectRatio,
  OutputProfileCodec,
  OutputProfileContainer,
} from '@mig-studio/shared';
import type { outputProfiles, TransactionClient } from '@mig-studio/database';

/** Строка таблицы `output_profiles`. */
export type OutputProfileRecord = typeof outputProfiles.$inferSelect;

/** Значения для вставки строки `output_profiles`. */
export type NewOutputProfileRecord = typeof outputProfiles.$inferInsert;

/**
 * Узкий порт чтения активного профиля роли.
 *
 * Его использует модуль эпизодов: эпизод ссылается на роль профиля выдачи, и
 * сервис проверяет, что в проекте есть активный профиль этой роли
 * (`docs/DATABASE_SCHEMA.md` §4.7).
 */
export interface ActiveProfileReader {
  /** Возвращает активный профиль роли или `null`. */
  findActiveByRole(
    executor: TransactionClient,
    projectId: string,
    role: string,
  ): OutputProfileRecord | null;
}

/** Порт таблицы `output_profiles`. */
export interface OutputProfileRepository extends ActiveProfileReader {
  /** Создаёт профиль выдачи. */
  insert(executor: TransactionClient, record: NewOutputProfileRecord): void;
  /** Возвращает профиль проекта или `null`. */
  findById(
    executor: TransactionClient,
    projectId: string,
    profileId: string,
  ): OutputProfileRecord | null;
  /** Возвращает все профили проекта. */
  listByProject(executor: TransactionClient, projectId: string): OutputProfileRecord[];
  /** Возвращает активные master-профили всех проектов. */
  listActiveMasters(executor: TransactionClient): OutputProfileRecord[];
  /** Обновляет профиль и увеличивает счётчик ревизий. */
  update(
    executor: TransactionClient,
    profileId: string,
    patch: {
      readonly name?: string;
      readonly aspectRatio?: OutputProfileAspectRatio;
      readonly width?: number;
      readonly height?: number;
      readonly exportContainer?: OutputProfileContainer;
      readonly codec?: OutputProfileCodec;
      readonly bitrate?: string;
      readonly subtitleSettingsJson?: string;
      readonly reframePolicyJson?: string;
      readonly revision: number;
      readonly updatedAt: number;
    },
  ): void;
  /** Переводит профиль в статус `archived`. */
  archive(executor: TransactionClient, profileId: string, updatedAt: number): void;
}
