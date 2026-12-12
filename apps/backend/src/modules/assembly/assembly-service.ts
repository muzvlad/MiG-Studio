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
  EpisodePreflightResponse,
  EpisodeRenderBatchResponse,
  EpisodeTimelineResponse,
  JobCreateRequest,
  PreflightFinding,
  PreflightScene,
  SceneRenderRequest,
  SceneRenderResponse,
  SceneRenderState,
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
import { toIsoTimestamp } from '../../infrastructure/clock.js';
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

/** Данные таймлайна эпизода, собранные одной транзакцией. */
interface TimelineContext {
  readonly episode: {
    readonly id: string;
    readonly projectId: string;
    readonly title: string;
    readonly targetDurationSeconds: number;
    readonly primaryProfileRole: string;
    readonly secondaryProfileRole: string;
  };
  readonly episodeId: string;
  readonly scenes: readonly {
    readonly id: string;
    readonly projectId: string;
    readonly title: string;
    readonly heading: string | null;
    readonly sortOrder: number;
    readonly durationSeconds: number;
  }[];
  readonly transitions: ReadonlyMap<
    string,
    { readonly type: TimelineTransition['type']; readonly durationMs: number }
  >;
  readonly masterProfile: TimelineOutputProfile | null;
  /** Активный master-профиль: растр, по которому выбирается кадр. */
  readonly masterRaster: { readonly width: number; readonly height: number } | null;
  readonly adaptedProfile: TimelineOutputProfile | null;
  readonly adaptationCheck: TimelineAdaptationCheck | null;
  readonly characters: ReadonlyMap<string, TimelineCharacter[]>;
  readonly audioTracks: TimelineAudioTrack[];
}

/** Готовый рендер сцены, пригодный для сборки. */
export interface SceneRenderCandidate {
  /** Задача, породившая рендер. */
  readonly jobId: string;
  /** Абсолютный путь файла рендера внутри storage root. */
  readonly sourcePath: string;
  /** Плановая длительность рендера, миллисекунды. */
  readonly durationMs: number;
  /** Разрешение рендера. */
  readonly width: number;
  readonly height: number;
  /**
   * Отпечаток снимка рендера.
   *
   * `null` — снимок задачи не разобран. Такой рендер нельзя считать
   * актуальным: неизвестно, какому состоянию сцены он соответствует.
   */
  readonly fingerprint: string | null;
  /** Файл результата на месте. */
  readonly fileExists: boolean;
}

