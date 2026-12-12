/**
 * Контракты монтажа и сборки эпизода (Stage 17).
 *
 * Контракт отвечает за форму данных: таймлайн эпизода, переходы между
 * кадрами, аудиодорожки, пакетный рендер сцен и снимок сборки. Принадлежность
 * проекту, готовность рендеров и правила переходов проверяет доменный слой.
 */
import { z } from 'zod';

import {
  AUDIO_TRACK_KIND_VALUES,
  TIMELINE_TRANSITION_VALUES,
} from '@mig-studio/shared';

/** Переход между кадрами в ответе API. */
export const timelineTransitionSchema = z.object({
  type: z.enum(TIMELINE_TRANSITION_VALUES),
  durationMs: z.number().int().min(1),
});

/** Переход между кадрами в ответе API. */
export type TimelineTransition = z.infer<typeof timelineTransitionSchema>;

/**
 * Тело сохранения перехода между кадрами.
 *
 * Верхняя граница длительности — доменное правило (`MAX_TRANSITION_DURATION_MS`),
 * а не ограничение формы: слишком длинный переход отклоняется с понятным
 * кодом `TIMELINE_TRANSITION_INVALID`, а не ошибкой разбора запроса.
 */
export const timelineTransitionRequestSchema = z.object({
  type: z.enum(TIMELINE_TRANSITION_VALUES),
  durationMs: z.number().int().min(1).max(3_600_000),
});

/** Тело сохранения перехода между кадрами. */
export type TimelineTransitionRequest = z.infer<typeof timelineTransitionRequestSchema>;

/** Персонаж в кадре таймлайна. */
export const timelineCharacterSchema = z.object({
  characterId: z.string().min(1),
  name: z.string().min(1),
});

/** Персонаж в кадре таймлайна. */
export type TimelineCharacter = z.infer<typeof timelineCharacterSchema>;

/** Кадр монтажного таймлайна. */
export const timelineShotSchema = z.object({
  sceneId: z.string().min(1),
  /** Порядковый номер кадра в таймлайне, с единицы. */
  number: z.number().int().positive(),
  title: z.string().min(1),
  heading: z.string().nullable(),
  /** Длительность кадра в таймлайне, миллисекунды. */
  durationMs: z.number().int().nonnegative(),
  /** Начало кадра в эпизоде, миллисекунды. */
  startMs: z.number().int().nonnegative(),
  /** Переход после кадра; `null` — обычная склейка. */
  transition: timelineTransitionSchema.nullable(),
  /** Начало перехода после кадра, миллисекунды. */
  transitionStartMs: z.number().int().nonnegative(),
  /** Есть ли успешный master-рендер кадра. */
  rendered: z.boolean(),
  /** Задача последнего успешного master-рендера. */
  renderJobId: z.string().nullable(),
  characters: z.array(timelineCharacterSchema),
});

/** Кадр монтажного таймлайна. */
export type TimelineShot = z.infer<typeof timelineShotSchema>;

/** Аудиодорожка эпизода в ответе API. */
export const timelineAudioTrackSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  kind: z.enum(AUDIO_TRACK_KIND_VALUES),
  assetId: z.string().min(1),
  assetName: z.string().min(1),
  /** Точка входа дорожки в эпизод, миллисекунды. */
  startMs: z.number().int().nonnegative(),
  /** Длительность дорожки; `null` — длительность ассета ещё не измерена. */
  durationMs: z.number().int().nonnegative().nullable(),
  /** Громкость дорожки, доля от 0 до 1. */
  volume: z.number().min(0).max(1),
  muted: z.boolean(),
});

/** Аудиодорожка эпизода в ответе API. */
export type TimelineAudioTrack = z.infer<typeof timelineAudioTrackSchema>;

/** Профиль выдачи в таймлайне. */
export const timelineOutputProfileSchema = z.object({
  id: z.string().min(1),
  role: z.string().min(1),
  name: z.string().min(1),
  aspectRatio: z.string().min(1),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
});

/** Профиль выдачи в таймлайне. */
export type TimelineOutputProfile = z.infer<typeof timelineOutputProfileSchema>;

/** Нарушение safe area адаптированного профиля. */
export const timelineAdaptationViolationSchema = z.object({
  objectId: z.string().min(1),
  reason: z.string().min(1),
});

/** Нарушение safe area адаптированного профиля. */
export type TimelineAdaptationViolation = z.infer<typeof timelineAdaptationViolationSchema>;

/** Результат проверки safe area адаптированного профиля. */
export const timelineAdaptationCheckSchema = z.object({
  passed: z.boolean(),
  policy: z.string().nullable(),
  safeArea: z
    .object({
      top: z.number(),
      bottom: z.number(),
      left: z.number(),
      right: z.number(),
    })
    .nullable(),
  violations: z.array(timelineAdaptationViolationSchema),
});

/** Результат проверки safe area адаптированного профиля. */
export type TimelineAdaptationCheck = z.infer<typeof timelineAdaptationCheckSchema>;

