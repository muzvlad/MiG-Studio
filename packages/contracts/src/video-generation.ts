/**
 * Контракты локальной генерации видео (SPEC-012, Wan 2.2 TI2V-5B).
 *
 * Модуль описывает четыре разные сущности, и их нельзя смешивать:
 *
 * 1. **Реестр видеомоделей** — записи о наборах файлов локального видеодвижка.
 *    Набор состоит из трёх компонентов (модель диффузии, текстовый энкодер,
 *    VAE), и каждый компонент проверяется по размеру и SHA-256: недокачанный
 *    файл ComfyUI принимает в очередь и падает уже на середине генерации.
 * 2. **Запрос генерации** — то, что просит пользователь: модель, сцену,
 *    ключевой кадр, промпт и профиль.
 * 3. **Снимок генерации** — то, что backend кладёт в задачу и что worker
 *    исполняет. Снимок собирает сервер: клиент не может подменить workflow,
 *    файлы модели, промпт, seed, разрешение или адрес сервера.
 * 4. **Вариант видео** — готовый клип с решением пользователя: принят или
 *    отклонён.
 *
 * Публичный API не отдаёт абсолютные пути: для локальной модели достаточно
 * имени файла и адреса loopback-сервера.
 */
import { z } from 'zod';

import {
  COMMERCIAL_USE_STATUS_VALUES,
  VIDEO_GENERATION_MODE_VALUES,
  VIDEO_GENERATION_PROFILE_VALUES,
  VIDEO_MODEL_PROVIDER_VALUES,
  VIDEO_MODEL_STATUS_VALUES,
  VIDEO_VARIANT_DECISION_VALUES,
} from '@mig-studio/shared';

/** Доступность локального набора файлов видеомодели. */
export const VIDEO_MODEL_AVAILABILITY_VALUES = ['available', 'missing', 'corrupt', 'unknown'] as const;

/** Доступность локального набора файлов видеомодели. */
export type VideoModelAvailability = (typeof VIDEO_MODEL_AVAILABILITY_VALUES)[number];

/** Состояние компонента набора файлов: проверен, отсутствует или повреждён. */
export const VIDEO_MODEL_COMPONENT_STATUS_VALUES = ['verified', 'missing', 'corrupt'] as const;

/** Состояние компонента набора файлов: проверен, отсутствует или повреждён. */
export type VideoModelComponentStatus = (typeof VIDEO_MODEL_COMPONENT_STATUS_VALUES)[number];

/** Компонент набора файлов видеомодели в ответе API. */
export const videoModelComponentSchema = z.object({
  /** Имя файла компонента в каталоге ComfyUI. */
  fileName: z.string().min(1),
  /** Ожидаемый размер файла в байтах. */
  sizeBytes: z.number().int().positive(),
  /** Ожидаемый SHA-256 файла в шестнадцатеричном виде. */
  sha256: z.string().regex(/^[0-9a-f]{64}$/u),
  /** Что обнаружено на диске. */
  status: z.enum(VIDEO_MODEL_COMPONENT_STATUS_VALUES),
});

/** Компонент набора файлов видеомодели в ответе API. */
export type VideoModelComponent = z.infer<typeof videoModelComponentSchema>;

/** Видеомодель в ответе API. */
export const videoModelResponseSchema = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1).nullable(),
  name: z.string().min(1),
  provider: z.enum(VIDEO_MODEL_PROVIDER_VALUES),
  version: z.string().min(1),
  /** Компонент `models/diffusion_models`. */
  diffusionModel: videoModelComponentSchema,
  /** Компонент `models/text_encoders`. */
  textEncoder: videoModelComponentSchema,
  /** Компонент `models/vae`. */
  vae: videoModelComponentSchema,
  licenseId: z.string().min(1),
  licenseSummary: z.string().min(1),
  sourceUrl: z.string().min(1),
  commercialUseStatus: z.enum(COMMERCIAL_USE_STATUS_VALUES),
  status: z.enum(VIDEO_MODEL_STATUS_VALUES),
  /** Вычисленная доступность локального набора файлов. */
  availability: z.enum(VIDEO_MODEL_AVAILABILITY_VALUES),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});

