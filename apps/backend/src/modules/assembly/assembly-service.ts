/**
 * Сервис монтажа и сборки эпизода (Stage 17).
 *
 * Таймлайн — производная модель: сервер собирает его из сцен эпизода,
 * переходов и аудиодорожек, поэтому отдельного хранилища таймлайна нет.
 * Хранится только то, чего нет в сцене: переход между кадрами и аудиодорожка
 * эпизода.
 *
 * Сборка эпизода идёт из уже отрендеренных сцен: рисование кадра — работа
 * `render_scene`, а монтаж соединяет готовые MP4 по таймлайну. Снимок сборки
 * кладёт backend: клиент не может подменить путь к файлу, длительность или
 * профиль выдачи (ADR-043, ADR-048).
 */
import { randomUUID } from 'node:crypto';

import type {
  AudioTrackCreateRequest,
  AudioTrackListResponse,
  AudioTrackUpdateRequest,
  EpisodeAssemblyRequest,
  EpisodeAssemblyResponse,
  EpisodeRenderBatchResponse,
  EpisodeTimelineResponse,
  JobCreateRequest,
  SceneRenderRequest,
  SceneRenderResponse,
  TimelineAdaptationCheck,
  TimelineAudioTrack,
  TimelineCharacter,
  TimelineOutputProfile,
  TimelineShot,
  TimelineTransition,
  TimelineTransitionRequest,
} from '@mig-studio/contracts';
import { withTransaction, type DatabaseClient, type TransactionClient } from '@mig-studio/database';
import { resolveStoragePath } from '@mig-studio/media-core';
import {
  computeTimelineTiming,
  MAX_TRANSITION_DURATION_MS,
  sumTimelineDurationMs,
  type TimelineShotInput,
} from '@mig-studio/shared';

import type { Clock } from '../../infrastructure/clock.js';
import type { AuditModule } from '../audit/audit-module.js';
import { DomainError } from '../domain-error.js';
import type { JobEnqueueResult } from '../jobs/job-service.js';
import { checkAdaptation } from '../jobs/adaptation-check.js';
import { requireActiveProject, requireReadableProject } from '../projects/project-access.js';
import type { ProjectStatusReader } from '../projects/project-repository.js';
import type {
  EpisodeAudioTrackRecord,
  EpisodeAudioTrackRepository,
  EpisodeTransitionRepository,
} from './assembly-repository.js';

/** Чтение эпизода для монтажа. */
export interface AssemblyEpisodeReader {
  /** Возвращает эпизод или `null`. */
  findById(
    executor: TransactionClient,
    episodeId: string,
  ): {
    readonly id: string;
    readonly projectId: string;
    readonly title: string;
    readonly targetDurationSeconds: number;
    readonly primaryProfileRole: string;
    readonly secondaryProfileRole: string;
  } | null;
}

/** Чтение сцен для монтажа. */
export interface AssemblySceneReader {
  /** Возвращает сцены эпизода. */
  listByEpisode(
    executor: TransactionClient,
    episodeId: string,
  ): readonly {
    readonly id: string;
    readonly projectId: string;
    readonly title: string;
    readonly heading: string | null;
    readonly sortOrder: number;
    readonly durationSeconds: number;
  }[];
}

/** Чтение ассетов для аудиодорожек. */
export interface AssemblyAssetReader {
  /** Возвращает ассет или `null`. */
  findById(
    executor: TransactionClient,
    assetId: string,
  ): {
    readonly id: string;
    readonly projectId: string;
    readonly name: string;
    readonly category: string;
    readonly storedPath: string;
    readonly mimeType: string;
    readonly status: string;
    readonly metadataJson: string;
  } | null;
}

/** Чтение состава сцены. */
export interface AssemblySceneCharacterReader {
  /** Возвращает персонажей сцены. */
  listByScene(
    executor: TransactionClient,
    sceneId: string,
  ): readonly { readonly characterId: string }[];
}

/** Чтение имён персонажей. */
export interface AssemblyCharacterReader {
  /** Возвращает персонажа или `null`. */
  findById(
    executor: TransactionClient,
    characterId: string,
  ): { readonly id: string; readonly name: string } | null;
}

