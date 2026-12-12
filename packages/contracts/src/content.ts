/**
 * Контракты домена контента: персонажи, эпизоды и сцены.
 *
 * Межпроектные связи не выражаются в контракте: сцена может ссылаться только на
 * персонажа своего проекта, и это обеспечивает сама БД composite-foreign key'ами
 * (ADR-033). Контракт отвечает за форму данных, доменный слой — за границы
 * проектов и жизненный цикл сущностей.
 */
import { z } from 'zod';

import {
  APPROVAL_STATUS_VALUES,
  CAMERA_MOVEMENT_VALUES,
  CANONICAL_KIND_VALUES,
  EPISODE_STATUS_VALUES,
  OUTPUT_PROFILE_ROLE_VALUES,
  SCENE_READINESS_STATUS_VALUES,
  SHOT_TYPE_VALUES,
} from '@mig-studio/shared';

/** Тело создания персонажа. */
export const characterCreateRequestSchema = z.object({
  name: z.string().trim().min(1).max(200),
  description: z.string().max(10_000).optional(),
  age: z.string().trim().max(100).optional(),
  height: z.string().trim().max(100).optional(),
  appearanceFeatures: z.string().max(10_000).optional(),
  personalityFeatures: z.string().max(10_000).optional(),
  speechStyle: z.string().max(10_000).optional(),
  approvalStatus: z.enum(APPROVAL_STATUS_VALUES).optional(),
  additionalMetadata: z.record(z.string(), z.unknown()).optional(),
});

/** Тело создания персонажа. */
export type CharacterCreateRequest = z.infer<typeof characterCreateRequestSchema>;

/** Тело частичного обновления персонажа. */
export const characterUpdateRequestSchema = z
  .object({
    name: z.string().trim().min(1).max(200).optional(),
    description: z.string().max(10_000).optional(),
    age: z.string().trim().max(100).optional(),
    height: z.string().trim().max(100).optional(),
    appearanceFeatures: z.string().max(10_000).optional(),
    personalityFeatures: z.string().max(10_000).optional(),
    speechStyle: z.string().max(10_000).optional(),
    approvalStatus: z.enum(APPROVAL_STATUS_VALUES).optional(),
    additionalMetadata: z.record(z.string(), z.unknown()).optional(),
  })
  .refine((body) => Object.keys(body).length > 0, {
    message: 'Не передано ни одно поле для обновления.',
  });

/** Тело частичного обновления персонажа. */
export type CharacterUpdateRequest = z.infer<typeof characterUpdateRequestSchema>;

/** Персонаж в ответе API. */
export const characterResponseSchema = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  name: z.string().min(1),
  description: z.string(),
  age: z.string(),
  height: z.string(),
  appearanceFeatures: z.string(),
  personalityFeatures: z.string(),
  speechStyle: z.string(),
  approvalStatus: z.enum(APPROVAL_STATUS_VALUES),
  additionalMetadata: z.record(z.string(), z.unknown()),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});

/** Персонаж в ответе API. */
export type CharacterResponse = z.infer<typeof characterResponseSchema>;

/** Ответ на `GET /projects/:projectId/characters`: список персонажей. */
export const characterListResponseSchema = z.array(characterResponseSchema);

/** Ответ на `GET /projects/:projectId/characters`: список персонажей. */
export type CharacterListResponse = z.infer<typeof characterListResponseSchema>;

/** Тело создания эпизода. */
export const episodeCreateRequestSchema = z.object({
  episodeNumber: z.number().int().positive(),
  title: z.string().trim().min(1).max(200),
  description: z.string().max(10_000).optional(),
  status: z.enum(EPISODE_STATUS_VALUES).optional(),
  targetDurationSeconds: z.number().int().positive().max(86_400).optional(),
  primaryProfileRole: z.enum(OUTPUT_PROFILE_ROLE_VALUES).optional(),
  secondaryProfileRole: z.enum(OUTPUT_PROFILE_ROLE_VALUES).optional(),
});

/** Тело создания эпизода. */
export type EpisodeCreateRequest = z.infer<typeof episodeCreateRequestSchema>;

