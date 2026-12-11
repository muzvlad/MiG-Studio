/**
 * Сервис восстанавливаемого удаления (карантин).
 *
 * SQLite и filesystem не имеют общей атомарной транзакции, поэтому удаление
 * разбито на фазы с журналом `deletion_operations` и построчным манифестом
 * `deletion_manifest_entries` (`docs/DATABASE_SCHEMA.md` §6.5, §6.11).
 *
 * ```text
 * Preflight → транзакция 1 (prepared + манифест) → перемещение файлов (moving)
 *           → транзакция 2 (metadata_deleted) → срок хранения карантина
 *           → восстановление (restored) ИЛИ очистка (deleting → completed)
 * ```
 *
 * Ключевые инварианты:
 *
 * 1. манифест — единственный источник истины о составе удаляемого содержимого;
 * 2. физическое удаление выполняется только для строк манифеста и только с
 *    повторной сверкой SHA-256;
 * 3. байты не уничтожаются ни на одном шаге: при `aborted` перемещённые файлы
 *    возвращаются на исходные места;
 * 4. восстановление и очистка сериализованы условным `UPDATE` состояния
 *    операции: ровно один победитель (ADR-046, ADR-048).
 */
import { createHash, randomUUID } from 'node:crypto';

import type {
  ApiErrorCode,
  DeletionActionResponse,
  DeletionCleanupResponse,
  DeletionManifestEntry,
  DeletionOperationDetailResponse,
  DeletionOperationListResponse,
  DeletionOperationResponse,
} from '@mig-studio/contracts';
import { withTransaction, type DatabaseClient, type TransactionClient } from '@mig-studio/database';
import {
  InvalidManifestRootError,
  atomicMove,
  buildDeletionManifest,
  canonicalizeRelativePath,
  freeSpaceBytes,
  hashFile,
  pathExists,
  removeDirectory,
  removeEmptyDirectoryTree,
  removeFile,
  resolveStoragePath,
  type BuiltManifest,
} from '@mig-studio/media-core';
import type {
  DeletionEntityType,
  DeletionMoveState,
  DeletionScope,
  DeletionState,
} from '@mig-studio/shared';

import type { Clock } from '../../infrastructure/clock.js';
import { toIsoTimestamp } from '../../infrastructure/clock.js';
import type { AuditModule } from '../audit/audit-module.js';
import { DomainError } from '../domain-error.js';
import type {
  DeletionMetadataHandler,
  DeletionTarget,
  StoredPathUsageReader,
} from './deletion-handler.js';
import type { DeletionOperationRecord, DeletionRepository } from './deletion-repository.js';
import { assertDeletableRoot, quarantineRootPath, resolveOrphanTarget } from './deletion-roots.js';
import type { QuarantinePolicyRepository } from './quarantine-policy-repository.js';

/** Состояния, из которых операция ещё может быть продолжена. */
const UNFINISHED_STATES: readonly DeletionState[] = [
  'prepared',
  'moving',
  'metadata_deleted',
  'restoring',
  'deleting',
];

/** Состояния, в которых операция ждёт пользователя или срока хранения. */
const PENDING_STATES: readonly DeletionState[] = ['metadata_deleted'];

/**
 * Маркер операции над файлом без владельца.
 *
 * У orphan-файла нет metadata: снимок восстановления нечего сохранять, но
 * операция должна отличаться от обычной, у которой снимок появляется только
 * после снятия metadata.
 */
const ORPHAN_PAYLOAD = { orphan: true } as const;

/** Проверяет, что снимок операции помечает файл без владельца. */
export function isOrphanPayload(snapshot: unknown): boolean {
  if (typeof snapshot !== 'object' || snapshot === null) {
    return false;
  }
  return (snapshot as { readonly orphan?: unknown }).orphan === true;
}

/** Строка манифеста во внутреннем представлении сервиса. */
export interface ManifestRow {
  readonly id: number;
  readonly relativePath: string;
  readonly sizeBytes: number;
  readonly checksumSha256: string;
  readonly originalPath: string;
  readonly quarantinePath: string;
  readonly moveState: DeletionMoveState;
  readonly movedAt: number | null;
  readonly verifiedAt: number | null;
}

/** Зависимости сервиса карантина. */
export interface DeletionServiceOptions {
  readonly client: DatabaseClient;
  readonly operations: DeletionRepository;
  readonly policy: QuarantinePolicyRepository;
  readonly usage: StoredPathUsageReader;
  readonly audit: AuditModule;
  readonly clock: Clock;
  /** Корень storage: карантин и удаляемое содержимое лежат внутри него. */
  readonly storageRoot: string;
  /** Обработчики metadata по типу удаляемой сущности. */
  readonly handlers: Readonly<Record<DeletionEntityType, DeletionMetadataHandler>>;
  /** Подменяемый генератор идентификатора для детерминированных тестов. */
  readonly generateId?: () => string;
  /** Подменяемый источник сведений о свободном месте. */
  readonly freeSpaceReader?: (storageRoot: string) => number;
  /** Ограниченное число попыток повторяемого перемещения файла. */
  readonly maxMoveAttempts?: number;
  /** Запас свободного места при preflight карантина. */
  readonly quarantineSpaceReserveBytes?: number;
  /**
   * Сбрасывает кэш диагностики хранилища.
   *
   * После операции над файлами состав storage меняется: кэш должен быть
   * сброшен, иначе следующая диагностика покажет устаревший результат.
   */
  readonly invalidateStorageDiagnostics?: () => void;
}

/** Отчёт startup-recovery карантина. */
export interface DeletionRecoveryReport {
  /** Идентификаторы операций, доведённых до терминального состояния. */
  readonly completedOperationIds: readonly string[];
  /** Идентификаторы операций, переведённых в `aborted`. */
  readonly abortedOperationIds: readonly string[];
  /** Операции, которые остались в промежуточном состоянии. */
  readonly pendingOperationIds: readonly string[];
}

/** Файл storage, не описанный ни одной строкой metadata. */
export interface OrphanFileCandidate {
  /** Канонический относительный путь файла внутри storage root. */
  readonly relativePath: string;
}

/** Файл без владельца, который не удалось перенести в карантин. */
export interface OrphanQuarantineFailure {
  /** Относительный путь файла внутри storage root. */
  readonly relativePath: string;
  /** Машинный код причины отказа. */
  readonly code: string;
}

/** Отчёт переноса файлов без владельца в карантин. */
export interface OrphanQuarantineReport {
  /** Операции карантина, созданные переносом. */
  readonly operations: readonly DeletionOperationResponse[];
  /** Файлы, которые перенести не удалось. */
  readonly failures: readonly OrphanQuarantineFailure[];
}

