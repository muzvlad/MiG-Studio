/**
 * Контракты сценария и раскадровки (Stage 16).
 *
 * Контракт отвечает за форму данных: каталог локаций проекта, сценарий
 * (ревизию) эпизода, строки сценария и производную модель раскадровки.
 * Принадлежность проекту, статусы и правила переходов проверяет доменный слой.
 */
import { z } from 'zod';

import {
  APPROVAL_STATUS_VALUES,
  CAMERA_MOVEMENT_VALUES,
  SCRIPT_LINE_KIND_VALUES,
  SHOT_TYPE_VALUES,
} from '@mig-studio/shared';

import { sceneCompositionSchema } from './production.js';

/** Тело создания локации. */
export const locationCreateRequestSchema = z.object({
  name: z.string().trim().min(1).max(200),
  description: z.string().max(10_000).optional(),
  /** Ассет категории `backgrounds`: плашка локации. */
  backgroundAssetId: z.uuid().nullable().optional(),
});

/** Тело создания локации. */
export type LocationCreateRequest = z.infer<typeof locationCreateRequestSchema>;

/** Тело частичного обновления локации. */
export const locationUpdateRequestSchema = z
  .object({
    name: z.string().trim().min(1).max(200).optional(),
    description: z.string().max(10_000).optional(),
    backgroundAssetId: z.uuid().nullable().optional(),
  })
  .refine((body) => Object.keys(body).length > 0, {
    message: 'Не передано ни одно поле для обновления.',
  });

/** Тело частичного обновления локации. */
export type LocationUpdateRequest = z.infer<typeof locationUpdateRequestSchema>;

/** Локация в ответе API. */
export const locationResponseSchema = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  name: z.string().min(1),
  description: z.string(),
  backgroundAssetId: z.string().nullable(),
  status: z.enum(APPROVAL_STATUS_VALUES),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});

/** Локация в ответе API. */
export type LocationResponse = z.infer<typeof locationResponseSchema>;

/** Список локаций в ответе API. */
export const locationListResponseSchema = z.array(locationResponseSchema);

/** Список локаций в ответе API. */
export type LocationListResponse = z.infer<typeof locationListResponseSchema>;

/** Тело создания сценария эпизода. */
export const episodeScriptCreateRequestSchema = z.object({
  title: z.string().trim().min(1).max(200),
  logline: z.string().max(2_000).optional(),
  synopsis: z.string().max(20_000).optional(),
});

/** Тело создания сценария эпизода. */
export type EpisodeScriptCreateRequest = z.infer<typeof episodeScriptCreateRequestSchema>;

/** Тело частичного обновления сценария эпизода. */
export const episodeScriptUpdateRequestSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    logline: z.string().max(2_000).optional(),
    synopsis: z.string().max(20_000).optional(),
  })
  .refine((body) => Object.keys(body).length > 0, {
    message: 'Не передано ни одно поле для обновления.',
  });

/** Тело частичного обновления сценария эпизода. */
export type EpisodeScriptUpdateRequest = z.infer<typeof episodeScriptUpdateRequestSchema>;

/** Сценарий эпизода в ответе API. */
export const episodeScriptResponseSchema = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  episodeId: z.string().min(1),
  title: z.string().min(1),
  logline: z.string(),
  synopsis: z.string(),
  status: z.enum(APPROVAL_STATUS_VALUES),
  /** Количество сцен, принадлежащих сценарию. */
  sceneCount: z.number().int().nonnegative(),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
  submittedAt: z.string().nullable(),
  approvedAt: z.string().nullable(),
  archivedAt: z.string().nullable(),
});

/** Сценарий эпизода в ответе API. */
export type EpisodeScriptResponse = z.infer<typeof episodeScriptResponseSchema>;

/** Тело создания строки сценария. */
export const scriptLineCreateRequestSchema = z.object({
  kind: z.enum(SCRIPT_LINE_KIND_VALUES),
  text: z.string().trim().min(1).max(4_000),
  /** Персонаж реплики; обязателен для `dialogue`. */
  characterId: z.uuid().nullable().optional(),
  /** Позиция строки в сцене; по умолчанию — в конце. */
  sortOrder: z.number().int().nonnegative().optional(),
});

/** Тело создания строки сценария. */
export type ScriptLineCreateRequest = z.infer<typeof scriptLineCreateRequestSchema>;

/** Тело частичного обновления строки сценария. */
export const scriptLineUpdateRequestSchema = z
  .object({
    kind: z.enum(SCRIPT_LINE_KIND_VALUES).optional(),
    text: z.string().trim().min(1).max(4_000).optional(),
    characterId: z.uuid().nullable().optional(),
    sortOrder: z.number().int().nonnegative().optional(),
  })
  .refine((body) => Object.keys(body).length > 0, {
    message: 'Не передано ни одно поле для обновления.',
  });