/** Тело частичного обновления эпизода. */
export const episodeUpdateRequestSchema = z
  .object({
    episodeNumber: z.number().int().positive().optional(),
    title: z.string().trim().min(1).max(200).optional(),
    description: z.string().max(10_000).optional(),
    status: z.enum(EPISODE_STATUS_VALUES).optional(),
    targetDurationSeconds: z.number().int().positive().max(86_400).optional(),
    primaryProfileRole: z.enum(OUTPUT_PROFILE_ROLE_VALUES).optional(),
    secondaryProfileRole: z.enum(OUTPUT_PROFILE_ROLE_VALUES).optional(),
  })
  .refine((body) => Object.keys(body).length > 0, {
    message: 'Не передано ни одно поле для обновления.',
  });

/** Тело частичного обновления эпизода. */
export type EpisodeUpdateRequest = z.infer<typeof episodeUpdateRequestSchema>;

/** Эпизод в ответе API. */
export const episodeResponseSchema = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  episodeNumber: z.number().int().positive(),
  title: z.string().min(1),
  description: z.string(),
  status: z.enum(EPISODE_STATUS_VALUES),
  targetDurationSeconds: z.number().int().positive(),
  primaryProfileRole: z.string().min(1),
  secondaryProfileRole: z.string().min(1),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});

/** Эпизод в ответе API. */
export type EpisodeResponse = z.infer<typeof episodeResponseSchema>;

/** Ответ на `GET /projects/:projectId/episodes`: список эпизодов. */
export const episodeListResponseSchema = z.array(episodeResponseSchema);

/** Ответ на `GET /projects/:projectId/episodes`: список эпизодов. */
export type EpisodeListResponse = z.infer<typeof episodeListResponseSchema>;

/** Тело создания сцены. */
export const sceneCreateRequestSchema = z.object({
  sortOrder: z.number().int().nonnegative().optional(),
  title: z.string().trim().min(1).max(200),
  description: z.string().max(10_000).optional(),
  durationSeconds: z.number().int().positive().max(86_400).optional(),
  scriptText: z.string().max(200_000).optional(),
  readinessStatus: z.enum(SCENE_READINESS_STATUS_VALUES).optional(),
  notes: z.string().max(20_000).optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
  /** Сценарий (ревизия), которому принадлежит сцена. */
  scriptId: z.uuid().nullable().optional(),
  /** Slug line кадра: «ИНТ. КОМНАТА — ДЕНЬ». */
  heading: z.string().max(500).nullable().optional(),
  /** Локация, в которой снимается кадр. */
  locationId: z.uuid().nullable().optional(),
  /** Тип кадра. */
  shotType: z.enum(SHOT_TYPE_VALUES).nullable().optional(),
  /** Движение камеры. */
  cameraMovement: z.enum(CAMERA_MOVEMENT_VALUES).nullable().optional(),
});

/** Тело создания сцены. */
export type SceneCreateRequest = z.infer<typeof sceneCreateRequestSchema>;

/** Тело частичного обновления сцены. */
export const sceneUpdateRequestSchema = z
  .object({
    sortOrder: z.number().int().nonnegative().optional(),
    title: z.string().trim().min(1).max(200).optional(),
    description: z.string().max(10_000).optional(),
    durationSeconds: z.number().int().positive().max(86_400).optional(),
    scriptText: z.string().max(200_000).optional(),
    readinessStatus: z.enum(SCENE_READINESS_STATUS_VALUES).optional(),
    notes: z.string().max(20_000).optional(),
    metadata: z.record(z.string(), z.unknown()).optional(),
    /** Сценарий (ревизия), которому принадлежит сцена. */
    scriptId: z.uuid().nullable().optional(),
    /** Slug line кадра: «ИНТ. КОМНАТА — ДЕНЬ». */
    heading: z.string().max(500).nullable().optional(),
    /** Локация, в которой снимается кадр. */
    locationId: z.uuid().nullable().optional(),
    /** Тип кадра. */
    shotType: z.enum(SHOT_TYPE_VALUES).nullable().optional(),
    /** Движение камеры. */
    cameraMovement: z.enum(CAMERA_MOVEMENT_VALUES).nullable().optional(),
  })
  .refine((body) => Object.keys(body).length > 0, {
    message: 'Не передано ни одно поле для обновления.',
  });

/** Тело частичного обновления сцены. */
export type SceneUpdateRequest = z.infer<typeof sceneUpdateRequestSchema>;