/** Чтение готовых рендеров сцен. */
export interface SceneRenderReader {
  /**
   * Возвращает готовые рендеры сцены, свежие — первыми.
   *
   * Список, а не один рендер: у сцены могут быть кадры в разных профилях
   * выдачи, и решение «какой из них master» принимает доменный слой.
   */
  listRenders(executor: TransactionClient, sceneId: string): SceneRenderCandidate[];
  /**
   * Возвращает готовые рендеры по списку сцен.
   *
   * Чтение одним запросом: монтаж спрашивает кандидатов для всех сцен
   * эпизода сразу, и обход по сценам дал бы N+1 на каждом чтении таймлайна.
   */
  listRendersByScene(
    executor: TransactionClient,
    sceneIds: readonly string[],
  ): Map<string, SceneRenderCandidate[]>;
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
  /**
   * Возвращает состояние кадров сцен: находки контроля качества и отпечаток
   * текущего кадра.
   *
   * Отпечаток — признак актуальности готового рендера: монтаж берёт только
   * тот кадр, который соответствует текущему состоянию сцены (ADR-064).
   */
  readRenderStates(sceneIds: readonly string[]): Promise<SceneRenderState[]>;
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
  readTimeline(episodeId: string): Promise<EpisodeTimelineResponse>;
  /** Создаёт или меняет переход между кадрами. */
  saveTransition(
    episodeId: string,
    sceneId: string,
    input: TimelineTransitionRequest,
  ): Promise<EpisodeTimelineResponse>;
  /** Убирает переход между кадрами: возвращается обычная склейка. */
  deleteTransition(episodeId: string, sceneId: string): Promise<EpisodeTimelineResponse>;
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
  /**
   * Ставит рендер сцен эпизода в очередь.
   *
   * Кадр, соответствующий текущему состоянию сцены, переиспользуется: задача
   * для него не ставится, а сцена попадает в список `reused`.
   */
  renderEpisode(episodeId: string): Promise<EpisodeRenderBatchResponse>;
  /**
   * Проверяет готовность эпизода к рендеру и сборке.
   *
   * Проверка ничего не сохраняет: отчёт всегда отражает текущее состояние.
   */
  preflight(episodeId: string): Promise<EpisodePreflightResponse>;
  /**
   * Ставит сборку эпизода в очередь.
   *
   * В монтаж идут только актуальные рендеры сцен: устаревший кадр означил бы
   * файл по прежней редакции сцены.
   */
  assembleEpisode(
    episodeId: string,
    input: EpisodeAssemblyRequest,
  ): Promise<EpisodeAssemblyResponse>;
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
   * Находит актуальный master-рендер сцены.
   *
   * Рендер актуален, если его отпечаток совпадает с текущим состоянием сцены,
   * растр совпадает с master-профилем (горизонтальный кадр в горизонтальный
   * эпизод не годится) и файл результата на месте.
   */
  function findCurrentRender(
    candidates: readonly SceneRenderCandidate[],
    fingerprint: string | null,
    masterProfile: { readonly width: number; readonly height: number } | null,
  ): SceneRenderCandidate | null {
    if (fingerprint === null || masterProfile === null) {
      return null;
    }
    for (const candidate of candidates) {
      if (candidate.fingerprint !== fingerprint) {
        continue;
      }
      if (candidate.width !== masterProfile.width || candidate.height !== masterProfile.height) {
        continue;
      }
      if (!candidate.fileExists) {
        continue;
      }
      return candidate;
    }
    return null;
  }

  /**
   * Находит устаревший master-рендер сцены.
   *
   * Устаревший рендер — тот, что соответствует прежнему состоянию сцены:
   * он показывает, что кадр когда-то рисовали, но состав кадра с тех пор
   * изменился.
   */
  function findStaleRender(
    candidates: readonly SceneRenderCandidate[],
    fingerprint: string | null,
    masterProfile: { readonly width: number; readonly height: number } | null,
  ): SceneRenderCandidate | null {
    if (fingerprint === null || masterProfile === null) {
      return null;
    }
    for (const candidate of candidates) {
      if (candidate.fingerprint === fingerprint) {
        continue;
      }
      if (candidate.width !== masterProfile.width || candidate.height !== masterProfile.height) {
        continue;
      }
      if (!candidate.fileExists) {
        continue;
      }
      return candidate;
    }
    return null;
  }

  /**
   * Собирает данные таймлайна эпизода.
   *
   * Чтение вынесено отдельно от построения ответа: отпечатки кадров
   * вычисляются вне транзакции, поэтому ответ строится двумя шагами.
   */
  function collectTimelineContext(
    executor: TransactionClient,
    episodeId: string,
  ): TimelineContext {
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
    const adaptedProfile = toProfileResponse(
      options.profiles.findActiveByRole(executor, episode.projectId, episode.secondaryProfileRole),
    );

    const characters = new Map<string, TimelineCharacter[]>();
    for (const scene of scenes) {
      const sceneCharacters: TimelineCharacter[] = options.sceneCharacters
        .listByScene(executor, scene.id)
        .map((link) => {
          const character = options.characters.findById(executor, link.characterId);
          return {
            characterId: link.characterId,
            name: character?.name ?? 'Персонаж',
          };
        })
        .sort((left, right) => left.name.localeCompare(right.name, 'ru'));
      characters.set(scene.id, sceneCharacters);
    }

    const adaptationCheck = buildAdaptationCheck(
      executor,
      episode.projectId,
      scenes.map((scene) => scene.id),
      adaptedProfile,
    );

    return {
      episode,
      episodeId,
      scenes,
      transitions,
      masterProfile,
      masterRaster: masterProfileRecord,
      adaptedProfile,
      adaptationCheck,
      characters,
      audioTracks: options.tracks
        .listByEpisode(executor, episodeId)
        .map((track) => toTrackResponse(executor, track)),
    };
  }