/**
 * Монтажный таймлайн эпизода.
 *
 * Производная модель: сервер собирает её из сцен эпизода, переходов и
 * аудиодорожек, поэтому отдельного хранилища таймлайна нет.
 */
export const episodeTimelineResponseSchema = z.object({
  projectId: z.string().min(1),
  episodeId: z.string().min(1),
  shots: z.array(timelineShotSchema),
  audioTracks: z.array(timelineAudioTrackSchema),
  /** Суммарная длительность эпизода, миллисекунды. */
  totalDurationMs: z.number().int().nonnegative(),
  /** Целевая длительность эпизода, миллисекунды. */
  targetDurationMs: z.number().int().nonnegative(),
  masterProfile: timelineOutputProfileSchema.nullable(),
  adaptedProfile: timelineOutputProfileSchema.nullable(),
  /** Проверка safe area адаптированного профиля; `null` — профиля нет. */
  adaptationCheck: timelineAdaptationCheckSchema.nullable(),
  /** Готовы ли все кадры к сборке. */
  rendersReady: z.boolean(),
});

/** Монтажный таймлайн эпизода. */
export type EpisodeTimelineResponse = z.infer<typeof episodeTimelineResponseSchema>;

/** Тело создания аудиодорожки эпизода. */
export const audioTrackCreateRequestSchema = z.object({
  name: z.string().trim().min(1).max(200),
  kind: z.enum(AUDIO_TRACK_KIND_VALUES),
  /** Ассет категории `audio`, `music` или `sound_effects`. */
  assetId: z.uuid(),
  /** Точка входа дорожки в эпизод, миллисекунды. */
  startMs: z.number().int().min(0).max(3_600_000).default(0),
  /** Громкость дорожки, доля от 0 до 1. */
  volume: z.number().min(0).max(1).default(0.5),
  muted: z.boolean().default(false),
});

/** Тело создания аудиодорожки эпизода. */
export type AudioTrackCreateRequest = z.infer<typeof audioTrackCreateRequestSchema>;

/** Тело частичного обновления аудиодорожки эпизода. */
export const audioTrackUpdateRequestSchema = z
  .object({
    name: z.string().trim().min(1).max(200).optional(),
    /** Новый материал дорожки; ассет проверяется доменным слоем. */
    assetId: z.uuid().optional(),
    startMs: z.number().int().min(0).max(3_600_000).optional(),
    volume: z.number().min(0).max(1).optional(),
    muted: z.boolean().optional(),
  })
  .refine((body) => Object.keys(body).length > 0, {
    message: 'Не передано ни одно поле для обновления.',
  });

/** Тело частичного обновления аудиодорожки эпизода. */
export type AudioTrackUpdateRequest = z.infer<typeof audioTrackUpdateRequestSchema>;

/** Ответ на `GET /episodes/:episodeId/audio-tracks`. */
export const audioTrackListResponseSchema = z.array(timelineAudioTrackSchema);

/** Ответ на `GET /episodes/:episodeId/audio-tracks`. */
export type AudioTrackListResponse = z.infer<typeof audioTrackListResponseSchema>;

/** Сцена, пропущенная при пакетном рендере. */
export const episodeRenderSkipSchema = z.object({
  sceneId: z.string().min(1),
  code: z.string().min(1),
  message: z.string().min(1),
});

/** Сцена, пропущенная при пакетном рендере. */
export type EpisodeRenderSkip = z.infer<typeof episodeRenderSkipSchema>;

/**
 * Кадр, переиспользованный при пакетном рендере.
 *
 * Сцена не перерисовывается: её текущий отпечаток совпал с отпечатком уже
 * готового рендера, поэтому файл уже готов.
 */
export const episodeRenderReuseSchema = z.object({
  sceneId: z.string().min(1),
  /** Задача, породившая готовый кадр. */
  jobId: z.string().min(1),
});

/** Кадр, переиспользованный при пакетном рендере. */
export type EpisodeRenderReuse = z.infer<typeof episodeRenderReuseSchema>;

/** Ответ на `POST /episodes/:episodeId/render`. */
export const episodeRenderBatchResponseSchema = z.object({
  episodeId: z.string().min(1),
  /** Сцены, рендер которых поставлен в очередь. */
  enqueued: z.array(
    z.object({
      sceneId: z.string().min(1),
      jobId: z.string().min(1),
    }),
  ),
  /**
   * Сцены, рендер которых переиспользован.
   *
   * Кадр уже готов и соответствует текущему состоянию сцены, поэтому
   * повторная сборка не нужна.
   */
  reused: z.array(episodeRenderReuseSchema),
  /** Сцены, которые поставить не удалось. */
  skipped: z.array(episodeRenderSkipSchema),
});

/** Ответ на `POST /episodes/:episodeId/render`. */
export type EpisodeRenderBatchResponse = z.infer<typeof episodeRenderBatchResponseSchema>;