/** Чтение профиля выдачи для монтажа. */
export interface AssemblyProfileReader {
  /** Возвращает активный профиль роли или `null`. */
  findActiveByRole(
    executor: TransactionClient,
    projectId: string,
    role: string,
  ): {
    readonly id: string;
    readonly role: string;
    readonly name: string;
    readonly aspectRatio: string;
    readonly width: number;
    readonly height: number;
    readonly reframePolicyJson: string;
  } | null;
}

/** Чтение технических настроек проекта. */
export interface AssemblySettingsReader {
  /** Возвращает настройки проекта или `null`. */
  findByProject(
    executor: TransactionClient,
    projectId: string,
  ): { readonly fps: number } | null;
}

/** Чтение композиции сцены: ключевые объекты нужны для проверки safe area. */
export interface AssemblyCompositionReader {
  /** Возвращает композицию сцены или `null`. */
  read(
    executor: TransactionClient,
    sceneId: string,
  ): {
    readonly layers: readonly {
      readonly id: string;
      readonly kind: string;
      readonly positionX: number;
      readonly positionY: number;
      readonly scale: number;
    }[];
  } | null;
}

/** Готовый рендер сцены, пригодный для сборки. */
export interface SceneRenderResult {
  /** Задача, породившая рендер. */
  readonly jobId: string;
  /** Абсолютный путь файла рендера внутри storage root. */
  readonly sourcePath: string;
  /** Плановая длительность рендера, миллисекунды. */
  readonly durationMs: number;
  /** Разрешение рендера. */
  readonly width: number;
  readonly height: number;
}

/** Чтение готовых рендеров сцен. */
export interface SceneRenderReader {
  /**
   * Возвращает готовые рендеры сцены, свежие — первыми.
   *
   * Список, а не один рендер: у сцены могут быть кадры в разных профилях
   * выдачи, и решение «какой из них master» принимает доменный слой.
   */
  listRenders(executor: TransactionClient, sceneId: string): SceneRenderResult[];
}

/** Постановка задачи сборки эпизода. */
export interface AssemblyJobEnqueuer {
  /** Ставит сборку эпизода в очередь. */
  enqueueAssembly(input: JobCreateRequest): JobEnqueueResult;
}

/** Постановка рендера сцены. */
export interface SceneRenderEnqueuer {
  /** Ставит рендер сцены в очередь. */
  renderScene(sceneId: string, input: SceneRenderRequest): Promise<SceneRenderResponse>;
}

/** Зависимости сервиса монтажа. */
export interface AssemblyServiceOptions {
  readonly client: DatabaseClient;
  readonly episodes: AssemblyEpisodeReader;
  readonly scenes: AssemblySceneReader;
  readonly transitions: EpisodeTransitionRepository;
  readonly tracks: EpisodeAudioTrackRepository;
  readonly assets: AssemblyAssetReader;
  readonly sceneCharacters: AssemblySceneCharacterReader;
  readonly characters: AssemblyCharacterReader;
  readonly profiles: AssemblyProfileReader;
  readonly settings: AssemblySettingsReader;
  readonly compositions: AssemblyCompositionReader;
  readonly renders: SceneRenderReader;
  readonly jobs: AssemblyJobEnqueuer;
  readonly production: SceneRenderEnqueuer;
  readonly projects: ProjectStatusReader;
  readonly audit: AuditModule;
  readonly clock: Clock;
  /** Корень storage: пути материалов вычисляются от него. */
  readonly storageRoot: string;
  /** Подменяемый генератор идентификатора для детерминированных тестов. */
  readonly generateId?: () => string;
}

/** Сервис монтажа и сборки эпизода. */
export interface AssemblyService {
  /** Собирает монтажный таймлайн эпизода. */
  readTimeline(episodeId: string): EpisodeTimelineResponse;
  /** Создаёт или меняет переход между кадрами. */
  saveTransition(
    episodeId: string,
    sceneId: string,
    input: TimelineTransitionRequest,
  ): EpisodeTimelineResponse;
  /** Убирает переход между кадрами: возвращается обычная склейка. */
  deleteTransition(episodeId: string, sceneId: string): EpisodeTimelineResponse;
  /** Возвращает аудиодорожки эпизода. */
  listAudioTracks(episodeId: string): AudioTrackListResponse;
  /** Создаёт аудиодорожку эпизода. */
  createAudioTrack(
    episodeId: string,
    input: AudioTrackCreateRequest,
  ): TimelineAudioTrack;
  /** Обновляет аудиодорожку эпизода. */
  updateAudioTrack(
    episodeId: string,
    trackId: string,
    input: AudioTrackUpdateRequest,
  ): TimelineAudioTrack;
  /** Удаляет аудиодорожку эпизода. */
  deleteAudioTrack(episodeId: string, trackId: string): void;
  /** Ставит рендер всех сцен эпизода в очередь. */
  renderEpisode(episodeId: string): Promise<EpisodeRenderBatchResponse>;
  /** Ставит сборку эпизода в очередь. */
  assembleEpisode(
    episodeId: string,
    input: EpisodeAssemblyRequest,
  ): EpisodeAssemblyResponse;
}