/** Сервис восстанавливаемого удаления. */
export interface DeletionService {
  /** Возвращает журнал операций карантина. */
  list(): DeletionOperationListResponse;
  /** Возвращает операцию с манифестом. */
  get(operationId: string): DeletionOperationDetailResponse;
  /**
   * Удаляет сущность через workflow карантина.
   *
   * Возвращает `null`, если у сущности не было файлов: операция карантина не
   * создаётся, metadata снимается сразу.
   */
  deleteEntity(
    entityType: DeletionEntityType,
    entityId: string,
  ): Promise<DeletionOperationResponse | null>;
  /** Восстанавливает удалённую сущность из карантина. */
  restore(operationId: string): Promise<DeletionActionResponse>;
  /** Очищает карантин: одну операцию или все созревшие. */
  cleanup(operationId?: string): Promise<DeletionCleanupResponse | DeletionActionResponse>;
  /**
   * Переносит файлы без владельца в карантин.
   *
   * У orphan-файла нет metadata: операция создаётся с маркером отсутствия
   * снимка, поэтому возврат файла не восстанавливает сущность — только
   * возвращает байты на исходное место.
   *
   * Ошибка одного файла не останавливает перенос остальных: неудачные пути
   * возвращаются отдельным списком.
   */
  quarantineOrphanFiles(
    files: readonly OrphanFileCandidate[],
  ): Promise<OrphanQuarantineReport>;
  /** Продолжает незавершённые операции после запуска backend. */
  runRecovery(): Promise<DeletionRecoveryReport>;
}

