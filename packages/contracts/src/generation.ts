/**
 * Контракты локальной генерации изображений (Stage 19, ADR-065).
 *
 * Модуль описывает три разные сущности, и их нельзя смешивать:
 *
 * 1. **Реестр моделей** — записи о моделях, которыми студия рисует. У модели
 *    есть лицензионная цепочка: без неё сгенерированный материал нельзя было
 *    бы проверить по вопросу «можно ли это использовать».
 * 2. **Запрос генерации** — то, что просит пользователь: модель, промпт и
 *    параметры sampling'а.
 * 3. **Снимок генерации** — то, что backend кладёт в задачу и что worker
 *    исполняет. Снимок собирает сервер: клиент не может подменить workflow,
 *    модель, промпт, seed или адрес сервера.
 *
 * Публичный API не отдаёт абсолютные пути: для локальной модели достаточно
 * имени файла и адреса loopback-сервера.
 */
import { z } from 'zod';

import {
  COMMERCIAL_USE_STATUS_VALUES,
  GENERATION_MODEL_PROVIDER_VALUES,
  GENERATION_MODEL_STATUS_VALUES,
} from '@mig-studio/shared';

/** Категории материала, которые может создать генерация. */
export const GENERATION_ASSET_CATEGORY_VALUES = ['backgrounds', 'props'] as const;

/** Категория материала, создаваемого генерацией. */
export type GenerationAssetCategory = (typeof GENERATION_ASSET_CATEGORY_VALUES)[number];

/** Доступность локального файла чекпойнта. */
export const GENERATION_MODEL_AVAILABILITY_VALUES = ['available', 'missing', 'unknown'] as const;

/** Доступность локального файла чекпойнта. */
export type GenerationModelAvailability = (typeof GENERATION_MODEL_AVAILABILITY_VALUES)[number];

/** Модель генерации в ответе API. */
export const generationModelResponseSchema = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1).nullable(),
  name: z.string().min(1),
  provider: z.enum(GENERATION_MODEL_PROVIDER_VALUES),
  version: z.string().min(1),
  modelFileName: z.string().min(1),
  licenseId: z.string().min(1),
  licenseSummary: z.string().min(1),
  sourceUrl: z.string().min(1),
  commercialUseStatus: z.enum(COMMERCIAL_USE_STATUS_VALUES),
  status: z.enum(GENERATION_MODEL_STATUS_VALUES),
  /** Вычисленная доступность локального файла чекпойнта. */
  availability: z.enum(GENERATION_MODEL_AVAILABILITY_VALUES),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});

/** Модель генерации в ответе API. */
export type GenerationModelResponse = z.infer<typeof generationModelResponseSchema>;

/** Ответ на `GET .../generation/models`: список моделей. */
export const generationModelListResponseSchema = z.object({
  items: z.array(generationModelResponseSchema),
});

/** Ответ на `GET .../generation/models`: список моделей. */
export type GenerationModelListResponse = z.infer<typeof generationModelListResponseSchema>;

const boolQuerySchema = z.preprocess((value) => {
  if (value === undefined) return undefined;
  if (typeof value === 'boolean') return value;
  if (value === 'true') return true;
  if (value === 'false') return false;
  return value;
}, z.boolean().optional());

/** Параметры выборки реестра моделей. */
export const generationModelListQuerySchema = z.object({
  projectId: z.string().min(1).optional(),
  /** Если true и projectId задан, вернуть global + project-specific. */
  includeGlobal: boolQuerySchema,
  status: z.enum(GENERATION_MODEL_STATUS_VALUES).optional(),
});

/** Параметры выборки реестра моделей. */
export type GenerationModelListQuery = z.infer<typeof generationModelListQuerySchema>;

const generationModelNameSchema = z.string().trim().min(1).max(120).transform((value) => value.toLowerCase());
const generationModelVersionSchema = z.string().trim().min(1).max(60);
const safeCheckpointFileNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(255)
  .refine((value) => !value.includes('/') && !value.includes('\\') && !value.includes('..'), {
    message: 'Имя файла модели не должно содержать путь.',
  });

