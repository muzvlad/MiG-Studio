/**
 * Контракты домена ассетов: каталог материалов, импорт, связи и версии.
 *
 * Ассет принадлежит ровно одному проекту и может быть дополнительно связан с
 * эпизодом и сценами. Связь с эпизодом не определяет владение: при удалении
 * эпизода ассет остаётся в библиотеке (`docs/ARCHITECTURE.md` §8.1).
 *
 * Путь файла наружу не выдаётся: в ответе только относительный путь внутри
 * storage и идентификатор для выдачи содержимого.
 */
import { z } from 'zod';

import { APPROVAL_STATUS_VALUES, ASSET_CATEGORY_VALUES } from '@mig-studio/shared';

/**
 * Целое число из query-строки.
 *
 * Query-строка всегда приходит строкой, а числовые параметры выборки
 * (`limit`, `offset`) приводятся к числу на границе контракта.
 */
const intQuerySchema = z.preprocess((value) => {
  if (value === undefined || value === '') {
    return undefined;
  }
  if (typeof value === 'number') {
    return value;
  }
  if (typeof value === 'string') {
    const parsed = Number(value);
    return Number.isInteger(parsed) ? parsed : value;
  }
  return value;
}, z.number().int().optional());

/** Фильтры выборки ассетов проекта. */
export const assetListQuerySchema = z.object({
  category: z.enum(ASSET_CATEGORY_VALUES).optional(),
  status: z.enum(APPROVAL_STATUS_VALUES).optional(),
  episodeId: z.uuid().optional(),
  search: z.string().trim().min(1).max(200).optional(),
  /** Максимальное число ассетов в ответе. */
  limit: intQuerySchema.pipe(z.number().int().min(1).max(500).optional()),
  /** Число пропускаемых ассетов. */
  offset: intQuerySchema.pipe(z.number().int().min(0).optional()),
});

/** Фильтры выборки ассетов проекта. */
export type AssetListQuery = z.infer<typeof assetListQuerySchema>;

/**
 * Параметры импорта ассетов.
 *
 * Передаются в query-строке: multipart-поля не используются, иначе их порядок
 * относительно файлов влиял бы на результат импорта.
 */
export const assetImportQuerySchema = z.object({
  category: z.enum(ASSET_CATEGORY_VALUES).optional(),
  episodeId: z.uuid().optional(),
  description: z.string().trim().max(1_000).optional(),
});

/** Параметры импорта ассетов. */
export type AssetImportQuery = z.infer<typeof assetImportQuerySchema>;

/** Ассет в ответе API. */
export const assetResponseSchema = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  episodeId: z.string().min(1).nullable(),
  name: z.string().min(1),
  category: z.enum(ASSET_CATEGORY_VALUES),
  description: z.string(),
  /** Относительный путь файла внутри storage root. */
  storedPath: z.string().min(1),
  /** MIME-тип, определённый по magic bytes, а не по заявлению клиента. */
  mimeType: z.string().min(1),
  sizeBytes: z.number().int().nonnegative(),
  checksumSha256: z.string().length(64),
  status: z.enum(APPROVAL_STATUS_VALUES),
  isCanonical: z.boolean(),
  /** Привязка к канонической версии: `null` у обычного ассета. */
  canonicalVersionId: z.string().min(1).nullable(),
  /** Ревизия, которую этот ассет заменяет. */
  supersedesAssetId: z.string().min(1).nullable(),
  /** Ревизия, которая заменила этот ассет. */
  supersededByAssetId: z.string().min(1).nullable(),
  /** Идентификаторы сцен, использующих ассет. */
  sceneIds: z.array(z.string().min(1)),
  metadata: z.record(z.string(), z.unknown()),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});

/** Ассет в ответе API. */
export type AssetResponse = z.infer<typeof assetResponseSchema>;

/** Ответ на `GET /projects/:projectId/assets`: список ассетов. */
export const assetListResponseSchema = z.array(assetResponseSchema);

/** Ответ на `GET /projects/:projectId/assets`: список ассетов. */
export type AssetListResponse = z.infer<typeof assetListResponseSchema>;

/** Тело частичного обновления ассета. */
export const assetUpdateRequestSchema = z
  .object({
    name: z.string().trim().min(1).max(200).optional(),
    category: z.enum(ASSET_CATEGORY_VALUES).optional(),
    description: z.string().max(10_000).optional(),
    status: z.enum(APPROVAL_STATUS_VALUES).optional(),
    episodeId: z.uuid().nullable().optional(),
    supersedesAssetId: z.uuid().nullable().optional(),
    metadata: z.record(z.string(), z.unknown()).optional(),
  })
  .refine((body) => Object.keys(body).length > 0, {
    message: 'Не передано ни одно поле для обновления.',
  });

/** Тело частичного обновления ассета. */
export type AssetUpdateRequest = z.infer<typeof assetUpdateRequestSchema>;

/** Тело связывания ассета со сценой. */
export const assetSceneLinkRequestSchema = z.object({
  sceneId: z.uuid(),
  purpose: z.string().trim().max(200).optional(),
});

/** Тело связывания ассета со сценой. */
export type AssetSceneLinkRequest = z.infer<typeof assetSceneLinkRequestSchema>;

/** Результат импорта одного файла. */
export const assetImportResultSchema = z.object({
  asset: assetResponseSchema,
  /** `true` — файл с таким SHA-256 уже был в проекте, создан существующий ассет. */
  duplicate: z.boolean(),
});

/** Результат импорта одного файла. */
export type AssetImportResult = z.infer<typeof assetImportResultSchema>;

/** Ответ на `POST /projects/:projectId/assets/import`. */
export const assetImportResponseSchema = z.object({
  items: z.array(assetImportResultSchema),
  /** Суммарный размер принятых файлов в байтах. */
  totalBytes: z.number().int().nonnegative(),
});

/** Ответ на `POST /projects/:projectId/assets/import`. */
export type AssetImportResponse = z.infer<typeof assetImportResponseSchema>;

/** Лимиты импорта, действующие в студии. */
export const assetImportLimitsSchema = z.object({
  maxFileBytes: z.number().int().positive(),
  maxBatchBytes: z.number().int().positive(),
});

/** Лимиты импорта, действующие в студии. */
export type AssetImportLimits = z.infer<typeof assetImportLimitsSchema>;