/** Создаёт сервис карантина. */
export function createDeletionService(options: DeletionServiceOptions): DeletionService {
  const generateId = options.generateId ?? randomUUID;
  const freeSpaceReader = options.freeSpaceReader ?? freeSpaceBytes;
  const maxMoveAttempts = options.maxMoveAttempts ?? 3;
  const spaceReserve = options.quarantineSpaceReserveBytes ?? 0;

  /**
   * Операции, которые выполняются в текущем процессе.
   *
   * Переход в `deleting`/`restoring` защищён условным `UPDATE` состояния, но
   * продолжение уже начатой операции идёт без `UPDATE`: активного исполнителя
   * отслеживает этот набор (ADR-046, ADR-053).
   */
  const activeOperations = new Set<string>();

  /**
   * Выполняет действие с операцией, не позволяя двум вызовам работать с ней.
   *
   * Без синхронизации повторный запрос «очистить» или «вернуть» выполнил бы
   * операцию дважды: файлы удалялись бы повторно, а восстановление — дважды.
   */
  async function withOperationLock<T>(operationId: string, action: () => Promise<T>): Promise<T> {
    if (activeOperations.has(operationId)) {
      throw new DomainError('QUARANTINE_STATE_CHANGED', { details: { operationId } });
    }

    activeOperations.add(operationId);
    try {
      return await action();
    } finally {
      activeOperations.delete(operationId);
    }
  }

  /** Возвращает операцию или отказывает с `404`. */
  function requireOperation(operationId: string) {
    const operation = withTransaction(options.client, (tx) =>
      options.operations.findOperationById(tx, operationId),
    );
    if (operation === null) {
      throw new DomainError('NOT_FOUND');
    }
    return operation;
  }

  /** Возвращает записи манифеста операции. */
  function manifestRows(operationId: string): ManifestRow[] {
    return withTransaction(options.client, (tx) =>
      options.operations.listManifestEntries(tx, operationId),
    );
  }

  /**
   * Возвращает человекочитаемую подпись удалённой сущности.
   *
   * Подпись выводится владельцем сущности из снимка metadata: журнал должен
   * показывать, что именно удалено. Если снимка ещё нет (операция ещё не
   * сняла metadata), показывается идентификатор.
   */
  function operationLabel(operation: { readonly id: string; readonly entityType: DeletionEntityType; readonly entityId: string; readonly restorePayloadJson: string | null }): string {
    const handler = options.handlers[operation.entityType];
    const snapshot = parseRestorePayload(operation.restorePayloadJson);
    if (isOrphanPayload(snapshot)) {
      // Файл без владельца показывается по исходному пути в storage.
      const rows = manifestRows(operation.id);
      const first = rows[0];
      return first === undefined ? operation.entityId : first.originalPath;
    }
    if (snapshot !== null) {
      const label = handler.describe(snapshot).trim();
      if (label !== '') {
        return label;
      }
    }
    return operation.entityId;
  }

  /** Переводит операцию в новое состояние условным `UPDATE`. */
  function transition(
    operationId: string,
    fromStates: readonly DeletionState[],
    toState: DeletionState,
    patch: { readonly errorCode?: string | null; readonly restorePayloadJson?: string | null } = {},
  ): boolean {
    return withTransaction(options.client, (tx) =>
      options.operations.transitionOperation(tx, operationId, fromStates, toState, {
        updatedAt: options.clock.now(),
        ...(patch.errorCode === undefined ? {} : { errorCode: patch.errorCode }),
        ...(patch.restorePayloadJson === undefined
          ? {}
          : { restorePayloadJson: patch.restorePayloadJson }),
      }),
    );
  }

  /** Пишет событие журнала действий. */
  function audit(
    projectId: string | null,
    action: string,
    entityId: string,
    summary: string,
    details: Readonly<Record<string, unknown>>,
    executor?: TransactionClient,
  ): void {
    options.audit.record(
      {
        projectId,
        actor: 'local_user',
        action,
        entityType: 'deletion_operation',
        entityId,
        summary,
        details,
      },
      executor,
    );
  }

  /**
   * Перемещает файл манифеста в карантин.
   *
   * Повторяемая ошибка перемещения допускает ограниченное число попыток;
   * неповторяемые ошибки немедленно прерывают операцию. Успешное перемещение
   * не пишет состояние в базу: переходы `pending → moved` фиксируются
   * пачкой после цикла перемещений.
   */
  async function moveEntry(
    row: ManifestRow,
    attempt: number,
  ): Promise<{ readonly ok: true } | { readonly ok: false; readonly code: string }> {
    const source = resolveStoragePath(options.storageRoot, row.originalPath);
    const destination = resolveStoragePath(options.storageRoot, row.quarantinePath);

    if (!pathExists(source)) {
      if (pathExists(destination)) {
        // Файл уже в карантине: предыдущая попытка переместила его, но база
        // не успела зафиксировать состояние.
        return { ok: true };
      }
      markEntry(row.id, 'missing');
      return { ok: false, code: 'FILE_ALREADY_MISSING' };
    }

    try {
      atomicMove(source, destination);
    } catch {
      markEntry(row.id, 'failed');
      return attempt >= maxMoveAttempts
        ? { ok: false, code: 'QUARANTINE_MOVE_FAILED' }
        : { ok: false, code: 'QUARANTINE_MOVE_FAILED_RETRYABLE' };
    }

    return { ok: true };
  }

  /** Фиксирует состояние записи манифеста. */
  function markEntry(
    entryId: number,
    moveState: DeletionMoveState,
    extra: { readonly movedAt?: number; readonly verifiedAt?: number } = {},
  ): void {
    withTransaction(options.client, (tx) =>
      options.operations.updateManifestEntry(tx, entryId, {
        moveState,
        ...(extra.movedAt === undefined ? {} : { movedAt: extra.movedAt }),
        ...(extra.verifiedAt === undefined ? {} : { verifiedAt: extra.verifiedAt }),
      }),
    );
  }

  /** Сбрасывает кэш диагностики хранилища: состав файлов изменился. */
  function invalidateStorageDiagnostics(): void {
    options.invalidateStorageDiagnostics?.();
  }

  /**
   * Возвращает перемещённые файлы на исходные места.
   *
   * Байты ни разу не уничтожались, поэтому откат безопасен. Если исходный путь
   * занят посторонним файлом, откат этого файла не выполняется: он остаётся в
   * карантине, а факт фиксируется в журнале действий.
   *
   * Возвращаются и файлы, не прошедшие проверку checksum (`failed`): они лежат
   * в карантине и принадлежат удаляемой сущности. Их содержимое изменилось
   * после построения манифеста, но это по-прежнему файл пользователя — он
   * возвращается на своё место, а расхождение фиксируется в журнале действий.
   */
  function rollback(operationId: string): readonly string[] {
    const rows = manifestRows(operationId);
    const stuck: string[] = [];

    for (const row of rows) {
      if (
        row.moveState !== 'moved' &&
        row.moveState !== 'verified' &&
        row.moveState !== 'failed'
      ) {
        continue;
      }

      const source = resolveStoragePath(options.storageRoot, row.quarantinePath);
      const destination = resolveStoragePath(options.storageRoot, row.originalPath);

      if (!pathExists(source)) {
        continue;
      }
      if (pathExists(destination)) {
        stuck.push(row.relativePath);
        continue;
      }

      try {
        atomicMove(source, destination);
        markEntry(row.id, 'pending');
      } catch {
        stuck.push(row.relativePath);
      }
    }

    return stuck;
  }

  /** Удаляет каталог карантина операции. */
  function removeQuarantineDirectory(operationId: string): void {
    const directory = resolveStoragePath(options.storageRoot, quarantineRootPath(operationId));
    removeDirectory(directory);
  }

  /**
   * Завершает операцию состоянием `aborted` с откатом перемещённых файлов.
   *
   * Откат возвращает байты на исходные места. Если файл вернуть нельзя
   * (исходный путь занят посторонним файлом), он остаётся в карантине:
   * каталог карантина и строка операции сохраняются, состояние становится
   * терминальным `aborted`, а пользователь видит в журнале, какие пути
   * заблокированы, и решает, что делать с содержимым (ADR-048).
   *
   * Каталог карантина удаляется только тогда, когда в нём не осталось ни
   * одного файла: решение принимается по фактическому содержимому карантина,
   * а не по списку заблокированных откатом путей (ADR-053).
   */
  function abortOperation(operationId: string, projectId: string | null, errorCode: string): void {
    const stuck = rollback(operationId);

    const rows = manifestRows(operationId);
    const digest = computeManifestDigest(rows);
    const totalBytes = rows.reduce((sum, row) => sum + row.sizeBytes, 0);
    // Файлы, которые всё ещё лежат в карантине: их удаление необратимо, поэтому
    // операция переживает откат и ждёт явного решения пользователя.
    const retained = rows
      .filter((row) => pathExists(resolveStoragePath(options.storageRoot, row.quarantinePath)))
      .map((row) => row.relativePath);

    if (retained.length === 0) {
      // Все перемещённые файлы вернулись на место: карантин пуст, операцию
      // можно убрать из журнала.
      removeQuarantineDirectory(operationId);

      withTransaction(options.client, (tx) => {
        options.operations.deleteOperation(tx, operationId);
        audit(
          projectId,
          'deletion.aborted',
          operationId,
          'Удаление отменено, файлы возвращены на место',
          {
            operationId,
            entryCount: rows.length,
            totalBytes,
            manifestDigest: digest,
            outcome: 'aborted',
            errorCode,
          },
          tx,
        );
      });
      return;
    }

    // Часть файлов осталась в карантине: операция переживает откат, чтобы
    // содержимое не исчезло бесследно.
    withTransaction(options.client, (tx) => {
      options.operations.updateOperation(tx, operationId, {
        state: 'aborted',
        errorCode,
        updatedAt: options.clock.now(),
      });
      audit(
        projectId,
        'deletion.aborted_incomplete',
        operationId,
        'Удаление отменено: часть файлов осталась в карантине',
        {
          operationId,
          entryCount: rows.length,
          totalBytes,
          manifestDigest: digest,
          outcome: 'aborted',
          errorCode,
          rollbackBlockedPaths: stuck,
          retainedPaths: retained,
        },
        tx,
      );
    });
  }

  /** Записывает подготовку операции и её манифест. */
  function prepareOperation(
    operationId: string,
    entityType: DeletionEntityType,
    entityId: string,
    projectId: string,
    rootPath: string,
    scope: DeletionScope,
    rows: readonly ManifestRow[],
    totalBytes: number,
    skippedSymlinks: readonly string[],
    foreignEntries: readonly string[],
    missingPaths: readonly string[],
  ): void {
    withTransaction(options.client, (tx) => {
      options.operations.insertOperation(tx, {
        id: operationId,
        entityType,
        entityId,
        scope,
        rootPath,
        quarantineRootPath: quarantineRootPath(operationId),
        state: 'prepared',
        manifestEntryCount: rows.length,
        totalBytes,
        restorePayloadJson: null,
        errorCode: null,
        createdAt: options.clock.now(),
        updatedAt: options.clock.now(),
      });

      options.operations.insertManifestEntries(
        tx,
        rows.map((row) => ({
          operationId,
          relativePath: row.relativePath,
          sizeBytes: row.sizeBytes,
          checksumSha256: row.checksumSha256,
          originalPath: row.originalPath,
          quarantinePath: row.quarantinePath,
          moveState: 'pending',
          movedAt: null,
          verifiedAt: null,
          createdAt: options.clock.now(),
        })),
      );

      audit(
        projectId,
        'deletion.prepared',
        operationId,
        'Операция удаления подготовлена',
        {
          operationId,
          entityType,
          entityId,
          scope,
          entryCount: rows.length,
          totalBytes,
          rootPath,
          quarantinePath: quarantineRootPath(operationId),
          manifestDigest: computeManifestDigest(rows),
        },
        tx,
      );
    });

    for (const skipped of skippedSymlinks) {
      audit(projectId, 'deletion.symlink_skipped', operationId, 'Символическая ссылка пропущена', {
        operationId,
        relativePath: skipped,
        code: 'SYMLINK_SKIPPED',
      });
    }

    if (foreignEntries.length > 0) {
      audit(
        projectId,
        'deletion.source_not_empty',
        operationId,
        'В удаляемом каталоге остались посторонние файлы',
        {
          operationId,
          code: 'DELETE_SOURCE_NOT_EMPTY',
          foreignPaths: foreignEntries,
          missingPaths,
        },
      );
    }

    if (missingPaths.length > 0) {
      // Файлы исчезли между проверкой и построением манифеста: они не
      // перемещаются и не удаляются, а факт фиксируется в журнале действий.
      audit(
        projectId,
        'deletion.files_missing',
        operationId,
        'Часть файлов исчезла до начала удаления',
        {
          operationId,
          code: 'FILE_ALREADY_MISSING',
          missingPaths,
        },
      );
    }
  }

  /**
   * Перемещает файлы манифеста в карантин и подтверждает их checksum.
   *
   * Манифест читается один раз после цикла перемещений и складывается в карту
   * по идентификатору: проверка идёт по памяти, а не по чтению базы на каждую
   * строку. Переходы состояния записываются пачками — одна транзакция на
   * операцию, а не по одной на файл.
   *
   * @returns код ошибки операции либо `null` при успехе
   */
  async function moveAndVerify(
    operationId: string,
    rows: readonly ManifestRow[],
  ): Promise<string | null> {
    const movedEntryIds: number[] = [];

    for (const row of rows) {
      if (row.moveState === 'verified' || row.moveState === 'deleted' || row.moveState === 'restored') {
        continue;
      }
      if (row.moveState === 'missing') {
        return 'FILE_ALREADY_MISSING';
      }

      let attempt = 1;
      let result = await moveEntry(row, attempt);
      while (
        !result.ok &&
        result.code === 'QUARANTINE_MOVE_FAILED_RETRYABLE' &&
        attempt < maxMoveAttempts
      ) {
        attempt += 1;
        result = await moveEntry(row, attempt);
      }

      if (!result.ok) {
        // Перемещённые файлы фиксируются до возврата: манифест должен
        // отражать фактическое состояние карантина.
        flushMovedEntries(movedEntryIds);
        return result.code;
      }
      movedEntryIds.push(row.id);
    }

    flushMovedEntries(movedEntryIds);

    // Проверка целостности: checksum пересчитывается по файлу в карантине.
    const currentById = new Map(manifestRows(operationId).map((entry) => [entry.id, entry]));
    const verifiedEntries: { readonly entryId: number; readonly verifiedAt: number }[] = [];

    for (const row of rows) {
      const current = currentById.get(row.id);
      if (current === undefined || current.moveState === 'verified') {
        continue;
      }
      if (current.moveState !== 'moved') {
        return current.moveState === 'missing' ? 'FILE_ALREADY_MISSING' : 'QUARANTINE_MOVE_FAILED';
      }

      const quarantineFile = resolveStoragePath(options.storageRoot, current.quarantinePath);
      if (!pathExists(quarantineFile)) {
        // Уже подтверждённые файлы фиксируются до возврата: манифест должен
        // отражать фактическое состояние карантина, иначе откат их не вернёт.
        flushVerifiedEntries(verifiedEntries);
        markEntry(current.id, 'missing');
        return 'FILE_ALREADY_MISSING';
      }

      const checksum = await hashFile(quarantineFile);
      if (checksum !== current.checksumSha256) {
        flushVerifiedEntries(verifiedEntries);
        markEntry(current.id, 'failed');
        return 'DESTINATION_CHECKSUM_MISMATCH';
      }

      verifiedEntries.push({ entryId: current.id, verifiedAt: options.clock.now() });
    }

    flushVerifiedEntries(verifiedEntries);

    return null;
  }

  /** Фиксирует состояние `moved` для перемещённых записей одной транзакцией. */
  function flushMovedEntries(entryIds: readonly number[]): void {
    if (entryIds.length === 0) {
      return;
    }
    withTransaction(options.client, (tx) =>
      options.operations.markManifestEntriesMoved(tx, entryIds, options.clock.now()),
    );
  }

  /** Фиксирует состояние `verified` для подтверждённых записей одной транзакцией. */
  function flushVerifiedEntries(
    entries: readonly { readonly entryId: number; readonly verifiedAt: number }[],
  ): void {
    if (entries.length === 0) {
      return;
    }
    withTransaction(options.client, (tx) =>
      options.operations.markManifestEntriesVerified(tx, entries),
    );
  }

  /**
   * Строит манифест удаляемого содержимого.
   *
   * Отсутствующий каталог — пустой манифест: удалять нечего, и операция
   * карантина не создаётся. Сущность с `scope = 'file'` обязана иметь файл:
   * пустой манифест для неё означает потерю содержимого (ADR-042).
   *
   * Корень может исчезнуть между проверкой и обходом: это тот же исход, что и
   * отсутствующий каталог, а не сбой (`docs/reports/CODE_REVIEW_2026-12-10.md`
   * §3.5).
   */
  async function buildManifest(target: DeletionTarget): Promise<BuiltManifest> {
    const rootAbsolute = resolveStoragePath(options.storageRoot, target.rootPath);

    if (!pathExists(rootAbsolute)) {
      return emptyManifest();
    }

    try {
      return await buildDeletionManifest({
        storageRoot: options.storageRoot,
        rootPath: target.rootPath,
        ...(target.scope === 'file' ? { onlyFiles: [requireFilePath(target.filePath)] } : {}),
      });
    } catch (error: unknown) {
      if (error instanceof InvalidManifestRootError) {
        return emptyManifest();
      }
      throw error;
    }
  }

  /** Пустой манифест: в каталоге нет файлов, которые можно переместить. */
  function emptyManifest(): BuiltManifest {
    return {
      entries: [],
      totalBytes: 0,
      skippedSymlinks: [],
      skippedSpecialEntries: [],
      foreignEntries: [],
      missingPaths: [],
    };
  }

  /** Удаляет каталог-источник, если в нём не осталось файлов. */
  function removeSourceDirectoryIfEmpty(rootPath: string): boolean {
    const directory = resolveStoragePath(options.storageRoot, rootPath);
    return removeEmptyDirectoryTree(directory);
  }

  /**
   * Проверяет, что карантину хватает свободного места.
   *
   * Перенос выполняется `rename` в пределах одного тома: карантин лежит внутри
   * storage root, поэтому место под сами файлы не требуется — запись карантина
   * не копирует содержимое. Проверяется только запас на метаданные и журнал
   * (ADR-053).
   *
   * Если карантин окажется на другом томе, перенос завершится ошибкой `EXDEV`
   * с кодом `QUARANTINE_MOVE_FAILED`: это диагностируется по факту переноса,
   * а не угадывается по объёму файлов.
   */
  function assertQuarantineSpace(): void {
    const free = freeSpaceReader(options.storageRoot);
    if (free < spaceReserve) {
      throw new DomainError('INSUFFICIENT_SPACE_FOR_QUARANTINE', {
        details: { requiredBytes: spaceReserve, freeBytes: free },
      });
    }
  }

  /** Проверяет, что файлы манифеста не используются другими ассетами. */
  function assertNotUsedByOtherAssets(
    rows: readonly ManifestRow[],
    excludedAssetId: string | null,
  ): void {
    const paths = rows.flatMap((row) => [row.originalPath, row.quarantinePath]);
    const usage = withTransaction(options.client, (tx) =>
      options.usage.findAssetIdsByStoredPaths(tx, paths, excludedAssetId),
    );

    if (usage.size === 0) {
      return;
    }

    const conflictingAssetIds = [...new Set([...usage.values()].flat())].sort();
    throw new DomainError('DELETE_TARGET_IN_USE', { details: { conflictingAssetIds } });
  }

  /**
   * Физически удаляет payload операции и завершает её.
   *
   * Переход в `deleting` выполняется условным `UPDATE` из `metadata_deleted`:
   * ровно один из конкурирующих запросов (восстановление или очистка) меняет
   * состояние, проигравший получает `409 QUARANTINE_STATE_CHANGED` и не трогает
   * файлы (`docs/TECHNICAL_DECISIONS.md`, ADR-046).
   *
   * Операция в состоянии `aborted` (откат удаления не смог вернуть файл) тоже
   * очищается: это явное решение пользователя, выраженное отдельной командой.
   */
  async function purgeOperation(
    operationId: string,
    resume = false,
  ): Promise<DeletionActionResponse> {
    const operation = requireOperation(operationId);
    const rows = manifestRows(operationId);
    // Операция, остановленная откатом, может содержать записи без содержимого
    // в карантине: их нечего удалять, и их отсутствие — не потеря файла.
    const aborted = operation.state === 'aborted';

    if (resume) {
      if (operation.state !== 'deleting') {
        throw new DomainError('QUARANTINE_STATE_CHANGED', { details: { operationId } });
      }
    } else {
      const won = transition(operationId, ['metadata_deleted', 'aborted'], 'deleting');
      if (!won) {
        throw new DomainError('QUARANTINE_STATE_CHANGED', { details: { operationId } });
      }
    }

    return withOperationLock(operationId, () => purgeFiles(operationId, operation, rows, aborted));
  }

  /**
   * Удаляет payload операции по строкам манифеста.
   *
   * Файл удаляется, только если он лежит по quarantine-пути и его checksum
   * совпадает с манифестом. Иначе операция остаётся в `deleting` с кодом
   * ошибки: содержимое не уничтожается и остаётся в карантине.
   */
  async function purgeFiles(
    operationId: string,
    operation: DeletionOperationRecord,
    rows: readonly ManifestRow[],
    aborted: boolean,
  ): Promise<DeletionActionResponse> {
    let failure: string | null = null;
    for (const row of rows) {
      if (row.moveState === 'deleted') {
        continue;
      }
      if (row.moveState === 'pending' || row.moveState === 'restored') {
        // Файл лежит по исходному пути (или уже возвращён): в карантине его
        // нет, удалять нечего.
        continue;
      }
      if (aborted && row.moveState === 'missing') {
        // Содержимого в карантине нет: очистке нечего уничтожать.
        continue;
      }

      try {
        assertNotUsedByOtherAssets([row], operation.entityType === 'asset' ? operation.entityId : null);
      } catch {
        markEntry(row.id, 'failed');
        transition(operationId, ['deleting'], 'deleting', { errorCode: 'FILE_IN_USE' });
        audit(null, 'deletion.file_in_use', operationId, 'Файл карантина используется другой сущностью', {
          operationId,
          code: 'FILE_IN_USE',
          relativePath: row.relativePath,
        });
        failure = 'FILE_IN_USE';
        break;
      }

      const quarantineFile = resolveStoragePath(options.storageRoot, row.quarantinePath);
      if (!pathExists(quarantineFile)) {
        markEntry(row.id, 'missing');
        transition(operationId, ['deleting'], 'deleting', { errorCode: 'FILE_ALREADY_MISSING' });
        failure = 'FILE_ALREADY_MISSING';
        break;
      }

      const checksum = await hashFile(quarantineFile);
      if (checksum !== row.checksumSha256) {
        markEntry(row.id, 'failed');
        transition(operationId, ['deleting'], 'deleting', {
          errorCode: 'DESTINATION_CHECKSUM_MISMATCH',
        });
        failure = 'DESTINATION_CHECKSUM_MISMATCH';
        break;
      }

      try {
        removeFile(quarantineFile);
      } catch {
        markEntry(row.id, 'failed');
        transition(operationId, ['deleting'], 'deleting', { errorCode: 'QUARANTINE_WRITE_FAILED' });
        failure = 'QUARANTINE_WRITE_FAILED';
        break;
      }

      markEntry(row.id, 'deleted');
    }

    if (failure !== null) {
      throw new DomainError(toErrorCode(failure), { details: { operationId } });
    }

    const finalRows = manifestRows(operationId);
    const digest = computeManifestDigest(finalRows);

    withTransaction(options.client, (tx) => {
      options.operations.deleteOperation(tx, operationId);
      audit(
        null,
        'deletion.completed',
        operationId,
        'Содержимое карантина удалено безвозвратно',
        {
          operationId,
          entityType: operation.entityType,
          entityId: operation.entityId,
          scope: operation.scope,
          entryCount: finalRows.length,
          totalBytes: operation.totalBytes,
          rootPath: operation.rootPath,
          quarantinePath: operation.quarantineRootPath,
          manifestDigest: digest,
          outcome: 'completed',
        },
        tx,
      );
    });

    removeQuarantineDirectory(operationId);

    return { operationId, outcome: 'completed', restoredAssetCount: 0 };
  }

  /** Продолжает незавершённую операцию после запуска backend. */
  async function continueOperation(
    operation: ReturnType<typeof requireOperation>,
  ): Promise<'completed' | 'pending'> {
    if (operation.state === 'metadata_deleted') {
      // Операция ждёт срока хранения или ручной команды: recovery её не трогает.
      return 'pending';
    }

    if (operation.state === 'restoring') {
      try {
        await restoreOperation(operation.id, true);
      } catch (error: unknown) {
        if (error instanceof DomainError && error.code === 'QUARANTINE_RESTORE_IMPOSSIBLE') {
          // Payload частично удалён: восстановление невозможно, операция
          // доходит до терминального состояния через очистку.
          await purgeOperation(operation.id, true);
          return 'completed';
        }
        throw error;
      }
      return 'completed';
    }

    if (operation.state === 'deleting') {
      await purgeOperation(operation.id, true);
      return 'completed';
    }

    const handler = options.handlers[operation.entityType];
    const rows = manifestRows(operation.id);

    const failure = await moveAndVerify(operation.id, rows);
    if (failure !== null) {
      abortOperation(operation.id, null, failure);
      throw new DomainError('DELETION_RECOVERY_FAILED', { details: { operationId: operation.id } });
    }

    removeSourceDirectoryIfEmpty(operation.rootPath);

    withTransaction(options.client, (tx) => {
      const snapshot = parseRestorePayload(operation.restorePayloadJson);
      const orphan = isOrphanPayload(snapshot);

      if (!orphan) {
        handler.preflight(tx, operation.entityId);
      }

      // У orphan-операции metadata нет: снимать нечего, файл уже в карантине.
      const restoredSnapshot = orphan ? snapshot : handler.deleteMetadata(tx, operation.entityId);
      options.operations.updateOperation(tx, operation.id, {
        state: 'metadata_deleted',
        restorePayloadJson: JSON.stringify(restoredSnapshot ?? null),
        errorCode: null,
        updatedAt: options.clock.now(),
      });
      audit(
        null,
        'deletion.metadata_deleted',
        operation.id,
        'Метаданные удалённой сущности сняты при продолжении операции',
        {
          operationId: operation.id,
          entityType: operation.entityType,
          entityId: operation.entityId,
          scope: operation.scope,
          entryCount: rows.length,
          totalBytes: operation.totalBytes,
          rootPath: operation.rootPath,
          quarantinePath: operation.quarantineRootPath,
          manifestDigest: computeManifestDigest(rows),
        },
        tx,
      );
    });

    return 'completed';
  }

  /**
   * Восстанавливает удалённую сущность из карантина.
   *
   * Переход в `restoring` выполняется условным `UPDATE` из `metadata_deleted`:
   * ровно один из конкурирующих запросов меняет состояние, проигравший
   * получает `409 QUARANTINE_STATE_CHANGED` и не трогает файлы.
   *
   * Операция в состоянии `restoring` — прерванное восстановление: она
   * продолжается, а не отказывает (ADR-053).
   */
  async function restoreOperation(
    operationId: string,
    resume = false,
  ): Promise<DeletionActionResponse> {
    const operation = requireOperation(operationId);
    const rows = manifestRows(operationId);

    if (resume) {
      if (operation.state !== 'restoring') {
        throw new DomainError('QUARANTINE_STATE_CHANGED', { details: { operationId } });
      }
    } else {
      const won = transition(operationId, ['metadata_deleted'], 'restoring');
      if (!won) {
        throw new DomainError('QUARANTINE_STATE_CHANGED', { details: { operationId } });
      }
    }

    return withOperationLock(operationId, () => restoreFiles(operationId, operation, rows));
  }

  /**
   * Возвращает файлы карантина на исходные места и восстанавливает metadata.
   *
   * Файл возвращается, только если он лежит по quarantine-пути, его checksum
   * совпадает с манифестом, а исходное место свободно. Посторонний файл на
   * исходном пути не трогается: операция остаётся в `restoring` с кодом
   * ошибки (ADR-048).
   */
  async function restoreFiles(
    operationId: string,
    operation: DeletionOperationRecord,
    rows: readonly ManifestRow[],
  ): Promise<DeletionActionResponse> {
    if (rows.some((row) => row.moveState === 'deleted')) {
      // Часть payload уже удалена: возврат невозможен, файлы не трогаются.
      throw new DomainError('QUARANTINE_RESTORE_IMPOSSIBLE', { details: { operationId } });
    }

    const handler = options.handlers[operation.entityType];

    for (const row of [...rows].reverse()) {
      if (row.moveState === 'restored') {
        continue;
      }
      if (row.moveState === 'pending') {
        markEntry(row.id, 'restored');
        continue;
      }

      const quarantineFile = resolveStoragePath(options.storageRoot, row.quarantinePath);
      const originalFile = resolveStoragePath(options.storageRoot, row.originalPath);

      if (pathExists(originalFile)) {
        transition(operationId, ['restoring'], 'restoring', {
          errorCode: 'QUARANTINE_RESTORE_TARGET_EXISTS',
        });
        throw new DomainError('QUARANTINE_RESTORE_TARGET_EXISTS', {
          details: { operationId, conflictingPaths: [row.originalPath] },
        });
      }

      if (!pathExists(quarantineFile)) {
        transition(operationId, ['restoring'], 'restoring', {
          errorCode: 'FILE_ALREADY_MISSING',
        });
        throw new DomainError('FILE_ALREADY_MISSING', {
          details: { operationId, relativePath: row.relativePath },
        });
      }

      const checksum = await hashFile(quarantineFile);
      if (checksum !== row.checksumSha256) {
        transition(operationId, ['restoring'], 'restoring', {
          errorCode: 'QUARANTINE_CHECKSUM_MISMATCH',
        });
        throw new DomainError('QUARANTINE_CHECKSUM_MISMATCH', {
          details: { operationId, relativePath: row.relativePath },
        });
      }

      try {
        atomicMove(quarantineFile, originalFile);
      } catch (error: unknown) {
        transition(operationId, ['restoring'], 'restoring', {
          errorCode: 'QUARANTINE_MOVE_FAILED',
        });
        throw new DomainError('QUARANTINE_MOVE_FAILED', {
          details: { operationId, relativePath: row.relativePath },
          cause: error,
        });
      }

      markEntry(row.id, 'restored');
    }

    const finalRows = manifestRows(operationId);
    const digest = computeManifestDigest(finalRows);

    withTransaction(options.client, (tx) => {
      const snapshot = parseRestorePayload(operation.restorePayloadJson);
      if (!isOrphanPayload(snapshot)) {
        // У orphan-операции metadata нет: восстанавливаются только байты.
        handler.restoreMetadata(tx, snapshot);
      }
      options.operations.deleteOperation(tx, operationId);
      audit(
        null,
        'deletion.restored',
        operationId,
        'Удалённая сущность восстановлена из карантина',
        {
          operationId,
          entityType: operation.entityType,
          entityId: operation.entityId,
          scope: operation.scope,
          entryCount: finalRows.length,
          totalBytes: operation.totalBytes,
          rootPath: operation.rootPath,
          quarantinePath: operation.quarantineRootPath,
          manifestDigest: digest,
          outcome: 'restored',
        },
        tx,
      );
    });

    removeQuarantineDirectory(operationId);

    return { operationId, outcome: 'restored', restoredAssetCount: finalRows.length };
  }

  /**
   * Переносит один файл без владельца в карантин.
   *
   * @returns операция карантина либо `null`, если перенос не требовался
   */
  async function quarantineOrphanFile(
    file: OrphanFileCandidate,
  ): Promise<DeletionOperationResponse | null> {
    const target = resolveOrphanTarget(file.relativePath);
    if (target === null) {
      // Корень вне allowlist: карантин такой файл не трогает.
      return null;
    }

    const manifest = await buildManifest({
      projectId: target.projectId,
      rootPath: target.rootPath,
      scope: 'file',
      filePath: target.relativePath,
    });

    if (manifest.entries.length === 0) {
      // Файл исчез между проверкой и переносом: операция не нужна.
      if (manifest.missingPaths.length > 0) {
        audit(
          target.projectId,
          'deletion.files_missing',
          target.entityId,
          'Файл исчез до переноса в карантин',
          {
            entityType: target.entityType,
            entityId: target.entityId,
            rootPath: target.rootPath,
            code: 'FILE_ALREADY_MISSING',
            missingPaths: manifest.missingPaths,
          },
        );
      }
      return null;
    }

    const operationId = generateId();
    const rows: ManifestRow[] = manifest.entries.map((entry) => ({
      id: 0,
      relativePath: entry.relativePath,
      sizeBytes: entry.sizeBytes,
      checksumSha256: entry.checksumSha256,
      originalPath: `${target.rootPath}/${entry.relativePath}`,
      quarantinePath: `${quarantineRootPath(operationId)}/${entry.relativePath}`,
      moveState: 'pending',
      movedAt: null,
      verifiedAt: null,
    }));

    assertQuarantineSpace();

    prepareOperation(
      operationId,
      target.entityType,
      target.entityId,
      target.projectId,
      target.rootPath,
      'file',
      rows,
      manifest.totalBytes,
      manifest.skippedSymlinks,
      manifest.foreignEntries,
      manifest.missingPaths,
    );

    transition(operationId, ['prepared'], 'moving', {
      restorePayloadJson: JSON.stringify(ORPHAN_PAYLOAD),
    });

    const storedRows = manifestRows(operationId);
    const failure = await moveAndVerify(operationId, storedRows);
    if (failure !== null) {
      abortOperation(operationId, target.projectId, failure);
      throw new DomainError(toErrorCode(failure), {
        details: { operationId, entityType: target.entityType, entityId: target.entityId },
      });
    }

    removeSourceDirectoryIfEmpty(target.rootPath);

    withTransaction(options.client, (tx) => {
      options.operations.updateOperation(tx, operationId, {
        state: 'metadata_deleted',
        restorePayloadJson: JSON.stringify(ORPHAN_PAYLOAD),
        errorCode: null,
        updatedAt: options.clock.now(),
      });
      audit(
        target.projectId,
        'deletion.orphan_quarantined',
        operationId,
        'Файл без владельца перенесён в карантин',
        {
          operationId,
          entityType: target.entityType,
          entityId: target.entityId,
          rootPath: target.rootPath,
          quarantinePath: quarantineRootPath(operationId),
          entryCount: rows.length,
          totalBytes: manifest.totalBytes,
          manifestDigest: computeManifestDigest(rows),
        },
        tx,
      );
    });

    const operation = requireOperation(operationId);
    return toOperationResponse(operation, file.relativePath);
  }

  return {
    list(): DeletionOperationListResponse {
      const operations = withTransaction(options.client, (tx) => options.operations.listOperations(tx));
      return {
        items: operations.map((operation) => toOperationResponse(operation, operationLabel(operation))),
      };
    },

    get(operationId: string): DeletionOperationDetailResponse {
      const operation = requireOperation(operationId);
      const rows = manifestRows(operationId);
      return {
        ...toOperationResponse(operation, operationLabel(operation)),
        manifest: rows.map(toManifestEntryResponse),
      };
    },

    async deleteEntity(
      entityType: DeletionEntityType,
      entityId: string,
    ): Promise<DeletionOperationResponse | null> {
      const handler = options.handlers[entityType];

      const target = withTransaction(options.client, (tx) => {
        const resolved = handler.resolveTarget(tx, entityId);
        handler.preflight(tx, entityId);
        return resolved;
      });

      assertDeletableRoot(target.rootPath);

      const manifest = await buildManifest(target);

      if (manifest.entries.length === 0) {
        // Файлов нет: карантин не создаётся, metadata снимается сразу.
        // Для `scope = 'file'` это означает потерю содержимого ассета.
        if (manifest.missingPaths.length > 0) {
          // Файлы исчезли между проверкой и построением манифеста: операция
          // не создаётся, но факт остаётся в журнале действий.
          audit(
            target.projectId,
            'deletion.files_missing',
            entityId,
            'Файлы исчезли до начала удаления',
            {
              entityType,
              entityId,
              scope: target.scope,
              rootPath: target.rootPath,
              code: 'FILE_ALREADY_MISSING',
              missingPaths: manifest.missingPaths,
            },
          );
        }

        if (target.scope === 'file') {
          throw new DomainError('FILE_ALREADY_MISSING', {
            details: { entityType, entityId, rootPath: target.rootPath },
          });
        }

        withTransaction(options.client, (tx) => {
          handler.deleteMetadata(tx, entityId);
          audit(
            target.projectId,
            'deletion.metadata_only',
            entityId,
            'Удаление без файлов: metadata снята, карантин не создавался',
            {
              entityType,
              entityId,
              scope: target.scope,
              rootPath: target.rootPath,
              outcome: 'metadata_only',
            },
            tx,
          );
        });

        return null;
      }

      const operationId = generateId();
      const rows: ManifestRow[] = manifest.entries.map((entry) => ({
        id: 0,
        relativePath: entry.relativePath,
        sizeBytes: entry.sizeBytes,
        checksumSha256: entry.checksumSha256,
        originalPath: `${target.rootPath}/${entry.relativePath}`,
        quarantinePath: `${quarantineRootPath(operationId)}/${entry.relativePath}`,
        moveState: 'pending',
        movedAt: null,
        verifiedAt: null,
      }));

      assertNotUsedByOtherAssets(rows, entityType === 'asset' ? entityId : null);

      assertQuarantineSpace();

      prepareOperation(
        operationId,
        entityType,
        entityId,
        target.projectId,
        target.rootPath,
        target.scope,
        rows,
        manifest.totalBytes,
        manifest.skippedSymlinks,
        manifest.foreignEntries,
        manifest.missingPaths,
      );
      transition(operationId, ['prepared'], 'moving');

      const storedRows = manifestRows(operationId);
      const failure = await moveAndVerify(operationId, storedRows);
      if (failure !== null) {
        abortOperation(operationId, target.projectId, failure);
        throw new DomainError(toErrorCode(failure), {
          details: { operationId, entityType, entityId },
        });
      }

      removeSourceDirectoryIfEmpty(target.rootPath);

      withTransaction(options.client, (tx) => {
        // Повторная проверка в транзакции снятия metadata: между preflight и
        // удалением могла появиться блокирующая задача (сцена, эпизод).
        handler.preflight(tx, entityId);

        const snapshot = handler.deleteMetadata(tx, entityId);
        options.operations.updateOperation(tx, operationId, {
          state: 'metadata_deleted',
          restorePayloadJson: JSON.stringify(snapshot ?? null),
          errorCode: null,
          updatedAt: options.clock.now(),
        });
        audit(
          target.projectId,
          'deletion.metadata_deleted',
          operationId,
          'Метаданные удалённой сущности сняты, содержимое перемещено в карантин',
          {
            operationId,
            entityType,
            entityId,
            scope: target.scope,
            entryCount: rows.length,
            totalBytes: manifest.totalBytes,
            rootPath: target.rootPath,
            quarantinePath: quarantineRootPath(operationId),
            manifestDigest: computeManifestDigest(rows),
          },
          tx,
        );
      });

      const operation = requireOperation(operationId);
      invalidateStorageDiagnostics();
      return toOperationResponse(operation, operationLabel(operation));
    },

    /**
     * Восстанавливает удалённую сущность из карантина.
     *
     * Операция в состоянии `restoring` — прерванное восстановление: запрос
     * продолжает его, а не отказывает (ADR-053).
     */
    async restore(operationId: string): Promise<DeletionActionResponse> {
      const operation = requireOperation(operationId);
      const response =
        operation.state === 'restoring'
          ? await restoreOperation(operationId, true)
          : await restoreOperation(operationId);
      invalidateStorageDiagnostics();
      return response;
    },

    /**
     * Очищает карантин: одну операцию или все созревшие.
     *
     * Операция в состоянии `deleting` — прерванная очистка: запрос продолжает
     * её, а не отказывает (ADR-053).
     */
    async cleanup(
      operationId?: string,
    ): Promise<DeletionCleanupResponse | DeletionActionResponse> {
      if (operationId !== undefined) {
        const operation = requireOperation(operationId);
        const response =
          operation.state === 'deleting'
            ? await purgeOperation(operationId, true)
            : await purgeOperation(operationId);
        invalidateStorageDiagnostics();
        return response;
      }

      const policy = withTransaction(options.client, (tx) => options.policy.read(tx));
      if (policy === null) {
        // Срок хранения не подтверждён владельцем: автоочистка выключена.
        return {
          processedOperationIds: [],
          skippedOperationIds: [],
          failedOperationIds: [],
          failureCodes: {},
          retentionPolicyConfigured: false,
        };
      }

      const cutoff = options.clock.now() - policy.retentionDays * 24 * 60 * 60 * 1000;
      const candidates = withTransaction(options.client, (tx) =>
        options.operations.listOperations(tx, PENDING_STATES),
      );

      const processedOperationIds: string[] = [];
      const skippedOperationIds: string[] = [];
      const failedOperationIds: string[] = [];
      const failureCodes: Record<string, string> = {};

      for (const candidate of candidates) {
        if (candidate.updatedAt > cutoff) {
          skippedOperationIds.push(candidate.id);
          continue;
        }
        try {
          await purgeOperation(candidate.id);
          processedOperationIds.push(candidate.id);
        } catch (error: unknown) {
          // Ошибка одной операции не останавливает очистку остальных: отчёт
          // показывает, что именно не удалось (ADR-053).
          failedOperationIds.push(candidate.id);
          failureCodes[candidate.id] = errorCodeOf(error);
        }
      }

      invalidateStorageDiagnostics();
      return {
        processedOperationIds,
        skippedOperationIds,
        failedOperationIds,
        failureCodes,
        retentionPolicyConfigured: true,
      };
    },

    /**
     * Переносит файлы без владельца в карантин.
     *
     * Файл без владельца не имеет metadata: операция создаётся с маркером
     * `orphan`, поэтому обработчик сущности не вызывается, а возврат файла
     * не восстанавливает сущность — только возвращает байты на исходное место.
     *
     * Ошибка одного файла не останавливает перенос остальных: неудачные пути
     * возвращаются отдельным списком (ADR-053).
     */
    async quarantineOrphanFiles(
      files: readonly OrphanFileCandidate[],
    ): Promise<OrphanQuarantineReport> {
      const operations: DeletionOperationResponse[] = [];
      const failures: OrphanQuarantineFailure[] = [];

      for (const file of files) {
        try {
          const operation = await quarantineOrphanFile(file);
          if (operation !== null) {
            operations.push(operation);
          }
        } catch (error: unknown) {
          failures.push({ relativePath: file.relativePath, code: errorCodeOf(error) });
        }
      }

      if (failures.length > 0) {
        audit(
          null,
          'deletion.orphan_quarantine_failed',
          'orphan',
          'Часть файлов без владельца не перенесена в карантин',
          {
            code: 'ORPHAN_QUARANTINE_FAILED',
            failedPaths: failures.map((failure) => failure.relativePath),
            failureCodes: failures.map((failure) => ({ relativePath: failure.relativePath, code: failure.code })),
          },
        );
      }

      return { operations, failures };
    },

    async runRecovery(): Promise<DeletionRecoveryReport> {
      const operations = withTransaction(options.client, (tx) =>
        options.operations.listOperations(tx, UNFINISHED_STATES),
      );

      const completedOperationIds: string[] = [];
      const abortedOperationIds: string[] = [];
      const pendingOperationIds: string[] = [];

      for (const operation of operations) {
        try {
          const outcome = await continueOperation(operation);
          if (outcome === 'completed') {
            completedOperationIds.push(operation.id);
          } else {
            pendingOperationIds.push(operation.id);
          }
        } catch (error: unknown) {
          if (error instanceof DomainError && error.code === 'DELETION_RECOVERY_FAILED') {
            abortedOperationIds.push(operation.id);
            continue;
          }
          pendingOperationIds.push(operation.id);
        }
      }

      return { completedOperationIds, abortedOperationIds, pendingOperationIds };
    },
  };
}

