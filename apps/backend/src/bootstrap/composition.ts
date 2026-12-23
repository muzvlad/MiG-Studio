/**
 * Composition root доменного ядра backend.
 *
 * Единственное место, где собираются вместе repository-порты и сервисы домена.
 * Связи передаются явно: модуль не знает, как создан его сосед, а только то, что
 * он предоставляет узкий порт (`docs/ARCHITECTURE.md` §6.1, ADR-052).
 *
 * Композиция не открывает транзакции и не знает про HTTP: это сборка объектов,
 * регистрация маршрутов выполняется в `build-app.ts`.
 */
import { createReadStream } from 'node:fs';

import type { DatabaseClient } from '@mig-studio/database';
import { withTransaction } from '@mig-studio/database';
import { findFfmpeg, type ComfyUiProbeResult } from '@mig-studio/media-core';

import type { Clock } from '../infrastructure/clock.js';
import { createStorageLayout, type StorageLayout } from '../infrastructure/storage-layout.js';
import {
  createAnimationClipRepository,
  createAnimationClipService,
  type AnimationClipService,
} from '../modules/animations/index.js';
import {
  DefaultAssetProcessingService,
  type AssetProcessingService,
} from '../modules/asset-processing/asset-processing-service.js';
import {
  createAssemblyService,
  createEpisodeAudioTrackRepository,
  createEpisodeTransitionRepository,
  createSceneRenderReader,
  type AssemblyService,
} from '../modules/assembly/index.js';
import {
  createAssetDeletionHandler,
  createAssetImportService,
  createAssetRepository,
  createAssetSceneLinkRepository,
  createAssetService,
  createImportLimitsRepository,
  parseAssetMetadata,
  serializeAssetMetadata,
  type AssetImportService,
  type AssetRepository,
  type AssetService,
} from '../modules/assets/index.js';
import {
  createAuditModule,
  createAuditRepository,
  type AuditModule,
} from '../modules/audit/index.js';
import {
  createCanonicalRepository,
  createCanonicalService,
  createCharacterProductionRepository,
  createCharacterProductionService,
  createCharacterRepository,
  createCharacterService,
  type CanonicalService,
  type CharacterProductionService,
  type CharacterService,
} from '../modules/characters/index.js';
import {
  createDashboardService,
  type DashboardService,
} from '../modules/dashboard/index.js';
import {
  createDeletionRepository,
  createDeletionService,
  createQuarantinePolicyRepository,
  createStorageDiagnosticsService,
  type DeletionService,
  type StorageDiagnosticsService,
  type StoredPathUsageReader,
} from '../modules/deletion/index.js';
import {
  createAssetScopeReader,
  createEpisodeAssetReferenceRepository,
  createEpisodeDeletionHandler,
  createEpisodeRepository,
  createEpisodeService,
  createSceneCanonicalReferenceRepository,
  createSceneCharacterRepository,
  createSceneDeletionHandler,
  createSceneRepository,
  createSceneService,
  type EpisodeService,
  type SceneService,
} from '../modules/episodes/index.js';
import {
  createIntegrationRepository,
  createIntegrationService,
  createMediaWorkerDescriptor,
  createVoiceModelRepository,
  createVoiceModelService,
  createWorkerRegistry,
  type IntegrationProbe,
  type IntegrationService,
  type VoiceModelService,
  type WorkerRegistry,
} from '../modules/integrations/index.js';
import {
  createGenerationMaterializer,
  createGenerationModelRepository,
  createGenerationService,
  type GenerationAssetImporter,
  type GenerationService,
} from '../modules/generation/index.js';
import {
  createVideoGenerationMaterializer,
  createVideoGenerationService,
  createVideoModelRepository,
  createVideoVariantRepository,
  type VideoAssetImporter,
  type VideoGenerationService,
} from '../modules/video-generation/index.js';
import {
  AssetPipelineService,
} from '../modules/asset-pipeline/index.js';
import {
  createCompositeMaterializer,
  createJobAttemptRepository,
  createJobDependencyRepository,
  createJobLayout,
  createJobLogRepository,
  createJobManager,
  createJobRepository,
  createJobService,
  type JobLayout,
  type JobManager,
  type JobManagerLogger,
  type JobManagerTimeouts,
  type JobService,
  type ResourceGuardOptions,
} from '../modules/jobs/index.js';
import {
  collectOutputProfileDiagnostics,
  createBibleRepository,
  createBibleService,
  createOutputProfileRepository,
  createOutputProfileService,
  createProductionSettingsRepository,
  createProductionSettingsService,
  createProjectRepository,
  createProjectService,
  type BibleService,
  type OutputProfileDiagnostic,
  type OutputProfileService,
  type ProductionSettingsService,
  type ProjectService,
} from '../modules/projects/index.js';
import {
  createCompositionRepository,
  createFfmpegAvailability,
  createProductionAssetImporter,
  createProductionService,
  createVoiceGenerationService,
  type FfmpegAvailabilityService,
  type ProductionAudioDurationStore,
  type ProductionService,
  type VoiceGenerationService,
} from '../modules/production/index.js';
import { createAppSettingsRepository } from '../modules/settings/index.js';
import {
  createEpisodeScriptRepository,
  createLocationRepository,
  createLocationService,
  createScriptLineRepository,
  createStoryboardService,
  type LocationService,
  type StoryboardService,
} from '../modules/script/index.js';
import {
  createLogPruneRepository,
  createLogRetentionPolicyRepository,
  createLogRetentionService,
  createMaintenanceScheduler,
  type LogRetentionService,
  type MaintenanceScheduler,
} from '../modules/maintenance/index.js';

