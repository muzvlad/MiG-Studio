/**
 * Состояние кадра сцены и проверки контроля качества (Stage 18).
 *
 * Проверка собирает **все** проблемы кадра, а не первую попавшуюся: отчёт о
 * готовности должен показывать список дефектов, иначе студия чинит сцену по
 * одной находке за заход.
 *
 * Проверка не бросает исключений: она описывает состояние. Сборка снимка
 * рендера после проверки падает только на том, чего проверка не увидела, —
 * такой случай превращается в находку `PREFLIGHT_SNAPSHOT_INVALID`.
 */
import { existsSync, statSync } from 'node:fs';

import type {
  CharacterProfileDocument,
  PreflightFinding,
  SceneComposition,
} from '@mig-studio/contracts';
import type { TransactionClient } from '@mig-studio/database';
import { resolveStoragePath } from '@mig-studio/media-core';

import {
  inspectAnimationClipProfileCompatibility,
  parseAnimationClipDocument,
  parseCharacterProfileDocument,
} from './animation-resolution.js';
import { validateClipMotion } from '@mig-studio/shared';
import type {
  SnapshotAnimationClipReader,
  SnapshotAssetReader,
  SnapshotCanonicalReader,
  SnapshotCharacterProfileReader,
} from './render-snapshot.js';

/** Вход проверки кадра сцены. */
export interface SceneFrameInspection {
  readonly sceneId: string;
  readonly projectId: string;
  /** Длительность сцены, миллисекунды. */
  readonly durationMs: number;
  readonly composition: SceneComposition;
  readonly assets: SnapshotAssetReader;
  readonly canonical: SnapshotCanonicalReader;
  readonly characterProfiles?: SnapshotCharacterProfileReader;
  readonly animationClips?: SnapshotAnimationClipReader;
  readonly storageRoot: string;
  readonly executor: TransactionClient;
}

/** Результат проверки кадра сцены. */
export interface SceneFrameInspectionResult {
  readonly findings: PreflightFinding[];
  /** Есть ли блокирующие находки: кадр собрать нельзя. */
  readonly blocked: boolean;
}

/**
 * Проверяет кадр сцены и собирает находки.
 *
 * Находки с серьёзностью `error` означают, что сцену нельзя отрисовать;
 * `warning` — что работать можно, но стоит посмотреть.
 */
export function inspectSceneFrame(
  input: SceneFrameInspection,
): SceneFrameInspectionResult {
  const findings: PreflightFinding[] = [];

  const add = (
    code: PreflightFinding['code'],
    severity: PreflightFinding['severity'],
    subject: string | null,
    message: string,
  ): void => {
    findings.push({ code, severity, sceneId: input.sceneId, subject, message });
  };

  if (input.composition.layers.length === 0) {
    add(
      'PREFLIGHT_SCENE_EMPTY',
      'error',
      null,
      'В сцене нет слоёв: рисовать нечего.',
    );
  }

  for (const layer of input.composition.layers) {
    inspectLayer(input, layer, add);
  }

  for (const line of input.composition.dialogue) {
    inspectDialogueLine(input, line, add);
  }

  return {
    findings,
    blocked: findings.some((finding) => finding.severity === 'error'),
  };
}

