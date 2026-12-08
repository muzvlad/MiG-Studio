/**
 * Проверка композиции адаптированного кадра (ADR-044).
 *
 * Проверку выполняет backend, а не worker: worker не публикует результат и не
 * имеет права подтверждать пригодность кадра (ADR-043). Проверка проходит до
 * публикации; нарушение safe area переводит задачу в `failed` с кодом
 * `ADAPTATION_CHECK_FAILED` (TC-15-06).
 */
import type { CompositionObject } from '@mig-studio/contracts';

/** Safe area профиля: доли кадра. */
export interface SafeArea {
  readonly top: number;
  readonly bottom: number;
  readonly left: number;
  readonly right: number;
}

/** Нарушение safe area, найденное при проверке композиции. */
export interface AdaptationViolation {
  readonly objectId: string;
  readonly reason: string;
}

/** Результат проверки композиции. */
export interface AdaptationCheckResult {
  readonly passed: boolean;
  /** Политика перекадрирования профиля; `null` — профиль не адаптированный. */
  readonly policy: string | null;
  readonly safeArea: SafeArea | null;
  readonly violations: readonly AdaptationViolation[];
}

/** Профиль выдачи в объёме, необходимом проверке композиции. */
export interface AdaptationProfile {
  readonly role: string;
  readonly reframePolicy: Record<string, unknown>;
}

/** Входные данные проверки. */
export interface AdaptationCheckInput {
  readonly snapshot: AdaptationProfile | null;
  readonly composition: { readonly keyObjects: readonly CompositionObject[] } | undefined;
}

/**
 * Проверяет попадание ключевых объектов кадра в safe area профиля.
 *
 * Для master-профиля проверка не выполняется: адаптации нет, safe area не
 * применяется. Для адаптированного профиля каждый ключевой объект должен
 * целиком помещаться в safe area.
 */
export function checkAdaptation(input: AdaptationCheckInput): AdaptationCheckResult {
  const snapshot = input.snapshot;
  if (snapshot === null || snapshot.role !== 'adapted') {
    return { passed: true, policy: null, safeArea: null, violations: [] };
  }

  const policy = readPolicy(snapshot);
  const safeArea = readSafeArea(snapshot);
  if (safeArea === null) {
    return { passed: true, policy, safeArea: null, violations: [] };
  }

  const keyObjects = input.composition?.keyObjects ?? [];
  const violations: AdaptationViolation[] = [];

  for (const object of keyObjects) {
    const reason = findViolation(object, safeArea);
    if (reason !== null) {
      violations.push({ objectId: object.id, reason });
    }
  }

  return { passed: violations.length === 0, policy, safeArea, violations };
}

/** Находит причину выхода объекта за safe area. */
function findViolation(object: CompositionObject, safeArea: SafeArea): string | null {
  if (object.left < safeArea.left) {
    return 'outside_left';
  }
  if (object.top < safeArea.top) {
    return 'outside_top';
  }
  if (object.left + object.width > 1 - safeArea.right) {
    return 'outside_right';
  }
  if (object.top + object.height > 1 - safeArea.bottom) {
    return 'outside_bottom';
  }
  return null;
}

/** Читает политику перекадрирования из снимка профиля. */
function readPolicy(snapshot: AdaptationProfile): string | null {
  const policy = snapshot.reframePolicy['policy'];
  return typeof policy === 'string' ? policy : null;
}

/** Читает safe area из снимка профиля. */
function readSafeArea(snapshot: AdaptationProfile): SafeArea | null {
  const reframe = snapshot.reframePolicy['safeArea'];
  if (typeof reframe !== 'object' || reframe === null || Array.isArray(reframe)) {
    return null;
  }
  const values = reframe as Record<string, unknown>;
  const top = values['top'];
  const bottom = values['bottom'];
  const left = values['left'];
  const right = values['right'];
  if (
    typeof top !== 'number' ||
    typeof bottom !== 'number' ||
    typeof left !== 'number' ||
    typeof right !== 'number'
  ) {
    return null;
  }
  return { top, bottom, left, right };
}