/** Зависимости композиции доменного ядра. */
export interface BackendCompositionOptions {
  readonly client: DatabaseClient;
  readonly clock: Clock;
  /** Корень каталогов storage: раскладка каталогов проектов и эпизодов. */
  readonly storageRoot: string;
  /**
   * Registry worker-процессов.
   *
   * По умолчанию создаётся registry со встроенным исполнителем. Подмена
   * registry позволяет тестам использовать fixture-worker'ов, не меняя
   * production-код.
   */
  readonly workers?: WorkerRegistry;
  /** Таймауты Job Manager; значения по умолчанию — из документации. */
  readonly jobTimeouts?: Partial<JobManagerTimeouts>;
  /** Пороги resource guard; значения по умолчанию — из документации. */
  readonly resourceGuard?: Partial<ResourceGuardOptions>;
  /**
   * Подменяемый источник сведений о свободном месте.
   *
   * Используется preflight карантина: тест воспроизводит нехватку места без
   * заполнения диска (TC-17-05).
   */
  readonly freeSpaceReader?: (storageRoot: string) => number;
  /**
   * Запас свободного места при preflight карантина.
   *
   * Перенос выполняется `rename` в пределах одного тома, поэтому запас нужен
   * только на метаданные и журнал, а не на объём переносимых файлов (ADR-053).
   */
  readonly quarantineSpaceReserveBytes?: number;
  /**
   * Логгер технических событий Job Manager.
   *
   * Без него модуль не пишет события планировщика и сбоев публикации: ошибки
   * остаются только в журнале задачи, а диагностика планировщика невозможна.
   */
  readonly logger?: JobManagerLogger;
  /** Подменяемая проверка внешних инструментов: используется в тестах. */
  readonly integrationProbe?: IntegrationProbe;
  /** Подменяемый сервис генерации голоса: используется в тестах. */
  readonly voiceGeneration?: VoiceGenerationService;
  /** Подменяемый сервис доступности FFmpeg: используется в тестах. */
  readonly ffmpegAvailability?: FfmpegAvailabilityService;
  /**
   * Подменяемая проверка локального сервера генерации: используется в тестах.
   *
   * Проверка идёт по HTTP к loopback-адресу ComfyUI; в тестах она подменяется,
   * чтобы сценарий не зависел от установленного ComfyUI.
   */
  readonly generationServerProbe?: (endpoint: string) => Promise<ComfyUiProbeResult>;
  /**
   * Подменяемое чтение списка узлов ComfyUI: используется в тестах.
   *
   * Проверка совместимости workflow идёт по `GET /object_info`; в тестах она
   * подменяется, чтобы сценарий не зависел от установленного ComfyUI.
   */
  readonly videoObjectInfoReader?: (endpoint: string) => Promise<Record<string, unknown> | null>;
  /** Дедлайн проверки интеграций; по умолчанию — 15 секунд. */
  readonly integrationRefreshDeadlineMs?: number;
}

