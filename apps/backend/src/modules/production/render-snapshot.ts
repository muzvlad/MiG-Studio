/**
 * Сборка снимка рендера сцены (Stage 12).
 *
 * Снимок — иммутабельное описание кадра, которое backend кладёт в
 * `jobs.input_json`: пути к материалам, размещение слоёв, шаблоны анимации и
 * тайминги реплик. Клиент снимок не задаёт, поэтому подменить путь файла или
 * длительность сцены извне невозможно.
 *
 * Worker повторно проверяет, что каждый путь лежит внутри storage root: снимок
 * приходит из базы, но доверять ему без проверки нельзя (ADR-048).
 */
import { existsSync } from 'node:fs';

import {
  sceneRenderSnapshotSchema,
  type AnimationClipDocument,
  type CharacterProfileDocument,
  type SceneComposition,
  type SceneRenderCharacter,
  type SceneRenderCharacterSegment,
  type SceneRenderSnapshot,
} from '@mig-studio/contracts';
import { resolveStoragePath } from '@mig-studio/media-core';
import type { TransactionClient } from '@mig-studio/database';
import { resolveDefaultAnimationSegments, type AnimationClipCategory } from '@mig-studio/shared';

import { readWavDurationMs } from '../../infrastructure/media-duration.js';
import { DomainError } from '../domain-error.js';
import {
  findUnsupportedClipRoles,
  parseAnimationClipDocument,
  parseCharacterProfileDocument,
} from './animation-resolution.js';

/** Чтение ассетов для снимка. */
export interface SnapshotAssetReader {
  /** Возвращает ассет или `null`. */
  findById(
    executor: TransactionClient,
    assetId: string,
  ): {
    readonly id: string;
    readonly projectId: string;
    readonly storedPath: string;
    readonly mimeType: string;
    readonly status: string;
  } | null;
}

/** Чтение привязок персонажей сцены к версиям производственного профиля. */
export interface SnapshotCharacterProfileReader {
  /** Возвращает привязку персонажа сцены к версии профиля или `null`. */
  findReferenceByScene(
    executor: TransactionClient,
    sceneId: string,
    characterId: string,
  ): { readonly versionId: string } | null;
  /** Возвращает версию профиля или `null`. */
  findVersionById(
    executor: TransactionClient,
    versionId: string,
  ): {
    readonly id: string;
    readonly documentJson: string;
    readonly status: string;
  } | null;
}

/** Чтение анимационных клипов для снимка. */
export interface SnapshotAnimationClipReader {
  /** Возвращает клип или `null`. */
  findClipById(
    executor: TransactionClient,
    clipId: string,
  ): {
    readonly id: string;
    readonly projectId: string;
    readonly status: string;
    readonly documentJson: string;
  } | null;
  /** Возвращает утверждённый клип категории или `null`. */
  findApprovedClipByCategory(
    executor: TransactionClient,
    projectId: string,
    category: AnimationClipCategory,
  ): {
    readonly id: string;
    readonly projectId: string;
    readonly status: string;
    readonly documentJson: string;
  } | null;
}

/** Чтение канонических версий для снимка. */
export interface SnapshotCanonicalReader {
  /** Возвращает каноническую версию или `null`. */
  findVersionById(
    executor: TransactionClient,
    versionId: string,
  ): {
    readonly id: string;
    readonly canonicalAssetId: string;
    readonly storedPath: string;
    readonly mimeType: string;
    readonly status: string;
  } | null;
}

/** Чтение профиля выдачи для снимка. */
export interface SnapshotProfileReader {
  /** Возвращает профиль проекта или `null`. */
  findById(
    executor: TransactionClient,
    projectId: string,
    profileId: string,
  ): { readonly id: string; readonly width: number; readonly height: number } | null;
  /** Возвращает активный профиль роли или `null`. */
  findActiveByRole(
    executor: TransactionClient,
    projectId: string,
    role: string,
  ): { readonly id: string; readonly width: number; readonly height: number } | null;
}

