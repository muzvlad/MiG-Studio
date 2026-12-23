/**
 * Чтение манифеста персонажа и сборка производственного профиля.
 *
 * Манифест персонажа (`docs/art/characters/<ключ>/manifest.json`) хранит
 * графику: кости, части тела, лицевые оверлеи и роли костей. Профиль
 * персонажа (`CharacterProfileDocument`) хранит то же самое в виде, которое
 * понимает канонический риг: `packages/shared/src/rig.ts` и
 * `packages/shared/src/animation.ts`.
 *
 * Преобразование живёт здесь, а не в рендерерах, потому что иначе каждый
 * рендерер читает поля манифеста по-своему. Такой разнобой уже стоил студии
 * одного визуального провала: старый Gate 2 renderer читал манифест своими
 * правилами и собирал персонажа иначе, чем production-композитор.
 *
 * Модуль не работает с файлами: он только переводит данные. Путь к файлу
 * части вычисляется отдельно, чтобы один и тот же профиль можно было
 * использовать и в production (там ассет лежит в хранилище под идентификатором),
 * и в локальном контрольном рендере (там ассет лежит рядом с манифестом).
 */

import type {
  CharacterProfileBone,
  CharacterProfileDocument,
  CharacterProfilePart,
  CharacterProfilePose,
  CharacterProfileVoice,
} from './rig.js';

/** Кость персонажа в манифесте. */
export interface CharacterManifestBone {
  /** Идентификатор кости. */
  readonly id: string;
  /** Отображаемое имя кости. */
  readonly name: string;
  /** Кость-родитель; `null` — корень. */
  readonly parentId: string | null;
  /** Сдвиг pivot относительно родителя, доля холста. */
  readonly offsetX: number;
  /** Сдвиг pivot относительно родителя, доля холста. */
  readonly offsetY: number;
  /** Собственный поворот кости, градусы. */
  readonly rotation: number;
}

/** Часть тела или лицевой оверлей в манифесте. */
export interface CharacterManifestPart {
  /** Идентификатор части. */
  readonly id: string;
  /** Имя файла части. */
  readonly name: string;
  /** Относительный путь к файлу; в манифесте v1 путь задан явно. */
  readonly path?: string | undefined;
  /** Кость, к которой привязана часть. */
  readonly boneId: string;
  /** Опорная точка части, доля размера изображения. */
  readonly pivotX: number;
  /** Опорная точка части, доля размера изображения. */
  readonly pivotY: number;
  /** Сдвиг части относительно pivot кости, доля холста. */
  readonly offsetX: number;
  /** Сдвиг части относительно pivot кости, доля холста. */
  readonly offsetY: number;
  /** Собственный поворот части, градусы. */
  readonly rotation?: number | undefined;
  /** Масштаб части. */
  readonly scale: number;
  /** Порядок наложения: больше — ближе к зрителю. */
  readonly zIndex: number;
  /** Прозрачность части: 1 — непрозрачная, 0 — скрыта по умолчанию. */
  readonly opacity?: number | undefined;
}

/** Персонаж в манифесте. */
export interface CharacterManifestCharacter {
  /** Идентификатор персонажа. */
  readonly characterId: string;
  /** Отображаемое имя. */
  readonly displayName: string;
  /** Рабочий холст персонажа в пикселях. */
  readonly canvas: { readonly width: number; readonly height: number };
  /** Кости персонажа. */
  readonly bones: readonly CharacterManifestBone[];
  /** Сопоставление семантической роли с костью: «arm_l» → «shoulder-l». */
  readonly boneRoles?: Readonly<Record<string, string>> | undefined;
  /** Части тела. */
  readonly parts: readonly CharacterManifestPart[];
  /** Лицевые оверлеи; в манифесте v1 их нет. */
  readonly overlays?: readonly CharacterManifestPart[] | undefined;
}

/** Каталог частей рядом с манифестом по умолчанию. */
export const DEFAULT_MANIFEST_PARTS_DIRECTORY = 'parts';