/** Собранные сервисы доменного ядра. */
export interface BackendComposition {
  readonly audit: AuditModule;
  readonly storage: StorageLayout;
  readonly projects: ProjectService;
  readonly bible: BibleService;
  readonly productionSettings: ProductionSettingsService;
  readonly outputProfiles: OutputProfileService;
  readonly episodes: EpisodeService;
  readonly scenes: SceneService;
  readonly characters: CharacterService;
  /** Канонический workflow: версии, отправка на проверку, утверждение. */
  readonly canonical: CanonicalService;
  /** Производственный профиль персонажа: части, кости, позы, голос, версии. */
  readonly characterProfiles: CharacterProductionService;
  /** Библиотека анимационных клипов: переиспользуемые движения персонажа. */
  readonly animationClips: AnimationClipService;
  /** Сервис обработки анимационных клипов: валидация движения (SPEC-058). */
  readonly assetProcessingService: AssetProcessingService;
  /** Каталог локаций проекта: переиспользуемые места действия. */
  readonly locations: LocationService;
  /** Сценарий эпизода, строки сценария и лист кадров раскадровки. */
  readonly storyboard: StoryboardService;
  /** Монтаж эпизода: таймлайн, переходы, аудиодорожки и сборка. */
  readonly assembly: AssemblyService;
  /** Каталог материалов проекта: чтение, правка, связи со сценами. */
  readonly assets: AssetService;
  /** Потоковый импорт материалов. */
  readonly assetImporter: AssetImportService;
  /** Журнал восстанавливаемого удаления (карантин). */
  readonly deletion: DeletionService;
  /** Диагностика файлов storage: поиск файлов без владельца. */
  readonly storageDiagnostics: StorageDiagnosticsService;
  /** Доменный сервис задач: постановка, чтение, попытки, журнал. */
  readonly jobs: JobService;
  /** Job Manager: планировщик, worker-сессии, retry, отмена. */
  readonly jobManager: JobManager;
  /** Планировщик планового обслуживания: очистка журналов раз в сутки. */
  readonly maintenance: MaintenanceScheduler;
  /** Процедура очистки старых записей журналов. */
  readonly logRetention: LogRetentionService;
  /** Registry worker-процессов. */
  readonly workers: WorkerRegistry;
  /** Раскладка каталогов задач. */
  readonly jobLayout: JobLayout;
  /** Integration Registry: статус внешних инструментов. */
  readonly integrations: IntegrationService;
  /** Каталог voice-моделей проекта. */
  readonly voices: VoiceModelService;
  /** Локальная генерация изображений: модели, сервер, постановка задач. */
  readonly generation: GenerationService;
  /** Локальная генерация видео: модели, варианты, постановка задач. */
  readonly videoGeneration: VideoGenerationService;
  /** Сводка студии: проект, эпизоды, задачи, инструменты. */
  readonly dashboard: DashboardService;
  /** Производственный конвейер сцены: композиция, голос, рендер. */
  readonly production: ProductionService;
  /** Конвейер обработки графических ассетов: импорт, анализ, сегментация, экспорт. */
  readonly assetPipelineService: AssetPipelineService;
  /** Собирает диагностику master-профилей для стартового отчёта. */
  collectOutputProfileDiagnostics(): OutputProfileDiagnostic[];
}

