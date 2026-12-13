/**
 * Проверка документа анимационного клипа.
 *
 * Zod-схема контракта проверяет форму JSON, а доменные правила проверяются
 * здесь: порядок ключевых кадров, границы времени, уникальность ролей и
 * соответствие длительности клипа содержимому.
 *
 * Проверка собирает все нарушения и отказывает одним доменным кодом
 * `ANIMATION_CLIP_INVALID`: пользователь правит документ целиком, а не по
 * одному символу за попытку.
 */
import type { AnimationClipDocument } from '@mig-studio/contracts';

/** Нарушение правил документа клипа. */
export interface AnimationClipIssue {
  /** Путь к проблемному узлу документа. */
  readonly path: string;
  /** Текст нарушения. */
  readonly message: string;
}

/** Максимальное число дорожек в клипе. */
const MAX_TRACKS = 64;

/** Максимальное число ключевых кадров в дорожке. */
const MAX_KEYFRAMES = 256;

/**
 * Проверяет документ клипа по доменным правилам.
 *
 * @returns список нарушений; пустой список означает, что документ пригоден.
 */
export function validateAnimationClipDocument(
  document: AnimationClipDocument,
): AnimationClipIssue[] {
  const issues: AnimationClipIssue[] = [];

  if (document.tracks.length > MAX_TRACKS) {
    issues.push({
      path: 'tracks',
      message: `Дорожек в клипе не может быть больше ${MAX_TRACKS}.`,
    });
  }

  const roles = new Set<string>();
  const partIds = new Set<string>();
  let characterTracks = 0;

  document.tracks.forEach((track, index) => {
    const path = `tracks.${index}`;

    if (track.keyframes.length > MAX_KEYFRAMES) {
      issues.push({
        path: `${path}.keyframes`,
        message: `Ключевых кадров в дорожке не может быть больше ${MAX_KEYFRAMES}.`,
      });
    }

    if (track.target === 'character') {
      characterTracks += 1;
      if (characterTracks > 1) {
        issues.push({
          path,
          message: 'Дорожка всего персонажа может быть только одна.',
        });
      }
    }

    if (track.target === 'bone') {
      const role = track.role ?? '';
      if (role === '') {
        issues.push({ path: `${path}.role`, message: 'Дорожка кости должна указывать роль.' });
      } else if (roles.has(role)) {
        issues.push({
          path: `${path}.role`,
          message: 'Роль кости не может встречаться в клипе дважды.',
        });
      } else {
        roles.add(role);
      }
    }

    if (track.target === 'part') {
      const partId = track.partId ?? '';
      if (partId === '') {
        issues.push({ path: `${path}.partId`, message: 'Дорожка части должна указывать идентификатор части.' });
      } else if (partIds.has(partId)) {
        issues.push({
          path: `${path}.partId`,
          message: 'Идентификатор части не может встречаться в клипе дважды.',
        });
      } else {
        partIds.add(partId);
      }
    }

    const first = track.keyframes[0];
    if (first === undefined) {
      issues.push({
        path: `${path}.keyframes`,
        message: 'Дорожка должна содержать хотя бы один ключевой кадр.',
      });
      return;
    }

    if (first.timeMs !== 0) {
      issues.push({
        path: `${path}.keyframes.0.timeMs`,
        message: 'Первый ключевой кадр дорожки должен быть в начале клипа.',
      });
    }

    let previousTime = first.timeMs;
    track.keyframes.forEach((keyframe, keyframeIndex) => {
      const keyframePath = `${path}.keyframes.${keyframeIndex}`;

      if (keyframeIndex > 0 && keyframe.timeMs <= previousTime) {
        issues.push({
          path: `${keyframePath}.timeMs`,
          message: 'Времена ключевых кадров должны строго возрастать.',
        });
      }

      if (keyframe.timeMs > document.durationMs) {
        issues.push({
          path: `${keyframePath}.timeMs`,
          message: 'Ключевой кадр выходит за длительность клипа.',
        });
      }

      if (keyframe.scale <= 0) {
        issues.push({
          path: `${keyframePath}.scale`,
          message: 'Масштаб ключевого кадра должен быть положительным.',
        });
      }

      if (keyframe.opacity < 0 || keyframe.opacity > 1) {
        issues.push({
          path: `${keyframePath}.opacity`,
          message: 'Прозрачность ключевого кадра должна быть в диапазоне 0…1.',
        });
      }

      previousTime = keyframe.timeMs;
    });
  });

  return issues;
}