/** Чтение технических настроек проекта для снимка. */
export interface SnapshotSettingsReader {
  /** Возвращает настройки проекта или `null`. */
  findByProject(
    executor: TransactionClient,
    projectId: string,
  ): { readonly fps: number } | null;
}

/** Контекст сборки снимка. */
export interface RenderSnapshotContext {
  readonly sceneId: string;
  readonly projectId: string;
  readonly episodeId: string;
  /**
   * Длительность сцены в секундах, по которой строится кадр.
   *
   * Может отличаться от плановой длительности сцены: постановщик вправе
   * отрендерить укороченный кадр.
   */
  readonly durationSeconds: number;
  /**
   * Плановая длительность сцены в секундах.
   *
   * Входит в отпечаток кадра: смена плановой длительности означает, что кадр
   * надо рисовать заново, даже если фактическая длительность файла не
   * изменилась.
   */
  readonly plannedDurationSeconds: number;
  /** Профиль выдачи по идентификатору; `null` — активный профиль роли `master`. */
  readonly outputProfileId: string | null;
  readonly assets: SnapshotAssetReader;
  readonly canonical: SnapshotCanonicalReader;
  readonly profiles: SnapshotProfileReader;
  readonly settings: SnapshotSettingsReader;
  /** Профили персонажей сцены: части, кости и позы. */
  readonly characterProfiles?: SnapshotCharacterProfileReader;
  /** Библиотека анимационных клипов проекта. */
  readonly animationClips?: SnapshotAnimationClipReader;
  readonly executor: TransactionClient;
  /** Корень storage: абсолютные пути материалов вычисляются от него. */
  readonly storageRoot: string;
  /**
   * Длительности реплик, измеренные вне транзакции.
   *
   * Ключ — идентификатор реплики. Измерение выполняется асинхронно до сборки
   * снимка: внешний процесс не должен выполняться внутри транзакции БД.
   */
  readonly dialogueDurations?: ReadonlyMap<string, number>;
}

/**
 * Собирает снимок рендера.
 *
 * Профиль выдачи определяет растр кадра, технические настройки проекта —
 * частоту кадров. Длительность сцены увеличивается, если реплика заканчивается
 * позже: обрезанный диалог ломает воспроизводимость результата.
 */
