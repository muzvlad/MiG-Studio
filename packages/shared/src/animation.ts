/**
 * Математика анимационных клипов.
 *
 * Один и тот же код считает состояние персонажа по клипу и для предпросмотра
 * в браузере, и для сборки кадра в worker'е, и для проверок backend'а. Поэтому
 * движение, которое пользователь видит на экране, совпадает с движением в
 * готовом ролике.
 *
 * Клип адресует кости по семантическим ролям (`arm_r`, `head`, `body`), а
 * профиль персонажа сопоставляет роль с конкретной костью. Благодаря этому
 * один клип библиотеки работает и в Мироне, и в Гере.
 *
 * Единицы измерения нормализованы: позиции — доли холста, масштаб — доля
 * размера части, поворот — градусы.
 */

import type { AnimationInterpolation } from './enums.js';
import { degreesToRadians } from './rig.js';
import type {
  CharacterProfileBone,
  CharacterProfileBoneState,
  CharacterProfileDocument,
  CharacterProfilePartState,
  CharacterProfilePose,
  CharacterProfileRigState,
} from './rig.js';

/** Режим интерполяции между ключевыми кадрами. */
export type { AnimationInterpolation };

/** Ключевой кадр дорожки анимации. */
export interface AnimationKeyframe {
  /** Момент времени от начала клипа, миллисекунды. */
  readonly timeMs: number;
  /** Собственный поворот, градусы. */
  readonly rotation: number;
  /** Сдвиг по горизонтали, доля холста. */
  readonly offsetX: number;
  /** Сдвиг по вертикали, доля холста. */
  readonly offsetY: number;
  /** Масштаб. */
  readonly scale: number;
  /** Прозрачность части: 1 — непрозрачная, 0 — полностью прозрачная. */
  readonly opacity: number;
  /** Интерполяция до следующего ключевого кадра. */
  readonly interpolation: AnimationInterpolation;
}

/** Дорожка анимации: персонаж целиком, одна семантическая роль кости или одна часть. */
export interface AnimationTrack {
  /** `character` — весь персонаж, `bone` — кость по роли, `part` — часть по идентификатору. */
  readonly target: 'character' | 'bone' | 'part';
  /** Семантическая роль кости; обязательна для дорожки кости. */
  readonly role?: string | undefined;
  /** Идентификатор части; обязателен для дорожки части. */
  readonly partId?: string | undefined;
  /** Ключевые кадры дорожки по возрастанию времени. */
  readonly keyframes: readonly AnimationKeyframe[];
}

/** Документ анимационного клипа. */
export interface AnimationClipDocument {
  /** Версия формата документа. */
  readonly version: 1;
  /** Длительность клипа, миллисекунды. */
  readonly durationMs: number;
  /** Признак зацикливания клипа. */
  readonly loop: boolean;
  /** Дорожки анимации. */
  readonly tracks: readonly AnimationTrack[];
}

/** Преобразование, вычисленное дорожкой анимации. */
export interface AnimationTransform {
  /** Поворот, градусы. */
  readonly rotation: number;
  /** Сдвиг по горизонтали, доля холста. */
  readonly offsetX: number;
  /** Сдвиг по вертикали, доля холста. */
  readonly offsetY: number;
  /** Масштаб. */
  readonly scale: number;
}

/** Состояние персонажа в конкретный момент времени. */
export interface AnimationState {
  /** Преобразование всего персонажа. */
  readonly character: AnimationTransform;
  /** Преобразования костей по семантическим ролям. */
  readonly bones: ReadonlyMap<string, AnimationTransform>;
  /** Прозрачность частей по идентификатору части. */
  readonly parts: ReadonlyMap<string, number>;
}

/** Сегмент воспроизведения клипа в сцене. */
export interface AnimationSegment {
  /** Идентификатор клипа. */
  readonly clipId: string;
  /** Начало сегмента в сцене, миллисекунды. */
  readonly startMs: number;
  /** Конец сегмента в сцене, миллисекунды. */
  readonly endMs: number;
  /** Скорость воспроизведения. */
  readonly speed: number;
  /** Длительность кроссфейда с предыдущим сегментом, миллисекунды. */
  readonly transitionMs: number;
}

/**
 * Сегмент клипа вместе с документом клипа.
 *
 * Документ нужен, чтобы посчитать состояние персонажа: по одному описанию
 * сегмента движение и мимику восстановить нельзя.
 */