/** Возвращает путь файла для `scope = 'file'`. */
function requireFilePath(filePath: string | undefined): string {
  if (filePath === undefined || filePath.length === 0) {
    throw new DomainError('INTERNAL_ERROR');
  }
  return canonicalizeRelativePath(filePath);
}

/** Вычисляет digest канонической записи манифеста. */
export function computeManifestDigest(rows: readonly ManifestRow[]): string {
  const canonical = rows
    .map((row) => `${row.relativePath}\n${row.sizeBytes}\n${row.checksumSha256}`)
    .sort()
    .join('\n');
  return createHash('sha256').update(canonical, 'utf8').digest('hex');
}

/** Возвращает машинный код ошибки: у доменного отказа он есть, у прочих — общий. */
function errorCodeOf(error: unknown): string {
  if (error instanceof DomainError) {
    return error.code;
  }
  return 'INTERNAL_ERROR';
}

/** Приводит внутренний код ошибки к коду реестра API. */
function toErrorCode(code: string): ApiErrorCode {
  switch (code) {
    case 'FILE_ALREADY_MISSING':
      return 'FILE_ALREADY_MISSING';
    case 'DESTINATION_CHECKSUM_MISMATCH':
      return 'DESTINATION_CHECKSUM_MISMATCH';
    case 'QUARANTINE_WRITE_FAILED':
      return 'QUARANTINE_WRITE_FAILED';
    case 'FILE_IN_USE':
      return 'FILE_IN_USE';
    default:
      return 'QUARANTINE_MOVE_FAILED';
  }
}