/** Видеомодель в ответе API. */
export type VideoModelResponse = z.infer<typeof videoModelResponseSchema>;

/** Ответ на `GET .../video/models`: список видеомоделей. */
export const videoModelListResponseSchema = z.object({
  items: z.array(videoModelResponseSchema),
});

/** Ответ на `GET .../video/models`: список видеомоделей. */
export type VideoModelListResponse = z.infer<typeof videoModelListResponseSchema>;

const boolQuerySchema = z.preprocess((value) => {
  if (value === undefined) return undefined;
  if (typeof value === 'boolean') return value;
  if (value === 'true') return true;
  if (value === 'false') return false;
  return value;
}, z.boolean().optional());

/** Параметры выборки реестра видеомоделей. */
export const videoModelListQuerySchema = z.object({
  projectId: z.string().min(1).optional(),
  /** Если true и projectId задан, вернуть global + project-specific. */
  includeGlobal: boolQuerySchema,
  status: z.enum(VIDEO_MODEL_STATUS_VALUES).optional(),
});

/** Параметры выборки реестра видеомоделей. */
export type VideoModelListQuery = z.infer<typeof videoModelListQuerySchema>;

const videoModelNameSchema = z.string().trim().min(1).max(120).transform((value) => value.toLowerCase());
const videoModelVersionSchema = z.string().trim().min(1).max(60);

/** Имя файла компонента: без пути и без выхода за пределы каталога модели. */
const safeModelFileNameSchema = z
  .string()
  .trim()
  .min(1)
  .max(255)
  .refine((value) => !value.includes('/') && !value.includes('\\') && !value.includes('..'), {
    message: 'Имя файла модели не должно содержать путь.',
  });

/** SHA-256 компонента модели. */
const sha256Schema = z.string().trim().regex(/^[0-9a-f]{64}$/u, {
  message: 'SHA-256 должен быть 64 символа в шестнадцатеричном виде.',
});

/** Описание компонента набора файлов при регистрации модели. */
export const videoModelComponentInputSchema = z.object({
  fileName: safeModelFileNameSchema,
  sizeBytes: z.number().int().positive(),
  sha256: sha256Schema,
});

/** Описание компонента набора файлов при регистрации модели. */
export type VideoModelComponentInput = z.infer<typeof videoModelComponentInputSchema>;

/** Тело регистрации видеомодели. */
export const videoModelCreateRequestSchema = z.object({
  projectId: z.string().min(1).nullable().optional(),
  name: videoModelNameSchema,
  provider: z.enum(VIDEO_MODEL_PROVIDER_VALUES).default('comfyui'),
  version: videoModelVersionSchema,
  diffusionModel: videoModelComponentInputSchema,
  textEncoder: videoModelComponentInputSchema,
  vae: videoModelComponentInputSchema,
  licenseId: z.string().trim().min(1).max(200),
  licenseSummary: z.string().trim().min(1).max(2_000),
  sourceUrl: z.string().trim().min(1).max(2_000),
  commercialUseStatus: z.enum(COMMERCIAL_USE_STATUS_VALUES),
  status: z.enum(VIDEO_MODEL_STATUS_VALUES).default('draft'),
});

/** Тело регистрации видеомодели. */
export type VideoModelCreateRequest = z.infer<typeof videoModelCreateRequestSchema>;

