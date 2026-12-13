/**
 * Контракты анимационной библиотеки.
 *
 * Клип — переиспользуемое движение персонажа: набор дорожек с ключевыми
 * кадрами, адресуемых по семантическим ролям костей. Клип принадлежит
 * проекту и поэтому работает у любого персонажа, чей профиль сопоставляет
 * роли с костями.
 *
 * Контракт отвечает за форму данных; принадлежность проекту, статус клипа и
 * пригодность ключевых кадров проверяет доменный слой.
 */
import { z } from 'zod';

import {
  ANIMATION_CLIP_CATEGORY_VALUES as SHARED_ANIMATION_CLIP_CATEGORY_VALUES,
  ANIMATION_INTERPOLATION_VALUES as SHARED_ANIMATION_INTERPOLATION_VALUES,
  APPROVAL_STATUS_VALUES,
} from '@mig-studio/shared';

/** Категория анимационного клипа. */
export const ANIMATION_CLIP_CATEGORY_VALUES = SHARED_ANIMATION_CLIP_CATEGORY_VALUES;

/** Категория анимационного клипа. */
export type AnimationClipCategory = (typeof ANIMATION_CLIP_CATEGORY_VALUES)[number];

/** Режим интерполяции между ключевыми кадрами. */
export const ANIMATION_INTERPOLATION_VALUES = SHARED_ANIMATION_INTERPOLATION_VALUES;

/** Режим интерполяции между ключевыми кадрами. */
export type AnimationInterpolation = (typeof ANIMATION_INTERPOLATION_VALUES)[number];

/** Ключевой кадр дорожки анимации. */
export const animationKeyframeSchema = z.object({
  /** Момент времени от начала клипа, миллисекунды. */
  timeMs: z.number().int().min(0).max(600_000),
  /** Собственный поворот, градусы. */
  rotation: z.number().finite().min(-3_600).max(3_600),
  /** Сдвиг по горизонтали, доля холста. */
  offsetX: z.number().finite().min(-4).max(4),
  /** Сдвиг по вертикали, доля холста. */
  offsetY: z.number().finite().min(-4).max(4),
  /** Масштаб. */
  scale: z.number().finite().positive().max(20),
  /** Прозрачность части: 1 — непрозрачная, 0 — полностью прозрачная. */
  opacity: z.number().finite().min(0).max(1).default(1),
  /** Интерполяция до следующего ключевого кадра. */
  interpolation: z.enum(ANIMATION_INTERPOLATION_VALUES).default('linear'),
});

/** Ключевой кадр дорожки анимации. */
export type AnimationKeyframe = z.infer<typeof animationKeyframeSchema>;

/** Дорожка анимации: персонаж целиком или одна семантическая роль кости. */
export const animationTrackSchema = z
  .object({
    /**
     * `character` — весь персонаж, `bone` — кость по роли, `part` — часть по
     * идентификатору.
     */
    target: z.enum(['character', 'bone', 'part']),
    /** Семантическая роль кости; обязательна для дорожки кости. */
    role: z.string().trim().min(1).max(40).optional(),
    /** Идентификатор части; обязателен для дорожки части. */
    partId: z.string().trim().min(1).max(120).optional(),
    /** Ключевые кадры дорожки по возрастанию времени. */
    keyframes: z.array(animationKeyframeSchema).min(1).max(256),
  })
  .refine((track) => track.target !== 'bone' || (track.role !== undefined && track.role !== ''), {
    message: 'Дорожка кости должна указывать роль.',
    path: ['role'],
  })
  .refine((track) => track.target !== 'part' || (track.partId !== undefined && track.partId !== ''), {
    message: 'Дорожка части должна указывать идентификатор части.',
    path: ['partId'],
  });

/** Дорожка анимации. */
export type AnimationTrack = z.infer<typeof animationTrackSchema>;

