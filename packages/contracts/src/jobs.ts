/**
 * Контракты домена задач: задача, попытка выполнения и запись журнала.
 *
 * Контракт описывает форму данных, но не доменные правила: допустимость
 * переходов, snapshot профиля выдачи, fencing и порядок публикации
 * проверяет модуль `jobs` (`docs/ARCHITECTURE.md` §10, §10.5.8).
 *
 * Временные метки — ISO-8601 строки, ссылки на файлы — относительные пути
 * внутри storage и SHA-256: абсолютные пути наружу не выдаются.
 */
import { z } from 'zod';

import {
  JOB_ATTEMPT_STATUS_VALUES,
  JOB_LOG_LEVEL_VALUES,
  JOB_STATUS_VALUES,
  JOB_TYPE_VALUES,
  OUTPUT_PROFILE_ROLE_VALUES,
} from '@mig-studio/shared';

import { episodeAssemblySnapshotSchema } from './assembly.js';
import { imageGenerationSnapshotSchema } from './generation.js';
import { videoGenerationSnapshotSchema } from './video-generation.js';

/** Снимок профиля выдачи, зафиксированный в задаче (ADR-032, §6.8). */
export const outputProfileSnapshotSchema = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  role: z.enum(OUTPUT_PROFILE_ROLE_VALUES),
  name: z.string().min(1),
  aspectRatio: z.string().min(1),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  exportContainer: z.string().min(1),
  codec: z.string().min(1),
  bitrate: z.string().min(1),
  subtitleSettings: z.record(z.string(), z.unknown()),
  reframePolicy: z.record(z.string(), z.unknown()),
  revision: z.number().int().min(1),
});

/** Снимок профиля выдачи в ответе API. */
export type OutputProfileSnapshot = z.infer<typeof outputProfileSnapshotSchema>;

/**
 * Тело постановки задачи.
 *
 * `idempotencyKey` делает повторный запрос идемпотентным: вторая постановка с
 * тем же ключом и типом возвращает существующую задачу, а не создаёт вторую.
 */
export const jobCreateRequestSchema = z.object({
  type: z.enum(JOB_TYPE_VALUES),
  projectId: z.string().min(1).optional(),
  episodeId: z.string().min(1).optional(),
  sceneId: z.string().min(1).optional(),
  /** Профиль выдачи по идентификатору; альтернатива — выбор по роли. */
  outputProfileId: z.string().min(1).optional(),
  /** Роль профиля выдачи; по умолчанию берётся роль типа задачи. */
  outputProfileRole: z.enum(OUTPUT_PROFILE_ROLE_VALUES).optional(),
  /** Полезная нагрузка задачи; проверяется по схеме типа задачи. */
  payload: z.record(z.string(), z.unknown()).default({}),
  /** Число попыток; по умолчанию `1`. */
  maxAttempts: z.number().int().min(1).max(10).default(1),
  /** Ключ идемпотентности постановки в паре с типом задачи. */
  idempotencyKey: z.string().trim().min(1).max(200).optional(),
});

/** Тело постановки задачи. */
export type JobCreateRequest = z.infer<typeof jobCreateRequestSchema>;

/**
 * Полезная нагрузка демонстрационной задачи.
 *
 * `diagnostic.demo` не генерирует медиа: она пишет несколько сообщений в
 * журнал задачи и завершается (`docs/ARCHITECTURE.md` §10.3).
 */
export const diagnosticDemoPayloadSchema = z
  .object({
    message: z.string().trim().min(1).max(2_000).optional(),
  })
  .strict();

/** Полезная нагрузка демонстрационной задачи. */
export type DiagnosticDemoPayload = z.infer<typeof diagnosticDemoPayloadSchema>;

/**
 * Полезная нагрузка инфраструктурной задачи среза.
 *
 * `diagnostic.publish` проверяет инфраструктуру публикации: worker записывает
 * в temp-каталог попытки детерминированный отчёт с перечнем созданных файлов,
 * их размерами, SHA-256 каждого файла и контрольной суммой payload. Задача не
 * генерирует медиа и не обращается к сети (`docs/IMPLEMENTATION_PLAN.md` §8.3).
 */