/** Тело частичного обновления строки сценария. */
export type ScriptLineUpdateRequest = z.infer<typeof scriptLineUpdateRequestSchema>;

/** Тело перестановки строк сценария. */
export const scriptLineOrderRequestSchema = z.object({
  /** Полный порядок строк сцены: идентификаторы в новой последовательности. */
  lineIds: z.array(z.uuid()).max(1_000),
});

/** Тело перестановки строк сценария. */
export type ScriptLineOrderRequest = z.infer<typeof scriptLineOrderRequestSchema>;

/** Строка сценария в ответе API. */
export const scriptLineResponseSchema = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  sceneId: z.string().min(1),
  sortOrder: z.number().int().nonnegative(),
  kind: z.enum(SCRIPT_LINE_KIND_VALUES),
  characterId: z.string().nullable(),
  characterName: z.string().nullable(),
  text: z.string(),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});

/** Строка сценария в ответе API. */
export type ScriptLineResponse = z.infer<typeof scriptLineResponseSchema>;

/** Список строк сценария в ответе API. */
export const scriptLineListResponseSchema = z.array(scriptLineResponseSchema);

/** Список строк сценария в ответе API. */
export type ScriptLineListResponse = z.infer<typeof scriptLineListResponseSchema>;

/** Строка сценария в раскадровке. */
export const storyboardLineSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(SCRIPT_LINE_KIND_VALUES),
  characterId: z.string().nullable(),
  characterName: z.string().nullable(),
  text: z.string(),
  /** Оценка длительности речи, миллисекунды; для `action` — ноль. */
  estimatedDurationMs: z.number().int().nonnegative(),
});

/** Строка сценария в раскадровке. */
export type StoryboardLine = z.infer<typeof storyboardLineSchema>;

/** Персонаж в кадре раскадровки. */
export const storyboardCharacterSchema = z.object({
  characterId: z.string().min(1),
  name: z.string().min(1),
});

/** Персонаж в кадре раскадровки. */
export type StoryboardCharacter = z.infer<typeof storyboardCharacterSchema>;

/** Кадр раскадровки. */
export const storyboardShotSchema = z.object({
  sceneId: z.string().min(1),
  /** Порядковый номер кадра в раскадровке, с единицы. */
  number: z.number().int().positive(),
  title: z.string().min(1),
  /** Slug line кадра. */
  heading: z.string().nullable(),
  description: z.string(),
  shotType: z.enum(SHOT_TYPE_VALUES).nullable(),
  cameraMovement: z.enum(CAMERA_MOVEMENT_VALUES).nullable(),
  durationMs: z.number().int().nonnegative(),
  /** Накопленное начало кадра в эпизоде, миллисекунды. */
  startMs: z.number().int().nonnegative(),
  locationId: z.string().nullable(),
  locationName: z.string().nullable(),
  /** Фон кадра: ассет фонового слоя композиции сцены. */
  backgroundAssetId: z.string().nullable(),
  characters: z.array(storyboardCharacterSchema),
  lines: z.array(storyboardLineSchema),
  /** Оценка длительности речи в кадре, миллисекунды. */
  estimatedDialogueMs: z.number().int().nonnegative(),
  /** Перебор хронометража: оценка речи больше длительности кадра. */
  overflowMs: z.number().int().nonnegative(),
});

/** Кадр раскадровки. */
export type StoryboardShot = z.infer<typeof storyboardShotSchema>;

/**
 * Раскадровка эпизода.
 *
 * Производная модель: сервер собирает её из сцен эпизода, строк сценария и
 * композиций сцен, поэтому отдельного хранилища раскадровки нет.
 */
export const storyboardResponseSchema = z.object({
  projectId: z.string().min(1),
  episodeId: z.string().min(1),
  script: episodeScriptResponseSchema.nullable(),
  shots: z.array(storyboardShotSchema),
  /** Суммарная длительность кадров, миллисекунды. */
  totalDurationMs: z.number().int().nonnegative(),
  /** Целевая длительность эпизода, миллисекунды. */
  targetDurationMs: z.number().int().nonnegative(),
});

/** Раскадровка эпизода. */
export type StoryboardResponse = z.infer<typeof storyboardResponseSchema>;

/**
 * Ответ на `POST /scenes/:sceneId/script/sync`.
 *
 * Возвращается обновлённая композиция сцены: синхронизация переносит реплики
 * сценария в постановку и показывает результат сразу.
 */
export const scriptSyncResponseSchema = z.object({
  sceneId: z.string().min(1),
  /** Количество перенесённых реплик. */
  syncedLineCount: z.number().int().nonnegative(),
  /** Количество персонажей, привязанных к сцене по репликам. */
  linkedCharacterCount: z.number().int().nonnegative(),
  composition: sceneCompositionSchema,
});

/** Ответ на `POST /scenes/:sceneId/script/sync`. */
export type ScriptSyncResponse = z.infer<typeof scriptSyncResponseSchema>;