export interface CharacterAnimationSegment extends AnimationSegment {
  /** Документ клипа, воспроизводимого в сегменте. */
  readonly document: AnimationClipDocument;
}

/** Нейтральное преобразование: движение отсутствует. */
export const NEUTRAL_ANIMATION_TRANSFORM: AnimationTransform = {
  rotation: 0,
  offsetX: 0,
  offsetY: 0,
  scale: 1,
};

/** Пустое состояние анимации. */
export function createEmptyAnimationState(): AnimationState {
  return { character: NEUTRAL_ANIMATION_TRANSFORM, bones: new Map(), parts: new Map() };
}

/**
 * Считает состояние персонажа по клипу в момент времени.
 *
 * Время клипа: для зацикливаемого клипа — по модулю длительности, иначе
 * ограничивается концом клипа. Интерполяция сегмента между ключевыми кадрами
 * задаётся режимом **левого** кадра: так автор клипа видит привычную
 * последовательность «от этого кадра к следующему».
 */
export function evaluateAnimationClip(
  clip: AnimationClipDocument,
  timeMs: number,
): AnimationState {
  const clipTime = normalizeClipTime(clip, timeMs);

  let character: AnimationTransform = NEUTRAL_ANIMATION_TRANSFORM;
  const bones = new Map<string, AnimationTransform>();
  const parts = new Map<string, number>();

  for (const track of clip.tracks) {
    if (track.target === 'part') {
      if (track.partId === undefined || track.partId === '') {
        continue;
      }
      const opacity = evaluatePartOpacity(track, clipTime);
      if (opacity !== null) {
        parts.set(track.partId, opacity);
      }
      continue;
    }

    const transform = evaluateTrack(track, clipTime);
    if (transform === null) {
      continue;
    }

    if (track.target === 'character') {
      character = transform;
      continue;
    }

    if (track.role !== undefined && track.role !== '') {
      bones.set(track.role, transform);
    }
  }

  return { character, bones, parts };
}

/**
 * Смешивает два состояния анимации.
 *
 * Смешивание используется при переходе между клипами: `ratio = 0` — состояние
 * `from`, `ratio = 1` — состояние `to`.
 */
export function blendAnimationStates(
  from: AnimationState,
  to: AnimationState,
  ratio: number,
): AnimationState {
  const t = Math.min(1, Math.max(0, ratio));
  const bones = new Map<string, AnimationTransform>();

  for (const [role, transform] of to.bones) {
    const source = from.bones.get(role);
    bones.set(role, source === undefined ? transform : blendTransforms(source, transform, t));
  }
  // Роли, которых нет в следующем состоянии, остаются в предыдущем: клип может
  // не трогать кость, и она не должна дёрнуться в момент перехода.
  for (const [role, transform] of from.bones) {
    if (!bones.has(role)) {
      bones.set(role, transform);
    }
  }

  const parts = new Map<string, number>();

  for (const [partId, opacity] of to.parts) {
    const source = from.parts.get(partId);
    parts.set(partId, source === undefined ? opacity : blendOpacity(source, opacity, t));
  }
  // Прозрачности частей, которых нет в следующем состоянии, остаются из
  // предыдущего: клип может не трогать часть, и она не должна дёрнуться в
  // момент перехода.
  for (const [partId, opacity] of from.parts) {
    if (!parts.has(partId)) {
      parts.set(partId, opacity);
    }
  }

  return {
    character: blendTransforms(from.character, to.character, t),
    bones,
    parts,
  };
}

/** Смешивает два преобразования. */
function blendTransforms(
  from: AnimationTransform,
  to: AnimationTransform,
  ratio: number,
): AnimationTransform {
  return {
    rotation: from.rotation + (to.rotation - from.rotation) * ratio,
    offsetX: from.offsetX + (to.offsetX - from.offsetX) * ratio,
    offsetY: from.offsetY + (to.offsetY - from.offsetY) * ratio,
    scale: from.scale + (to.scale - from.scale) * ratio,
  };
}

/** Смешивает две прозрачности частей. */
function blendOpacity(from: number, to: number, ratio: number): number {
  return from + (to - from) * ratio;
}

