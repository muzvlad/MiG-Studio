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
