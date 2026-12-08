/**
 * Контракты домена проекта: проект, Production Settings и Output Profiles.
 *
 * Контракт описывает форму входа и выхода, но не доменные правила: связь роли
 * профиля с соотношением сторон, неизменность master-холста и сверка растра
 * master-профиля с Production Settings проверяются сервисом и возвращают
 * собственные коды ошибок (ADR-032, ADR-044).
 */
import { z } from 'zod';

import {
  OUTPUT_PROFILE_ASPECT_RATIO_VALUES,
  OUTPUT_PROFILE_CODEC_VALUES,
  OUTPUT_PROFILE_CONTAINER_VALUES,
  OUTPUT_PROFILE_ROLE_VALUES,
  OUTPUT_PROFILE_STATUS_VALUES,
  PROJECT_STATUS_VALUES,
  REFRAME_POLICY_VALUES,
  SUBTITLE_MODE_VALUES,
} from '@mig-studio/shared';

/** Идентификатор сущности домена. */
export const entityIdSchema = z.uuid();

/** Положительное чётное число: растр кадра и разрешение профиля. */
const positiveEvenNumberSchema = z
  .number()
  .int()
  .positive()
  .refine((value) => value % 2 === 0, { message: 'Значение должно быть чётным.' });

/** Тело создания проекта. */
export const projectCreateRequestSchema = z.object({
  name: z.string().trim().min(1).max(200),
  description: z.string().max(10_000).optional(),
});

/** Тело создания проекта. */
export type ProjectCreateRequest = z.infer<typeof projectCreateRequestSchema>;

/** Тело частичного обновления проекта. */
export const projectUpdateRequestSchema = z
  .object({
    name: z.string().trim().min(1).max(200).optional(),
    description: z.string().max(10_000).optional(),
  })
  .refine((body) => body.name !== undefined || body.description !== undefined, {
    message: 'Не передано ни одно поле для обновления.',
  });

/** Тело частичного обновления проекта. */
export type ProjectUpdateRequest = z.infer<typeof projectUpdateRequestSchema>;

/** Проект в ответе API. */
export const projectResponseSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  description: z.string(),
  status: z.enum(PROJECT_STATUS_VALUES),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});

/** Проект в ответе API. */
export type ProjectResponse = z.infer<typeof projectResponseSchema>;

/** Ответ на `GET /projects`: список проектов. */
export const projectListResponseSchema = z.array(projectResponseSchema);

/** Ответ на `GET /projects`: список проектов. */
export type ProjectListResponse = z.infer<typeof projectListResponseSchema>;

/**
 * Тело обновления Production Settings.
 *
 * `masterWidth`, `masterHeight` и `masterAspectRatio` принимаются syntactically:
 * доменное правило ADR-044 отклоняет их с `409 MASTER_FORMAT_IMMUTABLE` и
 * `409 MASTER_ASPECT_RATIO_NOT_ALLOWED`, а не с общей ошибкой валидации.
 */
export const productionSettingsUpdateRequestSchema = z
  .object({
    fps: z.number().int().positive().max(240).optional(),
    masterWidth: positiveEvenNumberSchema.optional(),
    masterHeight: positiveEvenNumberSchema.optional(),
    masterAspectRatio: z.string().trim().min(1).max(16).optional(),
    renderSettings: z.record(z.string(), z.unknown()).optional(),
    exportSettings: z.record(z.string(), z.unknown()).optional(),
    productionSettings: z.record(z.string(), z.unknown()).optional(),
  })
  .refine(
    (body) =>
      body.fps !== undefined ||
      body.masterWidth !== undefined ||
      body.masterHeight !== undefined ||
      body.masterAspectRatio !== undefined ||
      body.renderSettings !== undefined ||
      body.exportSettings !== undefined ||
      body.productionSettings !== undefined,
    { message: 'Не передано ни одно поле для обновления.' },
  );

/** Тело обновления Production Settings. */
export type ProductionSettingsUpdateRequest = z.infer<
  typeof productionSettingsUpdateRequestSchema
>;

/** Production Settings в ответе API. */
export const productionSettingsResponseSchema = z.object({
  projectId: z.string().min(1),
  fps: z.number().int().positive(),
  masterWidth: z.number().int().positive(),
  masterHeight: z.number().int().positive(),
  masterAspectRatio: z.string().min(1),
  renderSettings: z.record(z.string(), z.unknown()),
  exportSettings: z.record(z.string(), z.unknown()),
  productionSettings: z.record(z.string(), z.unknown()),
  updatedAt: z.string().min(1),
});

/** Production Settings в ответе API. */
export type ProductionSettingsResponse = z.infer<typeof productionSettingsResponseSchema>;

