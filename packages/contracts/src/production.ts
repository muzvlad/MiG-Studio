/**
 * Контракты производственного конвейера сцены (Stage 12).
 *
 * Композиция сцены — структурированное описание: слои (фон, персонажи,
 * предметы) с размещением и шаблоном анимации и реплики с таймингом, голосом и
 * аудиодорожкой. Документ хранится в `scenes.metadata_json` и принадлежит
 * доменному модулю `production`.
 *
 * Контракт отвечает за форму данных; принадлежность проекту, утверждённый
 * статус канонической версии и существование файлов проверяет доменный слой.
 */
import { z } from 'zod';

import { SCENE_ANIMATION_VALUES, SCENE_LAYER_KIND_VALUES } from '@mig-studio/shared';

import { animationClipDocumentSchema, sceneLayerClipSegmentSchema } from './animation.js';
import { characterProfileDocumentSchema } from './character-production.js';

/** Слой композиции сцены. */
export const sceneLayerSchema = z
  .object({
    id: z.uuid(),
    kind: z.enum(SCENE_LAYER_KIND_VALUES),
    name: z.string().trim().min(1).max(200),
    /** Обычный ассет: фон, спрайт персонажа или предмет. */
    assetId: z.uuid().nullable().default(null),
    /** Утверждённая каноническая версия персонажа. */
    canonicalVersionId: z.uuid().nullable().default(null),
    /** Персонаж сцены, которому принадлежит слой. */
    characterId: z.uuid().nullable().default(null),
    /** Нормализованная координата центра слоя по горизонтали, 0..1. */
    positionX: z.number().min(0).max(1).default(0.5),
    /** Нормализованная координата центра слоя по вертикали, 0..1. */
    positionY: z.number().min(0).max(1).default(0.8),
    /** Масштаб слоя относительно высоты кадра. */
    scale: z.number().min(0.05).max(3).default(0.6),
    /** Порядок наложения: больше — ближе к зрителю. */
    zIndex: z.number().int().min(0).max(999).default(0),
    /** Шаблон анимации слоя. */
    animation: z.enum(SCENE_ANIMATION_VALUES).default('static'),
    /** Начало показа слоя, миллисекунды от начала сцены. */
    startMs: z.number().int().min(0).max(3_600_000).default(0),
    /** Конец показа слоя; `null` — до конца сцены. */
    endMs: z.number().int().min(0).max(3_600_000).nullable().default(null),
    /**
     * Сегменты анимации персонажа.
     *
     * Пустой список означает «клипы не заданы»: тогда студия подставляет
     * фоновой клип и разговорный клип по репликам персонажа.
     */
    clips: z.array(sceneLayerClipSegmentSchema).max(32).default([]),
  })
  .refine((layer) => layer.endMs === null || layer.endMs > layer.startMs, {
    message: 'Конец показа слоя должен быть позже начала.',
    path: ['endMs'],
  })
  .refine(
    (layer) =>
      layer.kind === 'character' ? layer.characterId !== null : layer.characterId === null,
    {
      message: 'Слой персонажа должен ссылаться на персонажа сцены.',
      path: ['characterId'],
    },
  )
  .refine(
    (layer) =>
      layer.kind === 'character'
        ? !(layer.assetId !== null && layer.canonicalVersionId !== null)
        : (layer.assetId !== null) !== (layer.canonicalVersionId !== null),
    {
      message:
        'Слой должен ссылаться ровно на один источник: материал или каноническую версию.',
      path: ['assetId'],
    },
  )
  .refine(
    (layer) => {
      const sorted = [...layer.clips].sort((left, right) => left.startMs - right.startMs);
      for (let index = 1; index < sorted.length; index += 1) {
        const previous = sorted[index - 1];
        const current = sorted[index];
        if (previous === undefined || current === undefined) {
          continue;
        }
        if (current.startMs < previous.endMs) {
          return false;
        }
      }
      return true;
    },
    {
      message: 'Сегменты анимации слоя не должны перекрываться.',
      path: ['clips'],
    },
  );

/** Слой композиции сцены. */
export type SceneLayer = z.infer<typeof sceneLayerSchema>;

/** Реплика сцены. */
export const sceneDialogueLineSchema = z.object({
  id: z.uuid(),
  /** Персонаж сцены, которому принадлежит реплика. */
  characterId: z.uuid().nullable().default(null),
  /** Текст реплики: источник для генерации голоса. */
  text: z.string().trim().min(1).max(2_000),
  /** Голосовая модель каталога. */
  voiceModelId: z.uuid().nullable().default(null),
  /** Ассет с аудиодорожкой реплики. */
  audioAssetId: z.uuid().nullable().default(null),
  /** Начало реплики, миллисекунды от начала сцены. */
  startMs: z.number().int().min(0).max(3_600_000).default(0),
  /**
   * Измеренная длительность аудио, миллисекунды.
   *
   * Необязательна: длительность измеряется backend'ом по самому файлу при
   * сборке снимка рендера. Ручной импорт аудио не обязан сопровождаться
   * измерением на стороне клиента.
   */
  durationMs: z.number().int().min(0).max(3_600_000).nullable().default(null),
});