/** Собирает доменное ядро backend. */
export function createBackendComposition(
  options: BackendCompositionOptions,
): BackendComposition {
  const audit = createAuditModule({
    client: options.client,
    repository: createAuditRepository(),
    clock: options.clock,
  });
  const storage = createStorageLayout(options.storageRoot);
  const appSettingsRepository = createAppSettingsRepository();

  const projectRepository = createProjectRepository();
  const bibleRepository = createBibleRepository();
  const productionSettingsRepository = createProductionSettingsRepository();
  const outputProfileRepository = createOutputProfileRepository();
  const jobDependencyRepository = createJobDependencyRepository();
  const episodeRepository = createEpisodeRepository();
  const episodeAssetRepository = createEpisodeAssetReferenceRepository();
  const sceneRepository = createSceneRepository();
  const sceneCharacterRepository = createSceneCharacterRepository();
  const sceneCanonicalReferenceRepository = createSceneCanonicalReferenceRepository();
  const characterRepository = createCharacterRepository();
  const canonicalRepository = createCanonicalRepository();
  const characterProductionRepository = createCharacterProductionRepository();
  const animationClipRepository = createAnimationClipRepository();
  const locationRepository = createLocationRepository();
  const episodeScriptRepository = createEpisodeScriptRepository();
  const scriptLineRepository = createScriptLineRepository();
  const compositionRepository = createCompositionRepository();
  const episodeTransitionRepository = createEpisodeTransitionRepository();
  const episodeAudioTrackRepository = createEpisodeAudioTrackRepository();

  const jobRepository = createJobRepository();
  const jobAttemptRepository = createJobAttemptRepository();
  const jobLogRepository = createJobLogRepository();
  const jobLayout = createJobLayout(options.storageRoot);
  const workers = options.workers ?? createDefaultWorkerRegistry();
  const generationModelRepository = createGenerationModelRepository();
  const videoModelRepository = createVideoModelRepository();
  const videoVariantRepository = createVideoVariantRepository();

  const assetRepository = createAssetRepository();
  const assetSceneLinkRepository = createAssetSceneLinkRepository();
  const importLimitsRepository = createImportLimitsRepository();
  const deletionRepository = createDeletionRepository();
  const quarantinePolicyRepository = createQuarantinePolicyRepository();

  // Обработчики удаления владеют содержательной частью: они определяют корень
  // удаляемого содержимого и снимают/восстанавливают metadata сущности.
  const assetDeletionHandler = createAssetDeletionHandler({
    assets: assetRepository,
    sceneLinks: assetSceneLinkRepository,
    locations: {
      findLocationIdsByBackgroundAsset: (executor, assetId) =>
        locationRepository.findIdsByBackgroundAsset(executor, assetId),
    },
    audit,
  });
  const contentDeletionOptions = {
    episodes: episodeRepository,
    scenes: sceneRepository,
    sceneCharacters: sceneCharacterRepository,
    episodeAssets: episodeAssetRepository,
    jobs: jobDependencyRepository,
    projects: projectRepository,
    audit,
  };
  const sceneDeletionHandler = createSceneDeletionHandler(contentDeletionOptions);
  const episodeDeletionHandler = createEpisodeDeletionHandler(contentDeletionOptions);

  // Использование файла проверяется по `assets.stored_path`: файл, на который
  // ссылается другая живая сущность, удалять нельзя (ADR-042).
  const storedPathUsage: StoredPathUsageReader = {
    findAssetIdsByStoredPaths: (executor, storedPaths, excludedAssetId) =>
      assetRepository.findIdsByStoredPaths(executor, storedPaths, excludedAssetId),
  };

  // Диагностика хранилища сравнивает файлы на диске с метаданными: файл без
  // владельца не описан ни одной строкой `assets`, `scenes` или `episodes`.
  // Служба создаётся до операций над файлами: её кэш сбрасывается после
  // импорта и удаления.
  const storageDiagnostics = createStorageDiagnosticsService({
    client: options.client,
    owners: {
      listAssetStoredPaths: (executor) => assetRepository.listStoredPaths(executor),
      listSceneIds: (executor) => sceneRepository.listIds(executor),
      listEpisodeIds: (executor) => episodeRepository.listIds(executor),
    },
    clock: options.clock,
    storageRoot: options.storageRoot,
  });

  const deletionService = createDeletionService({
    client: options.client,
    operations: deletionRepository,
    policy: quarantinePolicyRepository,
    usage: storedPathUsage,
    audit,
    clock: options.clock,
    storageRoot: options.storageRoot,
    invalidateStorageDiagnostics: () => storageDiagnostics.invalidate(),
    ...(options.freeSpaceReader === undefined
      ? {}
      : { freeSpaceReader: options.freeSpaceReader }),
    ...(options.quarantineSpaceReserveBytes === undefined
      ? {}
      : { quarantineSpaceReserveBytes: options.quarantineSpaceReserveBytes }),
    handlers: {
      asset: assetDeletionHandler,
      scene: sceneDeletionHandler,
      episode: episodeDeletionHandler,
    },
  });

  const assetImporter = createAssetImportService({
    client: options.client,
    assets: assetRepository,
    limits: importLimitsRepository,
    projects: projectRepository,
    audit,
    clock: options.clock,
    storageRoot: options.storageRoot,
    invalidateStorageDiagnostics: () => storageDiagnostics.invalidate(),
    ...(options.logger === undefined ? {} : { logger: options.logger }),
  });

  const assetService = createAssetService({
    client: options.client,
    assets: assetRepository,
    sceneLinks: assetSceneLinkRepository,
    scope: createAssetScopeReader({ episodes: episodeRepository, scenes: sceneRepository }),
    projects: projectRepository,
    audit,
    clock: options.clock,
    deletion: {
      deleteAsset: async (assetId: string): Promise<void> => {
        await deletionService.deleteEntity('asset', assetId);
      },
    },
  });

  const jobService = createJobService({
    client: options.client,
    jobs: jobRepository,
    attempts: jobAttemptRepository,
    logs: jobLogRepository,
    projects: projectRepository,
    outputProfiles: outputProfileRepository,
    episodes: episodeRepository,
    scenes: sceneRepository,
    sceneCanonicalReferences: sceneCanonicalReferenceRepository,
    canonicalVersions: {
      findVersionStatus: (executor, versionId) => {
        const version = canonicalRepository.findVersionById(executor, versionId);
        return version === null
          ? null
          : { status: version.status, canonicalAssetId: version.canonicalAssetId };
      },
      findApprovedVersionId: (executor, canonicalAssetId) =>
        canonicalRepository.findApprovedVersion(executor, canonicalAssetId)?.id ?? null,
    },
    workers,
    audit,
    clock: options.clock,
  });

  // Локальная генерация изображений (Stage 19). ComfyUI необязателен: его
  // отсутствие не ломает студию, а показывается честной причиной. Снимок
  // генерации собирает backend, поэтому клиент не может подменить workflow,
  // модель, промпт, seed и адрес локального сервера.
  const generation = createGenerationService({
    client: options.client,
    models: generationModelRepository,
    projects: projectRepository,
    settings: appSettingsRepository,
    jobs: {
      enqueueImageGeneration: (input) => jobService.enqueueImageGeneration(input),
    },
    jobReader: {
      list: (executor, filter) => jobRepository.list(executor, filter),
    },
    audit,
    clock: options.clock,
    ...(options.generationServerProbe === undefined
      ? {}
      : { serverProbe: options.generationServerProbe }),
  });

  // Регистрация результата генерации в каталоге материалов: PNG из
  // `storage/renders/<job-id>/` становится обычным материалом студии.
  const generationImporter: GenerationAssetImporter = {
    async importImage(input) {
      const response = await assetImporter.importFiles(
        input.projectId,
        (async function* streamFiles() {
          yield { filename: input.fileName, stream: createReadStream(input.filePath) };
        })(),
        {
          category: input.category,
          description: input.description,
          displayName: input.displayName,
          metadata: input.metadata,
        },
      );
      const first = response.items[0];
      if (first === undefined) {
        throw new Error('материал не зарегистрирован');
      }
      return { id: first.asset.id, duplicate: first.duplicate };
    },
  };
  const generationMaterializer = createGenerationMaterializer({ importer: generationImporter });

  // Локальная генерация видео (SPEC-012). Снимок генерации собирает backend,
  // поэтому клиент не может подменить workflow, файлы модели, промпт, seed,
  // разрешение и адрес локального сервера.
  const videoGeneration = createVideoGenerationService({
    client: options.client,
    models: videoModelRepository,
    variants: videoVariantRepository,
    scenes: sceneRepository,
    assets: assetRepository,
    compositions: compositionRepository,
    projects: projectRepository,
    settings: appSettingsRepository,
    jobs: {
      enqueueVideoGeneration: (input) => jobService.enqueueVideoGeneration(input),
      cancelVideoGeneration: (jobId) => {
        jobService.requestCancel(jobId);
      },
    },
    jobReader: {
      findById: (executor, jobId) => jobRepository.findById(executor, jobId),
    },
    audit,
    clock: options.clock,
    ...(options.generationServerProbe === undefined
      ? {}
      : { serverProbe: options.generationServerProbe }),
    ...(options.videoObjectInfoReader === undefined
      ? {}
      : { objectInfoReader: options.videoObjectInfoReader }),
  });

  // Регистрация результата генерации видео в каталоге материалов: MP4 из
  // `storage/renders/<job-id>/` становится обычным материалом студии, а
  // вариант сцены получает ссылку на него.
  const videoImporter: VideoAssetImporter = {
    async importVideo(input) {
      const response = await assetImporter.importFiles(
        input.projectId,
        (async function* streamFiles() {
          yield { filename: input.fileName, stream: createReadStream(input.filePath) };
        })(),
        {
          category: 'animations',
          description: input.description,
          displayName: input.displayName,
          metadata: input.metadata,
        },
      );
      const first = response.items[0];
      if (first === undefined) {
        throw new Error('материал не зарегистрирован');
      }
      return { id: first.asset.id, duplicate: first.duplicate };
    },
  };
  const videoGenerationMaterializer = createVideoGenerationMaterializer({
    importer: videoImporter,
    linkVariantToAsset: (jobId, assetId) => {
      withTransaction(options.client, (tx) => {
        const variant = videoVariantRepository.findByJobId(tx, jobId);
        if (variant !== null) {
          videoVariantRepository.update(tx, variant.id, {
            assetId,
            updatedAt: options.clock.now(),
          });
        }
      });
    },
  });

  const jobManager = createJobManager({
    client: options.client,
    jobs: jobRepository,
    attempts: jobAttemptRepository,
    logs: jobLogRepository,
    layout: jobLayout,
    storageRoot: options.storageRoot,
    clock: options.clock,
    audit,
    workers,
    service: jobService,
    materializer: createCompositeMaterializer([
      generationMaterializer,
      videoGenerationMaterializer,
    ]),
    ...(options.jobTimeouts === undefined ? {} : { timeouts: options.jobTimeouts }),
    ...(options.resourceGuard === undefined ? {} : { resourceGuard: options.resourceGuard }),
    ...(options.logger === undefined ? {} : { logger: options.logger }),
  });
  // Плановое обслуживание: очистка старых записей журналов раз в сутки.
  // Дата последнего запуска хранится в `app_settings`, поэтому перезапуск
  // студии не превращает ежедневную процедуру в ежеминутную.
  const logRetention = createLogRetentionService({
    client: options.client,
    policy: createLogRetentionPolicyRepository(),
    logs: createLogPruneRepository(),
  });
  const maintenance = createMaintenanceScheduler({
    client: options.client,
    retention: logRetention,
    settings: appSettingsRepository,
    clock: options.clock,
    ...(options.logger === undefined ? {} : { logger: options.logger }),
  });

  // Движки производства: генерация голоса и доступность FFmpeg. Проверка
  // инструментов ленивая: статус обновляется по явной команде и при старте
  // (§10.6), а запросы API не запускают процессы.
  const voiceGeneration =
    options.voiceGeneration ?? createVoiceGenerationService({});
  const ffmpegAvailability =
    options.ffmpegAvailability ??
    createFfmpegAvailability({
      resolvePath: () => {
        const configured = withTransaction(options.client, (tx) =>
          appSettingsRepository.getJson<Record<string, string>>(tx, 'tool_paths'),
        );
        const path = configured?.['ffmpeg'];
        if (typeof path === 'string' && path !== '') {
          return path;
        }
        return findFfmpeg()?.path ?? null;
      },
      clock: options.clock,
    });

  // Integration Registry и voice-модели: статус внешних инструментов и
  // каталог моделей проекта. Проверка инструментов ленивая (§10.6).
  const integrations = createIntegrationService({
    client: options.client,
    integrations: createIntegrationRepository(),
    settings: appSettingsRepository,
    clock: options.clock,
    repoRoot: process.cwd(),
    ...(options.integrationProbe === undefined
      ? {}
      : { probe: options.integrationProbe }),
    ...(options.integrationRefreshDeadlineMs === undefined
      ? {}
      : { refreshDeadlineMs: options.integrationRefreshDeadlineMs }),
    refreshVoiceEngines: async () => {
      await voiceGeneration.refresh();
    },
  });
  // Строки реестра создаются один раз при сборке composition root: чтение
  // статуса не должно менять состояние БД.
  integrations.ensureRegistered();

  const voices = createVoiceModelService({
    client: options.client,
    voices: createVoiceModelRepository(),
    projects: projectRepository,
    audit,
    clock: options.clock,
    storageRoot: options.storageRoot,
  });

  const dashboard = createDashboardService({
    client: options.client,
    projects: {
      findById: (executor, projectId) => projectRepository.findById(executor, projectId),
    },
    episodes: {
      listByProject: (executor, projectId) => episodeRepository.listByProject(executor, projectId),
    },
    jobs: {
      list: (executor, filter) => jobRepository.list(executor, filter),
    },
    audit,
    tools: {
      list: () => integrations.list().items,
    },
  });

  // Производственный конвейер сцены (Stage 12): композиция хранится в
  // метаданных сцены, голос синтезируется локально, рендер ставится в Job
  // Manager со снимком, собранным backend'ом.
  const production = createProductionService({
    client: options.client,
    compositions: compositionRepository,
    scenes: sceneRepository,
    sceneCharacters: sceneCharacterRepository,
    assets: assetRepository,
    canonical: canonicalRepository,
    voices: createVoiceModelRepository(),
    profiles: outputProfileRepository,
    settings: productionSettingsRepository,
    characterProfiles: {
      findReferenceByScene: (executor, sceneId, characterId) =>
        characterProductionRepository.findReference(executor, sceneId, characterId),
      findVersionById: (executor, versionId) =>
        characterProductionRepository.findVersionById(executor, versionId),
    },
    animationClips: {
      findClipById: (executor, clipId) => animationClipRepository.findClipById(executor, clipId),
      findApprovedClipByCategory: (executor, projectId, category) =>
        animationClipRepository.findApprovedClipByCategory(executor, projectId, category),
    },
    importer: createProductionAssetImporter((projectId, files, request) =>
      assetImporter.importFiles(projectId, files, request),
    ),
    jobs: jobService,
    voice: voiceGeneration,
    ffmpeg: ffmpegAvailability,
    audioDurations: createAssetDurationStore(assetRepository, options.clock),
    audit,
    clock: options.clock,
    storageRoot: options.storageRoot,
  });

  // Каталог локаций проекта: место действия переиспользуется между эпизодами,
  // а фон локации — ассет категории `backgrounds` того же проекта.
  const locations = createLocationService({
    client: options.client,
    locations: locationRepository,
    assets: assetRepository,
    projects: projectRepository,
    audit,
    clock: options.clock,
  });

  // Сценарий эпизода, строки сценария и лист кадров раскадровки (Stage 16).
  // Раскадровка — производная модель: сервер собирает её из сцен эпизода,
  // поэтому отдельного хранилища раскадровки нет.
  const storyboard = createStoryboardService({
    client: options.client,
    scripts: episodeScriptRepository,
    lines: scriptLineRepository,
    locations: locationRepository,
    scenes: sceneRepository,
    episodes: episodeRepository,
    sceneCharacters: sceneCharacterRepository,
    characters: characterRepository,
    compositions: compositionRepository,
    production,
    projects: projectRepository,
    audit,
    clock: options.clock,
  });

  // Монтаж эпизода (Stage 17): таймлайн — производная модель из сцен,
  // переходов и аудиодорожек; сборка идёт из уже отрендеренных сцен.
  const assembly = createAssemblyService({
    client: options.client,
    episodes: episodeRepository,
    scenes: sceneRepository,
    transitions: episodeTransitionRepository,
    tracks: episodeAudioTrackRepository,
    assets: assetRepository,
    sceneCharacters: sceneCharacterRepository,
    characters: characterRepository,
    profiles: outputProfileRepository,
    settings: productionSettingsRepository,
    compositions: compositionRepository,
    renders: createSceneRenderReader(jobRepository, options.storageRoot),
    jobs: {
      enqueueAssembly: (input) => jobService.enqueueAssembly(input),
    },
    production,
    projects: projectRepository,
    audit,
    clock: options.clock,
    storageRoot: options.storageRoot,
  });

  return {
    audit,
    storage,
    workers,
    jobLayout,
    jobs: jobService,
    jobManager,
    maintenance,
    logRetention,
    integrations,
    voices,
    generation,
    videoGeneration,
    dashboard,
    production,
    assembly,
    projects: createProjectService({
      client: options.client,
      projects: projectRepository,
      bible: bibleRepository,
      productionSettings: productionSettingsRepository,
      outputProfiles: outputProfileRepository,
      jobs: jobDependencyRepository,
      audit,
      clock: options.clock,
      storage,
    }),
    bible: createBibleService({
      client: options.client,
      bible: bibleRepository,
      projects: projectRepository,
      audit,
      clock: options.clock,
    }),
    productionSettings: createProductionSettingsService({
      client: options.client,
      productionSettings: productionSettingsRepository,
      projects: projectRepository,
      audit,
      clock: options.clock,
    }),
    outputProfiles: createOutputProfileService({
      client: options.client,
      outputProfiles: outputProfileRepository,
      productionSettings: productionSettingsRepository,
      projects: projectRepository,
      episodeUsage: {
        countEpisodesByProfileRole: (executor, projectId, role) =>
          episodeRepository.countByProfileRole(executor, projectId, role),
      },
      audit,
      clock: options.clock,
    }),
    episodes: createEpisodeService({
      client: options.client,
      episodes: episodeRepository,
      episodeAssets: episodeAssetRepository,
      outputProfiles: outputProfileRepository,
      jobs: jobDependencyRepository,
      projects: projectRepository,
      audit,
      clock: options.clock,
      storage,
      deletion: {
        deleteEpisode: async (episodeId: string): Promise<void> => {
          await deletionService.deleteEntity('episode', episodeId);
        },
      },
    }),
    scenes: createSceneService({
      client: options.client,
      scenes: sceneRepository,
      sceneCharacters: sceneCharacterRepository,
      sceneCanonicalReferences: sceneCanonicalReferenceRepository,
      episodes: episodeRepository,
      characters: characterRepository,
      canonical: canonicalRepository,
      jobs: jobDependencyRepository,
      projects: projectRepository,
      scripts: {
        findScriptById: (executor, scriptId) =>
          episodeScriptRepository.findById(executor, scriptId),
        findActiveScriptByEpisode: (executor, episodeId) =>
          episodeScriptRepository.findActiveByEpisode(executor, episodeId),
      },
      locations: {
        findLocationById: (executor, locationId) =>
          locationRepository.findById(executor, locationId),
      },
      audit,
      clock: options.clock,
      deletion: {
        deleteScene: async (sceneId: string): Promise<void> => {
          await deletionService.deleteEntity('scene', sceneId);
        },
      },
    }),
    characters: createCharacterService({
      client: options.client,
      characters: characterRepository,
      projects: projectRepository,
      audit,
      clock: options.clock,
    }),
    canonical: createCanonicalService({
      client: options.client,
      canonical: canonicalRepository,
      characters: characterRepository,
      assets: assetRepository,
      projects: projectRepository,
      audit,
      clock: options.clock,
      storageRoot: options.storageRoot,
    }),
    characterProfiles: createCharacterProductionService({
      client: options.client,
      profiles: characterProductionRepository,
      characters: characterRepository,
      assets: assetRepository,
      voices: createVoiceModelRepository(),
      scenes: sceneRepository,
      sceneCharacters: sceneCharacterRepository,
      projects: projectRepository,
      audit,
      clock: options.clock,
    }),
    assets: assetService,
    assetImporter,
    deletion: deletionService,
    storageDiagnostics,
    locations,
    storyboard,
    animationClips: createAnimationClipService({
      client: options.client,
      clips: animationClipRepository,
      projects: projectRepository,
      audit,
      clock: options.clock,
    }),
    assetProcessingService: new DefaultAssetProcessingService(),
    assetPipelineService: new AssetPipelineService({
      storageRoot: options.storageRoot,
    }),
    collectOutputProfileDiagnostics(): OutputProfileDiagnostic[] {
      return collectOutputProfileDiagnostics(
        options.client,
        outputProfileRepository,
        productionSettingsRepository,
      );
    },
  };
}

