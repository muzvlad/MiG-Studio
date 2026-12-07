/**
 * Область восстанавливаемого удаления: операции удаления и построчный манифест.
 *
 * Соответствие: `docs/DATABASE_SCHEMA.md` §4.20, §4.22.
 *
 * Операция существует, потому что SQLite и filesystem не имеют общей атомарной
 * транзакции: без журнала авария между операцией с файлом и коммитом транзакции
 * оставляет либо потерянный файл, либо невидимый orphan (ADR-037, ADR-042).
 */
import {
  DELETION_ENTITY_TYPE_VALUES,
  DELETION_MOVE_STATE_VALUES,
  DELETION_SCOPE_VALUES,
} from '@mig-studio/shared';
import { check, foreignKey, index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

import {
  atLeastCheck,
  inListCheck,
  jsonValidCheck,
  nonNegativeCheck,
  notEarlierThanCheck,
  sha256LengthCheck,
} from './checks.js';

/**
 * `deletion_operations` — журнал восстанавливаемого удаления содержимого (§4.20).
 *
 * CHECK-constraint на `state` намеренно отсутствует: документ фиксирует, что
 * allowlist состояний контролируется сервисным слоем (ADR-048), а в БД выражается
 * через перечисление в описании колонки.
 */
export const deletionOperations = sqliteTable(
  'deletion_operations',
  {
    id: text('id').primaryKey(),
    entityType: text('entity_type', { enum: DELETION_ENTITY_TYPE_VALUES }).notNull(),
    entityId: text('entity_id').notNull(),
    scope: text('scope', { enum: DELETION_SCOPE_VALUES }).notNull(),
    rootPath: text('root_path').notNull(),
    quarantineRootPath: text('quarantine_root_path').notNull(),
    state: text('state').notNull(),
    manifestEntryCount: integer('manifest_entry_count').notNull(),
    totalBytes: integer('total_bytes').notNull(),
    restorePayloadJson: text('restore_payload_json'),
    errorCode: text('error_code'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    index('idx_deletion_operations_state').on(table.state, table.createdAt),
    index('idx_deletion_operations_entity').on(table.entityType, table.entityId),
    check('chk_deletion_operations_entity_type', inListCheck(table.entityType, DELETION_ENTITY_TYPE_VALUES)),
    check('chk_deletion_operations_scope', inListCheck(table.scope, DELETION_SCOPE_VALUES)),
    check('chk_deletion_operations_manifest_entry_count', atLeastCheck(table.manifestEntryCount, 1)),
    check('chk_deletion_operations_total_bytes', nonNegativeCheck(table.totalBytes)),
    check(
      'chk_deletion_operations_restore_payload_json',
      jsonValidCheck(table.restorePayloadJson),
    ),
    check(
      'chk_deletion_operations_updated_at',
      notEarlierThanCheck(table.updatedAt, table.createdAt),
    ),
  ],
);

/**
 * `deletion_manifest_entries` — построчный учёт содержимого, подлежащего удалению (§4.22).
 *
 * Одна строка — один файл. Операция удаления одного файла и операция удаления
 * каталога используют одну и ту же модель: в первом случае манифест содержит ровно
 * одну запись (ADR-042).
 */
export const deletionManifestEntries = sqliteTable(
  'deletion_manifest_entries',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    operationId: text('operation_id').notNull(),
    relativePath: text('relative_path').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    checksumSha256: text('checksum_sha256').notNull(),
    originalPath: text('original_path').notNull(),
    quarantinePath: text('quarantine_path').notNull(),
    moveState: text('move_state', { enum: DELETION_MOVE_STATE_VALUES }).notNull(),
    movedAt: integer('moved_at'),
    verifiedAt: integer('verified_at'),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    uniqueIndex('uq_deletion_manifest_operation_path').on(table.operationId, table.relativePath),
    index('idx_deletion_manifest_move_state').on(table.operationId, table.moveState),
    index('idx_deletion_manifest_checksum').on(table.checksumSha256),
    foreignKey({
      columns: [table.operationId],
      foreignColumns: [deletionOperations.id],
      name: 'fk_deletion_manifest_entries_deletion_operations',
    })
      .onDelete('cascade')
      .onUpdate('no action'),
    check('chk_deletion_manifest_entries_size_bytes', nonNegativeCheck(table.sizeBytes)),
    check(
      'chk_deletion_manifest_entries_checksum_sha256',
      sha256LengthCheck(table.checksumSha256),
    ),
    check(
      'chk_deletion_manifest_entries_move_state',
      inListCheck(table.moveState, DELETION_MOVE_STATE_VALUES),
    ),
  ],
);
