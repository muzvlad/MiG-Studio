/**
 * Реализация порта `script_lines` поверх Drizzle.
 */
import { asc, eq } from 'drizzle-orm';

import { scriptLines, type TransactionClient } from '@mig-studio/database';
import type { ScriptLineKind } from '@mig-studio/shared';

import type {
  NewScriptLineRecord,
  ScriptLineRecord,
  ScriptLineRepository,
} from './script-line-repository.js';

/** Создаёт repository таблицы `script_lines`. */
export function createScriptLineRepository(): ScriptLineRepository {
  return {
    insert(executor: TransactionClient, record: NewScriptLineRecord): void {
      executor.insert(scriptLines).values(record).run();
    },

    findById(executor: TransactionClient, lineId: string): ScriptLineRecord | null {
      const row = executor
        .select()
        .from(scriptLines)
        .where(eq(scriptLines.id, lineId))
        .get();
      return row ?? null;
    },

    listByScene(executor: TransactionClient, sceneId: string): ScriptLineRecord[] {
      return executor
        .select()
        .from(scriptLines)
        .where(eq(scriptLines.sceneId, sceneId))
        .orderBy(asc(scriptLines.sortOrder))
        .all();
    },

    update(
      executor: TransactionClient,
      lineId: string,
      patch: {
        readonly kind?: ScriptLineKind;
        readonly characterId?: string | null;
        readonly text?: string;
        readonly updatedAt: number;
      },
    ): void {
      const values: {
        kind?: ScriptLineKind;
        characterId?: string | null;
        text?: string;
        updatedAt: number;
      } = { updatedAt: patch.updatedAt };
      if (patch.kind !== undefined) {
        values.kind = patch.kind;
      }
      if (patch.characterId !== undefined) {
        values.characterId = patch.characterId;
      }
      if (patch.text !== undefined) {
        values.text = patch.text;
      }
      executor.update(scriptLines).set(values).where(eq(scriptLines.id, lineId)).run();
    },

    updateSortOrder(
      executor: TransactionClient,
      lineId: string,
      sortOrder: number,
      updatedAt: number,
    ): void {
      executor
        .update(scriptLines)
        .set({ sortOrder, updatedAt })
        .where(eq(scriptLines.id, lineId))
        .run();
    },

    delete(executor: TransactionClient, lineId: string): void {
      executor.delete(scriptLines).where(eq(scriptLines.id, lineId)).run();
    },
  };
}