/** Тело регистрации модели генерации. */
export const generationModelCreateRequestSchema = z.object({
  projectId: z.string().min(1).nullable().optional(),
  name: generationModelNameSchema,
  provider: z.enum(GENERATION_MODEL_PROVIDER_VALUES).default('comfyui'),
  version: generationModelVersionSchema,
  modelFileName: safeCheckpointFileNameSchema,
  licenseId: z.string().trim().min(1).max(200),
  licenseSummary: z.string().trim().min(1).max(2_000),
  sourceUrl: z.string().trim().min(1).max(2_000),
  commercialUseStatus: z.enum(COMMERCIAL_USE_STATUS_VALUES),
  status: z.enum(GENERATION_MODEL_STATUS_VALUES).default('draft'),
});

/** Тело регистрации модели генерации. */
export type GenerationModelCreateRequest = z.infer<typeof generationModelCreateRequestSchema>;

/** Тело правки модели генерации. */
export const generationModelUpdateRequestSchema = z
  .object({
    name: generationModelNameSchema.optional(),
    version: generationModelVersionSchema.optional(),
    modelFileName: safeCheckpointFileNameSchema.optional(),
    licenseId: z.string().trim().min(1).max(200).optional(),
    licenseSummary: z.string().trim().min(1).max(2_000).optional(),
    sourceUrl: z.string().trim().min(1).max(2_000).optional(),
    commercialUseStatus: z.enum(COMMERCIAL_USE_STATUS_VALUES).optional(),
    status: z.enum(GENERATION_MODEL_STATUS_VALUES).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Нужно передать хотя бы одно поле для обновления.',
  });

/** Тело правки модели генерации. */
export type GenerationModelUpdateRequest = z.infer<typeof generationModelUpdateRequestSchema>;

/** Ответ на действие над моделью генерации. */
export const generationModelActionResponseSchema = z.object({
  id: z.string().min(1),
  status: z.enum(GENERATION_MODEL_STATUS_VALUES),
});

/** Ответ на действие над моделью генерации. */
export type GenerationModelActionResponse = z.infer<typeof generationModelActionResponseSchema>;

/**
 * Состояние локального сервера генерации.
 *
 * `endpoint` всегда loopback: студия не обращается к облачным сервисам, и это
 * техническая гарантия, а не обещание.
 */
export const generationStatusResponseSchema = z.object({
  available: z.boolean(),
  endpoint: z.string().min(1),
  version: z.string().nullable(),
  /** Причина недоступности: `not_configured`, `not_reachable`, `timeout`, `http_error`. */
  reason: z.string().nullable(),
  /** Задана ли директория установки ComfyUI. */
  rootConfigured: z.boolean(),
  /** Локальные чекпойнты ComfyUI, найденные в каталоге модели. */
  checkpoints: z.array(z.string().min(1)),
  checkedAt: z.string().nullable(),
});

/** Состояние локального сервера генерации. */
export type GenerationStatusResponse = z.infer<typeof generationStatusResponseSchema>;

/**
 * Настройки локального сервера генерации.
 *
 * `endpoint` и `root` приходят из `app_settings.tool_paths`; переменные
 * окружения имеют приоритет над настройками, поэтому записанное значение
 * может не совпадать с тем, что реально использует сервер. Пользователь
 * видит текущее вычисленное значение.
 */
export const generationSettingsResponseSchema = z.object({
  /** Адрес локального сервера; `null` — используется значение по умолчанию. */
  endpoint: z.string().nullable(),
  /** Каталог установки ComfyUI; `null` — каталог не задан. */
  root: z.string().nullable(),
});

/** Настройки локального сервера генерации. */
export type GenerationSettingsResponse = z.infer<typeof generationSettingsResponseSchema>;

/**
 * Тело постановки генерации изображения.
 *
 * Схема строгая: клиент не может прислать служебные поля снимка (`endpoint`,
 * `modelFileName`, `workflow`). Такая попытка отклоняется сразу, а не
 * молча игнорируется — иначе пользователь считал бы, что подменил модель или
 * адрес сервера.
 */