/** Разбирает снимок metadata операции. */
function parseRestorePayload(json: string | null): unknown {
  if (json === null || json === 'null') {
    return null;
  }
  try {
    return JSON.parse(json) as unknown;
  } catch {
    return null;
  }
}

/** Преобразует строку операции в ответ API. */
export function toOperationResponse(
  operation: {
    readonly id: string;
    readonly entityType: DeletionEntityType;
    readonly entityId: string;
    readonly scope: DeletionScope;
    readonly rootPath: string;
    readonly quarantineRootPath: string;
    readonly state: DeletionState;
    readonly manifestEntryCount: number;
    readonly totalBytes: number;
    readonly errorCode: string | null;
    readonly createdAt: number;
    readonly updatedAt: number;
  },
  entityLabel: string,
): DeletionOperationResponse {
  return {
    id: operation.id,
    entityType: operation.entityType,
    entityId: operation.entityId,
    entityLabel,
    scope: operation.scope,
    rootPath: operation.rootPath,
    quarantineRootPath: operation.quarantineRootPath,
    state: operation.state,
    manifestEntryCount: operation.manifestEntryCount,
    totalBytes: operation.totalBytes,
    errorCode: operation.errorCode,
    createdAt: toIsoTimestamp(operation.createdAt),
    updatedAt: toIsoTimestamp(operation.updatedAt),
  };
}

/** Преобразует запись манифеста в ответ API. */
export function toManifestEntryResponse(row: {
  readonly relativePath: string;
  readonly sizeBytes: number;
  readonly checksumSha256: string;
  readonly moveState: DeletionMoveState;
  readonly movedAt: number | null;
  readonly verifiedAt: number | null;
}): DeletionManifestEntry {
  return {
    relativePath: row.relativePath,
    sizeBytes: row.sizeBytes,
    checksumSha256: row.checksumSha256,
    moveState: row.moveState,
    movedAt: row.movedAt === null ? null : toIsoTimestamp(row.movedAt),
    verifiedAt: row.verifiedAt === null ? null : toIsoTimestamp(row.verifiedAt),
  };
}