/** Параметры сборки профиля из манифеста. */
export interface BuildCharacterProfileOptions {
  /** Идентификатор ассета части: в production — UUID ассета, в локальном рендере — путь. */
  readonly assetIdOf: (part: CharacterManifestPart) => string;
  /** Включать лицевые оверлеи в профиль. */
  readonly includeOverlays?: boolean | undefined;
  /** Голос персонажа в профиле. */
  readonly voice?: CharacterProfileVoice | undefined;
  /**
   * Добавлять в профиль нейтральную позу из костей манифеста.
   *
   * По умолчанию поза не добавляется: производственный профиль хранит только
   * те позы, которые заведены автором, и канонический риг не требует
   * нейтральной позы для сборки.
   */
  readonly includeNeutralPose?: boolean | undefined;
  /** Каталог частей рядом с манифестом. */
  readonly partsDirectory?: string | undefined;
}

/**
 * Все части персонажа: тело, затем лицевые оверлеи.
 *
 * Порядок здесь ничего не значит для рисования: канонический риг сортирует
 * части по `zIndex` сам.
 */
export function listCharacterManifestParts(
  character: CharacterManifestCharacter,
): CharacterManifestPart[] {
  return [...character.parts, ...(character.overlays ?? [])];
}

/**
 * Путь к файлу части относительно каталога персонажа.
 *
 * Манифест v1 хранит путь целиком (`parts/miron-head.png`), манифест v2 — только
 * имя файла. Оба формата поддержаны, чтобы старые и новые манифесты собирались
 * одним и тем же кодом.
 */
export function characterManifestPartPath(
  part: CharacterManifestPart,
  options: { readonly partsDirectory?: string | undefined } = {},
): string {
  if (part.path !== undefined && part.path !== '') {
    return part.path;
  }
  const directory = options.partsDirectory ?? DEFAULT_MANIFEST_PARTS_DIRECTORY;
  return `${directory}/${part.name}`;
}

/**
 * Роли костей манифеста v1.
 *
 * В манифесте v1 ролей не было: кости назывались по анатомии («arm-l-upper»).
 * Карта переводит старые имена костей в семантические роли, которыми
 * адресуются клипы, поэтому один и тот же клип работает с манифестом v1 и v2.
 * Направление совпадает с манифестом v2: роль → кость.
 */
export const LEGACY_MANIFEST_BONE_ROLES: Readonly<Record<string, string>> = {
  body: 'body',
  head: 'head',
  neck: 'neck',
  arm_l: 'arm-l-upper',
  arm_l_forearm: 'arm-l-lower',
  arm_l_hand: 'arm-l-hand',
  arm_r: 'arm-r-upper',
  arm_r_forearm: 'arm-r-lower',
  arm_r_hand: 'arm-r-hand',
  leg_l: 'leg-l',
  leg_l_lower: 'leg-l-lower',
  leg_l_foot: 'leg-l-foot',
  leg_r: 'leg-r',
  leg_r_lower: 'leg-r-lower',
  leg_r_foot: 'leg-r-foot',
};

/**
 * Роли костей, оставшиеся от манифеста.
 *
 * Манифест v2 хранит роли сам; манифест v1 не хранит их, поэтому для него
 * используется карта старых имён костей. Роль отбрасывается, если кость с
 * таким идентификатором в персонаже нет: клип, адресующий несуществующую
 * кость, не должен ломать сборку кадра.
 */
export function collectCharacterManifestBoneRoles(
  character: CharacterManifestCharacter,
): Record<string, string> {
  const boneIds = new Set(character.bones.map((bone) => bone.id));
  const source = character.boneRoles ?? LEGACY_MANIFEST_BONE_ROLES;
  const roles: Record<string, string> = {};
  for (const [role, boneId] of Object.entries(source)) {
    if (boneIds.has(boneId)) {
      roles[role] = boneId;
    }
  }
  return roles;
}

/**
 * Собирает производственный профиль персонажа из манифеста.
 *
 * Значения transform-полей переносятся как есть: манифест — источник правды
 * по геометрии, профиль — способ её прочитать каноническим кодом.
 */