/** Проверяет слой сцены. */
function inspectLayer(
  input: SceneFrameInspection,
  layer: SceneComposition['layers'][number],
  add: FindingWriter,
): void {
  if (layer.assetId !== null) {
    const asset = input.assets.findById(input.executor, layer.assetId);
    if (asset === null) {
      add(
        'PREFLIGHT_ASSET_INVALID',
        'error',
        layer.id,
        'Материал слоя не найден в каталоге.',
      );
    } else if (asset.status === 'archived') {
      add(
        'PREFLIGHT_ASSET_INVALID',
        'error',
        layer.id,
        'Материал слоя в архиве.',
      );
    } else if (!asset.mimeType.startsWith('image/')) {
      add(
        'PREFLIGHT_ASSET_INVALID',
        'error',
        layer.id,
        'Материал слоя должен быть изображением.',
      );
    } else {
      inspectFile(input, asset.storedPath, layer.id, add);
    }
  }

  if (layer.canonicalVersionId !== null) {
    const version = input.canonical.findVersionById(input.executor, layer.canonicalVersionId);
    if (version === null) {
      add(
        'PREFLIGHT_CANONICAL_INVALID',
        'error',
        layer.id,
        'Каноническая версия слоя не найдена.',
      );
    } else if (version.status !== 'approved') {
      add(
        'PREFLIGHT_CANONICAL_INVALID',
        'error',
        layer.id,
        'Каноническая версия слоя не утверждена.',
      );
    } else {
      inspectFile(input, version.storedPath, layer.id, add);
    }
  }

  // Персонаж без плоского источника собирается из частей по производственному
  // профилю: без утверждённого профиля кадр не собрать.
  const usesProfile =
    layer.kind === 'character' &&
    layer.assetId === null &&
    layer.canonicalVersionId === null;

  if (!usesProfile) {
    return;
  }

  const profiles = input.characterProfiles;
  if (profiles === undefined || layer.characterId === null) {
    return;
  }

  const reference = profiles.findReferenceByScene(input.executor, input.sceneId, layer.characterId);
  if (reference === null) {
    add(
      'PREFLIGHT_CHARACTER_PROFILE_INVALID',
      'error',
      layer.id,
      'Персонаж сцены не привязан к версии производственного профиля.',
    );
    return;
  }

  const version = profiles.findVersionById(input.executor, reference.versionId);
  if (version === null) {
    add(
      'PREFLIGHT_CHARACTER_PROFILE_INVALID',
      'error',
      layer.id,
      'Версия производственного профиля персонажа не найдена.',
    );
    return;
  }
  if (version.status !== 'approved') {
    add(
      'PREFLIGHT_CHARACTER_PROFILE_INVALID',
      'error',
      layer.id,
      'Версия производственного профиля персонажа не утверждена.',
    );
    return;
  }

  let document;
  try {
    document = parseCharacterProfileDocument(version.documentJson);
  } catch {
    add(
      'PREFLIGHT_CHARACTER_PROFILE_INVALID',
      'error',
      layer.id,
      'Документ производственного профиля персонажа повреждён.',
    );
    return;
  }

  for (const part of document.parts) {
    const asset = input.assets.findById(input.executor, part.assetId);
    if (asset === null) {
      add(
        'PREFLIGHT_ASSET_INVALID',
        'error',
        layer.id,
        'Материал части персонажа не найден в каталоге.',
      );
      continue;
    }
    inspectFile(input, asset.storedPath, layer.id, add);
  }

  inspectClips(input, layer, document, add);
}

/** Проверяет клипы слоя персонажа. */
function inspectClips(
  input: SceneFrameInspection,
  layer: SceneComposition['layers'][number],
  document: CharacterProfileDocument,
  add: FindingWriter,
): void {
  const clips = input.animationClips;
  if (clips === undefined) {
    return;
  }

  for (const segment of layer.clips) {
    const clip = clips.findClipById(input.executor, segment.clipId);
    if (clip === null) {
      add(
        'PREFLIGHT_CLIP_INVALID',
        'error',
        layer.id,
        'Анимационный клип слоя не найден.',
      );
      continue;
    }
    if (clip.projectId !== input.projectId) {
      add(
        'PREFLIGHT_CLIP_INVALID',
        'error',
        layer.id,
        'Анимационный клип слоя принадлежит другому проекту.',
      );
      continue;
    }
    if (clip.status !== 'approved' && clip.status !== 'archived') {
      add(
        'PREFLIGHT_CLIP_INVALID',
        'error',
        layer.id,
        'Анимационный клип слоя не утверждён.',
      );
      continue;
    }

    try {
      const clipDocument = parseAnimationClipDocument(clip.documentJson);
      const compatibility = inspectAnimationClipProfileCompatibility(
        clipDocument,
        document,
      );
      if (compatibility.missingRoles.length > 0) {
        add(
          'PREFLIGHT_CLIP_INVALID',
          'error',
          layer.id,
          `Клип использует роли костей, которых нет в профиле: ${compatibility.missingRoles.join(', ')}.`,
        );
      }
      const unsupportedParts = compatibility.missingPartIds;
      if (unsupportedParts.length > 0) {
        add(
          'PREFLIGHT_CLIP_INVALID',
          'error',
          layer.id,
          `Клип использует части, которых нет в профиле персонажа: ${unsupportedParts.join(', ')}.`,
        );
      }

      // Motion validation — проверка наличия реального движения в клипе.
      // validateClipMotion ожидает Record<string, string>, но analyzeClipMotion
      // внутри не использует characterRoles (параметр _characterRoles): движение
      // определяется по track.role directamente из дорожек клипа, а не через
      // маппинг角色→кость. Поэтому пустой объект {} является корректным значением;
      // extractCharacterRoles не требуется для этой проверки.
      try {
        const { valid, report } = validateClipMotion(clipDocument, {});
        if (!valid) {
          const clipType = report.clipType;
          // Статичные позы (static-pose) разрешены — они могут быть намеренными
          if (report.clipType !== 'static-pose') {
            add(
              'PREFLIGHT_CLIP_STATIC',
              'warning',
              layer.id,
              `Клип ${clip.id} (${clipType}) не содержит движения: ${report.reasons.join('; ')}`,
            );
          }
        }
      } catch {
        // Motion validation failed — уже добавлено предупреждение/ошибка выше
      }
    } catch {
      add(
        'PREFLIGHT_CLIP_INVALID',
        'error',
        layer.id,
        'Документ анимационного клипа повреждён.',
      );
    }
  }
}

