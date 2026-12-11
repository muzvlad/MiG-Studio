/**
 * Реализация порта журнала восстанавливаемого удаления поверх Drizzle.
 */
import { and, eq, inArray, sql } from 'drizzle-orm';

import { deletionManifestEntries, deletionOperations, type TransactionClient } from '@mig-studio/database';
import type { DeletionState } from '@mig-studio/shared';

import type {
  DeletionManifestEntryRecord,
  DeletionOperationRecord,
  DeletionRepository,
  NewDeletionManifestEntryRecord,
  NewDeletionOperationRecord,
} from './deletion-repository.js';

/** Создаёт repository журнала восстанавливаемого удаления. */
export function createDeletionRepository(): DeletionRepository {
  return {
    insertOperation(executor: TransactionClient, record: NewDeletionOperationRecord): void {
      executor.insert(deletionOperations).values(record).run();
    },

    findOperationById(
      executor: TransactionClient,
      operationId: string,
    ): DeletionOperationRecord | null {
      const row = executor
        .select()
        .from(deletionOperations)
        .where(eq(deletionOperations.id, operationId))
        .get();
      return row === undefined ? null : toOperationRecord(row);
    },

    listOperations(
      executor: TransactionClient,
      states?: readonly DeletionState[],
    ): DeletionOperationRecord[] {
      if (states === undefined || states.length === 0) {
        return executor
          .select()
          .from(deletionOperations)
          .all()
          .map(toOperationRecord);
      }
      return executor
        .select()
        .from(deletionOperations)
        .where(inArray(deletionOperations.state, [...states]))
        .all()
        .map(toOperationRecord);
    },

    updateOperation(
      executor: TransactionClient,
      operationId: string,
      patch: {
        readonly state?: DeletionState;
        readonly restorePayloadJson?: string | null;
        readonly errorCode?: string | null;
        readonly updatedAt: number;
      },
    ): void {
      const values: {
        state?: DeletionState;
        restorePayloadJson?: string | null;
        errorCode?: string | null;
        updatedAt: number;
      } = { updatedAt: patch.updatedAt };
      if (patch.state !== undefined) {
        values.state = patch.state;
      }
      if (patch.restorePayloadJson !== undefined) {
        values.restorePayloadJson = patch.restorePayloadJson;
      }
      if (patch.errorCode !== undefined) {
        values.errorCode = patch.errorCode;
      }
      executor
        .update(deletionOperations)
        .set(values)
        .where(eq(deletionOperations.id, operationId))
        .run();
    },

    transitionOperation(
      executor: TransactionClient,
      operationId: string,
      fromStates: readonly DeletionState[],
      toState: DeletionState,
      patch: {
        readonly restorePayloadJson?: string | null;
        readonly errorCode?: string | null;
        readonly updatedAt: number;
      },
    ): boolean {
      const values: {
        state: DeletionState;
        restorePayloadJson?: string | null;
        errorCode?: string | null;
        updatedAt: number;
      } = { state: toState, updatedAt: patch.updatedAt };
      if (patch.restorePayloadJson !== undefined) {
        values.restorePayloadJson = patch.restorePayloadJson;
      }
      if (patch.errorCode !== undefined) {
        values.errorCode = patch.errorCode;
      }

      const result = executor
        .update(deletionOperations)
        .set(values)
        .where(
          and(
            eq(deletionOperations.id, operationId),
            inArray(deletionOperations.state, [...fromStates]),
          ),
        )
        .run();

      return result.changes > 0;
    },

    deleteOperation(executor: TransactionClient, operationId: string): void {
      executor.delete(deletionOperations).where(eq(deletionOperations.id, operationId)).run();
    },

    insertManifestEntries(
      executor: TransactionClient,
      entries: readonly NewDeletionManifestEntryRecord[],
    ): void {
      if (entries.length === 0) {
        return;
      }
      executor.insert(deletionManifestEntries).values([...entries]).run();
    },

    listManifestEntries(
      executor: TransactionClient,
      operationId: string,
    ): DeletionManifestEntryRecord[] {
      return executor
        .select()
        .from(deletionManifestEntries)
        .where(eq(deletionManifestEntries.operationId, operationId))
        .all();
    },

    updateManifestEntry(
      executor: TransactionClient,
      entryId: number,
      patch: {
        readonly moveState: DeletionManifestEntryRecord['moveState'];
        readonly movedAt?: number | null;
        readonly verifiedAt?: number | null;
      },
    ): void {
      const values: {
        moveState: DeletionManifestEntryRecord['moveState'];
        movedAt?: number | null;
        verifiedAt?: number | null;
      } = { moveState: patch.moveState };
      if (patch.movedAt !== undefined) {
        values.movedAt = patch.movedAt;
      }
      if (patch.verifiedAt !== undefined) {
        values.verifiedAt = patch.verifiedAt;
      }
      executor
        .update(deletionManifestEntries)
        .set(values)
        .where(eq(deletionManifestEntries.id, entryId))
        .run();
    },

    markManifestEntriesMoved(
      executor: TransactionClient,
      entryIds: readonly number[],
      movedAt: number,
    ): void {
      if (entryIds.length === 0) {
        return;
      }
      executor
        .update(deletionManifestEntries)
        .set({ moveState: 'moved', movedAt })
        .where(inArray(deletionManifestEntries.id, [...entryIds]))
        .run();
    },

    markManifestEntriesVerified(
      executor: TransactionClient,
      entries: readonly { readonly entryId: number; readonly verifiedAt: number }[],
    ): void {
      if (entries.length === 0) {
        return;
      }

      // Отметка времени у каждой записи своя, поэтому значения перечисляются
      // в CASE: один UPDATE вместо записи на каждую строку.
      const cases = sql.join(
        entries.map((entry) => sql`WHEN ${entry.entryId} THEN ${entry.verifiedAt}`),
        sql` `,
      );

      executor
        .update(deletionManifestEntries)
        .set({
          moveState: 'verified',
          verifiedAt: sql`CASE ${deletionManifestEntries.id} ${cases} ELSE ${deletionManifestEntries.verifiedAt} END`,
        })
        .where(inArray(deletionManifestEntries.id, entries.map((entry) => entry.entryId)))
        .run();
    },
  };
}

/** Строка таблицы `deletion_operations` в объёме Drizzle. */
type DeletionOperationRow = typeof deletionOperations.$inferSelect;

/**
 * Приводит строку таблицы к объёму порта.
 *
 * Состояние хранится текстом без CHECK-constraint: allowlist состояний
 * контролирует сервисный слой (ADR-048), поэтому приведение выполняется на
 * границе порта.
 */
function toOperationRecord(row: DeletionOperationRow): DeletionOperationRecord {
  return {
    ...row,
    state: row.state as DeletionState,
  };
}
