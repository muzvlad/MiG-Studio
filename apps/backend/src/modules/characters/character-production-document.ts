/**
 * Проверка документа производственного профиля персонажа.
 *
 * Zod-схема контракта проверяет форму JSON, а доменные правила проверяются
 * здесь: существование родительской кости, отсутствие циклов, уникальность
 * имён, принадлежность материалов проекту и пригодность голоса.
 *
 * Проверка собирает все нарушения и отказывает одним доменным кодом
 * `CHARACTER_PROFILE_INVALID`: пользователь правит документ целиком, а не
 * по одному символу за попытку.
 */
import type { ApprovalStatus, CharacterProfileDocument, VoiceModelStatus } from '@mig-studio/shared';

import { DomainError } from '../domain-error.js';

/** Снимок материала, на который ссылается часть персонажа. */
export interface CharacterProfileAssetSnapshot {
  /** Идентификатор материала. */
  readonly id: string;
  /** Проект, которому принадлежит материал. */
  readonly projectId: string;
  /** MIME-тип файла. */
  readonly mimeType: string;
  /** Статус материала. */
  readonly status: ApprovalStatus;
}

/** Снимок голосовой модели, на которую ссылается профиль. */
export interface CharacterProfileVoiceSnapshot {
  /** Идентификатор голосовой модели. */
  readonly id: string;
  /** Проект модели; `null` — глобальная модель. */
  readonly projectId: string | null;
  /** Статус модели. */
  readonly status: VoiceModelStatus;
}

/** Данные, относительно которых проверяется документ. */
export interface CharacterProfileDocumentScope {
  /** Проект персонажа. */
  readonly projectId: string;
  /** Материалы, на которые ссылаются части. */
  readonly assets: ReadonlyMap<string, CharacterProfileAssetSnapshot>;
  /** Голосовые модели каталога. */
  readonly voices: ReadonlyMap<string, CharacterProfileVoiceSnapshot>;
}

/** Нарушение правил документа. */
interface DocumentIssue {
  readonly path: string;
  readonly message: string;
}

/**
 * Проверяет документ профиля.
 *
 * @throws DomainError с кодом `CHARACTER_PROFILE_INVALID`, если нарушено хотя бы
 * одно доменное правило.
 */
export function validateCharacterProfileDocument(
  document: CharacterProfileDocument,
  scope: CharacterProfileDocumentScope,
): void {
  const issues: DocumentIssue[] = [];

  const boneIds = new Set<string>(document.bones.map((bone) => bone.id));
  const boneIdCounts = new Map<string, number>();
  for (const bone of document.bones) {
    boneIdCounts.set(bone.id, (boneIdCounts.get(bone.id) ?? 0) + 1);
  }

  const boneNames = new Set<string>();
  for (const [index, bone] of document.bones.entries()) {
    if ((boneIdCounts.get(bone.id) ?? 0) > 1) {
      issues.push({ path: `bones.${index}.id`, message: 'Идентификатор кости повторяется.' });
    }

    if (boneNames.has(bone.name)) {
      issues.push({ path: `bones.${index}.name`, message: 'Имя кости повторяется.' });
    }
    boneNames.add(bone.name);

    if (bone.parentId !== null && !boneIds.has(bone.parentId)) {
      issues.push({
        path: `bones.${index}.parentId`,
        message: 'Кость-родитель не найдена в документе.',
      });
    }
  }

  issues.push(...findBoneCycles(document));

  issues.push(...validateBoneRoles(document, boneIds));

  const partIds = new Set<string>();
  const partNames = new Set<string>();
  for (const [index, part] of document.parts.entries()) {
    if (partIds.has(part.id)) {
      issues.push({ path: `parts.${index}.id`, message: 'Идентификатор части повторяется.' });
    }
    partIds.add(part.id);

    if (partNames.has(part.name)) {
      issues.push({ path: `parts.${index}.name`, message: 'Имя части повторяется.' });
    }
    partNames.add(part.name);

    if (part.boneId !== null && !boneIds.has(part.boneId)) {
      issues.push({ path: `parts.${index}.boneId`, message: 'Кость части не найдена в документе.' });
    }

    issues.push(...validatePartAsset(part.assetId, index, scope));
  }

  const poseIds = new Set<string>();
  const poseNames = new Set<string>();
  for (const [index, pose] of document.poses.entries()) {
    if (poseIds.has(pose.id)) {
      issues.push({ path: `poses.${index}.id`, message: 'Идентификатор позы повторяется.' });
    }
    poseIds.add(pose.id);

    if (poseNames.has(pose.name)) {
      issues.push({ path: `poses.${index}.name`, message: 'Имя позы повторяется.' });
    }
    poseNames.add(pose.name);

    for (const [transformIndex, transform] of pose.transforms.entries()) {
      if (!boneIds.has(transform.boneId)) {
        issues.push({
          path: `poses.${index}.transforms.${transformIndex}.boneId`,
          message: 'Кость преобразования не найдена в документе.',
        });
      }
    }
  }

  issues.push(...validateVoice(document, scope));

  if (issues.length > 0) {
    throw new DomainError('CHARACTER_PROFILE_INVALID', {
      message: 'Документ производственного профиля нарушает доменные правила.',
      details: { issues },
    });
  }
}