/** Тело правки видеомодели. */
export const videoModelUpdateRequestSchema = z
  .object({
    name: videoModelNameSchema.optional(),
    version: videoModelVersionSchema.optional(),
    diffusionModel: videoModelComponentInputSchema.optional(),
    textEncoder: videoModelComponentInputSchema.optional(),
    vae: videoModelComponentInputSchema.optional(),
    licenseId: z.string().trim().min(1).max(200).optional(),
    licenseSummary: z.string().trim().min(1).max(2_000).optional(),
    sourceUrl: z.string().trim().min(1).max(2_000).optional(),
    commercialUseStatus: z.enum(COMMERCIAL_USE_STATUS_VALUES).optional(),
    status: z.enum(VIDEO_MODEL_STATUS_VALUES).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, {
    message: 'Нужно передать хотя бы одно поле для обновления.',
  });

/** Тело правки видеомодели. */
export type VideoModelUpdateRequest = z.infer<typeof videoModelUpdateRequestSchema>;

/** Ответ на действие над видеомоделью. */
export const videoModelActionResponseSchema = z.object({
  id: z.string().min(1),
  status: z.enum(VIDEO_MODEL_STATUS_VALUES),
});

/** Ответ на действие над видеомоделью. */
export type VideoModelActionResponse = z.infer<typeof videoModelActionResponseSchema>;

/**
 * Состояние локального видеодвижка.
 *
 * Готовность — не «сервер отвечает», а «движок отвечает, набор файлов модели
 * проверен, workflow поддерживается установленной версией ComfyUI».
 */
export const videoEngineStatusResponseSchema = z.object({
  /** Отвечает ли локальный сервер ComfyUI. */
  available: z.boolean(),
  /** Loopback-адрес локального сервера. */
  endpoint: z.string().min(1),
  /** Версия ComfyUI; `null` — версия неизвестна. */
  version: z.string().nullable(),
  /** Причина недоступности: `not_configured`, `not_reachable`, `timeout`, `http_error`. */
  reason: z.string().nullable(),
  /** Задана ли директория установки ComfyUI. */
  rootConfigured: z.boolean(),
  /** Поддерживает ли установленный ComfyUI нужные узлы workflow. */
  workflowSupported: z.boolean(),
  /** Отсутствующие узлы workflow; пусто, когда workflow поддерживается. */
  missingNodes: z.array(z.string().min(1)),
  /** Версия workflow, которую строит студия. */
  workflowVersion: z.number().int().positive(),
  checkedAt: z.string().min(1),
});

/** Состояние локального видеодвижка. */
export type VideoEngineStatusResponse = z.infer<typeof videoEngineStatusResponseSchema>;

/**
 * Параметры профиля генерации видео.
 *
 * Значения профилей подобраны предварительно и калибруются экспериментально
 * (SPEC-012, этап E). `production` повторяет официальный workflow Wan 2.2
 * TI2V-5B: 1280×704, 121 кадр, 24 FPS, 20 шагов, CFG 5.
 */
export const videoGenerationProfileParametersSchema = z.object({
  /** Ширина кадра. */
  width: z.number().int().positive(),
  /** Высота кадра. */
  height: z.number().int().positive(),
  /** Число кадров в клипе. */
  length: z.number().int().positive(),
  /** Кадров в секунду. */
  fps: z.number().int().positive(),
  /** Шаги сэмплирования. */
  steps: z.number().int().min(1).max(150),
  /** CFG. */
  cfg: z.number().min(0).max(30),
});

/** Параметры профиля генерации видео. */
export type VideoGenerationProfileParameters = z.infer<
  typeof videoGenerationProfileParametersSchema
>;

/**
 * Параметры профилей `draft` и `production`.
 *
 * Единственный источник правды: backend вычисляет по ним снимок задачи, а
 * интерфейс показывает пользователю, что он получит. Значения в интерфейсе не
 * дублируются — они читаются отсюда.
 */
export const VIDEO_GENERATION_PROFILE_PARAMETERS = {
  /** Быстрый предпросмотр композиции и движения. */
  draft: { width: 704, height: 384, length: 49, fps: 24, steps: 10, cfg: 5 },
  /** Официальный workflow Wan 2.2 TI2V-5B. */
  production: { width: 1280, height: 704, length: 121, fps: 24, steps: 20, cfg: 5 },
} as const satisfies Record<'draft' | 'production', VideoGenerationProfileParameters>;

/**
 * Тело постановки генерации видео.
 *
 * Схема строгая: клиент не может прислать служебные поля снимка (`endpoint`,
 * имена файлов модели, `workflow`). Такая попытка отклоняется сразу.
 *
 * Параметры разрешения, длительности и sampling'а задаются только для профиля
 * `custom`: у профилей `draft` и `production` значения определяет студия, и
 * молча игнорировать присланные значения нельзя — пользователь должен видеть,
 * что получит.
 */
export const videoGenerationRequestSchema = z
  .object({
    modelId: z.string().min(1),
    sceneId: z.string().min(1),
    /** Режим генерации: по ключевому кадру или по тексту. */
    mode: z.enum(VIDEO_GENERATION_MODE_VALUES).default('i2v'),
    /** Ключевой кадр; обязателен для режима `i2v`. */
    keyframeAssetId: z.string().min(1).nullable().default(null),
    prompt: z.string().trim().min(1).max(4_000),
    negativePrompt: z.string().trim().max(4_000).default(''),
    /** Профиль параметров: `draft`, `production` или `custom`. */
    profile: z.enum(VIDEO_GENERATION_PROFILE_VALUES).default('production'),
    /** Seed; `null` — студия выбирает его сама и фиксирует в снимке. */
    seed: z.number().int().min(0).max(4_294_967_295).nullable().default(null),
    /** Ширина кадра; только для профиля `custom`, кратно 32. */
    width: z.number().int().min(256).max(1_920).optional(),
    /** Высота кадра; только для профиля `custom`, кратно 32. */
    height: z.number().int().min(256).max(1_920).optional(),
    /** Кадров в секунду; только для профиля `custom`. */
    fps: z.number().int().min(1).max(60).optional(),
    /** Длительность клипа в секундах; только для профиля `custom`. */
    durationSeconds: z.number().min(1).max(30).optional(),
    /** Шаги сэмплирования; только для профиля `custom`. */
    steps: z.number().int().min(1).max(150).optional(),
    /** CFG; только для профиля `custom`. */
    cfg: z.number().min(0).max(30).optional(),
  })
  .strict();

/** Тело постановки генерации видео. */
export type VideoGenerationRequest = z.infer<typeof videoGenerationRequestSchema>;

/** Ответ на постановку генерации видео. */
export const videoGenerationResponseSchema = z.object({
  jobId: z.string().min(1),
  status: z.string().min(1),
  variantId: z.string().min(1),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  length: z.number().int().positive(),
  fps: z.number().int().positive(),
  durationSeconds: z.number().positive(),
  seed: z.number().int().nonnegative(),
  /** Профиль параметров, зафиксированный в снимке задачи. */
  profile: z.enum(VIDEO_GENERATION_PROFILE_VALUES),
  mode: z.enum(VIDEO_GENERATION_MODE_VALUES),
});

/** Ответ на постановку генерации видео. */
export type VideoGenerationResponse = z.infer<typeof videoGenerationResponseSchema>;

/**
 * Снимок генерации видео, который backend кладёт в задачу.
 *
 * Схема строгая: worker не принимает лишние поля и не подставляет значения
 * по умолчанию. Всё, что влияет на клип, приходит из backend'а.
 */
export const videoGenerationSnapshotSchema = z
  .object({
    version: z.literal(1),
    /** Версия workflow в `packages/media-core`. */
    workflowVersion: z.number().int().positive(),
    projectId: z.string().min(1),
    sceneId: z.string().min(1),
    /** Loopback-адрес локального сервера ComfyUI. */
    endpoint: z.string().min(1),
    modelId: z.string().min(1),
    modelName: z.string().min(1),
    modelVersion: z.string().min(1),
    /** Имя файла модели диффузии в `models/diffusion_models`. */
    diffusionModelFileName: z.string().min(1),
    /** Имя файла текстового энкодера в `models/text_encoders`. */
    textEncoderFileName: z.string().min(1),
    /** Имя файла VAE в `models/vae`. */
    vaeFileName: z.string().min(1),
    licenseId: z.string().min(1),
    licenseSummary: z.string().min(1),
    commercialUseStatus: z.enum(COMMERCIAL_USE_STATUS_VALUES),
    mode: z.enum(VIDEO_GENERATION_MODE_VALUES),
    prompt: z.string().min(1),
    negativePrompt: z.string(),
    width: z.number().int().positive(),
    height: z.number().int().positive(),
    /** Число кадров в клипе. */
    length: z.number().int().positive(),
    fps: z.number().int().positive(),
    steps: z.number().int().min(1).max(150),
    cfg: z.number().min(0).max(30),
    seed: z.number().int().nonnegative(),
    samplerName: z.string().min(1),
    scheduler: z.string().min(1),
    /** Сдвиг планировщика диффузии. */
    shift: z.number().min(0).max(20),
    /**
     * Ключевой кадр генерации.
     *
     * `null` — режим `t2v`. Иначе — материал внутри storage: worker читает файл
     * оттуда и загружает его в локальный сервер.
     */
    keyframe: z
      .object({
        assetId: z.string().min(1),
        fileName: z.string().min(1),
        /** Относительный путь файла внутри storage. */
        storedPath: z.string().min(1),
      })
      .strict()
      .nullable(),
    /** Префикс имени файла результата внутри temp-каталога попытки. */
    filePrefix: z.string().min(1),
    /** Дедлайн ожидания результата, миллисекунды. */
    timeoutMs: z.number().int().positive(),
  })
  .strict();

/** Снимок генерации видео, который backend кладёт в задачу. */
export type VideoGenerationSnapshot = z.infer<typeof videoGenerationSnapshotSchema>;

/** Вариант видео в ответе API. */
export const videoVariantResponseSchema = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  sceneId: z.string().min(1),
  jobId: z.string().min(1),
  modelId: z.string().min(1),
  modelName: z.string().min(1),
  mode: z.enum(VIDEO_GENERATION_MODE_VALUES),
  profile: z.enum(VIDEO_GENERATION_PROFILE_VALUES),
  prompt: z.string().min(1),
  negativePrompt: z.string(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  length: z.number().int().positive(),
  fps: z.number().int().positive(),
  durationSeconds: z.number().positive(),
  seed: z.number().int().nonnegative(),
  steps: z.number().int().positive(),
  cfg: z.number().min(0).max(30),
  decision: z.enum(VIDEO_VARIANT_DECISION_VALUES),
  /** Идентификатор материала в каталоге; `null` — материал ещё не создан. */
  assetId: z.string().min(1).nullable(),
  /** Статус задачи, породившей вариант. */
  jobStatus: z.string().min(1),
  errorCode: z.string().min(1).nullable(),
  errorMessage: z.string().nullable(),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});

/** Вариант видео в ответе API. */
export type VideoVariantResponse = z.infer<typeof videoVariantResponseSchema>;

/** Ответ на `GET .../video/variants`: варианты видео сцены. */
export const videoVariantListResponseSchema = z.object({
  items: z.array(videoVariantResponseSchema),
});

/** Ответ на `GET .../video/variants`: варианты видео сцены. */
export type VideoVariantListResponse = z.infer<typeof videoVariantListResponseSchema>;

/** Тело решения по варианту видео. */
export const videoVariantDecisionRequestSchema = z
  .object({
    decision: z.enum(['accepted', 'rejected']),
  })
  .strict();

/** Тело решения по варианту видео. */
export type VideoVariantDecisionRequest = z.infer<typeof videoVariantDecisionRequestSchema>;