export function buildCharacterProfileDocument(
  character: CharacterManifestCharacter,
  options: BuildCharacterProfileOptions,
): CharacterProfileDocument {
  const bones: CharacterProfileBone[] = character.bones.map((bone) => ({
    id: bone.id,
    name: bone.name,
    parentId: bone.parentId,
    offsetX: bone.offsetX,
    offsetY: bone.offsetY,
    rotation: bone.rotation,
  }));

  const sourceParts = options.includeOverlays === false
    ? [...character.parts]
    : listCharacterManifestParts(character);

  const parts: CharacterProfilePart[] = sourceParts.map((part) => ({
    id: part.id,
    name: part.name,
    assetId: options.assetIdOf(part),
    boneId: part.boneId,
    pivotX: part.pivotX,
    pivotY: part.pivotY,
    offsetX: part.offsetX,
    offsetY: part.offsetY,
    rotation: part.rotation ?? 0,
    scale: part.scale,
    opacity: part.opacity ?? 1,
    zIndex: part.zIndex,
  }));

  const poses: CharacterProfilePose[] = [];
  if (options.includeNeutralPose === true) {
    poses.push({
      id: 'neutral',
      name: 'Нейтральная поза',
      transforms: bones.map((bone) => ({
        boneId: bone.id,
        rotation: bone.rotation,
        offsetX: bone.offsetX,
        offsetY: bone.offsetY,
        scale: 1,
      })),
    });
  }

  return {
    version: 1,
    canvas: character.canvas,
    bones,
    parts,
    poses,
    boneRoles: collectCharacterManifestBoneRoles(character),
    voice: options.voice ?? { voiceModelId: null, speed: 1, pitch: 0, pauseMs: 0 },
  };
}

/**
 * Ищет несоответствия манифеста, которые ломают каноническую сборку.
 *
 * Проверка ничего не меняет: она только перечисляет проблемы, чтобы каждое
 * исправление в манифесте опиралось на факт, а не на догадку.
 */
export function collectCharacterManifestIssues(
  character: CharacterManifestCharacter,
): string[] {
  const issues: string[] = [];
  const boneIds = new Set(character.bones.map((bone) => bone.id));

  const seenPartIds = new Set<string>();
  for (const part of listCharacterManifestParts(character)) {
    if (seenPartIds.has(part.id)) {
      issues.push(`Часть «${part.id}» объявлена дважды.`);
    }
    seenPartIds.add(part.id);
    if (!boneIds.has(part.boneId)) {
      issues.push(`Часть «${part.id}» привязана к несуществующей кости «${part.boneId}».`);
    }
    if (part.scale <= 0) {
      issues.push(`Часть «${part.id}» имеет неположительный масштаб ${part.scale}.`);
    }
    if (part.opacity !== undefined && (part.opacity < 0 || part.opacity > 1)) {
      issues.push(`Часть «${part.id}» имеет прозрачность вне диапазона 0…1: ${part.opacity}.`);
    }
  }

  for (const bone of character.bones) {
    if (bone.parentId !== null && !boneIds.has(bone.parentId)) {
      issues.push(`Кость «${bone.id}» ссылается на несуществующего родителя «${bone.parentId}».`);
    }
  }

  const parents = new Map(character.bones.map((bone) => [bone.id, bone.parentId]));
  for (const bone of character.bones) {
    const visited = new Set<string>([bone.id]);
    let parentId = bone.parentId;
    while (parentId !== null) {
      if (visited.has(parentId)) {
        issues.push(`Цикл в дереве костей, начинающийся с «${bone.id}».`);
        break;
      }
      visited.add(parentId);
      parentId = parents.get(parentId) ?? null;
    }
  }

  for (const [role, boneId] of Object.entries(character.boneRoles ?? {})) {
    if (!boneIds.has(boneId)) {
      issues.push(`Роль «${role}» ссылается на несуществующую кость «${boneId}».`);
    }
  }

  return issues;
}

/**
 * Сообщает о частях, у которых опорная точка лежит вне изображения.
 *
 * Это не ошибка: опорная точка части совмещается с anchor'ом, а anchor — это
 * анатомический сустав. Когда сустав находится за пределами вырезанного PNG
 * (например, плечевой сустав ниже нижней границы crop'а плеча), pivot честно
 * выходит за диапазон 0…1 и задаёт настоящую ось поворота.
 *
 * Такие случаи перечисляются отдельно, чтобы отчёт калибровки показывал их
 * явно, а проверка манифеста не смешивала их с поломками сборки.
 */
export function collectCharacterManifestNotices(
  character: CharacterManifestCharacter,
): string[] {
  const notices: string[] = [];
  for (const part of listCharacterManifestParts(character)) {
    if (part.pivotX < 0 || part.pivotX > 1 || part.pivotY < 0 || part.pivotY > 1) {
      notices.push(
        `Часть «${part.id}» имеет pivot вне изображения: ` +
          `(${part.pivotX}, ${part.pivotY}). Опорная точка совпадает с анатомическим ` +
          `суставом, который лежит за пределами вырезанного PNG.`,
      );
    }
  }
  return notices;
}