/** Реплика сцены. */
export type SceneDialogueLine = z.infer<typeof sceneDialogueLineSchema>;

/** Композиция сцены. */
export const sceneCompositionSchema = z.object({
  version: z.literal(1),
  layers: z.array(sceneLayerSchema).max(200),
  dialogue: z.array(sceneDialogueLineSchema).max(200),
});

/** Композиция сцены. */
export type SceneComposition = z.infer<typeof sceneCompositionSchema>;

/** Тело сохранения композиции сцены. */
export const sceneCompositionUpdateRequestSchema = z.object({
  layers: z.array(sceneLayerSchema).max(200),
  dialogue: z.array(sceneDialogueLineSchema).max(200),
});

/** Тело сохранения композиции сцены. */
export type SceneCompositionUpdateRequest = z.infer<typeof sceneCompositionUpdateRequestSchema>;

/** Ответ на `GET /scenes/:sceneId/composition`. */
export const sceneCompositionResponseSchema = z.object({
  sceneId: z.string().min(1),
  projectId: z.string().min(1),
  episodeId: z.string().min(1),
  version: z.literal(1),
  layers: z.array(sceneLayerSchema),
  dialogue: z.array(sceneDialogueLineSchema),
  updatedAt: z.string().min(1),
});

/** Ответ на `GET /scenes/:sceneId/composition`. */
export type SceneCompositionResponse = z.infer<typeof sceneCompositionResponseSchema>;

/** Тело генерации голоса реплики. */
export const sceneDialogueVoiceRequestSchema = z.object({
  /** Голосовая модель каталога; если не задана, используется модель реплики. */
  voiceModelId: z.uuid().optional(),
  /** Текст реплики; если не задан, берётся текст из композиции. */
  text: z.string().trim().min(1).max(2_000).optional(),
});

/** Тело генерации голоса реплики. */
export type SceneDialogueVoiceRequest = z.infer<typeof sceneDialogueVoiceRequestSchema>;

/** Ответ на `POST /scenes/:sceneId/dialogue/:lineId/voice`. */
export const sceneDialogueVoiceResponseSchema = z.object({
  lineId: z.string().min(1),
  audioAssetId: z.string().min(1),
  durationMs: z.number().int().min(0),
  provider: z.string().min(1),
});

/** Ответ на `POST /scenes/:sceneId/dialogue/:lineId/voice`. */
export type SceneDialogueVoiceResponse = z.infer<typeof sceneDialogueVoiceResponseSchema>;

/** Тело постановки рендера сцены. */
export const sceneRenderRequestSchema = z.object({
  /** Профиль выдачи; по умолчанию — активный профиль роли `master`. */
  outputProfileId: z.string().min(1).optional(),
  /** Длительность сцены в секундах; по умолчанию — длительность из композиции. */
  durationSeconds: z.number().int().positive().max(3_600).optional(),
});

/** Тело постановки рендера сцены. */
export type SceneRenderRequest = z.infer<typeof sceneRenderRequestSchema>;

/** Ответ на `POST /scenes/:sceneId/render`. */
export const sceneRenderResponseSchema = z.object({
  jobId: z.string().min(1),
  sceneId: z.string().min(1),
  status: z.string().min(1),
});

/** Ответ на `POST /scenes/:sceneId/render`. */
export type SceneRenderResponse = z.infer<typeof sceneRenderResponseSchema>;

/**
 * Ключи полезной нагрузки production render.
 *
 * Снимок рендера собирает backend: клиент не может подменить пути файлов и
 * тайминги. Публичная постановка задачи с этими ключами отклоняется.
 */
export const PRODUCTION_RENDER_PAYLOAD_KEYS = [
  'sceneId',
  'projectId',
  'episodeId',
  'width',
  'height',
  'fps',
  'durationMs',
  'plannedDurationMs',
  'backgroundColor',
  'layers',
  'dialogue',
] as const;

/** Путь к материалу части персонажа. */
export const sceneRenderCharacterPartPathSchema = z.object({
  partId: z.string().min(1).max(120),
  sourcePath: z.string().min(1).max(4_096),
});

/** Сегмент клипа в снимке рендера: документ клипа несёт сам worker. */
export const sceneRenderCharacterSegmentSchema = z.object({
  clipId: z.string().min(1).max(120),
  document: animationClipDocumentSchema,
  startMs: z.number().int().min(0),
  endMs: z.number().int().min(0),
  speed: z.number().min(0.25).max(4),
  transitionMs: z.number().int().min(0).max(2_000),
});

/** Сегмент клипа в снимке рендера: документ клипа несёт сам worker. */
export type SceneRenderCharacterSegment = z.infer<typeof sceneRenderCharacterSegmentSchema>;

/**
 * Персонаж из частей в снимке рендера.
 *
 * Снимок самодостаточен: worker не читает базу, поэтому документ профиля,
 * пути к материалам частей и документы клипов приезжают вместе с задачей.
 */