/** Приводит время к диапазону клипа. */
function normalizeClipTime(clip: AnimationClipDocument, timeMs: number): number {
  if (!Number.isFinite(timeMs) || timeMs <= 0) {
    return 0;
  }
  if (clip.loop) {
    const duration = clip.durationMs > 0 ? clip.durationMs : 1;
    return timeMs % duration;
  }
  return Math.min(timeMs, clip.durationMs);
}

/**
 * Считает скалярное значение дорожки в момент времени.
 *
 * Возвращает `null`, если ключевых кадров нет. Границы клипа держат первое и
 * последнее значения; между соседними кадрами — линейная или ступенчатая
 * интерполяция по режиму левого кадра: так автор клипа видит привычную
 * последовательность «от этого кадра к следующему».
 */
function evaluateScalarTrack(
  keyframes: readonly AnimationKeyframe[],
  timeMs: number,
  valueOf: (keyframe: AnimationKeyframe) => number,
): number | null {
  const first = keyframes[0];
  if (first === undefined) {
    return null;
  }
  if (keyframes.length === 1 || timeMs <= first.timeMs) {
    return valueOf(first);
  }

  const last = keyframes[keyframes.length - 1];
  if (last === undefined) {
    return valueOf(first);
  }
  if (timeMs >= last.timeMs) {
    return valueOf(last);
  }

  for (let index = 0; index < keyframes.length - 1; index += 1) {
    const left = keyframes[index];
    const right = keyframes[index + 1];
    if (left === undefined || right === undefined) {
      continue;
    }
    if (timeMs < left.timeMs || timeMs > right.timeMs) {
      continue;
    }

    if (left.interpolation === 'step') {
      return valueOf(left);
    }

    const span = right.timeMs - left.timeMs;
    const ratio = span <= 0 ? 0 : (timeMs - left.timeMs) / span;
    return valueOf(left) + (valueOf(right) - valueOf(left)) * ratio;
  }

  return valueOf(last);
}

/** Считает преобразование дорожки в момент времени. */
function evaluateTrack(track: AnimationTrack, timeMs: number): AnimationTransform | null {
  const keyframes = track.keyframes;
  const rotation = evaluateScalarTrack(keyframes, timeMs, (keyframe) => keyframe.rotation);
  const offsetX = evaluateScalarTrack(keyframes, timeMs, (keyframe) => keyframe.offsetX);
  const offsetY = evaluateScalarTrack(keyframes, timeMs, (keyframe) => keyframe.offsetY);
  const scale = evaluateScalarTrack(keyframes, timeMs, (keyframe) => keyframe.scale);
  if (rotation === null || offsetX === null || offsetY === null || scale === null) {
    return null;
  }
  return { rotation, offsetX, offsetY, scale };
}

/** Считает прозрачность части дорожки в момент времени. */
function evaluatePartOpacity(track: AnimationTrack, timeMs: number): number | null {
  const opacity = evaluateScalarTrack(
    track.keyframes,
    timeMs,
    (keyframe) => keyframe.opacity ?? 1,
  );
  if (opacity === null) {
    return null;
  }
  // Значения ключевых кадров лежат в 0…1, линейная интерполяция не выходит за
  // диапазон: ограничение страхует от постороннего кода.
  return Math.min(1, Math.max(0, opacity));
}

/**
 * Собирает позу профиля по состоянию анимации.
 *
 * Роли клипа сопоставляются с костями через `boneRoles` документа. Дельта
 * клипа добавляется к собственным значениям кости, поэтому клип дополняет
 * позу персонажа, а не затирает её.
 */
export function buildAnimationPose(
  document: CharacterProfileDocument,
  state: AnimationState,
): CharacterProfilePose {
  const roleByBone = buildRoleByBone(document);
  const transforms: CharacterProfilePose['transforms'][number][] = [];

  for (const bone of document.bones) {
    const role = roleByBone.get(bone.id);
    const delta = role === undefined ? undefined : state.bones.get(role);
    if (delta === undefined) {
      continue;
    }

    transforms.push({
      boneId: bone.id,
      rotation: bone.rotation + delta.rotation,
      offsetX: bone.offsetX + delta.offsetX,
      offsetY: bone.offsetY + delta.offsetY,
      scale: delta.scale,
    });
  }

  return { id: 'animation', name: 'Анимация', transforms };
}