/** Тело постановки сборки эпизода. */
export const episodeAssemblyRequestSchema = z.object({
  /** Собирать ли вертикальный выход; по умолчанию — `true`. */
  includeAdapted: z.boolean().default(true),
  /** Собирать ли превью 720p; по умолчанию — `true`. */
  includePreview: z.boolean().default(true),
});

/** Тело постановки сборки эпизода. */
export type EpisodeAssemblyRequest = z.infer<typeof episodeAssemblyRequestSchema>;

/** Ответ на `POST /episodes/:episodeId/assembly`. */
export const episodeAssemblyResponseSchema = z.object({
  jobId: z.string().min(1),
  episodeId: z.string().min(1),
  status: z.string().min(1),
  /** Расчётная длительность собранного эпизода, миллисекунды. */
  totalDurationMs: z.number().int().nonnegative(),
  /** Количество кадров в сборке. */
  shotCount: z.number().int().nonnegative(),
});

/** Ответ на `POST /episodes/:episodeId/assembly`. */
export type EpisodeAssemblyResponse = z.infer<typeof episodeAssemblyResponseSchema>;

/** Кадр в снимке сборки эпизода. */
export const episodeAssemblyShotSchema = z.object({
  sceneId: z.string().min(1),
  /** Абсолютный путь файла рендера сцены внутри storage root. */
  sourcePath: z.string().min(1).max(4_096),
  durationMs: z.number().int().min(1).max(3_600_000),
  /** Переход после кадра; `null` — обычная склейка. */
  transition: timelineTransitionSchema.nullable(),
});

/** Кадр в снимке сборки эпизода. */
export type EpisodeAssemblyShot = z.infer<typeof episodeAssemblyShotSchema>;

/** Аудиодорожка в снимке сборки эпизода. */
export const episodeAssemblyAudioTrackSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(AUDIO_TRACK_KIND_VALUES),
  /** Абсолютный путь файла дорожки внутри storage root. */
  sourcePath: z.string().min(1).max(4_096),
  startMs: z.number().int().min(0).max(3_600_000),
  durationMs: z.number().int().min(0).max(3_600_000),
  volume: z.number().min(0).max(1),
  muted: z.boolean(),
});

/** Аудиодорожка в снимке сборки эпизода. */
export type EpisodeAssemblyAudioTrack = z.infer<typeof episodeAssemblyAudioTrackSchema>;

/** Вертикальный выход сборки. */
export const episodeAssemblyAdaptedSchema = z.object({
  width: z.number().int().min(16).max(7_680),
  height: z.number().int().min(16).max(7_680),
  /** Политика перекадрирования: `crop_center`, `letterbox`, `fit_center_safe_area`. */
  policy: z.string().min(1),
  /** Safe area профиля; `null` — проверять нечего. */
  safeArea: z
    .object({
      top: z.number(),
      bottom: z.number(),
      left: z.number(),
      right: z.number(),
    })
    .nullable(),
});

/** Вертикальный выход сборки. */
export type EpisodeAssemblyAdapted = z.infer<typeof episodeAssemblyAdaptedSchema>;

/**
 * Снимок сборки эпизода.
 *
 * Снимок кладётся в `jobs.input_json`: это иммутабельное описание сборки,
 * готовое к исполнению worker'ом. Пути внутри снимка абсолютные и лежат внутри
 * storage root — worker проверяет это повторно перед чтением.
 */
export const episodeAssemblySnapshotSchema = z.object({
  episodeId: z.string().min(1),
  projectId: z.string().min(1),
  width: z.number().int().min(16).max(7_680),
  height: z.number().int().min(16).max(7_680),
  fps: z.number().int().min(1).max(120),
  shots: z.array(episodeAssemblyShotSchema).min(1).max(500),
  audioTracks: z.array(episodeAssemblyAudioTrackSchema).max(100),
  totalDurationMs: z.number().int().min(1).max(3_600_000),
  /** Разрешение превью; `null` — превью не собирается. */
  preview: z
    .object({
      width: z.number().int().min(16).max(7_680),
      height: z.number().int().min(16).max(7_680),
    })
    .nullable(),
  /** Вертикальный выход; `null` — не собирается. */
  adapted: episodeAssemblyAdaptedSchema.nullable(),
  /** Ключевые объекты кадров: по ним backend проверяет safe area профиля. */
  composition: z.object({
    keyObjects: z
      .array(
        z.object({
          id: z.string().min(1).max(120),
          left: z.number().min(0).max(1),
          top: z.number().min(0).max(1),
          width: z.number().positive().max(1),
          height: z.number().positive().max(1),
        }),
      )
      .max(1_000),
  }),
});

/** Снимок сборки эпизода. */
export type EpisodeAssemblySnapshot = z.infer<typeof episodeAssemblySnapshotSchema>;

/**
 * Ключи полезной нагрузки сборки эпизода.
 *
 * Снимок сборки собирает backend: клиент не может подменить пути файлов,
 * тайминги и профили выдачи.
 */
export const EPISODE_ASSEMBLY_PAYLOAD_KEYS = [
  'shots',
  'audioTracks',
  'totalDurationMs',
  'preview',
  'adapted',
] as const;
