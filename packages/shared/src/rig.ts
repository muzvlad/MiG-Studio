/**
 * Математика рига персонажа.
 *
 * Один и тот же код считает трансформации костей и частей и для предпросмотра
 * в браузере, и для сборки кадра в worker'е: расхождение между тем, что
 * видит пользователь, и тем, что попало в кадр, невозможно по построению.
 *
 * Единицы измерения нормализованы: позиции — доли холста, масштаб — доля
 * размера части, поворот — градусы. Поэтому один и тот же профиль работает в
 * кадре 1920×1080 и в превью 1280×720.
 */

/** Кость рига: точка опоры и направление, заданные относительно родителя. */
export interface CharacterProfileBone {
  /** Идентификатор кости. */
  readonly id: string;
  /** Имя кости: показывается пользователю. */
  readonly name: string;
  /** Кость-родитель; `null` — корень. */
  readonly parentId: string | null;
  /** Сдвиг pivot относительно pivot родителя, доля холста. */
  readonly offsetX: number;
  /** Сдвиг pivot относительно pivot родителя, доля холста. */
  readonly offsetY: number;
  /** Собственный поворот кости относительно родителя, градусы. */
  readonly rotation: number;
}

/** Графическая часть персонажа. */
export interface CharacterProfilePart {
  /** Идентификатор части. */
  readonly id: string;
  /** Имя части: показывается пользователю. */
  readonly name: string;
  /** Ассет с изображением части. */
  readonly assetId: string;
  /** Кость, к которой привязана часть; `null` — часть следует за холстом. */
  readonly boneId: string | null;
  /** Опорная точка части, доля размера изображения. */
  readonly pivotX: number;
  /** Опорная точка части, доля размера изображения. */
  readonly pivotY: number;
  /** Сдвиг части относительно pivot кости, доля холста. */
  readonly offsetX: number;
  /** Сдвиг части относительно pivot кости, доля холста. */
  readonly offsetY: number;
  /** Собственный поворот части, градусы. */
  readonly rotation: number;
  /** Масштаб части. */
  readonly scale: number;
  /** Прозрачность части: 1 — непрозрачная, 0 — полностью прозрачная. */
  readonly opacity: number;
  /** Порядок наложения: больше — ближе к зрителю. */
  readonly zIndex: number;
}

/** Преобразование кости в позе. */
export interface CharacterProfilePoseTransform {
  /** Кость, к которой относится преобразование. */
  readonly boneId: string;
  /** Поворот кости, градусы. */
  readonly rotation: number;
  /** Сдвиг pivot кости относительно родителя, доля холста. */
  readonly offsetX: number;
  /** Сдвиг pivot кости относительно родителя, доля холста. */
  readonly offsetY: number;
  /** Масштаб кости и её поддерева. */
  readonly scale: number;
}

/** Именованная поза: набор преобразований костей. */
export interface CharacterProfilePose {
  /** Идентификатор позы. */
  readonly id: string;
  /** Имя позы. */
  readonly name: string;
  /** Преобразования костей. */
  readonly transforms: readonly CharacterProfilePoseTransform[];
}

/** Настройки голоса персонажа. */
export interface CharacterProfileVoice {
  /** Голосовая модель каталога; `null` — голос не назначен. */
  readonly voiceModelId: string | null;
  /** Скорость речи. */
  readonly speed: number;
  /** Сдвиг тона. */
  readonly pitch: number;
  /** Пауза перед репликой, миллисекунды. */
  readonly pauseMs: number;
}

/** Документ производственного профиля персонажа. */
export interface CharacterProfileDocument {
  /** Версия формата документа. */
  readonly version: 1;
  /** Рабочий холст персонажа в пикселях. */
  readonly canvas: { readonly width: number; readonly height: number };
  /** Кости рига. */
  readonly bones: readonly CharacterProfileBone[];
  /** Графические части. */
  readonly parts: readonly CharacterProfilePart[];
  /** Позы. */
  readonly poses: readonly CharacterProfilePose[];
  /**
   * Сопоставление семантической роли с костью: «arm_r» → идентификатор кости.
   *
   * Роли нужны анимационным клипам: клип библиотеки адресует кость по смыслу
   * и поэтому работает у разных персонажей. Поле необязательное: профиль без
   * ролей остаётся валидным, но не может использовать клипы с адресацией по
   * костям.
   */
  readonly boneRoles?: Readonly<Record<string, string>> | undefined;
  /** Настройки голоса. */
  readonly voice: CharacterProfileVoice;
}