export const imageGenerationRequestSchema = z
  .object({
    modelId: z.string().min(1),
    prompt: z.string().trim().min(1).max(4_000),
    negativePrompt: z.string().trim().max(4_000).default(''),
    width: z.number().int().min(64).max(2_048).default(1_024),
    height: z.number().int().min(64).max(2_048).default(1_024),
    steps: z.number().int().min(1).max(150).default(20),
    cfg: z.number().min(0).max(30).default(7),
    /** Seed; `null` — студия выбирает его сама и фиксирует в снимке. */
    seed: z.number().int().min(0).max(4_294_967_295).nullable().default(null),
    samplerName: z.string().trim().min(1).max(64).default('euler'),
    scheduler: z.string().trim().min(1).max(64).default('normal'),
    category: z.enum(GENERATION_ASSET_CATEGORY_VALUES).default('backgrounds'),
    name: z.string().trim().min(1).max(120),
    description: z.string().trim().max(500).default(''),
  })
  .strict();

/** Тело постановки генерации изображения. */
export type ImageGenerationRequest = z.infer<typeof imageGenerationRequestSchema>;

/** Ответ на постановку генерации изображения. */
export const imageGenerationResponseSchema = z.object({
  jobId: z.string().min(1),
  status: z.string().min(1),
  /** Ширина и высота фактически заказанного кадра (кратно 8). */
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  seed: z.number().int().nonnegative(),
});

/** Ответ на постановку генерации изображения. */
export type ImageGenerationResponse = z.infer<typeof imageGenerationResponseSchema>;

/**
 * Снимок генерации, который backend кладёт в задачу.
 *
 * Схема строгая: worker не принимает лишние поля и не подставляет значения
 * по умолчанию. Всё, что влияет на картинку, приходит из backend'а.
 */
export const imageGenerationSnapshotSchema = z
  .object({
    version: z.literal(1),
    projectId: z.string().min(1),
    /** Loopback-адрес локального сервера ComfyUI. */
    endpoint: z.string().min(1),
    modelFileName: z.string().min(1),
    modelName: z.string().min(1),
    modelVersion: z.string().min(1),
    licenseId: z.string().min(1),
    licenseSummary: z.string().min(1),
    commercialUseStatus: z.enum(COMMERCIAL_USE_STATUS_VALUES),
    prompt: z.string().min(1),
    negativePrompt: z.string(),
    width: z.number().int().positive(),
    height: z.number().int().positive(),
    steps: z.number().int().min(1).max(150),
    cfg: z.number().min(0).max(30),
    seed: z.number().int().nonnegative(),
    samplerName: z.string().min(1),
    scheduler: z.string().min(1),
    category: z.enum(GENERATION_ASSET_CATEGORY_VALUES),
    assetName: z.string().min(1),
    description: z.string(),
    /** Префикс имени файла результата внутри temp-каталога попытки. */
    filePrefix: z.string().min(1),
    /** Дедлайн ожидания результата, миллисекунды. */
    timeoutMs: z.number().int().positive(),
  })
  .strict();

/** Снимок генерации, который backend кладёт в задачу. */
export type ImageGenerationSnapshot = z.infer<typeof imageGenerationSnapshotSchema>;

/** Сгенерированный материал в списке задач генерации. */
export const generationImageResponseSchema = z.object({
  jobId: z.string().min(1),
  status: z.string().min(1),
  modelName: z.string().min(1),
  prompt: z.string().min(1),
  category: z.enum(GENERATION_ASSET_CATEGORY_VALUES),
  assetName: z.string().min(1),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  seed: z.number().int().nonnegative(),
  /** Идентификатор материала в каталоге; `null` — материал ещё не создан. */
  assetId: z.string().min(1).nullable(),
  errorCode: z.string().min(1).nullable(),
  errorMessage: z.string().nullable(),
  createdAt: z.string().min(1),
  finishedAt: z.string().nullable(),
});

/** Сгенерированный материал в списке задач генерации. */
export type GenerationImageResponse = z.infer<typeof generationImageResponseSchema>;

/** Ответ на `GET .../generation/images`: задачи генерации и их результаты. */
export const generationImageListResponseSchema = z.object({
  items: z.array(generationImageResponseSchema),
});

/** Ответ на `GET .../generation/images`: задачи генерации и их результаты. */
export type GenerationImageListResponse = z.infer<typeof generationImageListResponseSchema>;
