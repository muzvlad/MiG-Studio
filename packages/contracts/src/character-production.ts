/**
 * Контракты производственного профиля персонажа.
 *
 * Профиль описывает персонажа, подготовленного к анимации: части тела, кости
 * рига, позы и голос. Документ версии — иммутабельный снимок: утверждённая
 * версия не меняется, поэтому сцена всегда ссылается на точный состав
 * персонажа, который утвердил пользователь.
 *
 * Границы проектов и жизненный цикл версий выражает доменный слой и база
 * данных; контракт отвечает за форму данных.
 */
import { z } from 'zod';

import { APPROVAL_STATUS_VALUES } from '@mig-studio/shared';

/** Идентификатор части, кости или позы внутри документа профиля. */
export const characterProfileNodeIdSchema = z.string().trim().min(1).max(120);

/** Кость рига: точка опоры и направление относительно родителя. */
export const characterProfileBoneSchema = z.object({
  id: characterProfileNodeIdSchema,
  name: z.string().trim().min(1).max(120),
  parentId: characterProfileNodeIdSchema.nullable(),
  offsetX: z.number().finite(),
  offsetY: z.number().finite(),
  rotation: z.number().finite(),
});

/** Графическая часть персонажа. */
export const characterProfilePartSchema = z.object({
  id: characterProfileNodeIdSchema,
  name: z.string().trim().min(1).max(120),
  assetId: z.string().min(1),
  boneId: characterProfileNodeIdSchema.nullable(),
  pivotX: z.number().finite(),
  pivotY: z.number().finite(),
  offsetX: z.number().finite(),
  offsetY: z.number().finite(),
  rotation: z.number().finite(),
  scale: z.number().finite().positive(),
  zIndex: z.number().int(),
  /** Прозрачность части: 1 — непрозрачная, 0 — полностью прозрачная. */
  opacity: z.number().finite().min(0).max(1).default(1),
});

/** Преобразование кости в позе. */
export const characterProfilePoseTransformSchema = z.object({
  boneId: characterProfileNodeIdSchema,
  rotation: z.number().finite(),
  offsetX: z.number().finite(),
  offsetY: z.number().finite(),
  scale: z.number().finite().positive(),
});

/** Именованная поза: набор преобразований костей. */
export const characterProfilePoseSchema = z.object({
  id: characterProfileNodeIdSchema,
  name: z.string().trim().min(1).max(120),
  transforms: z.array(characterProfilePoseTransformSchema),
});

/** Настройки голоса персонажа. */
export const characterProfileVoiceSchema = z.object({
  voiceModelId: z.string().min(1).nullable(),
  speed: z.number().finite().min(0.5).max(2),
  pitch: z.number().finite().min(-12).max(12),
  pauseMs: z.number().int().min(0).max(10_000),
});

/** Рабочий холст персонажа. */
export const characterProfileCanvasSchema = z.object({
  width: z.number().int().positive().max(16_384),
  height: z.number().int().positive().max(16_384),
});

/**
 * Сопоставление семантической роли с костью: «arm_r» → идентификатор кости.
 *
 * Роли нужны анимационным клипам: клип библиотеки адресует кость по смыслу и
 * поэтому работает у разных персонажей. Поле необязательное: профиль без ролей
 * остаётся валидным.
 */
export const characterProfileBoneRolesSchema = z.record(
  z.string().trim().min(1).max(40),
  characterProfileNodeIdSchema,
);

/** Сопоставление семантической роли с костью. */
export type CharacterProfileBoneRoles = z.infer<typeof characterProfileBoneRolesSchema>;

/** Документ производственного профиля персонажа. */
export const characterProfileDocumentSchema = z.object({
  version: z.literal(1),
  canvas: characterProfileCanvasSchema,
  bones: z.array(characterProfileBoneSchema).max(512),
  parts: z.array(characterProfilePartSchema).max(1_024),
  poses: z.array(characterProfilePoseSchema).max(256),
  boneRoles: characterProfileBoneRolesSchema.optional(),
  voice: characterProfileVoiceSchema,
});

/** Документ производственного профиля персонажа. */
export type CharacterProfileDocument = z.infer<typeof characterProfileDocumentSchema>;