/** Настройки субтитров профиля выдачи. */
export const subtitleSettingsSchema = z.object({
  mode: z.enum(SUBTITLE_MODE_VALUES),
  fontFamily: z.string().trim().min(1).max(200),
  fontSizePx: z.number().int().positive().max(1000),
  marginPx: z.number().int().nonnegative().max(1000),
  language: z.string().trim().min(1).max(32),
});

/** Настройки субтитров профиля выдачи. */
export type SubtitleSettings = z.infer<typeof subtitleSettingsSchema>;

/** Safe area профиля выдачи: доли кадра. */
export const safeAreaSchema = z.object({
  top: z.number().min(0).max(1),
  bottom: z.number().min(0).max(1),
  left: z.number().min(0).max(1),
  right: z.number().min(0).max(1),
});

/** Safe area профиля выдачи: доли кадра. */
export type SafeArea = z.infer<typeof safeAreaSchema>;

/** Политика перекадрирования профиля выдачи. */
export const reframePolicySchema = z.object({
  policy: z.enum(REFRAME_POLICY_VALUES),
  safeArea: safeAreaSchema,
});

/** Политика перекадрирования профиля выдачи. */
export type ReframePolicy = z.infer<typeof reframePolicySchema>;

/** Тело создания профиля выдачи. */
export const outputProfileCreateRequestSchema = z.object({
  role: z.enum(OUTPUT_PROFILE_ROLE_VALUES),
  name: z.string().trim().min(1).max(200),
  aspectRatio: z.string().trim().min(1).max(16),
  width: positiveEvenNumberSchema,
  height: positiveEvenNumberSchema,
  exportContainer: z.enum(OUTPUT_PROFILE_CONTAINER_VALUES),
  codec: z.enum(OUTPUT_PROFILE_CODEC_VALUES),
  bitrate: z.string().regex(/^\d+(\.\d+)?[kKmM]$/),
  subtitleSettings: subtitleSettingsSchema,
  reframePolicy: reframePolicySchema,
});

/** Тело создания профиля выдачи. */
export type OutputProfileCreateRequest = z.infer<typeof outputProfileCreateRequestSchema>;

/**
 * Тело частичного обновления профиля выдачи.
 *
 * Роль профиля не меняется: она определяет допустимое соотношение сторон и
 * владельца рабочего холста, поэтому смена роли — создание нового профиля.
 */
export const outputProfileUpdateRequestSchema = z
  .object({
    name: z.string().trim().min(1).max(200).optional(),
    aspectRatio: z.string().trim().min(1).max(16).optional(),
    width: positiveEvenNumberSchema.optional(),
    height: positiveEvenNumberSchema.optional(),
    exportContainer: z.enum(OUTPUT_PROFILE_CONTAINER_VALUES).optional(),
    codec: z.enum(OUTPUT_PROFILE_CODEC_VALUES).optional(),
    bitrate: z.string().regex(/^\d+(\.\d+)?[kKmM]$/).optional(),
    subtitleSettings: subtitleSettingsSchema.optional(),
    reframePolicy: reframePolicySchema.optional(),
  })
  .refine(
    (body) =>
      body.name !== undefined ||
      body.aspectRatio !== undefined ||
      body.width !== undefined ||
      body.height !== undefined ||
      body.exportContainer !== undefined ||
      body.codec !== undefined ||
      body.bitrate !== undefined ||
      body.subtitleSettings !== undefined ||
      body.reframePolicy !== undefined,
    { message: 'Не передано ни одно поле для обновления.' },
  );

/** Тело частичного обновления профиля выдачи. */
export type OutputProfileUpdateRequest = z.infer<typeof outputProfileUpdateRequestSchema>;

/** Профиль выдачи в ответе API. */
export const outputProfileResponseSchema = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  role: z.enum(OUTPUT_PROFILE_ROLE_VALUES),
  name: z.string().min(1),
  aspectRatio: z.enum(OUTPUT_PROFILE_ASPECT_RATIO_VALUES),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  exportContainer: z.enum(OUTPUT_PROFILE_CONTAINER_VALUES),
  codec: z.enum(OUTPUT_PROFILE_CODEC_VALUES),
  bitrate: z.string().min(1),
  subtitleSettings: subtitleSettingsSchema,
  reframePolicy: reframePolicySchema,
  revision: z.number().int().min(1),
  status: z.enum(OUTPUT_PROFILE_STATUS_VALUES),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});

/** Профиль выдачи в ответе API. */
export type OutputProfileResponse = z.infer<typeof outputProfileResponseSchema>;

/** Ответ на `GET /projects/:projectId/output-profiles`: список профилей. */
export const outputProfileListResponseSchema = z.array(outputProfileResponseSchema);

/** Ответ на `GET /projects/:projectId/output-profiles`: список профилей. */
export type OutputProfileListResponse = z.infer<typeof outputProfileListResponseSchema>;
