/**
 * Контракты журнала восстанавливаемого удаления (карантин).
 *
 * Операция удаления — единственный источник истины о том, что именно удаляется
 * и что с этим можно сделать: восстановить или окончательно удалить
 * (`docs/DATABASE_SCHEMA.md` §4.20, §4.22, §6.11).
 *
 * Построчный манифест наружу не отдаётся целиком: в ответе — счётчики и
 * состояние операции, а состав удалённого подтверждается digest'ом манифеста в
 * `audit_logs`.
 */
import { z } from 'zod';

import {
  DELETION_ENTITY_TYPE_VALUES,
  DELETION_MOVE_STATE_VALUES,
  DELETION_SCOPE_VALUES,
  DELETION_STATE_VALUES,
} from '@mig-studio/shared';

/** Состояние операции удаления в ответе API. */
export const deletionStateSchema = z.enum(DELETION_STATE_VALUES);

/** Состояние операции удаления в ответе API. */
export type DeletionState = z.infer<typeof deletionStateSchema>;

/** Запись манифеста в ответе API. */
export const deletionManifestEntrySchema = z.object({
  relativePath: z.string().min(1),
  sizeBytes: z.number().int().nonnegative(),
  checksumSha256: z.string().length(64),
  moveState: z.enum(DELETION_MOVE_STATE_VALUES),
  movedAt: z.string().min(1).nullable(),
  verifiedAt: z.string().min(1).nullable(),
});

/** Запись манифеста в ответе API. */
export type DeletionManifestEntry = z.infer<typeof deletionManifestEntrySchema>;

/** Операция удаления в ответе API. */
export const deletionOperationResponseSchema = z.object({
  id: z.string().min(1),
  entityType: z.enum(DELETION_ENTITY_TYPE_VALUES),
  entityId: z.string().min(1),
  /**
   * Человекочитаемая подпись удалённой сущности.
   *
   * Берётся из снимка metadata: журнал должен показывать, что именно удалено,
   * а не только идентификатор.
   */
  entityLabel: z.string().min(1),
  scope: z.enum(DELETION_SCOPE_VALUES),
  /** Относительный путь корня удаляемого содержимого. */
  rootPath: z.string().min(1),
  /** Относительный путь каталога карантина операции. */
  quarantineRootPath: z.string().min(1),
  state: deletionStateSchema,
  manifestEntryCount: z.number().int().positive(),
  totalBytes: z.number().int().nonnegative(),
  errorCode: z.string().min(1).nullable(),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});

/** Операция удаления в ответе API. */
export type DeletionOperationResponse = z.infer<typeof deletionOperationResponseSchema>;

/** Ответ на `GET /deletion-operations`: список операций карантина. */
export const deletionOperationListResponseSchema = z.object({
  items: z.array(deletionOperationResponseSchema),
});

/** Ответ на `GET /deletion-operations`: список операций карантина. */
export type DeletionOperationListResponse = z.infer<typeof deletionOperationListResponseSchema>;

/** Ответ на `GET /deletion-operations/:operationId`: операция с манифестом. */
export const deletionOperationDetailResponseSchema = deletionOperationResponseSchema.extend({
  manifest: z.array(deletionManifestEntrySchema),
});

/** Ответ на `GET /deletion-operations/:operationId`: операция с манифестом. */
export type DeletionOperationDetailResponse = z.infer<typeof deletionOperationDetailResponseSchema>;

/** Результат восстановления или очистки операции. */
export const deletionActionResponseSchema = z.object({
  operationId: z.string().min(1),
  outcome: z.enum(['restored', 'completed']),
  restoredAssetCount: z.number().int().nonnegative(),
});

/** Результат восстановления или очистки операции. */
export type DeletionActionResponse = z.infer<typeof deletionActionResponseSchema>;

/** Ответ на `POST /deletion-operations/cleanup`: отчёт плановой очистки. */
export const deletionCleanupResponseSchema = z.object({
  processedOperationIds: z.array(z.string().min(1)),
  /** Операции, пропущенные без очистки: срок хранения ещё не истёк. */
  skippedOperationIds: z.array(z.string().min(1)).default([]),
  /** Операции, очистка которых завершилась ошибкой. */
  failedOperationIds: z.array(z.string().min(1)).default([]),
  /** Коды причин ошибок очистки: идентификатор операции → код ошибки. */
  failureCodes: z.record(z.string(), z.string()).default({}),
  /** `true` — срок хранения не подтверждён, автоочистка не выполняется. */
  retentionPolicyConfigured: z.boolean(),
});

/** Ответ на `POST /deletion-operations/cleanup`: отчёт плановой очистки. */
export type DeletionCleanupResponse = z.infer<typeof deletionCleanupResponseSchema>;