export function buildRenderSnapshot(
  composition: SceneComposition,
  context: RenderSnapshotContext,
): SceneRenderSnapshot {
  const profile =
    context.outputProfileId === null
      ? context.profiles.findActiveByRole(context.executor, context.projectId, 'master')
      : context.profiles.findById(context.executor, context.projectId, context.outputProfileId);

  if (profile === null) {
    throw new DomainError('OUTPUT_PROFILE_ROLE_MISSING', {
      message: 'В проекте нет активного master-профиля выдачи.',
      details: { projectId: context.projectId },
    });
  }

  const fps = context.settings.findByProject(context.executor, context.projectId)?.fps ?? 24;

  const dialogue = composition.dialogue.map((line) => {
    if (line.audioAssetId === null) {
      throw new DomainError('SCENE_COMPOSITION_INVALID', {
        message: 'Реплика без аудио не может быть отрендерена.',
        details: { lineId: line.id, reason: 'audio_missing' },
      });
    }

    const asset = context.assets.findById(context.executor, line.audioAssetId);
    if (asset === null) {
      throw new DomainError('SCENE_COMPOSITION_INVALID', {
        message: 'Аудио реплики не найдено.',
        details: { lineId: line.id, reason: 'audio_not_found' },
      });
    }

    const absolutePath = resolveStoragePath(context.storageRoot, asset.storedPath);

    return {
      id: line.id,
      characterId: line.characterId,
      sourcePath: absolutePath,
      startMs: line.startMs,
      // Длительность измеряется по самому файлу: звук, импортированный вручную,
      // приходит в композицию без измеренной длительности, и доверять значению
      // клиента здесь нельзя — иначе реплика обрежется или останется пустой.
      // Готовое измерение передаётся извне (вне транзакции), иначе используется
      // заголовок WAV и значение композиции.
      durationMs:
        context.dialogueDurations?.get(line.id) ??
        measureWavDurationMs(absolutePath, line.durationMs),
    };
  });

  const durationMs = Math.max(
    Math.round(context.durationSeconds * 1000),
    ...dialogue.map((line) => line.startMs + line.durationMs),
    1000,
  );

  // Окно анимации — свойство сцены, а не параметр выдачи: сегменты клипов
  // считаются по плановой длительности сцены, иначе рендер с укороченной
  // длительностью отличался бы от сцены (ADR-064).
  const animationWindowMs = Math.max(
    Math.round(context.plannedDurationSeconds * 1000),
    ...dialogue.map((line) => line.startMs + line.durationMs),
    1000,
  );

  const layers = composition.layers
    .slice()
    .sort((left, right) => left.zIndex - right.zIndex)
    .map((layer) => {
      const storedPath = resolveLayerSource(context, layer.assetId, layer.canonicalVersionId);

      // Персонаж без плоского источника собирается из частей по производственному
      // профилю: снимок несёт документ профиля, материалы частей и клипы.
      if (storedPath === null) {
        const character = buildCharacterPayload(context, layer, dialogue, animationWindowMs);
        if (character === null) {
          throw new DomainError('SCENE_COMPOSITION_INVALID', {
            message: 'Слой не ссылается на доступный материал.',
            details: { layerId: layer.id, reason: 'source_not_found' },
          });
        }

        return {
          id: layer.id,
          kind: layer.kind,
          name: layer.name,
          characterId: layer.characterId,
          sourcePath: null,
          positionX: layer.positionX,
          positionY: layer.positionY,
          scale: layer.scale,
          zIndex: layer.zIndex,
          animation: layer.animation,
          startMs: layer.startMs,
          endMs: layer.endMs,
          character,
        };
      }

      return {
        id: layer.id,
        kind: layer.kind,
        name: layer.name,
        characterId: layer.characterId,
        sourcePath: resolveStoragePath(context.storageRoot, storedPath),
        positionX: layer.positionX,
        positionY: layer.positionY,
        scale: layer.scale,
        zIndex: layer.zIndex,
        animation: layer.animation,
        startMs: layer.startMs,
        endMs: layer.endMs,
        character: null,
      };
    });

  const snapshot = {
    sceneId: context.sceneId,
    projectId: context.projectId,
    episodeId: context.episodeId,
    width: profile.width,
    height: profile.height,
    fps,
    durationMs,
    plannedDurationMs: Math.round(context.plannedDurationSeconds * 1000),
    backgroundColor: '#101828',
    layers,
    dialogue,
    composition: {
      keyObjects: layers.map((layer) => ({
        id: layer.id,
        left: Math.max(0, layer.positionX - layer.scale / 2),
        top: Math.max(0, layer.positionY - layer.scale / 2),
        width: Math.min(1, layer.scale),
        height: Math.min(1, layer.scale),
      })),
    },
  };

  const parsed = sceneRenderSnapshotSchema.safeParse(snapshot);
  if (!parsed.success) {
    throw new DomainError('SCENE_COMPOSITION_INVALID', {
      message: 'Композиция сцены не может быть отрендерена: снимок неполон.',
      details: {
        issues: parsed.error.issues.map((issue) => ({
          path: issue.path.map((segment) => String(segment)).join('.'),
          message: issue.message,
        })),
      },
    });
  }

  return parsed.data;
}

/**
 * Измеряет длительность аудиофайла реплики без запуска внешних процессов.
 *
 * Разбирается только заголовок WAV: `ffprobe` запускается вне транзакции, до
 * сборки снимка (см. `infrastructure/media-duration.ts`). Если формат не
 * распознан, берётся значение из композиции, а если его нет — ноль: лучше
 * короткая реплика, чем выдуманная длительность.
 */