export const diagnosticPublishPayloadSchema = z
  .object({
    /** Метка проверки: попадает в отчёт worker'а. */
    label: z.string().trim().min(1).max(200).optional(),
    /** Идентификатор объекта производства, ради которого выполняется проверка. */
    subjectId: z.string().trim().min(1).max(200).optional(),
  })
  .strict();

/** Полезная нагрузка инфраструктурной задачи среза. */
export type DiagnosticPublishPayload = z.infer<typeof diagnosticPublishPayloadSchema>;

/**
 * Ключевой объект композиции кадра.
 *
 * Координаты нормализованы: `0` — левый/верхний край кадра, `1` — правый/нижний.
 */
export const compositionObjectSchema = z.object({
  id: z.string().trim().min(1).max(100),
  left: z.number().min(0).max(1),
  top: z.number().min(0).max(1),
  width: z.number().positive().max(1),
  height: z.number().positive().max(1),
});

/** Ключевой объект композиции кадра. */
export type CompositionObject = z.infer<typeof compositionObjectSchema>;

/**
 * Полезная нагрузка render-задачи.
 *
 * `composition` — описание ключевых объектов кадра, по которому backend
 * проверяет попадание в safe area адаптированного профиля (ADR-044). Проверка
 * выполняется backend'ом до публикации результата, поэтому worker не может
 * объявить адаптацию успешной в обход неё.
 *
 * Production render (Stage 12) добавляет снимок композиции: пути к материалам
 * и тайминги вычисляет backend. Публичная постановка задачи с этими полями
 * отклоняется — снимок нельзя подменить из клиента.
 */
export const renderScenePayloadSchema = z
  .object({
    composition: z
      .object({
        keyObjects: z.array(compositionObjectSchema).max(100),
      })
      .optional(),
    /** Снимок композиции сцены; заполняется только backend'ом. */
    sceneId: z.string().min(1).optional(),
    projectId: z.string().min(1).optional(),
    episodeId: z.string().min(1).optional(),
    width: z.number().int().positive().optional(),
    height: z.number().int().positive().optional(),
    fps: z.number().int().positive().optional(),
    durationMs: z.number().int().positive().optional(),
    /** Плановая длительность сцены; входит в отпечаток кадра (ADR-064). */
    plannedDurationMs: z.number().int().positive().optional(),
    backgroundColor: z.string().optional(),
    layers: z.array(z.record(z.string(), z.unknown())).optional(),
    dialogue: z.array(z.record(z.string(), z.unknown())).optional(),
  })
  .strict();

/** Полезная нагрузка render-задачи. */
export type RenderScenePayload = z.infer<typeof renderScenePayloadSchema>;

/** Полезная нагрузка задачи сборки эпизода. */
export type EpisodeAssemblyPayload = z.infer<typeof episodeAssemblyPayloadSchema>;

/**
 * Полезная нагрузка сборки эпизода.
 *
 * Снимок сборки описывает кадры, аудиодорожки и выходы: его собирает backend,
 * клиент не может подменить пути файлов, тайминги и профили выдачи.
 */
export const episodeAssemblyPayloadSchema = episodeAssemblySnapshotSchema;

/**
 * Полезная нагрузка задачи генерации изображения.
 *
 * Снимок генерации собирает backend: клиент не может подменить workflow,
 * модель, промпт, seed и адрес локального сервера (ADR-065).
 */
export const imageGenerationPayloadSchema = imageGenerationSnapshotSchema;

/**
 * Полезная нагрузка задачи генерации видео.
 *
 * Снимок генерации собирает backend: клиент не может подменить workflow,
 * файлы модели, промпт, seed, разрешение и адрес локального сервера
 * (SPEC-012).
 */
export const videoGenerationPayloadSchema = videoGenerationSnapshotSchema;

/**
 * Схемы полезной нагрузки по типам задач.
 *
 * Типы без собственной схемы принимают произвольный объект: их исполнители
 * появятся на следующих этапах, а контракт не должен опережать реализацию.
 */
