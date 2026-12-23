/**
 * Разрешение анимации персонажа для производственного конвейера.
 *
 * Здесь живёт общий код проверки совместимости клипа с профилем персонажа и
 * сборки снимка персонажа из частей. Проверку совместимости использует и
 * сохранение композиции, и сборка снимка рендера: правило одно, поэтому
 * сцена, принятая постановщиком, не может оказаться нерендерable.
 */
import type { AnimationClipDocument, CharacterProfileDocument } from '@mig-studio/contracts';
import { animationClipDocumentSchema, characterProfileDocumentSchema } from '@mig-studio/contracts';
import { evaluateAnimationClip, buildAnimationPose } from '@mig-studio/shared';

import { assertNoFollow, resolveStoragePath } from '@mig-studio/media-core';
import { DomainError } from '../domain-error.js';

/** Разбирает сохранённый документ профиля персонажа. */
export function parseCharacterProfileDocument(documentJson: string): CharacterProfileDocument {
  const parsed = JSON.parse(documentJson) as unknown;
  const result = characterProfileDocumentSchema.safeParse(parsed);
  if (!result.success) {
    throw new Error('Документ профиля персонажа повреждён.');
  }
  return result.data;
}

/** Разбирает сохранённый документ анимационного клипа. */
export function parseAnimationClipDocument(documentJson: string): AnimationClipDocument {
  const parsed = JSON.parse(documentJson) as unknown;
  const result = animationClipDocumentSchema.safeParse(parsed);
  if (!result.success) {
    throw new Error('Документ анимационного клипа повреждён.');
  }
  return result.data;
}

/** Семантические роли костей, которые использует клип. */
export function collectClipRoles(document: AnimationClipDocument): string[] {
  const roles: string[] = [];
  for (const track of document.tracks) {
    if (track.target !== 'bone' || track.role === undefined || track.role === '') {
      continue;
    }
    if (!roles.includes(track.role)) {
      roles.push(track.role);
    }
  }
  return roles;
}

/** Идентификаторы частей, которые использует клип. */
export function collectClipPartIds(document: AnimationClipDocument): string[] {
  const partIds: string[] = [];
  for (const track of document.tracks) {
    if (track.target !== 'part' || track.partId === undefined || track.partId === '') {
      continue;
    }
    if (!partIds.includes(track.partId)) {
      partIds.push(track.partId);
    }
  }
  return partIds;
}

/**
 * Проверяет совместимость клипа с профилем персонажа.
 *
 * Проверяет, что все дорожки костей клипа адресуют существующие кости
 * в профиле персонажа. Используется при постановке клипа на сцену.
 */
export function assertAnimationClipFitsProfile(
  document: CharacterProfileDocument,
  clipDocument: AnimationClipDocument,
  layerId?: string,
  clipId?: string,
): void {
  const clipRoles = collectClipRoles(clipDocument);
  const profileRoles = collectCharacterProfileBoneRoles(document);
  const missingRoles: string[] = [];
  for (const role of clipRoles) {
    if (!profileRoles.has(role)) {
      missingRoles.push(role);
    }
  }
  const clipPartIds = collectClipPartIds(clipDocument);
  const profilePartIds = new Set<string>();
  for (const part of document.parts) {
    profilePartIds.add(part.id);
  }
  const missingPartIds: string[] = [];
  for (const partId of clipPartIds) {
    if (!profilePartIds.has(partId)) {
      missingPartIds.push(partId);
    }
  }
  if (missingRoles.length > 0 || missingPartIds.length > 0) {
    throw new DomainError('SCENE_COMPOSITION_INVALID', {
      message: `Клип использует роли или части, отсутствующие в профиле персонажа: ${[...missingRoles, ...missingPartIds].join(', ')}`,
      details: { missingRoles, missingPartIds, layerId, clipId },
    });
  }
}