function measureWavDurationMs(absolutePath: string, fallback: number | null): number {
  const wavDuration = readWavDurationMs(absolutePath);
  if (wavDuration !== null && wavDuration > 0) {
    return wavDuration;
  }

  return fallback ?? 0;
}

/** Определяет относительный путь материала слоя. */
function resolveLayerSource(
  context: RenderSnapshotContext,
  assetId: string | null,
  canonicalVersionId: string | null,
): string | null {
  if (assetId !== null) {
    const asset = context.assets.findById(context.executor, assetId);
    return asset === null ? null : asset.storedPath;
  }
  if (canonicalVersionId !== null) {
    const version = context.canonical.findVersionById(context.executor, canonicalVersionId);
    return version === null ? null : version.storedPath;
  }
  return null;
}

/**
 * Собирает персонажа из частей по производственному профилю.
 *
 * Возвращает `null`, если у персонажа нет привязки к профилю: тогда слой
 * обязан ссылаться на плоский материал, иначе его нечего рисовать.
 */
function buildCharacterPayload(
  context: RenderSnapshotContext,
  layer: SceneComposition['layers'][number],
  dialogue: readonly { readonly characterId: string | null; readonly startMs: number; readonly durationMs: number }[],
  sceneDurationMs: number,
): SceneRenderCharacter | null {
  if (layer.kind !== 'character' || layer.characterId === null) {
    return null;
  }

  const profiles = context.characterProfiles;
  if (profiles === undefined) {
    return null;
  }

  const reference = profiles.findReferenceByScene(
    context.executor,
    context.sceneId,
    layer.characterId,
  );
  if (reference === null) {
    return null;
  }

  const version = profiles.findVersionById(context.executor, reference.versionId);
  if (version === null) {
    throw new DomainError('SCENE_COMPOSITION_INVALID', {
      message: 'Версия производственного профиля персонажа не найдена.',
      details: { layerId: layer.id, reason: 'profile_version_not_found' },
    });
  }
  if (version.status !== 'approved') {
    throw new DomainError('SCENE_COMPOSITION_INVALID', {
      message: 'Версия производственного профиля персонажа не утверждена.',
      details: { layerId: layer.id, reason: 'profile_not_approved' },
    });
  }

  const document = parseCharacterProfileDocument(version.documentJson);
  const partPaths = document.parts.map((part) => {
    const asset = context.assets.findById(context.executor, part.assetId);
    if (asset === null) {
      throw new DomainError('SCENE_COMPOSITION_INVALID', {
        message: 'Материал части персонажа не найден.',
        details: { layerId: layer.id, partId: part.id, reason: 'character_part_not_found' },
      });
    }
    if (!asset.mimeType.startsWith('image/')) {
      throw new DomainError('SCENE_COMPOSITION_INVALID', {
        message: 'Материал части персонажа должен быть изображением.',
        details: { layerId: layer.id, partId: part.id, reason: 'character_part_not_image' },
      });
    }

    return {
      partId: part.id,
      sourcePath: resolveStoragePath(context.storageRoot, asset.storedPath),
    };
  });

  const segments = resolveCharacterSegments(context, layer, document, dialogue, sceneDurationMs);

  return {
    profileVersionId: version.id,
    document,
    partPaths,
    segments,
  };
}

/**
 * Разрешает сегменты клипов персонажа.
 *
 * Если постановщик задал сегменты, они используются как есть. Если нет,
 * студия подставляет фоновой клип `idle` и разговорный клип `talk` по
 * репликам персонажа: движение синхронизировано с речью по времени.
 */
