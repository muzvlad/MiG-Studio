/**
 * Контракты voice-моделей (Stage 9, ADR-036).
 *
 * Публичный API не отдаёт абсолютные пути. Для локальной модели достаточно
 * метки каталога и имени файла; доступность вычисляется на backend.
 */
import { z } from 'zod';

import {
  COMMERCIAL_USE_STATUS_VALUES,
  VOICE_MODEL_PROVIDER_VALUES,
  VOICE_MODEL_STATUS_VALUES,
} from '@mig-studio/shared';

export const voiceModelResponseSchema = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1).nullable(),
  name: z.string().min(1),
  provider: z.enum(VOICE_MODEL_PROVIDER_VALUES),
  language: z.string().min(1),
  version: z.string().min(1),
  modelFileName: z.string().min(1),
  voicesRootLabel: z.string().min(1),
  modelCardAssetId: z.string().min(1),
  datasetLicense: z.string().min(1),
  baseModel: z.string().min(1),
  trainingChain: z.record(z.string(), z.unknown()),
  commercialUseStatus: z.enum(COMMERCIAL_USE_STATUS_VALUES),
  status: z.enum(VOICE_MODEL_STATUS_VALUES),
  /** Вычисленная доступность локального файла модели. */
  availability: z.enum(['available', 'missing']),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});

export type VoiceModelResponse = z.infer<typeof voiceModelResponseSchema>;

export const voiceModelListResponseSchema = z.object({
  items: z.array(voiceModelResponseSchema),
});

export type VoiceModelListResponse = z.infer<typeof voiceModelListResponseSchema>;

const boolQuerySchema = z.preprocess((value) => {
  if (value === undefined) return undefined;
  if (typeof value === 'boolean') return value;
  if (value === 'true') return true;
  if (value === 'false') return false;
  return value;
}, z.boolean().optional());

export const voiceModelListQuerySchema = z.object({
  projectId: z.string().min(1).optional(),
  /** Если true и projectId задан, вернуть global + project-specific. */
  includeGlobal: boolQuerySchema,
  status: z.enum(VOICE_MODEL_STATUS_VALUES).optional(),
});

export type VoiceModelListQuery = z.infer<typeof voiceModelListQuerySchema>;

const voiceModelNameSchema = z.string().trim().min(1).max(120).transform((v) => v.toLowerCase());
const voiceModelVersionSchema = z.string().trim().min(1).max(60);
const voiceModelLanguageSchema = z.string().trim().min(2).max(32);
const safeFileNameSchema = z.string().trim().min(1).max(255).refine((v) => !v.includes('/') && !v.includes('\\') && !v.includes('..'), {
  message: 'Имя файла модели не должно содержать путь.',
});
const rootLabelSchema = z.string().trim().min(1).max(120).refine((v) => !v.includes('/') && !v.includes('\\') && !v.includes('..'), {
  message: 'Метка каталога голосов не должна содержать путь.',
});

export const voiceModelCreateRequestSchema = z.object({
  projectId: z.string().min(1).nullable().optional(),
  name: voiceModelNameSchema,
  provider: z.enum(VOICE_MODEL_PROVIDER_VALUES).default('piper'),
  language: voiceModelLanguageSchema,
  version: voiceModelVersionSchema,
  modelFileName: safeFileNameSchema,
  voicesRootLabel: rootLabelSchema.default('default'),
  modelCardAssetId: z.string().min(1),
  datasetLicense: z.string().trim().min(1).max(200),
  baseModel: z.string().trim().min(1).max(200),
  trainingChain: z.record(z.string(), z.unknown()).default({}),
  commercialUseStatus: z.enum(COMMERCIAL_USE_STATUS_VALUES),
  status: z.enum(VOICE_MODEL_STATUS_VALUES).default('draft'),
});

export type VoiceModelCreateRequest = z.infer<typeof voiceModelCreateRequestSchema>;

export const voiceModelUpdateRequestSchema = z.object({
  name: voiceModelNameSchema.optional(),
  language: voiceModelLanguageSchema.optional(),
  version: voiceModelVersionSchema.optional(),
  modelFileName: safeFileNameSchema.optional(),
  voicesRootLabel: rootLabelSchema.optional(),
  modelCardAssetId: z.string().min(1).optional(),
  datasetLicense: z.string().trim().min(1).max(200).optional(),
  baseModel: z.string().trim().min(1).max(200).optional(),
  trainingChain: z.record(z.string(), z.unknown()).optional(),
  commercialUseStatus: z.enum(COMMERCIAL_USE_STATUS_VALUES).optional(),
  status: z.enum(VOICE_MODEL_STATUS_VALUES).optional(),
}).refine((value) => Object.keys(value).length > 0, {
  message: 'Нужно передать хотя бы одно поле для обновления.',
});

export type VoiceModelUpdateRequest = z.infer<typeof voiceModelUpdateRequestSchema>;