/** Сопоставление «кость → роль» по документу профиля. */
export function buildRoleByBone(
  document: CharacterProfileDocument,
): ReadonlyMap<string, string> {
  const roles = new Map<string, string>();
  const boneRoles = document.boneRoles;
  if (boneRoles === undefined) {
    return roles;
  }

  for (const [role, boneId] of Object.entries(boneRoles)) {
    roles.set(boneId, role);
  }
  return roles;
}

/**
 * Применяет преобразование всего персонажа к состоянию рига.
 *
 * Поворот и сдвиг считаются относительно центра холста: масштабирование
 * персонажа не должно уводить его опорную точку из-под ног.
 */
export function applyCharacterTransform(
  rigState: CharacterProfileRigState,
  transform: AnimationTransform,
  canvas: { readonly width: number; readonly height: number } = {
    width: 1,
    height: 1,
  },
): CharacterProfileRigState {
  const canvasWidth = Math.max(1, canvas.width);
  const canvasHeight = Math.max(1, canvas.height);
  const radians = degreesToRadians(transform.rotation);
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);

  /** Поворачивает и масштабирует точку относительно центра холста. */
  const transformPoint = (x: number, y: number): { x: number; y: number } => {
    const scaledX = 0.5 + (x - 0.5 + transform.offsetX) * transform.scale;
    const scaledY = 0.5 + (y - 0.5 + transform.offsetY) * transform.scale;
    const pixelX = (scaledX - 0.5) * canvasWidth;
    const pixelY = (scaledY - 0.5) * canvasHeight;
    return {
      x: 0.5 + (pixelX * cos - pixelY * sin) / canvasWidth,
      y: 0.5 + (pixelX * sin + pixelY * cos) / canvasHeight,
    };
  };

  const bones = new Map<string, CharacterProfileBoneState>();
  for (const [id, bone] of rigState.bones) {
    const point = transformPoint(bone.x, bone.y);
    bones.set(id, {
      ...bone,
      x: point.x,
      y: point.y,
      angle: bone.angle + transform.rotation,
      scale: bone.scale * transform.scale,
    });
  }

  const parts = new Map<string, CharacterProfilePartState>();
  for (const [id, part] of rigState.parts) {
    const point = transformPoint(part.x, part.y);
    parts.set(id, {
      ...part,
      x: point.x,
      y: point.y,
      angle: part.angle + transform.rotation,
      scale: part.scale * transform.scale,
    });
  }

  return { bones, parts };
}

/**
 * Накладывает анимированную прозрачность частей на состояние рига.
 *
 * Профильная прозрачность `0` означает «скрыт по умолчанию»: часть появляется
 * только тогда, когда это указывает клип, поэтому анимированное значение
 * заменяет профильное. Профильная прозрачность больше нуля остаётся базой и
 * умножается на анимированное значение: клип может затемнить часть, не меняя
 * документа профиля. Части без анимации оставляют прозрачность профиля. Один и
 * тот же код работает в предпросмотре браузера, сборке кадра worker'а и
 * проверках backend'а.
 */
export function applyPartAnimationOpacity(
  rigState: CharacterProfileRigState,
  partOpacity: ReadonlyMap<string, number>,
): CharacterProfileRigState {
  const parts = new Map<string, CharacterProfilePartState>();
  for (const [id, part] of rigState.parts) {
    const animated = partOpacity.get(id);
    parts.set(id, {
      ...part,
      opacity: effectivePartOpacity(part.opacity, animated),
    });
  }
  return { bones: rigState.bones, parts };
}

/**
 * Считает видимость части по профилю и анимации.
 *
 * @param profileOpacity прозрачность части в документе профиля
 * @param animated анимированная прозрачность; `undefined` — анимации нет
 * @returns итоговая прозрачность части
 */
function effectivePartOpacity(profileOpacity: number, animated: number | undefined): number {
  if (animated === undefined) {
    return profileOpacity;
  }
  if (profileOpacity === 0) {
    return animated;
  }
  return profileOpacity * animated;
}

/**
 * Ищет активный сегмент в момент времени.
 *
 * Активным считается сегмент с самым поздним началом, содержащий момент
 * времени: разговорный клип, начавшийся позже, временно вытесняет фоновой
 * `idle`, а после его окончания фоновой клип возвращается.
 */