  /** Собирает таймлайн эпизода по собранным данным и состоянию кадров. */
  function buildTimelineResponse(
    context: TimelineContext,
    fingerprints: ReadonlyMap<string, string | null>,
    candidates: ReadonlyMap<string, readonly SceneRenderCandidate[]>,
  ): EpisodeTimelineResponse {
    const scenes = context.scenes;
    const renders = new Map<string, SceneRenderCandidate | null>();
    const shots: TimelineShotInput[] = scenes.map((scene) => {
      const render = findCurrentRender(
        candidates.get(scene.id) ?? [],
        fingerprints.get(scene.id) ?? null,
        context.masterRaster,
      );
      renders.set(scene.id, render);
      const transition = context.transitions.get(scene.id) ?? null;
      return {
        durationMs: render?.durationMs ?? Math.round(scene.durationSeconds * 1000),
        transition: transition === null ? null : { durationMs: transition.durationMs },
      };
    });
    const timing = computeTimelineTiming(shots);

    const timelineShots: TimelineShot[] = scenes.map((scene, index) => {
      const transition = context.transitions.get(scene.id) ?? null;
      const effectiveTransitionMs = timing[index]?.transitionDurationMs ?? 0;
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
        characters: context.characters.get(scene.id) ?? [],
      };
    });