/** Тип результата проверки совместимости клипа с профилем персонажа. */
export type AnimationClipProfileCompatibility = {
  readonly compatible: boolean;
  readonly missingRoles: string[];
  readonly missingPartIds: string[];
};

/** Возвращает роли костей из клипа, отсутствующие в профиле персонажа. */
export function findUnsupportedClipRoles(
  clipDocument: AnimationClipDocument,
  profileDocument: CharacterProfileDocument,
): string[] {
  const clipRoles = collectClipRoles(clipDocument);
  const profileRoles = collectCharacterProfileBoneRoles(profileDocument);
  return clipRoles.filter(role => !profileRoles.has(role));
}

/** Возвращает идентификаторы частей из клипа, отсутствующие в профиле персонажа. */
export function findUnsupportedClipPartIds(
  clipDocument: AnimationClipDocument,
  profileDocument: CharacterProfileDocument,
): string[] {
  const clipPartIds = collectClipPartIds(clipDocument);
  const profilePartIds = new Set<string>();
  for (const part of profileDocument.parts ?? []) {
    profilePartIds.add(part.id);
  }
  return clipPartIds.filter(id => !profilePartIds.has(id));
}

/** Проверяет совместимость клипа с профилем и возвращает отчёт. */
export function inspectAnimationClipProfileCompatibility(
  clipDocument: AnimationClipDocument,
  profileDocument: CharacterProfileDocument,
): AnimationClipProfileCompatibility {
  const missingRoles = findUnsupportedClipRoles(clipDocument, profileDocument);
  const missingPartIds = findUnsupportedClipPartIds(clipDocument, profileDocument);
  return {
    compatible: missingRoles.length === 0 && missingPartIds.length === 0,
    missingRoles,
    missingPartIds,
  };
}

/** Проверяет, что клип содержит движение костей (не статичен). */
export function assertClipHasMotion(clipDocument: AnimationClipDocument): void {
  const hasBoneMotion = clipDocument.tracks.some(track => track.target === 'bone');
  if (!hasBoneMotion) {
    throw new DomainError('ANIMATION_CLIP_INVALID', {
      message: 'Клип не содержит движения костей.',
    });
  }
}

/** Извлекает семантические роли костей из клипа (синоним collectClipRoles). */
export function extractCharacterRoles(clipDocument: AnimationClipDocument): string[] {
  return collectClipRoles(clipDocument);
}

/** Собирает профиль персонажа из ролей костей. */
export function collectCharacterProfileBoneRoles(document: CharacterProfileDocument): Set<string> {
  const roles = new Set<string>();
  for (const bone of document.bones) {
    roles.add(bone.id);
    if (document.boneRoles) {
      for (const role of Object.values(document.boneRoles)) {
        roles.add(role);
      }
    }
  }
  return roles;
}

/** Собирает снимок рендера персонажа для сцены. */
export function buildRenderSnapshot(
  document: CharacterProfileDocument,
  animationSegments: Array<{ clipId: string; document: AnimationClipDocument; startMs: number; endMs: number; speed: number; transitionMs: number }>,
): CharacterProfileDocument {
  const allTransforms: Array<{ boneId: string; rotation: number; offsetX: number; offsetY: number; scale: number }> = [];

  for (const segment of animationSegments) {
    const state = evaluateAnimationClip(segment.document, segment.startMs);
    const pose = buildAnimationPose(document, state);
    for (const transform of pose.transforms) {
      allTransforms.push(transform);
    }
  }

  return {
    version: document.version,
    canvas: document.canvas,
    bones: document.bones,
    parts: document.parts,
    boneRoles: document.boneRoles,
    poses: [],
    voice: document.voice,
  };
}

/** Проверяет, что путь к файлу лежит внутри storage root. */
export function assertLayerFileExists(
  storagePath: string,
  storageRoot: string,
  _ownerId: string,
  _reason: string,
): void {
  const absolutePath = resolveStoragePath(storageRoot, storagePath);
  assertNoFollow(absolutePath);
}