/** Сцена в ответе API. */
export const sceneResponseSchema = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  episodeId: z.string().min(1),
  sortOrder: z.number().int().nonnegative(),
  title: z.string().min(1),
  description: z.string(),
  durationSeconds: z.number().int().positive(),
  scriptText: z.string(),
  readinessStatus: z.enum(SCENE_READINESS_STATUS_VALUES),
  notes: z.string(),
  metadata: z.record(z.string(), z.unknown()),
  /** Сценарий (ревизия), которому принадлежит сцена. */
  scriptId: z.string().nullable(),
  /** Slug line кадра. */
  heading: z.string().nullable(),
  /** Локация кадра. */
  locationId: z.string().nullable(),
  /** Тип кадра. */
  shotType: z.enum(SHOT_TYPE_VALUES).nullable(),
  /** Движение камеры. */
  cameraMovement: z.enum(CAMERA_MOVEMENT_VALUES).nullable(),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});

/** Сцена в ответе API. */
export type SceneResponse = z.infer<typeof sceneResponseSchema>;

/** Ответ на `GET /episodes/:episodeId/scenes`: список сцен. */
export const sceneListResponseSchema = z.array(sceneResponseSchema);

/** Ответ на `GET /episodes/:episodeId/scenes`: список сцен. */
export type SceneListResponse = z.infer<typeof sceneListResponseSchema>;

/** Тело связывания персонажа со сценой. */
export const sceneCharacterLinkRequestSchema = z.object({
  characterId: z.uuid(),
});

/** Тело связывания персонажа со сценой. */
export type SceneCharacterLinkRequest = z.infer<typeof sceneCharacterLinkRequestSchema>;

/** Персонаж, участвующий в сцене. */
export const sceneCharacterResponseSchema = z.object({
  characterId: z.string().min(1),
  characterName: z.string().min(1),
});

/** Персонаж, участвующий в сцене. */
export type SceneCharacterResponse = z.infer<typeof sceneCharacterResponseSchema>;

/** Ответ на `GET /scenes/:sceneId/characters`: состав персонажей сцены. */
export const sceneCharacterListResponseSchema = z.array(sceneCharacterResponseSchema);

/** Ответ на `GET /scenes/:sceneId/characters`: состав персонажей сцены. */
export type SceneCharacterListResponse = z.infer<typeof sceneCharacterListResponseSchema>;

/**
 * Тело привязки канонической версии к персонажу сцены.
 *
 * Передаётся версия, а не материал: сцена фиксирует snapshot точной approved
 * version (`docs/ARCHITECTURE.md` §9.4). Роль привязки (`model_sheet`,
 * `turnaround`, `reference`) определяется видом канонического материала.
 */
export const sceneCanonicalReferenceCreateRequestSchema = z.object({
  characterId: z.uuid(),
  versionId: z.uuid(),
});

/** Тело привязки канонической версии к персонажу сцены. */
export type SceneCanonicalReferenceCreateRequest = z.infer<
  typeof sceneCanonicalReferenceCreateRequestSchema
>;

/** Привязка сцены к точной канонической версии в ответе API. */
export const sceneCanonicalReferenceResponseSchema = z.object({
  projectId: z.string().min(1),
  sceneId: z.string().min(1),
  characterId: z.string().min(1),
  characterName: z.string().min(1),
  canonicalAssetId: z.string().min(1),
  canonicalName: z.string().min(1),
  versionId: z.string().min(1),
  versionNumber: z.number().int().positive(),
  role: z.enum(CANONICAL_KIND_VALUES),
  status: z.enum(APPROVAL_STATUS_VALUES),
  createdAt: z.string().min(1),
});

/** Привязка сцены к точной канонической версии в ответе API. */
export type SceneCanonicalReferenceResponse = z.infer<
  typeof sceneCanonicalReferenceResponseSchema
>;

/** Ответ на `GET /scenes/:sceneId/canonical-references`: список привязок. */
export const sceneCanonicalReferenceListResponseSchema = z.array(
  sceneCanonicalReferenceResponseSchema,
);

/** Ответ на `GET /scenes/:sceneId/canonical-references`: список привязок. */
export type SceneCanonicalReferenceListResponse = z.infer<
  typeof sceneCanonicalReferenceListResponseSchema
>;