export const sceneRenderCharacterSchema = z.object({
  profileVersionId: z.string().min(1).max(120),
  document: characterProfileDocumentSchema,
  partPaths: z.array(sceneRenderCharacterPartPathSchema).max(1_024),
  segments: z.array(sceneRenderCharacterSegmentSchema).max(32),
});

/** Слой снимка рендера: путь к файлу вычислен backend'ом. */
export const sceneRenderLayerSchema = z.object({
  id: z.string().min(1).max(100),
  kind: z.enum(SCENE_LAYER_KIND_VALUES),
  name: z.string().min(1).max(200),
  characterId: z.string().nullable(),
  /**
   * Абсолютный путь файла внутри storage root.
   *
   * `null` — слой персонажа, который рисуется из частей по производственному
   * профилю: у него нет единственной картинки.
   */
  sourcePath: z.string().min(1).max(4_096).nullable(),
  positionX: z.number().min(0).max(1),
  positionY: z.number().min(0).max(1),
  scale: z.number().min(0.05).max(3),
  zIndex: z.number().int().min(0).max(999),
  animation: z.enum(SCENE_ANIMATION_VALUES),
  startMs: z.number().int().min(0),
  endMs: z.number().int().min(0).nullable(),
  /** Персонаж из частей: профиль, материалы частей и сегменты клипов. */
  character: sceneRenderCharacterSchema.nullable().default(null),
});

/** Слой снимка рендера. */
export type SceneRenderLayer = z.infer<typeof sceneRenderLayerSchema>;

/** Персонаж из частей в снимке рендера. */
export type SceneRenderCharacter = z.infer<typeof sceneRenderCharacterSchema>;

/** Реплика снимка рендера: путь к аудиофайлу вычислен backend'ом. */
export const sceneRenderDialogueSchema = z.object({
  id: z.string().min(1).max(100),
  characterId: z.string().nullable(),
  /** Абсолютный путь аудиофайла внутри storage root. */
  sourcePath: z.string().min(1).max(4_096),
  startMs: z.number().int().min(0),
  durationMs: z.number().int().min(0),
});

/** Реплика снимка рендера. */
export type SceneRenderDialogue = z.infer<typeof sceneRenderDialogueSchema>;

/**
 * Снимок рендера сцены.
 *
 * Снимок кладётся в `jobs.input_json`: это иммутабельное описание кадра,
 * готовое к сборке worker'ом. Пути внутри снимка абсолютные и лежат внутри
 * storage root — worker проверяет это повторно перед чтением.
 */
export const sceneRenderSnapshotSchema = z.object({
  sceneId: z.string().min(1),
  projectId: z.string().min(1),
  episodeId: z.string().min(1),
  width: z.number().int().min(16).max(7_680),
  height: z.number().int().min(16).max(7_680),
  fps: z.number().int().min(1).max(120),
  durationMs: z.number().int().min(1).max(3_600_000),
  /**
   * Плановая длительность сцены, миллисекунды.
   *
   * `durationMs` — фактическая длительность кадра: она больше плановой, если
   * реплика заканчивается позже. Плановая длительность хранится отдельно,
   * потому что отпечаток кадра описывает содержание сцены, а не параметры
   * конкретного рендера: рендер с укороченной длительностью остаётся кадром
   * той же сцены (ADR-064).
   */
  plannedDurationMs: z.number().int().min(1).max(3_600_000).optional(),
  backgroundColor: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  layers: z.array(sceneRenderLayerSchema).min(1).max(200),
  dialogue: z.array(sceneRenderDialogueSchema).max(200),
  /** Ключевые объекты кадра: по ним backend проверяет safe area профиля. */
  composition: z.object({
    keyObjects: z
      .array(
        z.object({
          id: z.string().min(1).max(100),
          left: z.number().min(0).max(1),
          top: z.number().min(0).max(1),
          width: z.number().positive().max(1),
          height: z.number().positive().max(1),
        }),
      )
      .max(100),
  }),
});

/** Снимок рендера сцены. */
export type SceneRenderSnapshot = z.infer<typeof sceneRenderSnapshotSchema>;

/**
 * Состояние локальных движков производства.
 *
 * Ответ отвечает на вопрос «чем студия может производить сейчас»: доступность
 * движков проверяется фактически, а не по записи в базе. Поле `checkedAt`
 * показывает, когда движок проверяли: «доступен» — это факт последней
 * проверки, а не предположение о текущем состоянии.
 */
export const productionEnginesResponseSchema = z.object({
  tts: z.array(
    z.object({
      provider: z.string().min(1),
      available: z.boolean(),
      reason: z.string().nullable(),
      /** Момент последней проверки движка; `null` — движок не проверяли. */
      checkedAt: z.string().min(1).nullable(),
    }),
  ),
  ffmpeg: z.object({
    available: z.boolean(),
    /** Момент последней проверки FFmpeg; `null` — движок не проверяли. */
    checkedAt: z.string().min(1).nullable(),
    /** Причина: `not_checked`, `not_found`, `timeout`, `probe_failed`. */
    reason: z.string().nullable(),
  }),
});

/** Состояние локальных движков производства. */
export type ProductionEnginesResponse = z.infer<typeof productionEnginesResponseSchema>;