export function findActiveSegment<T extends AnimationSegment>(
  segments: readonly T[],
  timeMs: number,
): T | null {
  let active: T | null = null;
  for (const segment of segments) {
    if (timeMs < segment.startMs || timeMs >= segment.endMs) {
      continue;
    }
    if (active === null || segment.startMs >= active.startMs) {
      active = segment;
    }
  }
  return active;
}

/** Пустой клип: состояние без движения. */
const EMPTY_CLIP: AnimationClipDocument = {
  version: 1,
  durationMs: 1,
  loop: false,
  tracks: [],
};

/**
 * Считает состояние персонажа в момент времени по сегментам сцены.
 *
 * Вне сегментов персонаж находится в нейтральном состоянии: ни одна часть не
 * анимирована, поэтому оверлеи мимики скрыты профилем, а части тела показаны.
 * Кроссфейд между сегментами смешивает состояние конца предыдущего клипа с
 * началом текущего.
 *
 * @param segments сегменты клипов персонажа в сцене
 * @param timeMs момент времени сцены, миллисекунды
 * @returns состояние персонажа в указанный момент
 */
export function evaluateCharacterState(
  segments: readonly CharacterAnimationSegment[],
  timeMs: number,
): AnimationState {
  const active = findActiveSegment(segments, timeMs);
  if (active === null) {
    return evaluateAnimationClip(EMPTY_CLIP, 0);
  }

  const clipTime = (timeMs - active.startMs) * active.speed;
  const current = evaluateAnimationClip(active.document, clipTime);

  if (active.transitionMs > 0 && timeMs < active.startMs + active.transitionMs) {
    const previous = findPreviousSegment(segments, active);
    if (previous !== null) {
      const previousState = evaluateAnimationClip(
        previous.document,
        (previous.endMs - previous.startMs) * previous.speed,
      );
      const ratio = (timeMs - active.startMs) / active.transitionMs;
      return blendAnimationStates(previousState, current, ratio);
    }
  }

  return current;
}

/**
 * Ищет сегмент, предшествующий указанному.
 *
 * Предыдущий сегмент нужен для кроссфейда: переход смешивает позу конца
 * предыдущего клипа с началом текущего.
 */
export function findPreviousSegment<T extends AnimationSegment>(
  segments: readonly T[],
  segment: T,
): T | null {
  let previous: T | null = null;
  for (const candidate of segments) {
    if (candidate.endMs > segment.startMs) {
      continue;
    }
    if (previous === null || candidate.endMs > previous.endMs) {
      previous = candidate;
    }
  }
  return previous;
}

/** Реплика сцены, важная для правила клипов по умолчанию. */
export interface AnimationDialogueTiming {
  /** Персонаж реплики. */
  readonly characterId: string | null;
  /** Начало реплики, миллисекунды. */
  readonly startMs: number;
  /** Длительность реплики, миллисекунды. */
  readonly durationMs: number;
}

/** Входные данные правила клипов по умолчанию. */
export interface DefaultAnimationSegmentsInput {
  /** Начало показа слоя, миллисекунды. */
  readonly layerStartMs: number;
  /** Конец показа слоя; `null` — до конца сцены. */
  readonly layerEndMs: number | null;
  /** Утверждённый клип категории `idle`; `null` — такого клипа нет. */
  readonly idleClipId: string | null;
  /** Утверждённый клип категории `talk`; `null` — такого клипа нет. */
  readonly talkClipId: string | null;
  /** Персонаж слоя: разговорный клип ставится только на его реплики. */
  readonly characterId: string | null;
  /** Реплики сцены. */
  readonly dialogue: readonly AnimationDialogueTiming[];
  /** Длительность сцены, миллисекунды. */
  readonly sceneDurationMs: number;
}

/**
 * Строит сегменты клипов по умолчанию.
 *
 * Правило простое и одинаковое в backend'е и интерфейсе: фоновой клип `idle`
 * занимает всё время показа слоя, а разговорный клип `talk` — интервал каждой
 * реплики персонажа. Это и есть синхронизация движения с речью.
 */