/** Категории ассетов, пригодных для аудиодорожки. */
const AUDIO_ASSET_CATEGORIES: ReadonlySet<string> = new Set([
  'audio',
  'music',
  'sound_effects',
]);

/** Разрешение превью сборки. */
export const PREVIEW_WIDTH = 1280;
export const PREVIEW_HEIGHT = 720;

/** Создаёт сервис монтажа и сборки эпизода. */
export function createAssemblyService(options: AssemblyServiceOptions): AssemblyService {
  const generateId = options.generateId ?? randomUUID;

  /** Возвращает эпизод или отказывает. */
  function requireEpisode(executor: TransactionClient, episodeId: string) {
    const episode = options.episodes.findById(executor, episodeId);
    if (episode === null) {
      throw new DomainError('NOT_FOUND');
    }
    return episode;
  }

  /** Возвращает сцены эпизода в порядке монтажа. */
  function listShots(executor: TransactionClient, episodeId: string) {
    return [...options.scenes.listByEpisode(executor, episodeId)].sort(
      (left, right) => left.sortOrder - right.sortOrder,
    );
  }

  /** Возвращает переходы кадров эпизода по идентификатору сцены. */
  function readTransitions(
    executor: TransactionClient,
    sceneIds: readonly string[],
  ): Map<string, { readonly type: TimelineTransition['type']; readonly durationMs: number }> {
    const rows = options.transitions.listBySceneIds(executor, sceneIds);
    const map = new Map<
      string,
      { readonly type: TimelineTransition['type']; readonly durationMs: number }
    >();
    for (const row of rows) {
      map.set(row.sceneId, { type: row.type, durationMs: row.durationMs });
    }
    return map;
  }

  /** Строит ответ аудиодорожки. */
  function toTrackResponse(
    executor: TransactionClient,
    track: EpisodeAudioTrackRecord,
  ): TimelineAudioTrack {
    const asset = options.assets.findById(executor, track.assetId);
    return {
      id: track.id,
      name: track.name,
      kind: track.kind,
      assetId: track.assetId,
      assetName: asset?.name ?? 'Материал',
      startMs: track.startMs,
      durationMs: readAssetDurationMs(asset?.metadataJson ?? null),
      volume: track.volume,
      muted: track.muted === 1,
    };
  }

  /**
   * Находит master-рендер сцены.
   *
   * Роль профиля в снимке рендера не хранится, поэтому master определяется по
   * растру: вертикальный кадр в горизонтальный эпизод не годится. Среди
   * подходящих кадров выбирается свежий.
   */
  function findMasterRender(
    executor: TransactionClient,
    sceneId: string,
    masterProfile: { readonly width: number; readonly height: number } | null,
  ): SceneRenderResult | null {
    if (masterProfile === null) {
      return null;
    }
    for (const render of options.renders.listRenders(executor, sceneId)) {
      if (render.width === masterProfile.width && render.height === masterProfile.height) {
        return render;
      }
    }
    return null;
  }

  /** Собирает таймлайн эпизода. */
  function buildTimeline(executor: TransactionClient, episodeId: string): EpisodeTimelineResponse {
    const episode = requireEpisode(executor, episodeId);
    const scenes = listShots(executor, episodeId);
    const transitions = readTransitions(
      executor,
      scenes.map((scene) => scene.id),
    );

    const masterProfileRecord = options.profiles.findActiveByRole(
      executor,
      episode.projectId,
      episode.primaryProfileRole,
    );
    const masterProfile = toProfileResponse(masterProfileRecord);

    const renders = new Map<string, SceneRenderResult | null>();
    const shots: TimelineShotInput[] = scenes.map((scene) => {
      const render = findMasterRender(executor, scene.id, masterProfileRecord);
      renders.set(scene.id, render);
      const transition = transitions.get(scene.id) ?? null;
      return {
        durationMs: render?.durationMs ?? Math.round(scene.durationSeconds * 1000),
        transition: transition === null ? null : { durationMs: transition.durationMs },
      };
    });
    const timing = computeTimelineTiming(shots);

    const timelineShots: TimelineShot[] = scenes.map((scene, index) => {
      const transition = transitions.get(scene.id) ?? null;
      const effectiveTransitionMs = timing[index]?.transitionDurationMs ?? 0;
      const characters: TimelineCharacter[] = options.sceneCharacters
        .listByScene(executor, scene.id)
        .map((link) => {
          const character = options.characters.findById(executor, link.characterId);
          return {
            characterId: link.characterId,
            name: character?.name ?? 'Персонаж',
          };
        })
        .sort((left, right) => left.name.localeCompare(right.name, 'ru'));
      const render = renders.get(scene.id) ?? null;

      return {
        sceneId: scene.id,
        number: index + 1,
        title: scene.title,
        heading: scene.heading,
        durationMs: shots[index]?.durationMs ?? 0,
        startMs: timing[index]?.startMs ?? 0,
        transition:
          transition === null || effectiveTransitionMs <= 0
            ? null
            : { type: transition.type, durationMs: effectiveTransitionMs },
        transitionStartMs: timing[index]?.transitionStartMs ?? 0,
        rendered: render !== null,
        renderJobId: render?.jobId ?? null,
        characters,
      };
    });

    const adaptedProfile = toProfileResponse(
      options.profiles.findActiveByRole(executor, episode.projectId, episode.secondaryProfileRole),
    );

    const adaptationCheck = buildAdaptationCheck(
      executor,
      episode.projectId,
      scenes.map((scene) => scene.id),
      adaptedProfile,
    );

    return {
      projectId: episode.projectId,
      episodeId,
      shots: timelineShots,
      audioTracks: options.tracks
        .listByEpisode(executor, episodeId)
        .map((track) => toTrackResponse(executor, track)),
      totalDurationMs: sumTimelineDurationMs(shots),
      targetDurationMs: episode.targetDurationSeconds * 1000,
      masterProfile,
      adaptedProfile,
      adaptationCheck,
      rendersReady:
        timelineShots.length > 0 && timelineShots.every((shot) => shot.rendered === true),
    };
  }

  /**
   * Собирает ключевые объекты кадров эпизода.
   *
   * Ключевыми считаются персонажи и предметы: именно они должны остаться
   * видимыми при перекадрировании в 9:16. Фон занимает кадр целиком и при
   * обрезке уходит за край по определению — проверять его нельзя, иначе
   * вертикальный выход был бы недостижим для любой сцены с фоном.
   */
  function collectKeyObjects(
    executor: TransactionClient,
    sceneIds: readonly string[],
  ): { id: string; left: number; top: number; width: number; height: number }[] {
    return sceneIds.flatMap((sceneId) => {
      const composition = options.compositions.read(executor, sceneId);
      if (composition === null) {
        return [];
      }
      return composition.layers
        .filter((layer) => layer.kind !== 'background')
        .map((layer) => ({
          id: `${sceneId}:${layer.id}`,
          left: Math.max(0, layer.positionX - layer.scale / 2),
          top: Math.max(0, layer.positionY - layer.scale / 2),
          width: Math.min(1, layer.scale),
          height: Math.min(1, layer.scale),
        }));
    });
  }

  /** Проверяет safe area адаптированного профиля по всем кадрам эпизода. */
  function buildAdaptationCheck(
    executor: TransactionClient,
    projectId: string,
    sceneIds: readonly string[],
    adaptedProfile: TimelineOutputProfile | null,
  ): TimelineAdaptationCheck | null {
    if (adaptedProfile === null) {
      return null;
    }
    const profile = options.profiles.findActiveByRole(executor, projectId, adaptedProfile.role);
    if (profile === null) {
      return null;
    }
    const keyObjects = collectKeyObjects(executor, sceneIds);
    const check = checkAdaptation({
      snapshot: { role: 'adapted', reframePolicy: parseJsonObject(profile.reframePolicyJson) },
      composition: { keyObjects },
    });
    return {
      passed: check.passed,
      policy: check.policy,
      safeArea: check.safeArea,
      violations: check.violations.map((violation) => ({
        objectId: violation.objectId,
        reason: violation.reason,
      })),
    };
  }

  /** Проверяет ассет аудиодорожки. */
  function assertAudioAssetIsValid(
    executor: TransactionClient,
    projectId: string,
    assetId: string,
  ): void {
    const asset = options.assets.findById(executor, assetId);
    if (asset === null) {
      throw new DomainError('AUDIO_TRACK_INVALID', {
        message: 'Материал аудиодорожки не найден.',
        details: { assetId, reason: 'asset_not_found' },
      });
    }
    if (asset.projectId !== projectId) {
      throw new DomainError('CROSS_PROJECT_REFERENCE');
    }
    if (asset.status === 'archived') {
      throw new DomainError('AUDIO_TRACK_INVALID', {
        message: 'Материал аудиодорожки в архиве.',
        details: { assetId, reason: 'asset_archived' },
      });
    }
    if (!asset.mimeType.startsWith('audio/')) {
      throw new DomainError('AUDIO_TRACK_INVALID', {
        message: 'Аудиодорожка должна ссылаться на аудиофайл.',
        details: { assetId, reason: 'asset_not_audio' },
      });
    }
    if (!AUDIO_ASSET_CATEGORIES.has(asset.category)) {
      throw new DomainError('AUDIO_TRACK_INVALID', {
        message: 'Категория материала не подходит для аудиодорожки.',
        details: { assetId, category: asset.category, reason: 'category_not_audio' },
      });
    }
  }

  return {
    readTimeline(episodeId: string): EpisodeTimelineResponse {
      return withTransaction(options.client, (tx) => {
        const episode = requireEpisode(tx, episodeId);
        requireReadableProject(options.projects, tx, episode.projectId);
        return buildTimeline(tx, episodeId);
      });
    },

    saveTransition(
      episodeId: string,
      sceneId: string,
      input: TimelineTransitionRequest,
    ): EpisodeTimelineResponse {
      const now = options.clock.now();

      return withTransaction(options.client, (tx) => {
        const episode = requireEpisode(tx, episodeId);
        requireActiveProject(options.projects, tx, episode.projectId);

        const scenes = listShots(tx, episodeId);
        const index = scenes.findIndex((scene) => scene.id === sceneId);
        if (index < 0) {
          throw new DomainError('NOT_FOUND');
        }
        if (index === scenes.length - 1) {
          throw new DomainError('TIMELINE_TRANSITION_INVALID', {
            message: 'После последнего кадра перехода нет: за ним нечего накладывать.',
            details: { sceneId, reason: 'last_shot' },
          });
        }
        if (input.durationMs > MAX_TRANSITION_DURATION_MS) {
          throw new DomainError('TIMELINE_TRANSITION_INVALID', {
            message: 'Переход длиннее предельного.',
            details: { sceneId, durationMs: input.durationMs, reason: 'duration_too_long' },
          });
        }

        options.transitions.upsert(tx, {
          id: generateId(),
          projectId: episode.projectId,
          sceneId,
          type: input.type,
          durationMs: input.durationMs,
          createdAt: now,
          updatedAt: now,
        });

        options.audit.record(
          {
            projectId: episode.projectId,
            actor: 'local_user',
            action: 'episode_transition.saved',
            entityType: 'scene',
            entityId: sceneId,
            summary: 'Переход между кадрами сохранён',
            details: { episodeId, type: input.type, durationMs: input.durationMs },
          },
          tx,
        );

        return buildTimeline(tx, episodeId);
      });
    },

    deleteTransition(episodeId: string, sceneId: string): EpisodeTimelineResponse {
      return withTransaction(options.client, (tx) => {
        const episode = requireEpisode(tx, episodeId);
        requireActiveProject(options.projects, tx, episode.projectId);

        const scenes = listShots(tx, episodeId);
        if (!scenes.some((scene) => scene.id === sceneId)) {
          throw new DomainError('NOT_FOUND');
        }

        options.transitions.delete(tx, sceneId);

        options.audit.record(
          {
            projectId: episode.projectId,
            actor: 'local_user',
            action: 'episode_transition.deleted',
            entityType: 'scene',
            entityId: sceneId,
            summary: 'Переход между кадрами убран',
            details: { episodeId },
          },
          tx,
        );

        return buildTimeline(tx, episodeId);
      });
    },

    listAudioTracks(episodeId: string): AudioTrackListResponse {
      return withTransaction(options.client, (tx) => {
        const episode = requireEpisode(tx, episodeId);
        requireReadableProject(options.projects, tx, episode.projectId);
        return options.tracks
          .listByEpisode(tx, episodeId)
          .map((track) => toTrackResponse(tx, track));
      });
    },

    createAudioTrack(
      episodeId: string,
      input: AudioTrackCreateRequest,
    ): TimelineAudioTrack {
      const now = options.clock.now();
      const trackId = generateId();

      return withTransaction(options.client, (tx) => {
        const episode = requireEpisode(tx, episodeId);
        requireActiveProject(options.projects, tx, episode.projectId);
        assertAudioAssetIsValid(tx, episode.projectId, input.assetId);

        options.tracks.insert(tx, {
          id: trackId,
          projectId: episode.projectId,
          episodeId,
          name: input.name,
          kind: input.kind,
          assetId: input.assetId,
          startMs: input.startMs,
          volume: input.volume,
          muted: input.muted ? 1 : 0,
          createdAt: now,
          updatedAt: now,
        });

        options.audit.record(
          {
            projectId: episode.projectId,
            actor: 'local_user',
            action: 'episode_audio_track.created',
            entityType: 'episode',
            entityId: episodeId,
            summary: 'Аудиодорожка эпизода создана',
            details: { trackId, kind: input.kind, assetId: input.assetId },
          },
          tx,
        );

        const created = options.tracks.findById(tx, trackId);
        if (created === null) {
          throw new DomainError('INTERNAL_ERROR');
        }
        return toTrackResponse(tx, created);
      });
    },

    updateAudioTrack(
      episodeId: string,
      trackId: string,
      input: AudioTrackUpdateRequest,
    ): TimelineAudioTrack {
      const now = options.clock.now();

      return withTransaction(options.client, (tx) => {
        const episode = requireEpisode(tx, episodeId);
        requireActiveProject(options.projects, tx, episode.projectId);

        const track = options.tracks.findById(tx, trackId);
        if (track === null || track.episodeId !== episodeId) {
          throw new DomainError('NOT_FOUND');
        }
        if (input.assetId !== undefined) {
          assertAudioAssetIsValid(tx, episode.projectId, input.assetId);
        }

        options.tracks.update(tx, trackId, {
          ...(input.name === undefined ? {} : { name: input.name }),
          ...(input.assetId === undefined ? {} : { assetId: input.assetId }),
          ...(input.startMs === undefined ? {} : { startMs: input.startMs }),
          ...(input.volume === undefined ? {} : { volume: input.volume }),
          ...(input.muted === undefined ? {} : { muted: input.muted }),
          updatedAt: now,
        });

        options.audit.record(
          {
            projectId: episode.projectId,
            actor: 'local_user',
            action: 'episode_audio_track.updated',
            entityType: 'episode',
            entityId: episodeId,
            summary: 'Аудиодорожка эпизода обновлена',
            details: { trackId, fields: Object.keys(input) },
          },
          tx,
        );

        const updated = options.tracks.findById(tx, trackId);
        if (updated === null) {
          throw new DomainError('INTERNAL_ERROR');
        }
        return toTrackResponse(tx, updated);
      });
    },

    deleteAudioTrack(episodeId: string, trackId: string): void {
      withTransaction(options.client, (tx) => {
        const episode = requireEpisode(tx, episodeId);
        requireActiveProject(options.projects, tx, episode.projectId);

        const track = options.tracks.findById(tx, trackId);
        if (track === null || track.episodeId !== episodeId) {
          throw new DomainError('NOT_FOUND');
        }

        options.tracks.delete(tx, trackId);

        options.audit.record(
          {
            projectId: episode.projectId,
            actor: 'local_user',
            action: 'episode_audio_track.deleted',
            entityType: 'episode',
            entityId: episodeId,
            summary: 'Аудиодорожка эпизода удалена',
            details: { trackId },
          },
          tx,
        );
      });
    },

    async renderEpisode(episodeId: string): Promise<EpisodeRenderBatchResponse> {
      const sceneIds = withTransaction(options.client, (tx) => {
        const episode = requireEpisode(tx, episodeId);
        requireActiveProject(options.projects, tx, episode.projectId);
        return listShots(tx, episodeId).map((scene) => scene.id);
      });

      const enqueued: { sceneId: string; jobId: string }[] = [];
      const skipped: { sceneId: string; code: string; message: string }[] = [];

      for (const sceneId of sceneIds) {
        try {
          const result = await options.production.renderScene(sceneId, {});
          enqueued.push({ sceneId, jobId: result.jobId });
        } catch (error: unknown) {
          const failure =
            error instanceof DomainError
              ? { code: error.code, message: error.message }
              : {
                  code: 'INTERNAL_ERROR',
                  message: 'Рендер сцены завершился неизвестной ошибкой.',
                };
          skipped.push({ sceneId, code: failure.code, message: failure.message });
        }
      }

      return { episodeId, enqueued, skipped };
    },

    assembleEpisode(
      episodeId: string,
      input: EpisodeAssemblyRequest,
    ): EpisodeAssemblyResponse {
      const snapshot = withTransaction(options.client, (tx) => {
        const episode = requireEpisode(tx, episodeId);
        requireActiveProject(options.projects, tx, episode.projectId);

        const scenes = listShots(tx, episodeId);
        if (scenes.length === 0) {
          throw new DomainError('ASSEMBLY_EMPTY', {
            message: 'В эпизоде нет сцен: собирать нечего.',
            details: { episodeId },
          });
        }

        const transitions = readTransitions(
          tx,
          scenes.map((scene) => scene.id),
        );
        const masterProfile = options.profiles.findActiveByRole(
          tx,
          episode.projectId,
          episode.primaryProfileRole,
        );
        if (masterProfile === null) {
          throw new DomainError('OUTPUT_PROFILE_ROLE_MISSING', {
            message: 'В проекте нет активного master-профиля выдачи.',
            details: { projectId: episode.projectId, role: episode.primaryProfileRole },
          });
        }

        const shots = scenes.map((scene) => {
          const render = findMasterRender(tx, scene.id, masterProfile);
          const transition = transitions.get(scene.id) ?? null;
          return {
            scene,
            render,
            transition,
            durationMs: render?.durationMs ?? Math.round(scene.durationSeconds * 1000),
          };
        });

        // Кадр, отрендеренный по другому профилю, нельзя вмонтировать: его
        // растр не совпадёт с остальными, и склейка развалится.
        const missing = shots
          .filter((shot) => shot.render === null)
          .map((shot) => shot.scene.id);
        if (missing.length > 0) {
          throw new DomainError('ASSEMBLY_SCENE_RENDER_MISSING', {
            message: 'Часть сцен ещё не отрендерена в master-профиле: собирать эпизод рано.',
            details: { episodeId, missingSceneIds: missing },
          });
        }

        const adaptedProfile =
          input.includeAdapted !== false
            ? options.profiles.findActiveByRole(
                tx,
                episode.projectId,
                episode.secondaryProfileRole,
              )
            : null;

        const keyObjects = collectKeyObjects(
          tx,
          scenes.map((scene) => scene.id),
        );

        if (adaptedProfile !== null) {
          const check = checkAdaptation({
            snapshot: {
              role: 'adapted',
              reframePolicy: parseJsonObject(adaptedProfile.reframePolicyJson),
            },
            composition: { keyObjects },
          });
          if (!check.passed) {
            throw new DomainError('ADAPTATION_CHECK_FAILED', {
              message: 'Кадры эпизода не проходят safe area адаптированного профиля.',
              details: {
                episodeId,
                violations: check.violations.map((violation) => ({
                  objectId: violation.objectId,
                  reason: violation.reason,
                })),
              },
            });
          }
        }

        const timelineInputs: TimelineShotInput[] = shots.map((shot) => ({
          durationMs: shot.durationMs,
          transition:
            shot.transition === null ? null : { durationMs: shot.transition.durationMs },
        }));
        const timing = computeTimelineTiming(timelineInputs);
        const totalDurationMs = sumTimelineDurationMs(timelineInputs);

        const audioTracks = options.tracks
          .listByEpisode(tx, episodeId)
          .filter((track) => track.muted !== 1)
          .map((track) => {
            const asset = options.assets.findById(tx, track.assetId);
            if (asset === null) {
              throw new DomainError('AUDIO_TRACK_INVALID', {
                message: 'Материал аудиодорожки не найден.',
                details: { trackId: track.id, reason: 'asset_not_found' },
              });
            }
            return {
              id: track.id,
              kind: track.kind,
              sourcePath: resolveStoragePath(options.storageRoot, asset.storedPath),
              startMs: track.startMs,
              durationMs: readAssetDurationMs(asset.metadataJson) ?? 0,
              volume: track.volume,
              muted: false,
            };
          });

        const fps = options.settings.findByProject(tx, episode.projectId)?.fps ?? 24;

        return {
          episodeId,
          projectId: episode.projectId,
          width: masterProfile.width,
          height: masterProfile.height,
          fps,
          shots: shots.map((shot, index) => ({
            sceneId: shot.scene.id,
            sourcePath: shot.render?.sourcePath ?? '',
            durationMs: shot.durationMs,
            transition:
              shot.transition === null || (timing[index]?.transitionDurationMs ?? 0) <= 0
                ? null
                : {
                    type: shot.transition.type,
                    durationMs: timing[index]?.transitionDurationMs ?? 0,
                  },
          })),
          audioTracks,
          totalDurationMs,
          preview:
            input.includePreview !== false
              ? { width: PREVIEW_WIDTH, height: PREVIEW_HEIGHT }
              : null,
          adapted:
            adaptedProfile === null
              ? null
              : {
                  width: adaptedProfile.width,
                  height: adaptedProfile.height,
                  policy: readPolicyName(adaptedProfile.reframePolicyJson),
                  safeArea: readSafeArea(adaptedProfile.reframePolicyJson),
                },
          composition: { keyObjects },
        };
      });

      const enqueued = options.jobs.enqueueAssembly({
        type: 'assemble_episode',
        projectId: snapshot.projectId,
        episodeId: snapshot.episodeId,
        maxAttempts: 1,
        payload: { ...snapshot },
      });

      withTransaction(options.client, (tx) => {
        options.audit.record(
          {
            projectId: snapshot.projectId,
            actor: 'local_user',
            action: 'episode.assembly_requested',
            entityType: 'episode',
            entityId: snapshot.episodeId,
            summary: 'Сборка эпизода поставлена в очередь',
            details: {
              jobId: enqueued.job.id,
              shotCount: snapshot.shots.length,
              totalDurationMs: snapshot.totalDurationMs,
            },
          },
          tx,
        );
      });

      return {
        jobId: enqueued.job.id,
        episodeId: snapshot.episodeId,
        status: enqueued.job.status,
        totalDurationMs: snapshot.totalDurationMs,
        shotCount: snapshot.shots.length,
      };
    },
  };
}