/** Мировое состояние кости: pivot, накопленный угол и масштаб. */
export interface CharacterProfileBoneState {
  /** Идентификатор кости. */
  readonly id: string;
  /** Pivot кости в долях холста. */
  readonly x: number;
  /** Pivot кости в долях холста. */
  readonly y: number;
  /** Накопленный угол цепочки, градусы. */
  readonly angle: number;
  /** Накопленный масштаб цепочки. */
  readonly scale: number;
}

/** Состояние части: куда и как рисовать. */
export interface CharacterProfilePartState {
  /** Идентификатор части. */
  readonly id: string;
  /** Позиция опорной точки части в долях холста. */
  readonly x: number;
  /** Позиция опорной точки части в долях холста. */
  readonly y: number;
  /** Суммарный угол части, градусы. */
  readonly angle: number;
  /** Масштаб части. */
  readonly scale: number;
  /** Эффективная прозрачность части: 1 — непрозрачная, 0 — полностью прозрачная. */
  readonly opacity: number;
  /** Порядок наложения. */
  readonly zIndex: number;
  /** Опорная точка части, доля размера изображения. */
  readonly pivotX: number;
  /** Опорная точка части, доля размера изображения. */
  readonly pivotY: number;
}

/** Состояние рига в конкретный момент: кости и части. */
export interface CharacterProfileRigState {
  /** Состояние костей по идентификатору. */
  readonly bones: ReadonlyMap<string, CharacterProfileBoneState>;
  /** Состояние частей по идентификатору. */
  readonly parts: ReadonlyMap<string, CharacterProfilePartState>;
}

/** Радианы из градусов. */
export function degreesToRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

/**
 * Пустой документ производственного профиля.
 *
 * Рабочий холст по умолчанию — квадрат 1024×1024: части персонажа занимают
 * кадр целиком, а профиль не зависит от разрешения выдачи.
 */
export function createEmptyCharacterProfileDocument(): CharacterProfileDocument {
  return {
    version: 1,
    canvas: { width: 1024, height: 1024 },
    bones: [],
    parts: [],
    poses: [],
    boneRoles: {},
    voice: { voiceModelId: null, speed: 1, pitch: 0, pauseMs: 0 },
  };
}

/**
 * Считает состояние рига.
 *
 * Поза накладывается на риг: кости, которых нет в позе, сохраняют риговое
 * состояние. Пустая поза (`null`) — обычное состояние рига.
 */
export function computeRigState(
  document: CharacterProfileDocument,
  pose: CharacterProfilePose | null,
): CharacterProfileRigState {
  const bones = new Map<string, CharacterProfileBoneState>();
  const poseTransforms = new Map<string, CharacterProfilePoseTransform>();
  for (const transform of pose?.transforms ?? []) {
    poseTransforms.set(transform.boneId, transform);
  }

  const byId = new Map<string, CharacterProfileBone>();
  for (const bone of document.bones) {
    byId.set(bone.id, bone);
  }

  const canvasWidth = Math.max(1, document.canvas.width);
  const canvasHeight = Math.max(1, document.canvas.height);

  for (const bone of document.bones) {
    bones.set(
      bone.id,
      computeBoneState(
        bone,
        byId,
        poseTransforms,
        new Set(),
        canvasWidth,
        canvasHeight,
      ),
    );
  }

  const parts = new Map<string, CharacterProfilePartState>();
  for (const part of document.parts) {
    parts.set(
      part.id,
      computePartState(
        part,
        bones.get(part.boneId ?? '') ?? null,
        canvasWidth,
        canvasHeight,
      ),
    );
  }

  return { bones, parts };
}