    return {
      projectId: context.episode.projectId,
      episodeId: context.episodeId,
      shots: timelineShots,
      audioTracks: context.audioTracks,
      totalDurationMs: sumTimelineDurationMs(shots),
      targetDurationMs: context.episode.targetDurationSeconds * 1000,
      masterProfile: context.masterProfile,
      adaptedProfile: context.adaptedProfile,
      adaptationCheck: context.adaptationCheck,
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

  /**
   * Возвращает отпечатки текущих кадров сцен.
   *
   * Отпечаток — признак актуальности готового рендера: он вычисляется из
   * снимка кадра тем же кодом, что и при постановке рендера (ADR-064).
   */
  async function readFingerprints(
    sceneIds: readonly string[],
  ): Promise<ReadonlyMap<string, string | null>> {
    if (sceneIds.length === 0) {
      return new Map();
    }
    const states = await options.production.readRenderStates(sceneIds);
    return new Map(states.map((state) => [state.sceneId, state.fingerprint]));
  }

  /** Собирает монтажный таймлайн эпизода. */
  async function readTimelineFor(episodeId: string): Promise<EpisodeTimelineResponse> {
    const context = withTransaction(options.client, (tx) => {
      const episode = requireEpisode(tx, episodeId);
      requireReadableProject(options.projects, tx, episode.projectId);
      return collectTimelineContext(tx, episodeId);
    });
    const sceneIds = context.scenes.map((scene) => scene.id);
    const fingerprints = await readFingerprints(sceneIds);
    const candidates = withTransaction(options.client, (tx) =>
      options.renders.listRendersByScene(tx, sceneIds),
    );
    return buildTimelineResponse(context, fingerprints, candidates);
  }

  /**
   * Проверяет готовность эпизода к рендеру и сборке.
   *
   * Проверка ничего не сохраняет: она всегда отражает текущее состояние, иначе
   * отчёт о готовности сам устарел бы (ADR-064).
   */
  async function preflightFor(episodeId: string): Promise<EpisodePreflightResponse> {
    const context = withTransaction(options.client, (tx) => {
      const episode = requireEpisode(tx, episodeId);
      requireReadableProject(options.projects, tx, episode.projectId);
      return collectTimelineContext(tx, episodeId);
    });
    const sceneIds = context.scenes.map((scene) => scene.id);
    const states = await options.production.readRenderStates(sceneIds);
    const candidates = withTransaction(options.client, (tx) =>
      options.renders.listRendersByScene(tx, sceneIds),
    );

    const findings: PreflightFinding[] = [];

    if (context.masterProfile === null) {
      findings.push({
        code: 'PREFLIGHT_MASTER_PROFILE_MISSING',
        severity: 'error',
        sceneId: null,
        subject: null,
        message: 'В проекте нет активного master-профиля выдачи.',
      });
    }
    if (context.adaptedProfile === null) {
      findings.push({
        code: 'PREFLIGHT_ADAPTED_PROFILE_MISSING',
        severity: 'warning',
        sceneId: null,
        subject: null,
        message: 'В проекте нет активного вертикального профиля выдачи.',
      });
    }
    if (context.adaptationCheck !== null && !context.adaptationCheck.passed) {
      findings.push({
        code: 'PREFLIGHT_SAFE_AREA_VIOLATION',
        severity: 'error',
        sceneId: null,
        subject: null,
        message: `Кадры эпизода не проходят safe area: нарушений ${context.adaptationCheck.violations.length}.`,
      });
    }

    for (const track of context.audioTracks) {
      const asset = withTransaction(options.client, (tx) =>
        options.assets.findById(tx, track.assetId),
      );
      if (asset === null) {
        findings.push({
          code: 'PREFLIGHT_AUDIO_TRACK_INVALID',
          severity: 'error',
          sceneId: null,
          subject: track.id,
          message: `Материал аудиодорожки «${track.name}» не найден.`,
        });
        continue;
      }
      if (asset.status === 'archived' || !asset.mimeType.startsWith('audio/')) {
        findings.push({
          code: 'PREFLIGHT_AUDIO_TRACK_INVALID',
          severity: 'error',
          sceneId: null,
          subject: track.id,
          message: `Материал аудиодорожки «${track.name}» непригоден для монтажа.`,
        });
      }
    }

    const stateByScene = new Map(states.map((state) => [state.sceneId, state]));
    const scenes: PreflightScene[] = context.scenes.map((scene, index) => {
      const state = stateByScene.get(scene.id) ?? null;
      findings.push(...(state?.findings ?? []));

      const fingerprint = state?.fingerprint ?? null;
      const current = findCurrentRender(
        candidates.get(scene.id) ?? [],
        fingerprint,
        context.masterRaster,
      );
      const stale =
        current === null
          ? findStaleRender(candidates.get(scene.id) ?? [], fingerprint, context.masterRaster)
          : null;

      const blocked = (state?.findings ?? []).some((finding) => finding.severity === 'error');
      if (current === null && !blocked) {
        findings.push({
          code: stale === null ? 'PREFLIGHT_RENDER_MISSING' : 'PREFLIGHT_RENDER_STALE',
          severity: 'warning',
          sceneId: scene.id,
          subject: null,
          message:
            stale === null
              ? 'Сцена ещё не отрендерена в master-профиле.'
              : 'Рендер сцены устарел: состав кадра изменился.',
        });
      }

      return {
        sceneId: scene.id,
        number: index + 1,
        title: scene.title,
        current: current !== null,
        staleJobId: stale?.jobId ?? null,
      };
    });

    const errorCount = findings.filter((finding) => finding.severity === 'error').length;
    const warningCount = findings.length - errorCount;

    return {
      episodeId,
      projectId: context.episode.projectId,
      checkedAt: toIsoTimestamp(options.clock.now()),
      passed: errorCount === 0,
      readyToAssemble:
        errorCount === 0 && scenes.length > 0 && scenes.every((scene) => scene.current),
      errorCount,
      warningCount,
      findings,
      scenes,
    };
  }

  return {
    async readTimeline(episodeId: string): Promise<EpisodeTimelineResponse> {
      return readTimelineFor(episodeId);
    },

    async saveTransition(
      episodeId: string,
      sceneId: string,
      input: TimelineTransitionRequest,
    ): Promise<EpisodeTimelineResponse> {
      const now = options.clock.now();

      withTransaction(options.client, (tx) => {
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
      });

      return readTimelineFor(episodeId);
    },

    async deleteTransition(
      episodeId: string,
      sceneId: string,
    ): Promise<EpisodeTimelineResponse> {
      withTransaction(options.client, (tx) => {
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
      });

      return readTimelineFor(episodeId);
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

      // Кадр, соответствующий текущему состоянию сцены, уже готов: рисовать
      // его заново незачем. Так работает пересборка только изменившейся части.
      const fingerprints = await readFingerprints(sceneIds);
      const candidates = withTransaction(options.client, (tx) =>
        options.renders.listRendersByScene(tx, sceneIds),
      );
      const masterProfile = withTransaction(options.client, (tx) => {
        const episode = requireEpisode(tx, episodeId);
        return options.profiles.findActiveByRole(
          tx,
          episode.projectId,
          episode.primaryProfileRole,
        );
      });

      const enqueued: { sceneId: string; jobId: string }[] = [];
      const reused: { sceneId: string; jobId: string }[] = [];
      const skipped: { sceneId: string; code: string; message: string }[] = [];

      for (const sceneId of sceneIds) {
        const ready = findCurrentRender(
          candidates.get(sceneId) ?? [],
          fingerprints.get(sceneId) ?? null,
          masterProfile,
        );
        if (ready !== null) {
          reused.push({ sceneId, jobId: ready.jobId });
          continue;
        }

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

      return { episodeId, enqueued, reused, skipped };
    },

    async preflight(episodeId: string): Promise<EpisodePreflightResponse> {
      return preflightFor(episodeId);
    },

    async assembleEpisode(
      episodeId: string,
      input: EpisodeAssemblyRequest,
    ): Promise<EpisodeAssemblyResponse> {
      const context = withTransaction(options.client, (tx) => {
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

        return {
          episode,
          scenes,
          transitions,
          masterProfile,
          adaptedProfile,
          keyObjects,
        };
      });

      // Контроль качества идёт до постановки: собирать заведомо негодный
      // эпизод — значит потратить время на заведомо негодный файл.
      const preflight = await preflightFor(episodeId);
      if (!preflight.passed) {
        throw new DomainError('PREFLIGHT_FAILED', {
          message: 'Эпизод не проходит контроль качества: есть блокирующие находки.',
          details: {
            episodeId,
            errorCount: preflight.errorCount,
            findings: preflight.findings
              .filter((finding) => finding.severity === 'error')
              .map((finding) => ({
                code: finding.code,
                sceneId: finding.sceneId,
                subject: finding.subject,
                message: finding.message,
              })),
          },
        });
      }

      const sceneIds = context.scenes.map((scene) => scene.id);
      const fingerprints = await readFingerprints(sceneIds);
      const candidates = withTransaction(options.client, (tx) =>
        options.renders.listRendersByScene(tx, sceneIds),
      );

      const shots = context.scenes.map((scene) => {
        const render = findCurrentRender(
          candidates.get(scene.id) ?? [],
          fingerprints.get(scene.id) ?? null,
          context.masterProfile,
        );
        const transition = context.transitions.get(scene.id) ?? null;
        return {
          scene,
          render,
          transition,
          durationMs: render?.durationMs ?? Math.round(scene.durationSeconds * 1000),
        };
      });

      // Кадр, отрендеренный по другому профилю или по устаревшему снимку, нельзя
      // вмонтировать: его растр не совпадёт с остальными, а картинка будет из
      // прежней редакции сцены.
      const missing = shots
        .filter((shot) => shot.render === null)
        .map((shot) => shot.scene.id);
      if (missing.length > 0) {
        throw new DomainError('ASSEMBLY_SCENE_RENDER_MISSING', {
          message: 'Часть сцен ещё не отрендерена в master-профиле: собирать эпизод рано.',
          details: { episodeId, missingSceneIds: missing },
        });
      }

      if (context.adaptedProfile !== null) {
        const check = checkAdaptation({
          snapshot: {
            role: 'adapted',
            reframePolicy: parseJsonObject(context.adaptedProfile.reframePolicyJson),
          },
          composition: { keyObjects: context.keyObjects },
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

      const audioTracks = withTransaction(options.client, (tx) =>
        options.tracks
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
          }),
      );

      const fps = withTransaction(options.client, (tx) =>
        options.settings.findByProject(tx, context.episode.projectId)?.fps ?? 24,
      );

      const snapshot = {
        episodeId,
        projectId: context.episode.projectId,
        width: context.masterProfile.width,
        height: context.masterProfile.height,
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
          context.adaptedProfile === null
            ? null
            : {
                width: context.adaptedProfile.width,
                height: context.adaptedProfile.height,
                policy: readPolicyName(context.adaptedProfile.reframePolicyJson),
                safeArea: readSafeArea(context.adaptedProfile.reframePolicyJson),
              },
        composition: { keyObjects: context.keyObjects },
      };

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