/** Документ анимационного клипа. */
export const animationClipDocumentSchema = z.object({
  /** Версия формата документа. */
  version: z.literal(1),
  /** Длительность клипа, миллисекунды. */
  durationMs: z.number().int().min(100).max(600_000),
  /** Признак зацикливания клипа. */
  loop: z.boolean().default(false),
  /** Дорожки анимации. */
  tracks: z.array(animationTrackSchema).max(64),
})
.refine((document) => {
  const partIds = new Set<string>();
  for (const track of document.tracks) {
    if (track.target === 'part') {
      const partId = track.partId ?? '';
      if (partId === '' || partIds.has(partId)) {
        return false;
      }
      partIds.add(partId);
    }
  }
  return true;
}, {
  message: 'Дорожки частей должны указывать уникальные идентификаторы частей.',
  path: ['tracks'],
});

/** Документ анимационного клипа. */
export type AnimationClipDocument = z.infer<typeof animationClipDocumentSchema>;

/** Тело создания клипа библиотеки. */
export const animationClipCreateRequestSchema = z.object({
  /** Имя клипа в проекте. */
  name: z.string().trim().min(1).max(120),
  /** Категория клипа: определяет, в каких сценах он используется по умолчанию. */
  category: z.enum(ANIMATION_CLIP_CATEGORY_VALUES),
  /** Документ клипа. */
  document: animationClipDocumentSchema,
});

/** Тело создания клипа библиотеки. */
export type AnimationClipCreateRequest = z.infer<typeof animationClipCreateRequestSchema>;

/** Тело правки документа клипа. */
export const animationClipUpdateRequestSchema = z.object({
  /** Документ клипа. */
  document: animationClipDocumentSchema,
});

/** Тело правки документа клипа. */
export type AnimationClipUpdateRequest = z.infer<typeof animationClipUpdateRequestSchema>;

/** Анимационный клип библиотеки в ответе API. */
export const animationClipResponseSchema = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  name: z.string().min(1),
  category: z.enum(ANIMATION_CLIP_CATEGORY_VALUES),
  status: z.enum(APPROVAL_STATUS_VALUES),
  document: animationClipDocumentSchema,
  durationMs: z.number().int().positive(),
  loop: z.boolean(),
  createdBy: z.string().min(1),
  createdAt: z.string().min(1),
  submittedAt: z.string().nullable(),
  approvedAt: z.string().nullable(),
  archivedAt: z.string().nullable(),
});

/** Анимационный клип библиотеки в ответе API. */
export type AnimationClipResponse = z.infer<typeof animationClipResponseSchema>;

/** Список клипов библиотеки в ответе API. */
export const animationClipListResponseSchema = z.array(animationClipResponseSchema);

/** Список клипов библиотеки в ответе API. */
export type AnimationClipListResponse = z.infer<typeof animationClipListResponseSchema>;

/** Ответ на решение по клипу библиотеки. */
export const animationClipActionResponseSchema = z.object({
  clipId: z.string().min(1),
  status: z.enum(APPROVAL_STATUS_VALUES),
  /** Версия, вытесненная утверждением новой: в библиотеке клипов её нет. */
  archivedClipId: z.string().nullable(),
});

/** Ответ на решение по клипу библиотеки. */
export type AnimationClipActionResponse = z.infer<typeof animationClipActionResponseSchema>;

/**
 * Сегмент воспроизведения клипа в слое композиции.
 *
 * Сегмент задаёт, какой клип и в какое время сцены показывается, с какой
 * скоростью и как он переходит от предыдущего сегмента.
 */
export const sceneLayerClipSegmentSchema = z
  .object({
    /** Идентификатор сегмента внутри слоя. */
    id: z.uuid(),
    /** Клип библиотеки проекта. */
    clipId: z.uuid(),
    /** Начало сегмента в сцене, миллисекунды. */
    startMs: z.number().int().min(0).max(3_600_000),
    /** Конец сегмента в сцене, миллисекунды. */
    endMs: z.number().int().min(0).max(3_600_000),
    /** Скорость воспроизведения клипа. */
    speed: z.number().min(0.25).max(4).default(1),
    /** Длительность кроссфейда с предыдущим сегментом, миллисекунды. */
    transitionMs: z.number().int().min(0).max(2_000).default(0),
  })
  .refine((segment) => segment.endMs > segment.startMs, {
    message: 'Конец сегмента должен быть позже начала.',
    path: ['endMs'],
  });

/** Сегмент воспроизведения клипа в слое композиции. */
export type SceneLayerClipSegment = z.infer<typeof sceneLayerClipSegmentSchema>;