/** Преобразует профиль выдачи в ответ таймлайна. */
function toProfileResponse(profile: {
  readonly id: string;
  readonly role: string;
  readonly name: string;
  readonly aspectRatio: string;
  readonly width: number;
  readonly height: number;
} | null): TimelineOutputProfile | null {
  if (profile === null) {
    return null;
  }
  return {
    id: profile.id,
    role: profile.role,
    name: profile.name,
    aspectRatio: profile.aspectRatio,
    width: profile.width,
    height: profile.height,
  };
}

/** Читает измеренную длительность аудио из метаданных ассета. */
function readAssetDurationMs(metadataJson: string | null): number | null {
  if (metadataJson === null) {
    return null;
  }
  const metadata = parseJsonObject(metadataJson);
  const media = metadata['media'];
  if (typeof media !== 'object' || media === null || Array.isArray(media)) {
    return null;
  }
  const durationMs = (media as Record<string, unknown>)['durationMs'];
  return typeof durationMs === 'number' && Number.isFinite(durationMs) ? durationMs : null;
}

/** Разбирает JSON-объект из строки колонки. */
function parseJsonObject(value: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(value) as unknown;
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return {};
    }
    return parsed as Record<string, unknown>;
  } catch {
    return {};
  }
}

/** Читает имя политики перекадрирования. */
function readPolicyName(reframePolicyJson: string): string {
  const policy = parseJsonObject(reframePolicyJson)['policy'];
  return typeof policy === 'string' && policy !== '' ? policy : 'crop_center';
}

/** Читает safe area профиля. */
function readSafeArea(reframePolicyJson: string): {
  readonly top: number;
  readonly bottom: number;
  readonly left: number;
  readonly right: number;
} | null {
  const safeArea = parseJsonObject(reframePolicyJson)['safeArea'];
  if (typeof safeArea !== 'object' || safeArea === null || Array.isArray(safeArea)) {
    return null;
  }
  const values = safeArea as Record<string, unknown>;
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

/** Экспортирует предел длительности перехода для документации модуля. */
export { MAX_TRANSITION_DURATION_MS };