/** Тело создания черновика версии профиля. */
export const characterProfileVersionCreateRequestSchema = z.object({
  /**
   * Копировать документ утверждённой версии.
   *
   * `false` — создать пустой профиль. Значение по умолчанию — `true`: новый
   * черновик почти всегда продолжает предыдущую работу, а не начинает с нуля.
   */
  copyApproved: z.boolean().optional(),
});

/** Тело создания черновика версии профиля. */
export type CharacterProfileVersionCreateRequest = z.infer<
  typeof characterProfileVersionCreateRequestSchema
>;

/** Тело правки документа черновика. */
export const characterProfileVersionUpdateRequestSchema = z.object({
  document: characterProfileDocumentSchema,
});

/** Тело правки документа черновика. */
export type CharacterProfileVersionUpdateRequest = z.infer<
  typeof characterProfileVersionUpdateRequestSchema
>;

/** Версия производственного профиля в ответе API. */
export const characterProfileVersionResponseSchema = z.object({
  id: z.string().min(1),
  profileId: z.string().min(1),
  versionNumber: z.number().int().positive(),
  status: z.enum(APPROVAL_STATUS_VALUES),
  document: characterProfileDocumentSchema,
  createdBy: z.string().min(1),
  createdAt: z.string().min(1),
  submittedAt: z.string().nullable(),
  approvedAt: z.string().nullable(),
  archivedAt: z.string().nullable(),
});

/** Версия производственного профиля в ответе API. */
export type CharacterProfileVersionResponse = z.infer<
  typeof characterProfileVersionResponseSchema
>;

/** Производственный профиль персонажа в ответе API. */
export const characterProductionProfileResponseSchema = z.object({
  id: z.string().min(1),
  projectId: z.string().min(1),
  characterId: z.string().min(1),
  characterName: z.string().min(1),
  /** Утверждённая версия профиля, если она есть. */
  approvedVersionId: z.string().nullable(),
  /** Полная история версий: от новых к старым. */
  versions: z.array(characterProfileVersionResponseSchema),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});

/** Производственный профиль персонажа в ответе API. */
export type CharacterProductionProfileResponse = z.infer<
  typeof characterProductionProfileResponseSchema
>;

/** Ответ на решение по версии производственного профиля. */
export const characterProfileVersionActionResponseSchema = z.object({
  profileId: z.string().min(1),
  versionId: z.string().min(1),
  status: z.enum(APPROVAL_STATUS_VALUES),
  /** Версия, вытесненная утверждением новой. */
  archivedVersionId: z.string().nullable(),
});

/** Ответ на решение по версии производственного профиля. */
export type CharacterProfileVersionActionResponse = z.infer<
  typeof characterProfileVersionActionResponseSchema
>;

/** Тело привязки персонажа сцены к версии производственного профиля. */
export const sceneCharacterProfileReferenceCreateRequestSchema = z.object({
  versionId: z.string().min(1),
});

/** Тело привязки персонажа сцены к версии производственного профиля. */
export type SceneCharacterProfileReferenceCreateRequest = z.infer<
  typeof sceneCharacterProfileReferenceCreateRequestSchema
>;

/** Привязка персонажа сцены к версии производственного профиля в ответе API. */
export const sceneCharacterProfileReferenceResponseSchema = z.object({
  projectId: z.string().min(1),
  sceneId: z.string().min(1),
  characterId: z.string().min(1),
  characterName: z.string().min(1),
  profileId: z.string().min(1),
  versionId: z.string().min(1),
  versionNumber: z.number().int().positive(),
  status: z.enum(APPROVAL_STATUS_VALUES),
  createdAt: z.string().min(1),
});

/** Привязка персонажа сцены к версии производственного профиля в ответе API. */
export type SceneCharacterProfileReferenceResponse = z.infer<
  typeof sceneCharacterProfileReferenceResponseSchema
>;

/** Ответ на `GET /scenes/:sceneId/character-profiles`: список привязок. */
export const sceneCharacterProfileReferenceListResponseSchema = z.array(
  sceneCharacterProfileReferenceResponseSchema,
);

/** Ответ на `GET /scenes/:sceneId/character-profiles`: список привязок. */
export type SceneCharacterProfileReferenceListResponse = z.infer<
  typeof sceneCharacterProfileReferenceListResponseSchema
>;