/**
 * Считает состояние одной кости.
 *
 * Состояние родителя считается рекурсивно; цикл в дереве костей приводит к
 * отказу: повреждённый документ не должен приводить к зацикливанию.
 */
function computeBoneState(
  bone: CharacterProfileBone,
  byId: ReadonlyMap<string, CharacterProfileBone>,
  poseTransforms: ReadonlyMap<string, CharacterProfilePoseTransform>,
  visited: ReadonlySet<string>,
  canvasWidth: number,
  canvasHeight: number,
): CharacterProfileBoneState {
  if (visited.has(bone.id)) {
    throw new Error(`Цикл в дереве костей: ${bone.id}`);
  }

  const transform = poseTransforms.get(bone.id);
  const rotation = transform?.rotation ?? bone.rotation;
  const offsetX = transform?.offsetX ?? bone.offsetX;
  const offsetY = transform?.offsetY ?? bone.offsetY;
  const scale = transform?.scale ?? 1;

  const parent = bone.parentId === null ? undefined : byId.get(bone.parentId);
  if (parent === undefined) {
    return { id: bone.id, x: offsetX, y: offsetY, angle: rotation, scale };
  }

  const nextVisited = new Set(visited);
  nextVisited.add(bone.id);
  const parentState = computeBoneState(
    parent,
    byId,
    poseTransforms,
    nextVisited,
    canvasWidth,
    canvasHeight,
  );
  const radians = degreesToRadians(parentState.angle);
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);

  // Смещения нормализованы отдельно по ширине и высоте холста. Поворот
  // выполняется в пикселях: иначе у вытянутого персонажа голова и конечности
  // уходили бы в сторону при малом наклоне корпуса.
  const pixelOffsetX = offsetX * canvasWidth * parentState.scale;
  const pixelOffsetY = offsetY * canvasHeight * parentState.scale;

  return {
    id: bone.id,
    x: parentState.x + (pixelOffsetX * cos - pixelOffsetY * sin) / canvasWidth,
    y: parentState.y + (pixelOffsetX * sin + pixelOffsetY * cos) / canvasHeight,
    angle: parentState.angle + rotation,
    scale: parentState.scale * scale,
  };
}

/** Считает состояние части по состоянию её кости. */
function computePartState(
  part: CharacterProfilePart,
  boneState: CharacterProfileBoneState | null,
  canvasWidth: number,
  canvasHeight: number,
): CharacterProfilePartState {
  if (boneState === null) {
    return {
      id: part.id,
      x: part.offsetX,
      y: part.offsetY,
      angle: part.rotation,
      scale: part.scale,
      opacity: part.opacity ?? 1,
      zIndex: part.zIndex,
      pivotX: part.pivotX,
      pivotY: part.pivotY,
    };
  }

  const radians = degreesToRadians(boneState.angle);
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const pixelOffsetX = part.offsetX * canvasWidth * boneState.scale;
  const pixelOffsetY = part.offsetY * canvasHeight * boneState.scale;

  return {
    id: part.id,
    x: boneState.x + (pixelOffsetX * cos - pixelOffsetY * sin) / canvasWidth,
    y: boneState.y + (pixelOffsetX * sin + pixelOffsetY * cos) / canvasHeight,
    angle: boneState.angle + part.rotation,
    scale: boneState.scale * part.scale,
    opacity: part.opacity ?? 1,
    zIndex: part.zIndex,
    pivotX: part.pivotX,
    pivotY: part.pivotY,
  };
}

/**
 * Части в порядке наложения: от дальних к ближним.
 *
 * Порядок определяется `zIndex`, при равенстве — исходным порядком частей:
 * порядок в документе остаётся значимым и не зависит от сортировки.
 */
export function orderPartsByLayer(
  document: CharacterProfileDocument,
  states: ReadonlyMap<string, CharacterProfilePartState>,
): CharacterProfilePartState[] {
  return document.parts
    .map((part) => states.get(part.id))
    .filter((state): state is CharacterProfilePartState => state !== undefined)
    .sort((left, right) => left.zIndex - right.zIndex);
}