function resolveCharacterSegments(
  context: RenderSnapshotContext,
  layer: SceneComposition['layers'][number],
  document: CharacterProfileDocument,
  dialogue: readonly { readonly characterId: string | null; readonly startMs: number; readonly durationMs: number }[],
  sceneDurationMs: number,
): SceneRenderCharacterSegment[] {
  const clips = context.animationClips;
  if (clips === undefined) {
    return [];
  }

  if (layer.clips.length > 0) {
    return layer.clips.map((segment) => {
      const clip = clips.findClipById(context.executor, segment.clipId);
      if (clip === null) {
        throw new DomainError('SCENE_COMPOSITION_INVALID', {
          message: 'Анимационный клип слоя не найден.',
          details: { layerId: layer.id, clipId: segment.clipId, reason: 'clip_not_found' },
        });
      }
      if (clip.projectId !== context.projectId) {
        throw new DomainError('CROSS_PROJECT_REFERENCE');
      }
      if (clip.status !== 'approved' && clip.status !== 'archived') {
        throw new DomainError('SCENE_COMPOSITION_INVALID', {
          message: 'Анимационный клип слоя не утверждён.',
          details: { layerId: layer.id, clipId: segment.clipId, reason: 'clip_not_approved' },
        });
      }

      const clipDocument = parseAnimationClipDocument(clip.documentJson);
      assertClipFitsProfile(layer.id, document, clipDocument, segment.clipId);

      return {
        clipId: segment.clipId,
        document: clipDocument,
        startMs: segment.startMs,
        endMs: segment.endMs,
        speed: segment.speed,
        transitionMs: segment.transitionMs,
      };
    });
  }

  const idleClip = clips.findApprovedClipByCategory(context.executor, context.projectId, 'idle');
  const talkClip = clips.findApprovedClipByCategory(context.executor, context.projectId, 'talk');

  const defaults = resolveDefaultAnimationSegments({
    layerStartMs: layer.startMs,
    layerEndMs: layer.endMs,
    idleClipId: idleClip?.id ?? null,
    talkClipId: talkClip?.id ?? null,
    characterId: layer.characterId,
    dialogue: dialogue.map((line) => ({
      characterId: line.characterId,
      startMs: line.startMs,
      durationMs: line.durationMs,
    })),
    sceneDurationMs,
  });

  const documents = new Map<string, AnimationClipDocument>();
  if (idleClip !== null) {
    documents.set(idleClip.id, parseAnimationClipDocument(idleClip.documentJson));
  }
  if (talkClip !== null) {
    documents.set(talkClip.id, parseAnimationClipDocument(talkClip.documentJson));
  }

  return defaults.map((segment) => {
    const clipDocument = documents.get(segment.clipId);
    if (clipDocument === undefined) {
      throw new DomainError('SCENE_COMPOSITION_INVALID', {
        message: 'Анимационный клип по умолчанию не найден.',
        details: { layerId: layer.id, clipId: segment.clipId, reason: 'clip_not_found' },
      });
    }
    assertClipFitsProfile(layer.id, document, clipDocument, segment.clipId);

    return {
      clipId: segment.clipId,
      document: clipDocument,
      startMs: segment.startMs,
      endMs: segment.endMs,
      speed: segment.speed,
      transitionMs: segment.transitionMs,
    };
  });
}

/** Проверяет, что клип применим к профилю персонажа. */
function assertClipFitsProfile(
  layerId: string,
  profile: CharacterProfileDocument,
  clip: AnimationClipDocument,
  clipId: string,
): void {
  const unsupported = findUnsupportedClipRoles(profile, clip);
  if (unsupported.length > 0) {
    throw new DomainError('SCENE_COMPOSITION_INVALID', {
      message: 'У персонажа нет ролей костей, которые использует клип.',
      details: { layerId, clipId, roles: unsupported, reason: 'clip_roles_unsupported' },
    });
  }
}

/**
 * Проверяет, что файл материала существует внутри storage.
 *
 * Отсутствующий файл — отказ до постановки задачи: рендер не должен падать
 * уже в worker'е из-за материала, которого нет на диске.
 */
export function assertLayerFileExists(
  storageRoot: string,
  storedPath: string,
  ownerId: string,
  reason: string,
): void {
  const absolute = resolveStoragePath(storageRoot, storedPath);
  if (!existsSync(absolute)) {
    throw new DomainError('SCENE_COMPOSITION_INVALID', {
      message: 'Файл материала отсутствует в хранилище.',
      details: { ownerId, reason },
    });
  }
}
