/**
 * Доменный сервис производства сцены (Stage 12).
 *
 * Сервис владеет тремя вещами:
 *
 * 1. **Композицией сцены** — структурированным описанием слоёв и реплик;
 * 2. **Локальным голосом** — генерацией аудио реплики и сохранением результата
 *    в Asset Manager;
 * 3. **Постановкой рендера** — сборкой иммутабельного снимка композиции и
 *    постановкой задачи `render_scene`.
 *
 * Сервис не выполняет рендер сам: сборкой кадра занимается worker через FFmpeg
 * (`docs/ARCHITECTURE.md` §10). Снимок строится backend'ом, поэтому клиент не
 * может подменить пути файлов, а worker дополнительно проверяет, что все пути
 * лежат внутри storage root.
 */
import { randomUUID } from 'node:crypto';
import { createReadStream, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { Readable } from 'node:stream';

import type {
  CharacterProfileDocument,
  JobCreateRequest,
  SceneComposition,
  SceneCompositionResponse,
  SceneCompositionUpdateRequest,
  SceneDialogueVoiceRequest,
  SceneDialogueVoiceResponse,
  SceneRenderRequest,
  SceneRenderResponse,
  SceneRenderSnapshot,
  SceneRenderState,
} from '@mig-studio/contracts';
import { withTransaction, type DatabaseClient, type TransactionClient, scenes } from '@mig-studio/database';
import { eq } from 'drizzle-orm';
import {
  resolveStoragePath,
  resolveVoiceModelPath as resolveVoiceModelFilePath,
} from '@mig-studio/media-core';
import type { AssetCategory } from '@mig-studio/shared';

import type { Clock } from '../../infrastructure/clock.js';
import { toIsoTimestamp } from '../../infrastructure/clock.js';
import { measureAudioDurationMs } from '../../infrastructure/media-duration.js';
import type { AuditModule } from '../audit/audit-module.js';
import { DomainError } from '../domain-error.js';
import type { JobEnqueueResult } from '../jobs/job-service.js';
import type { CompositionRepository } from './composition-repository.js';
import type { FfmpegAvailabilityService } from './ffmpeg-availability.js';
import {
  assertLayerFileExists,
  buildRenderSnapshot,
  type RenderSnapshotContext,
  type SnapshotAnimationClipReader,
  type SnapshotAssetReader,
  type SnapshotCanonicalReader,
  type SnapshotCharacterProfileReader,
  type SnapshotProfileReader,
  type SnapshotSettingsReader,
} from './render-snapshot.js';
import {
  assertAnimationClipFitsProfile,
  parseAnimationClipDocument,
  parseCharacterProfileDocument,
} from './animation-resolution.js';
import { inspectSceneFrame } from './render-state.js';
import { computeSceneRenderFingerprint } from './render-fingerprint.js';
import type { VoiceGenerationService } from './voice-generation.js';

/** Чтение сцены в объёме, необходимом модулю производства. */
export interface ProductionSceneReader {
  /** Возвращает сцену или `null`. */
  findById(
    executor: TransactionClient,
    sceneId: string,
  ): {
    readonly id: string;
    readonly projectId: string;
    readonly episodeId: string;
    readonly durationSeconds: number;
    readonly updatedAt: number;
  } | null;
}

/** Чтение персонажей сцены. */
export interface ProductionSceneCharacterReader {
  /** Возвращает персонажей, связанных со сценой. */
  listByScene(
    executor: TransactionClient,
    sceneId: string,
  ): readonly { readonly characterId: string }[];
}

/** Чтение ассетов. */
export interface ProductionAssetReader extends SnapshotAssetReader {
  /** Возвращает категорию и проект ассета вместе с файлом. */
  findById(
    executor: TransactionClient,
    assetId: string,
  ): {
    readonly id: string;
    readonly projectId: string;
    readonly storedPath: string;
    readonly mimeType: string;
    readonly category: AssetCategory;
    readonly status: string;
  } | null;
}

/** Чтение канонических материалов. */
export interface ProductionCanonicalReader extends SnapshotCanonicalReader {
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
  /** Возвращает канонический материал или `null`. */
  findAssetById(
    executor: TransactionClient,
    canonicalAssetId: string,
  ): {
    readonly id: string;
    readonly projectId: string;
    readonly characterId: string;
    readonly name: string;
  } | null;
}

/** Чтение голосовых моделей. */
export interface ProductionVoiceModelReader {
  /** Возвращает голосовую модель или `null`. */
  findById(
    executor: TransactionClient,
    voiceId: string,
  ): {
    readonly id: string;
    readonly projectId: string | null;
    readonly name: string;
    readonly language: string;
    readonly modelFileName: string;
    readonly voicesRootLabel: string;
    readonly status: string;
  } | null;
}

/** Импорт файла в каталог ассетов. */
export interface ProductionAssetImporter {
  /** Импортирует файл как ассет категории `audio`. */
  importAudio(
    projectId: string,
    filePath: string,
    fileName: string,
  ): Promise<{ readonly id: string }>;
}

/** Постановка задачи рендера. */
export interface ProductionJobEnqueuer {
  /**
   * Ставит production render в очередь.
   *
   * Отдельный метод, а не общий `enqueue`: снимок рендера собирает backend,
   * и клиент не может поставить такую задачу напрямую.
   */
  enqueueProductionRender(input: JobCreateRequest): JobEnqueueResult;
}

/**
 * Хранилище длительности аудио в метаданных ассета.
 *
 * Длительность измеряется один раз — при импорте или первом рендере — и
 * сохраняется здесь. Повторный рендер не запускает `ffprobe` заново.
 */
export interface ProductionAudioDurationStore {
  /** Возвращает сохранённую длительность ассета или `null`. */
  readDurationMs(executor: TransactionClient, assetId: string): number | null;
  /** Сохраняет измеренную длительность ассета. */
  writeDurationMs(executor: TransactionClient, assetId: string, durationMs: number): void;
}

/** Зависимости сервиса производства. */
export interface ProductionServiceOptions {
  readonly client: DatabaseClient;
  readonly compositions: CompositionRepository;
  readonly scenes: ProductionSceneReader;
  readonly sceneCharacters: ProductionSceneCharacterReader;
  readonly assets: ProductionAssetReader;
  readonly canonical: ProductionCanonicalReader;
  readonly voices: ProductionVoiceModelReader;
  readonly profiles: SnapshotProfileReader;
  readonly settings: SnapshotSettingsReader;
  /** Профили персонажей сцены: части, кости и позы. */
  readonly characterProfiles?: SnapshotCharacterProfileReader;
  /** Библиотека анимационных клипов проекта. */
  readonly animationClips?: SnapshotAnimationClipReader;
  readonly importer: ProductionAssetImporter;
  readonly jobs: ProductionJobEnqueuer;
  readonly voice: VoiceGenerationService;
  /** Доступность FFmpeg: проверяется явно, а не в пути запроса. */
  readonly ffmpeg: FfmpegAvailabilityService;
  /** Хранилище длительности аудио в метаданных ассета. */
  readonly audioDurations?: ProductionAudioDurationStore;
  /** Подменяемый измеритель длительности: используется в тестах. */
  readonly durationReader?: (
    absolutePath: string,
    fallback: number | null,
  ) => Promise<number>;
  readonly audit: AuditModule;
  readonly clock: Clock;
  /** Корень storage. */
  readonly storageRoot: string;
  /**
   * Корень workspace: используется для поиска локальных моделей голоса в
   * каталоге `tools/piper-voices`.
   */
  readonly workspaceRoot?: string;
  /** Каталог временных файлов голоса внутри storage. */
  readonly voiceTempDirectory?: string;
  /** Подменяемый генератор идентификатора. */
  readonly generateId?: () => string;
}

/** Сведения о доступных движках производства. */
export interface ProductionEnginesStatus {
  readonly tts: readonly {
    readonly provider: string;
    readonly available: boolean;
    readonly reason: string | null;
    /** Момент последней проверки движка; `null` — движок не проверяли. */
    readonly checkedAt: string | null;
  }[];
  readonly ffmpeg: {
    readonly available: boolean;
    /** Момент последней проверки FFmpeg; `null` — движок не проверяли. */
    readonly checkedAt: string | null;
    /** Причина: `not_checked`, `not_found`, `timeout`, `probe_failed`. */
    readonly reason: string | null;
  };
}

/** Сервис производства сцены. */
export interface ProductionService {
  /** Возвращает композицию сцены. */
  readComposition(sceneId: string): SceneCompositionResponse;
  /** Сохраняет композицию сцены. */
  updateComposition(
    sceneId: string,
    input: SceneCompositionUpdateRequest,
  ): SceneCompositionResponse;
  /** Генерирует локальный голос реплики и прикрепляет аудио к реплике. */
  generateVoice(
    sceneId: string,
    lineId: string,
    input: SceneDialogueVoiceRequest,
  ): Promise<SceneDialogueVoiceResponse>;
  /** Ставит задачу рендера сцены. */
  renderScene(sceneId: string, input: SceneRenderRequest): Promise<SceneRenderResponse>;
  /**
   * Возвращает состояние кадра сцены: находки контроля качества и отпечаток
   * текущего кадра.
   *
   * Отпечаток нужен монтажу: он отличает «кадр уже нарисован» от «кадр
   * устарел», не заводя отдельного хранилища кэша (ADR-064).
   */
  readRenderState(sceneId: string): Promise<SceneRenderState>;
  /** Возвращает состояние кадров нескольких сцен одним чтением. */
  readRenderStates(sceneIds: readonly string[]): Promise<SceneRenderState[]>;
  /** Возвращает состояние локальных движков производства. */
  readEngines(): Promise<ProductionEnginesStatus>;
  /** Проверяет движки заново и возвращает их состояние. */
  refreshEngines(): Promise<ProductionEnginesStatus>;
}

/** Создаёт сервис производства сцены. */
export function createProductionService(options: ProductionServiceOptions): ProductionService {
  const generateId = options.generateId ?? randomUUID;
  const voiceTempDirectory = options.voiceTempDirectory ?? 'temp/voices';

  /** Возвращает сцену или отказывает. */
  function requireScene(executor: TransactionClient, sceneId: string) {
    const scene = options.scenes.findById(executor, sceneId);
    if (scene === null) {
      throw new DomainError('NOT_FOUND');
    }
    return scene;
  }

  /** Возвращает композицию сцены или пустую композицию. */
  function readCompositionDocument(
    executor: TransactionClient,
    sceneId: string,
  ): SceneComposition {
    return options.compositions.read(executor, sceneId) ?? { version: 1, layers: [], dialogue: [] };
  }

  /** Формирует ответ композиции. */
  function toResponse(
    scene: {
      readonly id: string;
      readonly projectId: string;
      readonly episodeId: string;
      readonly updatedAt: number;
    },
    composition: SceneComposition,
  ): SceneCompositionResponse {
    return {
      sceneId: scene.id,
      projectId: scene.projectId,
      episodeId: scene.episodeId,
      version: composition.version,
      layers: composition.layers,
      dialogue: composition.dialogue,
      updatedAt: toIsoTimestamp(scene.updatedAt),
    };
  }

  /**
   * Проверяет клипы слоя персонажа.
   *
   * Клип должен существовать, принадлежать проекту и быть утверждённым. Если у
   * персонажа есть производственный профиль, клип должен быть совместим с ним:
   * каждая роль кости клипа должна быть определена в профиле.
   */
  function assertLayerClipsAreValid(
    executor: TransactionClient,
    scene: { readonly id: string; readonly projectId: string },
    layer: SceneComposition['layers'][number],
  ): void {
    if (layer.clips.length === 0) {
      return;
    }

    const clips = options.animationClips;
    if (clips === undefined) {
      return;
    }

    const profile = resolveCharacterProfile(executor, scene.id, layer.characterId);

    for (const segment of layer.clips) {
      const clip = clips.findClipById(executor, segment.clipId);
      if (clip === null) {
        throw new DomainError('SCENE_COMPOSITION_INVALID', {
          message: 'Анимационный клип слоя не найден.',
          details: { layerId: layer.id, clipId: segment.clipId, reason: 'clip_not_found' },
        });
      }
      if (clip.projectId !== scene.projectId) {
        throw new DomainError('CROSS_PROJECT_REFERENCE');
      }
      if (clip.status !== 'approved' && clip.status !== 'archived') {
        throw new DomainError('SCENE_COMPOSITION_INVALID', {
          message: 'Анимационный клип слоя не утверждён.',
          details: { layerId: layer.id, clipId: segment.clipId, reason: 'clip_not_approved' },
        });
      }

      if (profile === null) {
        continue;
      }

      const clipDocument = parseAnimationClipDocument(clip.documentJson);
      assertAnimationClipFitsProfile(profile.document, clipDocument, layer.id, segment.clipId);
    }
  }

  /**
   * Возвращает утверждённый профиль персонажа сцены или `null`.
   *
   * Профиль без утверждённой версии не ограничивает клипы: персонаж без
   * частей рендерится плоской картинкой, и роли ему не нужны.
   */
  function resolveCharacterProfile(
    executor: TransactionClient,
    sceneId: string,
    characterId: string | null,
  ): { readonly document: CharacterProfileDocument } | null {
    if (characterId === null) {
      return null;
    }

    const profiles = options.characterProfiles;
    if (profiles === undefined) {
      return null;
    }

    const reference = profiles.findReferenceByScene(executor, sceneId, characterId);
    if (reference === null) {
      return null;
    }

    const version = profiles.findVersionById(executor, reference.versionId);
    if (version === null || version.status !== 'approved') {
      return null;
    }

    return { document: parseCharacterProfileDocument(version.documentJson) };
  }

  /** Проверяет слои и реплики композиции. */
  function assertCompositionIsValid(
    executor: TransactionClient,
    scene: { readonly id: string; readonly projectId: string },
    composition: SceneComposition,
  ): void {
    const sceneCharacterIds = new Set(
      options.sceneCharacters.listByScene(executor, scene.id).map((link) => link.characterId),
    );

    const layerIds = new Set<string>();
    for (const layer of composition.layers) {
      if (layerIds.has(layer.id)) {
        throw new DomainError('SCENE_COMPOSITION_INVALID', {
          message: 'Идентификатор слоя повторяется.',
          details: { layerId: layer.id, reason: 'duplicate_layer_id' },
        });
      }
      layerIds.add(layer.id);

      if (layer.kind === 'character') {
        if (layer.characterId === null || !sceneCharacterIds.has(layer.characterId)) {
          throw new DomainError('SCENE_COMPOSITION_INVALID', {
            message: 'Персонаж слоя не связан со сценой.',
            details: { layerId: layer.id, reason: 'character_not_in_scene' },
          });
        }

        assertLayerClipsAreValid(executor, scene, layer);
      }

      if (layer.assetId !== null && layer.canonicalVersionId !== null) {
        throw new DomainError('SCENE_COMPOSITION_INVALID', {
          message: 'Слой должен ссылаться ровно на один источник.',
          details: { layerId: layer.id, reason: 'multiple_sources' },
        });
      }

      if (layer.assetId !== null) {
        const asset = options.assets.findById(executor, layer.assetId);
        if (asset === null) {
          throw new DomainError('SCENE_COMPOSITION_INVALID', {
            message: 'Материал слоя не найден.',
            details: { layerId: layer.id, reason: 'asset_not_found' },
          });
        }
        if (asset.projectId !== scene.projectId) {
          throw new DomainError('CROSS_PROJECT_REFERENCE');
        }
        if (asset.status === 'archived') {
          throw new DomainError('SCENE_COMPOSITION_INVALID', {
            message: 'Материал слоя в архиве.',
            details: { layerId: layer.id, reason: 'asset_archived' },
          });
        }
        if (!asset.mimeType.startsWith('image/')) {
          throw new DomainError('SCENE_COMPOSITION_INVALID', {
            message: 'Слой сцены должен ссылаться на изображение.',
            details: { layerId: layer.id, reason: 'asset_not_image' },
          });
        }
        assertLayerFileExists(options.storageRoot, asset.storedPath, layer.id, 'asset_missing');
      }

      if (layer.canonicalVersionId !== null) {
        const version = options.canonical.findVersionById(executor, layer.canonicalVersionId);
        if (version === null) {
          throw new DomainError('SCENE_COMPOSITION_INVALID', {
            message: 'Каноническая версия слоя не найдена.',
            details: { layerId: layer.id, reason: 'version_not_found' },
          });
        }
        if (version.status !== 'approved') {
          throw new DomainError('SCENE_COMPOSITION_INVALID', {
            message: 'Каноническая версия слоя не утверждена.',
            details: { layerId: layer.id, reason: 'version_not_approved' },
          });
        }
        if (!version.mimeType.startsWith('image/')) {
          throw new DomainError('SCENE_COMPOSITION_INVALID', {
            message: 'Каноническая версия слоя должна быть изображением.',
            details: { layerId: layer.id, reason: 'version_not_image' },
          });
        }
        const canonicalAsset = options.canonical.findAssetById(executor, version.canonicalAssetId);
        if (canonicalAsset === null || canonicalAsset.projectId !== scene.projectId) {
          throw new DomainError('CROSS_PROJECT_REFERENCE');
        }
        if (layer.kind === 'character' && canonicalAsset.characterId !== layer.characterId) {
          throw new DomainError('SCENE_COMPOSITION_INVALID', {
            message: 'Каноническая версия принадлежит другому персонажу.',
            details: { layerId: layer.id, reason: 'character_mismatch' },
          });
        }
        assertLayerFileExists(
          options.storageRoot,
          version.storedPath,
          layer.id,
          'version_file_missing',
        );
      }
    }

    const lineIds = new Set<string>();
    for (const line of composition.dialogue) {
      if (lineIds.has(line.id)) {
        throw new DomainError('SCENE_COMPOSITION_INVALID', {
          message: 'Идентификатор реплики повторяется.',
          details: { lineId: line.id, reason: 'duplicate_line_id' },
        });
      }
      lineIds.add(line.id);

      if (line.characterId !== null && !sceneCharacterIds.has(line.characterId)) {
        throw new DomainError('SCENE_COMPOSITION_INVALID', {
          message: 'Персонаж реплики не связан со сценой.',
          details: { lineId: line.id, reason: 'character_not_in_scene' },
        });
      }

      if (line.voiceModelId !== null) {
        const voice = options.voices.findById(executor, line.voiceModelId);
        if (voice === null) {
          throw new DomainError('VOICE_MODEL_NOT_FOUND', { details: { voiceId: line.voiceModelId } });
        }
        if (voice.status !== 'approved') {
          throw new DomainError('SCENE_COMPOSITION_INVALID', {
            message: 'Голосовая модель реплики не утверждена.',
            details: { lineId: line.id, reason: 'voice_not_approved' },
          });
        }
      }

      if (line.audioAssetId !== null) {
        const asset = options.assets.findById(executor, line.audioAssetId);
        if (asset === null) {
          throw new DomainError('SCENE_COMPOSITION_INVALID', {
            message: 'Аудио реплики не найдено.',
            details: { lineId: line.id, reason: 'audio_not_found' },
          });
        }
        if (asset.projectId !== scene.projectId) {
          throw new DomainError('CROSS_PROJECT_REFERENCE');
        }
        if (asset.status === 'archived') {
          throw new DomainError('SCENE_COMPOSITION_INVALID', {
            message: 'Аудио реплики в архиве.',
            details: { lineId: line.id, reason: 'audio_archived' },
          });
        }
        if (!asset.mimeType.startsWith('audio/')) {
          throw new DomainError('SCENE_COMPOSITION_INVALID', {
            message: 'Аудио реплики должно быть аудиофайлом.',
            details: { lineId: line.id, reason: 'audio_not_audio' },
          });
        }
        assertLayerFileExists(options.storageRoot, asset.storedPath, line.id, 'audio_missing');
      }
    }
  }

  /**
   * Возвращает состояние кадров нескольких сцен.
   *
   * Проверка идёт одной транзакцией на весь список сцен: состояние кадра
   * читается при каждом чтении таймлайна, и обход по сценам дал бы N+1.
   *
   * Ничего не сохраняется: проверка — производная величина, и её результат
   * не должен устаревать (ADR-064).
   */
  async function readRenderStatesFor(
    sceneIds: readonly string[],
  ): Promise<SceneRenderState[]> {
    if (sceneIds.length === 0) {
      return [];
    }

    const inspected = withTransaction(options.client, (tx) =>
      sceneIds.map((sceneId) => {
        const scene = requireScene(tx, sceneId);
        const composition = readCompositionDocument(tx, sceneId);
        const inspection = inspectSceneFrame({
          sceneId: scene.id,
          projectId: scene.projectId,
          durationMs: Math.round(scene.durationSeconds * 1000),
          composition,
          assets: options.assets,
          canonical: options.canonical,
          ...(options.characterProfiles === undefined
            ? {}
            : { characterProfiles: options.characterProfiles }),
          ...(options.animationClips === undefined
            ? {}
            : { animationClips: options.animationClips }),
          storageRoot: options.storageRoot,
          executor: tx,
        });
        return {
          scene,
          inspection,
          audio: collectAudioSources(tx, composition),
        };
      }),
    );

    // Длительности измеряются вне транзакции: внешний процесс не должен
    // выполняться при открытой базе.
    const measured = await Promise.all(
      inspected.map(async (item) => ({
        item,
        dialogueDurations: await measureDialogueDurations(item.audio),
      })),
    );

    // Снимок собирается тем же кодом, что и при рендере: отпечаток кадра
    // обязан совпадать с отпечатком сохранённой задачи.
    const snapshots = withTransaction(options.client, (tx) => {
      const map = new Map<string, SceneRenderSnapshot | null>();
      for (const entry of measured) {
        if (entry.item.inspection.blocked) {
          map.set(entry.item.scene.id, null);
          continue;
        }
        try {
          const composition = readCompositionDocument(tx, entry.item.scene.id);
          const context: RenderSnapshotContext = {
            sceneId: entry.item.scene.id,
            projectId: entry.item.scene.projectId,
            episodeId: entry.item.scene.episodeId,
            durationSeconds: entry.item.scene.durationSeconds,
            plannedDurationSeconds: entry.item.scene.durationSeconds,
            outputProfileId: null,
            assets: options.assets,
            canonical: options.canonical,
            profiles: options.profiles,
            settings: options.settings,
            ...(options.characterProfiles === undefined
              ? {}
              : { characterProfiles: options.characterProfiles }),
            ...(options.animationClips === undefined
              ? {}
              : { animationClips: options.animationClips }),
            executor: tx,
            storageRoot: options.storageRoot,
            dialogueDurations: entry.dialogueDurations,
          };
          map.set(entry.item.scene.id, buildRenderSnapshot(composition, context));
        } catch {
          map.set(entry.item.scene.id, null);
        }
      }
      return map;
    });

    return inspected.map((item) => {
      const snapshot = snapshots.get(item.scene.id) ?? null;
      const findings = [...item.inspection.findings];
      if (snapshot === null && !item.inspection.blocked) {
        findings.push({
          code: 'PREFLIGHT_SNAPSHOT_INVALID',
          severity: 'error',
          sceneId: item.scene.id,
          subject: null,
          message: 'Кадр сцены не собрался: снимок рендера неполон.',
        });
      }
      return {
        sceneId: item.scene.id,
        fingerprint: snapshot === null ? null : computeSceneRenderFingerprint(snapshot),
        findings,
      };
    });
  }

  return {
    readComposition(sceneId: string): SceneCompositionResponse {
      return withTransaction(options.client, (tx) => {
        const scene = requireScene(tx, sceneId);
        const composition = readCompositionDocument(tx, sceneId);
        return toResponse(scene, composition);
      });
    },

    updateComposition(
      sceneId: string,
      input: SceneCompositionUpdateRequest,
    ): SceneCompositionResponse {
      const composition: SceneComposition = {
        version: 1,
        layers: input.layers,
        dialogue: input.dialogue,
      };

      return withTransaction(options.client, (tx) => {
        const scene = requireScene(tx, sceneId);
        assertCompositionIsValid(tx, scene, composition);

        // Читаем текущую версию композиции для оптимистичной блокировки
        const currentVersionRow = tx
          .select({ compositionVersion: scenes.compositionVersion })
          .from(scenes)
          .where(eq(scenes.id, sceneId))
          .get();

        const expectedVersion = currentVersionRow?.compositionVersion ?? 1;

        const writeResult = options.compositions.write(tx, sceneId, composition, expectedVersion);
        if (writeResult === 0) {
          throw new DomainError('VALIDATION_FAILED', {
            message: 'Композиция изменена другим пользователем. Обновите страницу и повторите.',
            details: { expectedVersion },
          });
        }

        options.audit.record(
          {
            projectId: scene.projectId,
            actor: 'local_user',
            action: 'scene.composition_updated',
            entityType: 'scene',
            entityId: sceneId,
            summary: 'Композиция сцены обновлена',
            details: { layers: composition.layers.length, dialogue: composition.dialogue.length },
          },
          tx,
        );

        const updated = requireScene(tx, sceneId);
        return toResponse(updated, composition);
      });
    },

    async generateVoice(
      sceneId: string,
      lineId: string,
      input: SceneDialogueVoiceRequest,
    ): Promise<SceneDialogueVoiceResponse> {
      const prepared = withTransaction(options.client, (tx) => {
        const scene = requireScene(tx, sceneId);
        const composition = readCompositionDocument(tx, sceneId);
        const line = composition.dialogue.find((item) => item.id === lineId);
        if (line === undefined) {
          throw new DomainError('NOT_FOUND');
        }

        const text = input.text ?? line.text;
        const profile = resolveCharacterProfile(tx, scene.id, line.characterId);
        const profileVoice = profile?.document.voice ?? null;
        const voiceModelId =
          input.voiceModelId ??
          line.voiceModelId ??
          profileVoice?.voiceModelId ??
          null;
        if (voiceModelId === null) {
          throw new DomainError('DOMAIN_VALIDATION_FAILED', {
            message: 'Для реплики не выбрана голосовая модель.',
            details: { issues: [{ path: 'voiceModelId', message: 'Нужна голосовая модель.' }] },
          });
        }

        const voice = options.voices.findById(tx, voiceModelId);
        if (voice === null) {
          throw new DomainError('VOICE_MODEL_NOT_FOUND', { details: { voiceId: voiceModelId } });
        }

        const modelPath = resolveVoiceModelPath(options, voice.voicesRootLabel, voice.modelFileName);
        const voiceSettings = {
          speed: profileVoice?.speed ?? 1,
          pitch: profileVoice?.pitch ?? 0,
          pauseMs: profileVoice?.pauseMs ?? 0,
        };

        return { scene, composition, line, text, voiceModelId, voice, modelPath, voiceSettings };
      });

      const tempRoot = resolveStoragePath(options.storageRoot, voiceTempDirectory);
      mkdirSync(tempRoot, { recursive: true });
      const outputPath = join(tempRoot, `${generateId()}.wav`);

      try {
        const result = await options.voice.generate({
          text: prepared.text,
          language: prepared.voice.language,
          // Голосовая модель выбрана явно: подменять её системным голосом
          // нельзя (ADR-055).
          modelSelected: true,
          modelPath: prepared.modelPath,
          outputPath,
          speed: prepared.voiceSettings.speed,
          pitch: prepared.voiceSettings.pitch,
          pauseMs: prepared.voiceSettings.pauseMs,
        });

        const imported = await options.importer.importAudio(
          prepared.scene.projectId,
          outputPath,
          `${prepared.voice.name}-${prepared.line.id}.wav`,
        );

        return withTransaction(options.client, (tx) => {
          const composition = readCompositionDocument(tx, prepared.scene.id);
          const dialogue = composition.dialogue.map((line) =>
            line.id === prepared.line.id
              ? {
                  ...line,
                  text: prepared.text,
                  voiceModelId: prepared.voiceModelId,
                  audioAssetId: imported.id,
                  durationMs: result.durationMs,
                }
              : line,
          );

          const currentVersionRow = tx
            .select({ compositionVersion: scenes.compositionVersion })
            .from(scenes)
            .where(eq(scenes.id, prepared.scene.id))
            .get();
          const expectedVersion = currentVersionRow?.compositionVersion ?? 1;

          const writeResult = options.compositions.write(tx, prepared.scene.id, {
            version: 1,
            layers: composition.layers,
            dialogue,
          }, expectedVersion);
          if (writeResult === 0) {
            throw new DomainError('VALIDATION_FAILED', {
              message: 'Композиция изменена другим пользователем. Обновите страницу и повторите.',
              details: { expectedVersion },
            });
          }

          options.audit.record(
            {
              projectId: prepared.scene.projectId,
              actor: 'local_user',
              action: 'scene.voice_generated',
              entityType: 'scene',
              entityId: prepared.scene.id,
              summary: 'Голос реплики сгенерирован',
              details: {
                lineId: prepared.line.id,
                assetId: imported.id,
                provider: result.provider,
                durationMs: result.durationMs,
              },
            },
            tx,
          );

          return {
            lineId: prepared.line.id,
            audioAssetId: imported.id,
            durationMs: result.durationMs,
            provider: result.provider,
          };
        });
      } finally {
        rmSync(outputPath, { force: true });
      }
    },

    async renderScene(sceneId: string, input: SceneRenderRequest): Promise<SceneRenderResponse> {
      // Проверка движка выполняется вне request path: сервис хранит последний
      // известный результат, а процесс в запросе не запускается.
      const engine = options.ffmpeg.status();
      if (engine.available !== true) {
        throw new DomainError('RENDER_ENGINE_UNAVAILABLE', {
          message:
            'FFmpeg недоступен: установите его в каталог tools или задайте MIG_FFMPEG_PATH.',
          details: {
            sceneId,
            reason: engine.reason ?? 'not_checked',
            checkedAt: engine.checkedAt === null ? null : toIsoTimestamp(engine.checkedAt),
          },
        });
      }

      // Снимок собирается в отдельной транзакции: постановка задачи открывает
      // свою, и вложенная транзакция better-sqlite3 недопустима.
      const prepared = withTransaction(options.client, (tx) => {
        const scene = requireScene(tx, sceneId);
        const composition = readCompositionDocument(tx, sceneId);
        assertCompositionIsValid(tx, scene, composition);

        if (composition.layers.length === 0) {
          throw new DomainError('RENDER_SCENE_EMPTY', {
            message: 'В сцене нет слоёв: добавьте фон, персонажа или предмет.',
            details: { sceneId },
          });
        }

        return { scene, composition, audio: collectAudioSources(tx, composition) };
      });

      // Длительности измеряются вне транзакции: внешний процесс не должен
      // выполняться при открытой базе.
      const dialogueDurations = await measureDialogueDurations(prepared.audio);
      persistMeasuredDurations(prepared.audio, dialogueDurations);

      const snapshot = withTransaction(options.client, (tx) => {
        const composition = readCompositionDocument(tx, sceneId);
        const context: RenderSnapshotContext = {
          sceneId: prepared.scene.id,
          projectId: prepared.scene.projectId,
          episodeId: prepared.scene.episodeId,
          durationSeconds: input.durationSeconds ?? prepared.scene.durationSeconds,
          plannedDurationSeconds: prepared.scene.durationSeconds,
          outputProfileId: input.outputProfileId ?? null,
          assets: options.assets,
          canonical: options.canonical,
          profiles: options.profiles,
          settings: options.settings,
          ...(options.characterProfiles === undefined
            ? {}
            : { characterProfiles: options.characterProfiles }),
          ...(options.animationClips === undefined
            ? {}
            : { animationClips: options.animationClips }),
          executor: tx,
          storageRoot: options.storageRoot,
          dialogueDurations,
        };

        return buildRenderSnapshot(composition, context);
      });

      const enqueued = options.jobs.enqueueProductionRender({
        type: 'render_scene',
        projectId: prepared.scene.projectId,
        episodeId: prepared.scene.episodeId,
        sceneId: prepared.scene.id,
        maxAttempts: 1,
        payload: { ...snapshot },
        ...(input.outputProfileId === undefined
          ? {}
          : { outputProfileId: input.outputProfileId }),
      });
      withTransaction(options.client, (tx) => {
        options.audit.record(
          {
            projectId: prepared.scene.projectId,
            actor: 'local_user',
            action: 'scene.render_requested',
            entityType: 'scene',
            entityId: prepared.scene.id,
            summary: 'Рендер сцены поставлен в очередь',
            details: {
              jobId: enqueued.job.id,
              layers: snapshot.layers.length,
              durationMs: snapshot.durationMs,
            },
          },
          tx,
        );
      });

      return {
        jobId: enqueued.job.id,
        sceneId: prepared.scene.id,
        status: enqueued.job.status,
      };
    },

    async readRenderState(sceneId: string): Promise<SceneRenderState> {
      const states = await readRenderStatesFor([sceneId]);
      const state = states[0];
      if (state === undefined) {
        throw new DomainError('NOT_FOUND');
      }
      return state;
    },

    async readRenderStates(sceneIds: readonly string[]): Promise<SceneRenderState[]> {
      return readRenderStatesFor(sceneIds);
    },

    async readEngines(): Promise<ProductionEnginesStatus> {
      return toEnginesStatus(options.voice.status(), options.ffmpeg.status());
    },

    async refreshEngines(): Promise<ProductionEnginesStatus> {
      const [tts, ffmpeg] = await Promise.all([
        options.voice.refresh(),
        options.ffmpeg.refresh(),
      ]);
      return toEnginesStatus(tts, ffmpeg);
    },
  };

  /**
   * Собирает источники аудио реплик: путь к файлу и известную длительность.
   *
   * Длительность берётся из композиции или из метаданных ассета: измерение
   * выполняется только для реплик, у которых длительность ещё неизвестна.
   */
  function collectAudioSources(
    executor: TransactionClient,
    composition: SceneComposition,
  ): readonly AudioSource[] {
    const sources: AudioSource[] = [];

    for (const line of composition.dialogue) {
      if (line.audioAssetId === null) {
        continue;
      }

      const asset = options.assets.findById(executor, line.audioAssetId);
      if (asset === null) {
        // Ассет проверен в `assertCompositionIsValid`: сюда попасть нельзя.
        continue;
      }

      const storedDurationMs =
        options.audioDurations?.readDurationMs(executor, line.audioAssetId) ?? null;
      const compositionDurationMs =
        line.durationMs !== null && line.durationMs > 0 ? line.durationMs : null;

      sources.push({
        lineId: line.id,
        assetId: line.audioAssetId,
        absolutePath: resolveStoragePath(options.storageRoot, asset.storedPath),
        durationMs: compositionDurationMs ?? storedDurationMs,
      });
    }

    return sources;
  }

  /** Измеряет длительности реплик, у которых она ещё неизвестна. */
  async function measureDialogueDurations(
    sources: readonly AudioSource[],
  ): Promise<ReadonlyMap<string, number>> {
    const durations = new Map<string, number>();

    for (const source of sources) {
      if (source.durationMs !== null) {
        durations.set(source.lineId, source.durationMs);
        continue;
      }

      const measured = await measureDuration(source.absolutePath, null);
      if (measured > 0) {
        durations.set(source.lineId, measured);
      }
    }

    return durations;
  }

  /** Сохраняет измеренные длительности в метаданных ассетов. */
  function persistMeasuredDurations(
    sources: readonly AudioSource[],
    durations: ReadonlyMap<string, number>,
  ): void {
    if (options.audioDurations === undefined) {
      return;
    }

    const measured = sources
      .filter((source) => source.durationMs === null && durations.has(source.lineId))
      .map((source) => ({
        assetId: source.assetId,
        durationMs: durations.get(source.lineId) as number,
      }));

    if (measured.length === 0) {
      return;
    }

    withTransaction(options.client, (tx) => {
      for (const item of measured) {
        options.audioDurations?.writeDurationMs(tx, item.assetId, item.durationMs);
      }
    });
  }

  /** Измеряет длительность аудиофайла. */
  async function measureDuration(
    absolutePath: string,
    fallback: number | null,
  ): Promise<number> {
    if (options.durationReader !== undefined) {
      return options.durationReader(absolutePath, fallback);
    }
    return measureAudioDurationMs(
      absolutePath,
      fallback,
      options.workspaceRoot === undefined
        ? {}
        : { workspaceRoot: options.workspaceRoot },
    );
  }
}

/** Источник аудио реплики, из которого измеряется длительность. */
interface AudioSource {
  readonly lineId: string;
  readonly assetId: string;
  readonly absolutePath: string;
  /** Известная длительность; `null` — требуется измерение. */
  readonly durationMs: number | null;
}

/** Приводит статусы движков к ответу API. */
function toEnginesStatus(
  tts: readonly {
    readonly provider: string;
    readonly available: boolean;
    readonly reason: string | null;
    readonly checkedAt: number | null;
  }[],
  ffmpeg: {
    readonly available: boolean | null;
    readonly checkedAt: number | null;
    readonly reason: string | null;
  },
): ProductionEnginesStatus {
  return {
    tts: tts.map((status) => ({
      provider: status.provider,
      available: status.available,
      reason: status.reason,
      checkedAt: status.checkedAt === null ? null : toIsoTimestamp(status.checkedAt),
    })),
    ffmpeg: {
      available: ffmpeg.available === true,
      checkedAt: ffmpeg.checkedAt === null ? null : toIsoTimestamp(ffmpeg.checkedAt),
      reason: ffmpeg.reason,
    },
  };
}

/**
 * Находит файл модели голоса.
 *
 * Модель ищется в двух местах: каталог `storage/voices/<label>/` — штатное
 * место студии, и `tools/piper-voices/<label>/` — локальный каталог
 * инструментов, куда владелец распаковывает офлайн-дистрибутив голосов.
 * Если файла нет ни там, ни там, синтез идёт через системный голос, а
 * фиктивная модель не подставляется никогда.
 */
export function resolveVoiceModelPath(
  options: Pick<ProductionServiceOptions, 'storageRoot' | 'workspaceRoot'>,
  voicesRootLabel: string,
  modelFileName: string,
): string | null {
  return resolveVoiceModelFilePath({
    storageRoot: options.storageRoot,
    workspaceRoot: options.workspaceRoot ?? null,
    voicesRootLabel,
    modelFileName,
  });
}

/**
 * Импортирует аудиофайл в каталог ассетов.
 *
 * Адаптер переиспользует потоковый импорт Asset Manager: файл сначала
 * попадает в temp, затем переносится в каталог ассета, а в БД появляется
 * строка с checksum. Фиктивных ассетов не создаётся.
 */
export function createProductionAssetImporter(
  importFiles: (
    projectId: string,
    files: AsyncIterable<{ readonly filename: string; readonly stream: Readable }>,
    request: { readonly category: AssetCategory },
  ) => Promise<{ readonly items: readonly { readonly asset: { readonly id: string } }[] }>,
): ProductionAssetImporter {
  return {
    async importAudio(projectId, filePath, fileName) {
      const response = await importFiles(
        projectId,
        (async function* streamFiles() {
          yield { filename: fileName, stream: createReadStream(filePath) };
        })(),
        { category: 'audio' },
      );
      const first = response.items[0];
      if (first === undefined) {
        throw new DomainError('TTS_GENERATION_FAILED', {
          message: 'Сгенерированный звук не зарегистрирован в каталоге материалов.',
        });
      }
      return { id: first.asset.id };
    },
  };
}