export function resolveDefaultAnimationSegments(
  input: DefaultAnimationSegmentsInput,
): AnimationSegment[] {
  const windowStart = Math.max(0, input.layerStartMs);
  const windowEnd = Math.min(
    input.layerEndMs ?? input.sceneDurationMs,
    input.sceneDurationMs,
  );

  const segments: AnimationSegment[] = [];

  if (input.idleClipId !== null && windowEnd > windowStart) {
    segments.push({
      clipId: input.idleClipId,
      startMs: windowStart,
      endMs: windowEnd,
      speed: 1,
      transitionMs: 0,
    });
  }

  if (input.talkClipId !== null && input.characterId !== null) {
    for (const line of input.dialogue) {
      if (line.characterId !== input.characterId || line.durationMs <= 0) {
        continue;
      }
      const startMs = Math.max(windowStart, line.startMs);
      const endMs = Math.min(windowEnd, line.startMs + line.durationMs);
      if (endMs <= startMs) {
        continue;
      }
      segments.push({
        clipId: input.talkClipId,
        startMs,
        endMs,
        speed: 1,
        transitionMs: 0,
      });
    }
  }

  return segments.sort((left, right) => left.startMs - right.startMs);
}

/** Проверяет, что роль клипа сопоставлена с костью профиля. */
export function isAnimationRoleSupported(
  document: CharacterProfileDocument,
  role: string,
): boolean {
  const boneRoles = document.boneRoles;
  if (boneRoles === undefined) {
    return false;
  }
  // `boneRoles` отображает роль в кость, поэтому роль — это ключ карты.
  return Object.prototype.hasOwnProperty.call(boneRoles, role);
}

/** Кости документа, к которым привязана роль. */
export function findBoneByRole(
  document: CharacterProfileDocument,
  role: string,
): CharacterProfileBone | null {
  const boneRoles = document.boneRoles;
  if (boneRoles === undefined) {
    return null;
  }
  const boneId = boneRoles[role];
  if (boneId === undefined) {
    return null;
  }
  return document.bones.find((bone) => bone.id === boneId) ?? null;
}

/**
 * Движение слоя по шаблону сцены.
 *
 * Смещения заданы в долях высоты кадра, поэтому шаблон одинаково выглядит в
 * кадре 1920×1080 и в превью: движение не зависит от разрешения.
 */
export interface SceneLayerMotion {
  /** Смещение по горизонтали, доли высоты кадра. */
  readonly offsetX: number;
  /** Смещение по вертикали, доли высоты кадра. */
  readonly offsetY: number;
}

/** Высота кадра, для которой заданы эталонные смещения шаблонов. */
const MOTION_REFERENCE_HEIGHT = 1080;

/**
 * Считает смещение слоя по шаблону анимации.
 *
 * Шаблоны описывают движение, вычисляемое по времени кадра: `idle` — дыхание,
 * `talking` — движение во время речи, `gesture_*` — базовые жесты. Раньше эти
 * смещения считались выражениями FFmpeg; теперь тот же расчёт живёт здесь, и
 * предпросмотр с кадром считаются одним кодом.
 */
export function evaluateSceneLayerMotion(
  animation: string,
  timeMs: number,
): SceneLayerMotion {
  const seconds = timeMs / 1000;
  const scale = 1 / MOTION_REFERENCE_HEIGHT;

  switch (animation) {
    case 'idle':
      return {
        offsetX: 4 * scale * Math.sin((seconds * 2 * Math.PI) / 3),
        offsetY: 6 * scale * Math.sin((seconds * 2 * Math.PI) / 3),
      };
    case 'talking':
      return {
        offsetX: 3 * scale * Math.sin((seconds * 2 * Math.PI) / 0.7),
        offsetY: 7 * scale * Math.sin((seconds * 2 * Math.PI) / 0.35),
      };
    case 'gesture_wave':
      return {
        offsetX: 45 * scale * Math.sin((seconds * 2 * Math.PI) / 0.9),
        offsetY: 8 * scale * Math.sin((seconds * 2 * Math.PI) / 1.8),
      };
    case 'gesture_point':
      return {
        offsetX: 55 * scale * Math.sin((seconds * Math.PI) / 1.5),
        offsetY: -12 * scale * Math.sin((seconds * Math.PI) / 1.5),
      };
    case 'gesture_nod':
      return {
        offsetX: 4 * scale * Math.sin((seconds * 2 * Math.PI) / 1.1),
        offsetY: 16 * scale * Math.sin((seconds * 2 * Math.PI) / 1.1),
      };
    case 'static':
    default:
      return { offsetX: 0, offsetY: 0 };
  }
}
