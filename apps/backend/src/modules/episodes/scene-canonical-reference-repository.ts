/**
 * Порт привязок сцены к каноническим версиям.
 *
 * Таблица `scene_canonical_references` фиксирует snapshot точной approved
 * version, используемой персонажем в сцене (`docs/ARCHITECTURE.md` §9.4).
 * Ключ привязки — тройка `(scene_id, character_id, role)`: у персонажа в сцене
 * не может быть двух версий одного вида, а explicit rebind заменяет привязку
 * на месте.
 */
import type { sceneCanonicalReferences, TransactionClient } from '@mig-studio/database';
import type { CanonicalKind } from '@mig-studio/shared';

/** Строка таблицы `scene_canonical_references`. */
export type SceneCanonicalReferenceLink = typeof sceneCanonicalReferences.$inferSelect;

/** Значения для вставки строки `scene_canonical_references`. */
export type NewSceneCanonicalReferenceLink = typeof sceneCanonicalReferences.$inferInsert;

/** Порт привязок сцены к каноническим версиям. */
export interface SceneCanonicalReferenceRepository {
  /** Возвращает привязки сцены. */
  listByScene(
    executor: TransactionClient,
    sceneId: string,
  ): SceneCanonicalReferenceLink[];
  /** Возвращает привязку по ключу `(sceneId, characterId, role)` или `null`. */
  find(
    executor: TransactionClient,
    sceneId: string,
    characterId: string,
    role: CanonicalKind,
  ): SceneCanonicalReferenceLink | null;
  /** Создаёт привязку. */
  insert(executor: TransactionClient, link: NewSceneCanonicalReferenceLink): void;
  /** Удаляет привязку по ключу `(sceneId, characterId, role)`. */
  delete(
    executor: TransactionClient,
    sceneId: string,
    characterId: string,
    role: CanonicalKind,
  ): void;
}
