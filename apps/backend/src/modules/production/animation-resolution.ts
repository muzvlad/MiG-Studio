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
import { isAnimationRoleSupported } from '@mig-studio/shared';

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
 * Проверяет, что клип применим к профилю персонажа.
 *
 * Клип адресует кости по семантическим ролям, поэтому у профиля должна быть
 * роль для каждой дорожки кости. Возвращает список неподдерживаемых ролей.
 */
export function findUnsupportedClipRoles(
  profile: CharacterProfileDocument,
  clip: AnimationClipDocument,
): string[] {
  return collectClipRoles(clip).filter((role) => !isAnimationRoleSupported(profile, role));
}

/**
 * Проверяет, что части, адресуемые клипом, есть в профиле персонажа.
 *
 * Возвращает идентификаторы частей, отсутствующие в профиле: клип со
 * дорожкой части не применим к персонажу без такой части.
 */
export function findUnsupportedClipPartIds(
  profile: CharacterProfileDocument,
  clip: AnimationClipDocument,
): string[] {
  const partIds = new Set(profile.parts.map((part) => part.id));
  return collectClipPartIds(clip).filter((partId) => !partIds.has(partId));
}

/** Несовместимости клипа с производственным профилем персонажа. */
export interface AnimationClipProfileCompatibility {
  readonly unsupportedRoles: string[];
  readonly unsupportedParts: string[];
}

/** Проверяет роли и части клипа с профилем персонажа. */
export function inspectAnimationClipProfileCompatibility(
  profile: CharacterProfileDocument,
  clip: AnimationClipDocument,
): AnimationClipProfileCompatibility {
  return {
    unsupportedRoles: findUnsupportedClipRoles(profile, clip),
    unsupportedParts: findUnsupportedClipPartIds(profile, clip),
  };
}

/**
 * Проверяет применимость клипа к профилю и сообщает один доменный отказ.
 *
 * Сохранение композиции и сборка снимка используют одно правило, поэтому
 * клип, принятый постановщиком, не может оказаться нерендерable.
 */
export function assertAnimationClipFitsProfile(
  layerId: string,
  profile: CharacterProfileDocument,
  clip: AnimationClipDocument,
  clipId: string,
): void {
  const compatibility = inspectAnimationClipProfileCompatibility(profile, clip);
  if (compatibility.unsupportedRoles.length > 0) {
    throw new DomainError('SCENE_COMPOSITION_INVALID', {
      message: 'У персонажа нет ролей костей, которые использует клип.',
      details: {
        layerId,
        clipId,
        roles: compatibility.unsupportedRoles,
        reason: 'clip_roles_unsupported',
      },
    });
  }

  const unsupportedParts = compatibility.unsupportedParts;
  if (unsupportedParts.length > 0) {
    throw new DomainError('SCENE_COMPOSITION_INVALID', {
      message: 'У персонажа нет частей, которые использует клип.',
      details: {
        layerId,
        clipId,
        partIds: unsupportedParts,
        reason: 'clip_parts_unsupported',
      },
    });
  }
}