export const jobPayloadSchemas = {
  'diagnostic.demo': diagnosticDemoPayloadSchema,
  'diagnostic.publish': diagnosticPublishPayloadSchema,
  render_scene: renderScenePayloadSchema,
  assemble_episode: episodeAssemblyPayloadSchema,
  generate_image: imageGenerationPayloadSchema,
  generate_video: videoGenerationPayloadSchema,
  generate_audio: z.record(z.string(), z.unknown()),
  prepare_animation: z.record(z.string(), z.unknown()),
  export_video: z.record(z.string(), z.unknown()),
  quality_check: z.record(z.string(), z.unknown()),
} as const satisfies Record<(typeof JOB_TYPE_VALUES)[number], z.ZodType>;

/** Задача в ответе API. */
export const jobResponseSchema = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1).nullable(),
  episodeId: z.string().min(1).nullable(),
  sceneId: z.string().min(1).nullable(),
  type: z.enum(JOB_TYPE_VALUES),
  status: z.enum(JOB_STATUS_VALUES),
  progress: z.number().int().min(0).max(100),
  input: z.record(z.string(), z.unknown()),
  output: z.record(z.string(), z.unknown()).nullable(),
  errorCode: z.string().min(1).nullable(),
  errorMessage: z.string().nullable(),
  attempts: z.number().int().min(0),
  maxAttempts: z.number().int().min(1),
  cancelRequestedAt: z.string().min(1).nullable(),
  workerId: z.string().min(1).nullable(),
  protocolVersion: z.string().min(1).nullable(),
  createdAt: z.string().min(1),
  startedAt: z.string().min(1).nullable(),
  finishedAt: z.string().min(1).nullable(),
  heartbeatAt: z.string().min(1).nullable(),
});

/** Задача в ответе API. */
export type JobResponse = z.infer<typeof jobResponseSchema>;

/** Попытка выполнения задачи в ответе API. */
export const jobAttemptResponseSchema = z.object({
  attemptId: z.string().min(1),
  /** Глобально монотонный fencing token попытки (ADR-043). */
  seq: z.number().int().min(1),
  attemptNumber: z.number().int().min(1),
  workerId: z.string().min(1).nullable(),
  status: z.enum(JOB_ATTEMPT_STATUS_VALUES),
  /** Относительный путь temp-каталога попытки внутри storage. */
  tempDir: z.string().min(1).nullable(),
  cancelRequestedAt: z.string().min(1).nullable(),
  startedAt: z.string().min(1).nullable(),
  finishedAt: z.string().min(1).nullable(),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});

/** Попытка выполнения задачи в ответе API. */
export type JobAttemptResponse = z.infer<typeof jobAttemptResponseSchema>;

/** Запись журнала задачи в ответе API. */
export const jobLogResponseSchema = z.object({
  id: z.number().int().min(1),
  level: z.enum(JOB_LOG_LEVEL_VALUES),
  message: z.string(),
  data: z.record(z.string(), z.unknown()).nullable(),
  attemptId: z.string().min(1).nullable(),
  createdAt: z.string().min(1),
});

/** Запись журнала задачи в ответе API. */
export type JobLogResponse = z.infer<typeof jobLogResponseSchema>;

/** Ответ на `GET /jobs`: список задач. */
export const jobListResponseSchema = z.object({
  items: z.array(jobResponseSchema),
});

/** Ответ на `GET /jobs`: список задач. */
export type JobListResponse = z.infer<typeof jobListResponseSchema>;

/** Ответ на `GET /jobs/:jobId/logs`: страница записей журнала. */
export const jobLogListResponseSchema = z.object({
  items: z.array(jobLogResponseSchema),
  /** Есть ли записи старше возвращённой страницы. */
  hasMore: z.boolean(),
  /** Курсор подгрузки истории: идентификатор самой старой записи страницы. */
  nextBefore: z.number().int().min(1).nullable(),
});

/** Ответ на `GET /jobs/:jobId/logs`: страница записей журнала. */
export type JobLogListResponse = z.infer<typeof jobLogListResponseSchema>;

/** Ответ на `GET /jobs/:jobId/attempts`: список попыток. */
export const jobAttemptListResponseSchema = z.object({
  items: z.array(jobAttemptResponseSchema),
});

/** Ответ на `GET /jobs/:jobId/attempts`: список попыток. */
export type JobAttemptListResponse = z.infer<typeof jobAttemptListResponseSchema>;
