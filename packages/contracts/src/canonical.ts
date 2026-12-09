/**
 * Контракты домена canonical workflow.
 *
 * Канонический материал — отдельный уровень доверия поверх Asset Manager:
 * сущность `canonical_assets` описывает материал персонажа одного вида (`kind`),
 * а неизменяемая версия `canonical_asset_versions` фиксирует конкретный файл
 * с его checksum (`docs/ARCHITECTURE.md` §9.1).
 *
 * Наружу не выдаётся абсолютный путь: только относительный путь внутри storage
 * и идентификатор версии для выдачи содержимого.
 */
import { z } from 'zod';

import { APPROVAL_STATUS_VALUES, CANONICAL_KIND_VALUES } from '@mig-studio/shared';

/** Тело создания канонической версии из ассета проекта. */
export const canonicalVersionCreateRequestSchema = z.object({
  /** Ассет проекта, из которого создаётся версия. */
  assetId: z.uuid(),
  /** Вид канонического материала. */
  kind: z.enum(CANONICAL_KIND_VALUES),
  /** Отображаемое имя материала. По умолчанию — имя ассета-источника. */
  name: z.string().trim().min(1).max(120).optional(),
  /** Подтверждение замены ранее утверждённого материала. */
  confirmReplacement: z.boolean().optional(),
  /** Причина замены: обязательна, если утверждённая версия уже существует. */
  replacementReason: z.string().trim().min(1).max(1_000).optional(),
});

/** Тело создания канонической версии из ассета проекта. */
export type CanonicalVersionCreateRequest = z.infer<typeof canonicalVersionCreateRequestSchema>;

/**
 * Тело решения по версии: отклонение, архивирование или восстановление.
 *
 * Причина необязательна: она записывается в журнал действий, когда указана.
 */
export const canonicalVersionDecisionRequestSchema = z.object({
  /** Причина решения: сохраняется в `audit_logs`. */
  reason: z.string().trim().min(1).max(1_000).optional(),
});

/** Тело решения по версии: отклонение, архивирование или восстановление. */
export type CanonicalVersionDecisionRequest = z.infer<typeof canonicalVersionDecisionRequestSchema>;

/** Неизменяемая версия канонического материала в ответе API. */
export const canonicalVersionResponseSchema = z.object({
  id: z.string().min(1),
  canonicalAssetId: z.string().min(1),
  /** Порядковый номер версии внутри канонического материала. */
  versionNumber: z.number().int().positive(),
  /** Исходное имя файла, заданное пользователем. */
  originalFilename: z.string().min(1),
  /** Относительный путь файла версии внутри storage root. */
  storedPath: z.string().min(1),
  /** MIME-тип, определённый по magic bytes при импорте ассета-источника. */
  mimeType: z.string().min(1),
  sizeBytes: z.number().int().nonnegative(),
  checksumSha256: z.string().length(64),
  status: z.enum(APPROVAL_STATUS_VALUES),
  /** Причина замены ранее утверждённого материала. */
  replacementReason: z.string().nullable(),
  createdBy: z.string().min(1),
  /** Ассет каталога, представляющий эту версию (projection-строка). */
  assetId: z.string().min(1),
  createdAt: z.string().min(1),
  submittedAt: z.string().nullable(),
  approvedAt: z.string().nullable(),
  archivedAt: z.string().nullable(),
});

/** Неизменяемая версия канонического материала в ответе API. */
export type CanonicalVersionResponse = z.infer<typeof canonicalVersionResponseSchema>;

/** Канонический материал персонажа в ответе API. */
export const canonicalAssetResponseSchema = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  characterId: z.string().min(1),
  /** Имя персонажа-владельца для отображения. */
  characterName: z.string().min(1),
  kind: z.enum(CANONICAL_KIND_VALUES),
  name: z.string().min(1),
  description: z.string(),
  /**
   * Статус материала.
   *
   * Значение ведёт база данных: `canonical_assets.status` — денормализованный кэш,
   * который пересчитывают триггеры `trg_canonical_version_*` (ADR-029).
   */
  status: z.enum(APPROVAL_STATUS_VALUES),
  /** Утверждённая версия материала, если она есть. */
  approvedVersionId: z.string().nullable(),
  /** Полная история версий: от новых к старым. */
  versions: z.array(canonicalVersionResponseSchema),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});

/** Канонический материал персонажа в ответе API. */
export type CanonicalAssetResponse = z.infer<typeof canonicalAssetResponseSchema>;

/** Ответ на `GET /projects/:projectId/canonical-assets`: список материалов. */
export const canonicalAssetListResponseSchema = z.array(canonicalAssetResponseSchema);

/** Ответ на `GET /projects/:projectId/canonical-assets`: список материалов. */
export type CanonicalAssetListResponse = z.infer<typeof canonicalAssetListResponseSchema>;

/** Ответ на решение по версии канонического материала. */
export const canonicalVersionActionResponseSchema = z.object({
  canonicalAssetId: z.string().min(1),
  versionId: z.string().min(1),
  status: z.enum(APPROVAL_STATUS_VALUES),
  /**
   * Версия, вытесненная утверждением новой.
   *
   * `null` — утверждение не вытесняло прежнюю версию.
   */
  archivedVersionId: z.string().nullable(),
});

/** Ответ на решение по версии канонического материала. */
export type CanonicalVersionActionResponse = z.infer<typeof canonicalVersionActionResponseSchema>;
