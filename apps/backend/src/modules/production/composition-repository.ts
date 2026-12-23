/**
 * Порт хранения композиции сцены.
 *
 * Композиция — структурированный документ, который живёт в `scenes.metadata_json`
 * под зарезервированным ключом `composition`. Порт скрывает деталь хранения:
 * доменный слой работает с документом, а не с JSON-колонкой.
 * Оптимистичная блокировка через `scenes.composition_version`:
 * `write` принимает `expectedVersion` и возвращает число изменённых строк (0 — конфликт).
 */
import type { SceneComposition } from '@mig-studio/contracts';
import type { TransactionClient } from '@mig-studio/database';

/** Ключ композиции в метаданных сцены. */
export const COMPOSITION_METADATA_KEY = 'composition';

/** Порт хранения композиции сцены. */
export interface CompositionRepository {
  /**
   * Возвращает композицию сцены.
   *
   * Отсутствие документа — пустая композиция, а не ошибка: новая сцена ещё не
   * собрана.
   */
  read(executor: TransactionClient, sceneId: string): SceneComposition | null;
  /**
   * Сохраняет композицию сцены с оптимистичной блокировкой.
   *
   * @param expectedVersion ожидаемая версия композиции (для предотвращения lost-update)
   * @returns число изменённых строк (0 — конфликт версий, сцена не найдена)
   */
  write(executor: TransactionClient, sceneId: string, composition: SceneComposition, expectedVersion: number): number;
}