/**
 * Проверяет роли костей: роль должна указывать на кость того же документа.
 *
 * Роль — это семантическое имя кости («arm_r»), по которому анимационный клип
 * обращается к персонажу. Роль без кости или роль с чужой костью сделала бы
 * клип неприменимым, поэтому такая ошибка отвергается сразу.
 */
function validateBoneRoles(
  document: CharacterProfileDocument,
  boneIds: ReadonlySet<string>,
): DocumentIssue[] {
  const boneRoles = document.boneRoles;
  if (boneRoles === undefined) {
    return [];
  }

  const issues: DocumentIssue[] = [];
  const entries = Object.entries(boneRoles);

  if (entries.length > 64) {
    issues.push({ path: 'boneRoles', message: 'Ролей костей не может быть больше 64.' });
  }

  for (const [role, boneId] of entries) {
    if (!boneIds.has(boneId)) {
      issues.push({
        path: `boneRoles.${role}`,
        message: 'Роль указывает на кость, которой нет в документе.',
      });
    }
  }

  return issues;
}

/** Проверяет материал части: существование, проект и тип файла. */function validatePartAsset(
  assetId: string,
  index: number,
  scope: CharacterProfileDocumentScope,
): DocumentIssue[] {
  const asset = scope.assets.get(assetId);
  if (asset === undefined) {
    return [{ path: `parts.${index}.assetId`, message: 'Материал части не найден.' }];
  }
  if (asset.projectId !== scope.projectId) {
    return [
      {
        path: `parts.${index}.assetId`,
        message: 'Материал части принадлежит другому проекту.',
      },
    ];
  }
  if (!asset.mimeType.startsWith('image/')) {
    return [{ path: `parts.${index}.assetId`, message: 'Материал части не является изображением.' }];
  }
  if (asset.status === 'archived') {
    return [{ path: `parts.${index}.assetId`, message: 'Материал части архивирован.' }];
  }
  return [];
}

/** Проверяет голос профиля: модель должна существовать и быть доступна. */
function validateVoice(
  document: CharacterProfileDocument,
  scope: CharacterProfileDocumentScope,
): DocumentIssue[] {
  const voiceModelId = document.voice.voiceModelId;
  if (voiceModelId === null) {
    return [];
  }

  const voice = scope.voices.get(voiceModelId);
  if (voice === undefined) {
    return [{ path: 'voice.voiceModelId', message: 'Голосовая модель не найдена.' }];
  }
  if (voice.status === 'archived') {
    return [{ path: 'voice.voiceModelId', message: 'Голосовая модель архивирована.' }];
  }
  if (voice.projectId !== null && voice.projectId !== scope.projectId) {
    return [
      { path: 'voice.voiceModelId', message: 'Голосовая модель принадлежит другому проекту.' },
    ];
  }
  return [];
}

/**
 * Ищет циклы в дереве костей.
 *
 * Цикл найден проходом по родителям каждой кости: повторно встреченная кость
 * означает замкнутый контур, который нельзя вычислить.
 */
function findBoneCycles(document: CharacterProfileDocument): DocumentIssue[] {
  const parents = new Map<string, string | null>();
  for (const bone of document.bones) {
    parents.set(bone.id, bone.parentId);
  }

  const issues: DocumentIssue[] = [];
  const reported = new Set<string>();

  for (const [index, bone] of document.bones.entries()) {
    const visited = new Set<string>([bone.id]);
    let current = bone.parentId;

    while (current !== null) {
      if (visited.has(current)) {
        if (!reported.has(bone.id)) {
          reported.add(bone.id);
          issues.push({
            path: `bones.${index}.parentId`,
            message: 'Цикл в дереве костей: родительская цепочка замкнута.',
          });
        }
        break;
      }
      visited.add(current);
      current = parents.get(current) ?? null;
    }
  }

  return issues;
}