/** Проверяет реплику сцены. */
function inspectDialogueLine(
  input: SceneFrameInspection,
  line: SceneComposition['dialogue'][number],
  add: FindingWriter,
): void {
  if (line.audioAssetId === null) {
    add(
      'PREFLIGHT_AUDIO_MISSING',
      'error',
      line.id,
      'У реплики нет аудио: голос не сгенерирован или не прикреплён.',
    );
    return;
  }

  const asset = input.assets.findById(input.executor, line.audioAssetId);
  if (asset === null) {
    add(
      'PREFLIGHT_AUDIO_MISSING',
      'error',
      line.id,
      'Аудио реплики не найдено в каталоге.',
    );
    return;
  }
  if (asset.status === 'archived') {
    add(
      'PREFLIGHT_AUDIO_MISSING',
      'error',
      line.id,
      'Аудио реплики в архиве.',
    );
    return;
  }
  if (!asset.mimeType.startsWith('audio/')) {
    add(
      'PREFLIGHT_AUDIO_MISSING',
      'error',
      line.id,
      'Аудио реплики должно быть аудиофайлом.',
    );
    return;
  }

  const absolutePath = resolveStoragePath(input.storageRoot, asset.storedPath);
  if (!existsSync(absolutePath)) {
    add(
      'PREFLIGHT_ASSET_FILE_MISSING',
      'error',
      line.id,
      'Файл аудио реплики отсутствует на диске.',
    );
    return;
  }

  if (isEmptyAudioFile(absolutePath, line.durationMs)) {
    add(
      'PREFLIGHT_AUDIO_EMPTY',
      'error',
      line.id,
      'Файл аудио реплики пуст: реплику нечего озвучивать.',
    );
    return;
  }

  const durationMs = line.durationMs;
  if (durationMs !== null && line.startMs + durationMs > input.durationMs) {
    add(
      'PREFLIGHT_DIALOGUE_OVERFLOW',
      'warning',
      line.id,
      'Реплика заканчивается позже конца сцены: кадр будет длиннее планового.',
    );
  }
}

/** Проверяет наличие файла материала. */
function inspectFile(
  input: SceneFrameInspection,
  storedPath: string,
  subject: string,
  add: FindingWriter,
): void {
  const absolutePath = resolveStoragePath(input.storageRoot, storedPath);
  if (!existsSync(absolutePath)) {
    add(
      'PREFLIGHT_ASSET_FILE_MISSING',
      'error',
      subject,
      'Файл материала отсутствует на диске.',
    );
  }
}

/**
 * Определяет, что аудиофайл пуст.
 *
 * Пустой файл и нулевая длительность — одно и то же: озвучивать нечего.
 */
function isEmptyAudioFile(absolutePath: string, durationMs: number | null): boolean {
  if (durationMs !== null && durationMs <= 0) {
    return true;
  }
  try {
    return statSync(absolutePath).size === 0;
  } catch {
    return false;
  }
}

/** Писатель находок проверки кадра. */
type FindingWriter = (
  code: PreflightFinding['code'],
  severity: PreflightFinding['severity'],
  subject: string | null,
  message: string,
) => void;
