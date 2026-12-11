/**
 * Порт доступа к журналу восстанавливаемого удаления.
 *
 * Журнал и манифест существуют потому, что SQLite и filesystem не имеют общей
 * атомарной транзакции: без них авария между операцией с файлом и коммитом
 * транзакции оставляет либо потерянный файл, либо невидимый orphan
 * (ADR-037, ADR-042).
 */
import type {
  DeletionEntityType,
  DeletionMoveState,
  DeletionScope,
  DeletionState,
} from '@mig-studio/shared';
import type { TransactionClient } from '@mig-studio/database';

/** Строка таблицы `deletion_operations`. */
export interface DeletionOperationRecord {
  readonly id: string;
  readonly entityType: DeletionEntityType;
  readonly entityId: string;
  readonly scope: DeletionScope;
  readonly rootPath: string;
  readonly quarantineRootPath: string;
  readonly state: DeletionState;
  readonly manifestEntryCount: number;
  readonly totalBytes: number;
  readonly restorePayloadJson: string | null;
  readonly errorCode: string | null;
  readonly createdAt: number;
  readonly updatedAt: number;
}

/** Значения для вставки строки `deletion_operations`. */
export interface NewDeletionOperationRecord {
  readonly id: string;
  readonly entityType: DeletionEntityType;
  readonly entityId: string;
  readonly scope: DeletionScope;
  readonly rootPath: string;
  readonly quarantineRootPath: string;
  readonly state: DeletionState;
  readonly manifestEntryCount: number;
  readonly totalBytes: number;
  readonly restorePayloadJson?: string | null;
  readonly errorCode?: string | null;
  readonly createdAt: number;
  readonly updatedAt: number;
}

/** Строка таблицы `deletion_manifest_entries`. */
export interface DeletionManifestEntryRecord {
  readonly id: number;
  readonly operationId: string;
  readonly relativePath: string;
  readonly sizeBytes: number;
  readonly checksumSha256: string;
  readonly originalPath: string;
  readonly quarantinePath: string;
  readonly moveState: DeletionMoveState;
  readonly movedAt: number | null;
  readonly verifiedAt: number | null;
  readonly createdAt: number;
}

/** Значения для вставки строки `deletion_manifest_entries`. */
export interface NewDeletionManifestEntryRecord {
  readonly operationId: string;
  readonly relativePath: string;
  readonly sizeBytes: number;
  readonly checksumSha256: string;
  readonly originalPath: string;
  readonly quarantinePath: string;
  readonly moveState: DeletionMoveState;
  readonly movedAt?: number | null;
  readonly verifiedAt?: number | null;
  readonly createdAt: number;
}

/** Порт журнала восстанавливаемого удаления. */
export interface DeletionRepository {
  /** Создаёт операцию удаления. */
  insertOperation(executor: TransactionClient, record: NewDeletionOperationRecord): void;
  /** Возвращает операцию или `null`. */
  findOperationById(executor: TransactionClient, operationId: string): DeletionOperationRecord | null;
  /** Возвращает операции в указанных состояниях; без фильтра — все. */
  listOperations(
    executor: TransactionClient,
    states?: readonly DeletionState[],
  ): DeletionOperationRecord[];
  /** Обновляет операцию безусловно. */
  updateOperation(
    executor: TransactionClient,
    operationId: string,
    patch: {
      readonly state?: DeletionState;
      readonly restorePayloadJson?: string | null;
      readonly errorCode?: string | null;
      readonly updatedAt: number;
    },
  ): void;
  /**
   * Переводит операцию в новое состояние условным `UPDATE`.
   *
   * Возвращает `true`, если состояние изменилось: ровно один из конкурирующих
   * запросов (восстановление или очистка) получает `true`, остальные — `false`.
   */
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
  ): boolean;
  /** Удаляет операцию; манифест удаляется каскадом. */
  deleteOperation(executor: TransactionClient, operationId: string): void;
  /** Создаёт записи манифеста. */
  insertManifestEntries(
    executor: TransactionClient,
    entries: readonly NewDeletionManifestEntryRecord[],
  ): void;
  /** Возвращает записи манифеста операции. */
  listManifestEntries(
    executor: TransactionClient,
    operationId: string,
  ): DeletionManifestEntryRecord[];
  /** Обновляет состояние записи манифеста. */
  updateManifestEntry(
    executor: TransactionClient,
    entryId: number,
    patch: {
      readonly moveState: DeletionMoveState;
      readonly movedAt?: number | null;
      readonly verifiedAt?: number | null;
    },
  ): void;
  /**
   * Переводит несколько записей манифеста в состояние `moved` одним запросом.
   *
   * Переходы `pending → moved` и `moved → verified` записываются пачками:
   * операция над файлами порождает одну транзакцию на операцию, а не по одной
   * на файл (`docs/reports/CODE_REVIEW_2026-12-10.md` §3.11).
   *
   * Отметка времени перемещения общая для пачки: файлы перемещаются в рамках
   * одной операции, и время фиксируется после завершения цикла перемещений.
   */
  markManifestEntriesMoved(
    executor: TransactionClient,
    entryIds: readonly number[],
    movedAt: number,
  ): void;
  /**
   * Подтверждает несколько записей манифеста одним запросом.
   *
   * Отметка времени подтверждения у каждой записи своя: файл подтверждён в
   * момент, когда его checksum совпал с манифестом.
   */
  markManifestEntriesVerified(
    executor: TransactionClient,
    entries: readonly { readonly entryId: number; readonly verifiedAt: number }[],
  ): void;
}
