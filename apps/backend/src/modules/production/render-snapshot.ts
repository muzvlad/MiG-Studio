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
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';

import {
  sceneRenderSnapshotSchema,
  type SceneComposition,
  type SceneRenderSnapshot,
} from '@mig-studio/contracts';
import { findFfprobe, resolveStoragePath } from '@mig-studio/media-core';
import type { TransactionClient } from '@mig-studio/database';

import { DomainError } from '../domain-error.js';
import { readWavDurationMs } from './voice-generation.js';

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
  /** Длительность сцены в секундах. */
  readonly durationSeconds: number;
  /** Профиль выдачи по идентификатору; `null` — активный профиль роли `master`. */
  readonly outputProfileId: string | null;
  readonly assets: SnapshotAssetReader;
  readonly canonical: SnapshotCanonicalReader;
  readonly profiles: SnapshotProfileReader;
  readonly settings: SnapshotSettingsReader;
  readonly executor: TransactionClient;
  /** Корень storage: абсолютные пути материалов вычисляются от него. */
  readonly storageRoot: string;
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

  const layers = composition.layers
    .slice()
    .sort((left, right) => left.zIndex - right.zIndex)
    .map((layer) => {
      const storedPath = resolveLayerSource(context, layer.assetId, layer.canonicalVersionId);

      if (storedPath === null) {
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
        sourcePath: resolveStoragePath(context.storageRoot, storedPath),
        positionX: layer.positionX,
        positionY: layer.positionY,
        scale: layer.scale,
        zIndex: layer.zIndex,
        animation: layer.animation,
        startMs: layer.startMs,
        endMs: layer.endMs,
      };
    });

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
      durationMs: measureAudioDurationMs(absolutePath, line.durationMs),
    };
  });

  const durationMs = Math.max(
    Math.round(context.durationSeconds * 1000),
    ...dialogue.map((line) => line.startMs + line.durationMs),
    1000,
  );

  const snapshot = {
    sceneId: context.sceneId,
    projectId: context.projectId,
    episodeId: context.episodeId,
    width: profile.width,
    height: profile.height,
    fps,
    durationMs,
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
 * Измеряет длительность аудиофайла реплики, миллисекунды.
 *
 * Порядок измерения: WAV разбирается по заголовку (без запуска инструментов),
 * остальные форматы измеряются `ffprobe`. Если измерить не удалось, берётся
 * значение из композиции, а если его нет — ноль: лучше короткий реплика, чем
 * выдуманная длительность.
 */
function measureAudioDurationMs(absolutePath: string, fallback: number | null): number {
  const wavDuration = readWavDurationMs(absolutePath);
  if (wavDuration !== null && wavDuration > 0) {
    return wavDuration;
  }

  const ffprobe = findFfprobe();
  if (ffprobe !== null) {
    const result = spawnSync(
      ffprobe.path,
      [
        '-v',
        'error',
        '-show_entries',
        'format=duration',
        '-of',
        'default=nw=1:nk=1',
        absolutePath,
      ],
      {
        encoding: 'utf8',
        timeout: 30_000,
        windowsHide: true,
        shell: false,
      },
    );
    const seconds = Number.parseFloat(result.stdout.trim());
    if (result.status === 0 && Number.isFinite(seconds) && seconds > 0) {
      return Math.round(seconds * 1000);
    }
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
