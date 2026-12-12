/**
 * Порт доступа к строкам сценария.
 *
 * Строка сценария — либо описание действия, либо реплика персонажа. Порядок
 * строк непрерывный: он задаётся `sort_order` и поддерживается перестановкой
 * полным списком идентификаторов.
 */
import type { scriptLines, TransactionClient } from '@mig-studio/database';
import type { ScriptLineKind } from '@mig-studio/shared';

/** Строка таблицы `script_lines`. */
export type ScriptLineRecord = typeof scriptLines.$inferSelect;

/** Значения для вставки строки `script_lines`. */
export type NewScriptLineRecord = typeof scriptLines.$inferInsert;

/** Порт строк сценария. */
export interface ScriptLineRepository {
  /** Создаёт строку сценария. */
  insert(executor: TransactionClient, record: NewScriptLineRecord): void;
  /** Возвращает строку по идентификатору или `null`. */
  findById(executor: TransactionClient, lineId: string): ScriptLineRecord | null;
  /** Возвращает строки сцены по порядку. */
  listByScene(executor: TransactionClient, sceneId: string): ScriptLineRecord[];
  /** Обновляет строку сценария. */
  update(
    executor: TransactionClient,
    lineId: string,
    patch: {
      readonly kind?: ScriptLineKind;
      readonly characterId?: string | null;
      readonly text?: string;
      readonly updatedAt: number;
    },
  ): void;
  /** Записывает позицию строки в сцене. */
  updateSortOrder(
    executor: TransactionClient,
    lineId: string,
    sortOrder: number,
    updatedAt: number,
  ): void;
  /** Удаляет строку сценария. */
  delete(executor: TransactionClient, lineId: string): void;
}