/**
 * Создаёт registry со встроенным исполнителем.
 *
 * Исполнитель описывается лениво: отсутствие собранного worker'а не должно
 * превращаться в невозможность открыть студию (§10.6).
 */
function createDefaultWorkerRegistry(): WorkerRegistry {
  const registry = createWorkerRegistry();
  registry.register(createMediaWorkerDescriptor());
  return registry;
}

/**
 * Создаёт хранилище длительности аудио в метаданных ассета.
 *
 * Длительность измеряется один раз и переиспользуется при каждом рендере:
 * повторный запуск `ffprobe` на каждый рендер сцены недопустим (ADR-055).
 */
function createAssetDurationStore(
  assets: AssetRepository,
  clock: Clock,
): ProductionAudioDurationStore {
  return {
    readDurationMs(executor, assetId): number | null {
      const asset = assets.findById(executor, assetId);
      if (asset === null) {
        return null;
      }
      return parseAssetMetadata(asset.metadataJson).media.durationMs;
    },

    writeDurationMs(executor, assetId, durationMs): void {
      const asset = assets.findById(executor, assetId);
      if (asset === null) {
        return;
      }
      const metadata = parseAssetMetadata(asset.metadataJson);
      assets.update(executor, assetId, {
        metadataJson: serializeAssetMetadata(metadata.data, metadata.revision, {
          durationMs,
        }),
        updatedAt: clock.now(),
      });
    },
  };
}
