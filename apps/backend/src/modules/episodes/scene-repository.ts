/**
 * Порт доступа к таблице `scenes`.
 */
import type {
  CameraMovement,
  SceneReadinessStatus,
  ShotType,
} from '@mig-studio/shared';
import type { scenes, TransactionClient } from '@mig-studio/database';

/** Строка таблицы `scenes`. */
export type SceneRecord = typeof scenes.$inferSelect;

/** Значения для вставки строки `scenes`. */
export type NewSceneRecord = typeof scenes.$inferInsert;

/** Порт таблицы `scenes`. */
export interface SceneRepository {
  /** Создаёт сцену. */
  insert(executor: TransactionClient, record: NewSceneRecord): void;
  /** Возвращает сцену или `null`. */
  findById(executor: TransactionClient, sceneId: string): SceneRecord | null;
  /** Возвращает сцены эпизода. */
  listByEpisode(executor: TransactionClient, episodeId: string): SceneRecord[];
  /** Возвращает максимальный порядковый номер сцен эпизода. */
  maxSortOrder(executor: TransactionClient, episodeId: string): number;
  /** Обновляет сцену. */
  update(
    executor: TransactionClient,
    sceneId: string,
    patch: {
      readonly sortOrder?: number;
      readonly title?: string;
      readonly description?: string;
      readonly durationSeconds?: number;
      readonly scriptText?: string;
      readonly readinessStatus?: SceneReadinessStatus;
      readonly notes?: string;
      readonly metadataJson?: string;
      /** Сценарий (ревизия), которому принадлежит сцена. */
      readonly scriptId?: string | null;
      /** Slug line кадра. */
      readonly heading?: string | null;
      /** Локация кадра. */
      readonly locationId?: string | null;
      /** Тип кадра. */
      readonly shotType?: ShotType | null;
      /** Движение камеры. */
      readonly cameraMovement?: CameraMovement | null;
      readonly updatedAt: number;
    },
  ): void;
  /**
   * Привязывает сцены к сценарию.
   *
   * Сценарий покрывает эпизод целиком, поэтому привязка выполняется списком
   * сцен: одна операция переводит все сцены эпизода в новую ревизию.
   */
  attachScript(
    executor: TransactionClient,
    scriptId: string,
    sceneIds: readonly string[],
    updatedAt: number,
  ): void;
  /** Удаляет сцену; её связи с персонажами, ассетами и каноном удаляются каскадом. */
  delete(executor: TransactionClient, sceneId: string): void;
  /**
   * Возвращает идентификаторы всех сцен студии.
   *
   * Используется диагностикой хранилища: каталог сцены без строки `scenes`
   * не имеет владельца (TC-09-10).
   */
  listIds(executor: TransactionClient): string[];
}
