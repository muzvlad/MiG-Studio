/**
 * Порт связи сцены с персонажем.
 *
 * Таблица `scene_characters` — нормализованная связь сцены с персонажем
 * (ADR-033). Связь не может пересечь границу проектов: composite-foreign key'и
 * SQLite отклоняют такую связь, а сервис отказывает с понятным кодом до
 * обращения к базе.
 */
import type { sceneCharacters, TransactionClient } from '@mig-studio/database';

/** Строка таблицы `scene_characters`. */
export type SceneCharacterLink = typeof sceneCharacters.$inferSelect;

/** Значения для вставки строки `scene_characters`. */
export type NewSceneCharacterLink = typeof sceneCharacters.$inferInsert;

/** Порт связи сцены с персонажем. */
export interface SceneCharacterRepository {
  /** Возвращает связь сцены с персонажем или `null`. */
  find(
    executor: TransactionClient,
    sceneId: string,
    characterId: string,
  ): SceneCharacterLink | null;
  /** Создаёт связь сцены с персонажем. */
  insert(executor: TransactionClient, link: NewSceneCharacterLink): void;
  /** Возвращает связи сцены с персонажами. */
  listByScene(executor: TransactionClient, sceneId: string): SceneCharacterLink[];
  /** Удаляет все связи сцены с персонажами. */
  deleteByScene(executor: TransactionClient, sceneId: string): void;
}
