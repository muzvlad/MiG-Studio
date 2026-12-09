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
import type { DatabaseClient } from '@mig-studio/database';

import type { Clock } from '../infrastructure/clock.js';
import { createStorageLayout, type StorageLayout } from '../infrastructure/storage-layout.js';
import {
  createAssetDeletionHandler,
  createAssetImportService,
  createAssetRepository,
  createAssetSceneLinkRepository,
  createAssetService,
  createImportLimitsRepository,
  type AssetImportService,
  type AssetService,
} from '../modules/assets/index.js';
import { createAuditModule, type AuditModule } from '../modules/audit/index.js';
import {
  createCanonicalRepository,
  createCanonicalService,
  createCharacterRepository,
  createCharacterService,
  type CanonicalService,
  type CharacterService,
} from '../modules/characters/index.js';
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
  createSceneCharacterRepository,
  createSceneDeletionHandler,
  createSceneRepository,
  createSceneService,
  type EpisodeService,
  type SceneService,
} from '../modules/episodes/index.js';
import {
  createMediaWorkerDescriptor,
  createWorkerRegistry,
  type WorkerRegistry,
} from '../modules/integrations/index.js';
import {
  createJobAttemptRepository,
  createJobDependencyRepository,
  createJobLayout,
  createJobLogRepository,
  createJobManager,
  createJobRepository,
  createJobService,
  type JobLayout,
  type JobManager,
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
  /** Registry worker-процессов. */
  readonly workers: WorkerRegistry;
  /** Раскладка каталогов задач. */
  readonly jobLayout: JobLayout;
  /** Собирает диагностику master-профилей для стартового отчёта. */
  collectOutputProfileDiagnostics(): OutputProfileDiagnostic[];
}

/** Собирает доменное ядро backend. */
export function createBackendComposition(
  options: BackendCompositionOptions,
): BackendComposition {
  const audit = createAuditModule({ client: options.client, clock: options.clock });
  const storage = createStorageLayout(options.storageRoot);

  const projectRepository = createProjectRepository();
  const bibleRepository = createBibleRepository();
  const productionSettingsRepository = createProductionSettingsRepository();
  const outputProfileRepository = createOutputProfileRepository();
  const jobDependencyRepository = createJobDependencyRepository();
  const episodeRepository = createEpisodeRepository();
  const episodeAssetRepository = createEpisodeAssetReferenceRepository();
  const sceneRepository = createSceneRepository();
  const sceneCharacterRepository = createSceneCharacterRepository();
  const characterRepository = createCharacterRepository();
  const canonicalRepository = createCanonicalRepository();

  const jobRepository = createJobRepository();
  const jobAttemptRepository = createJobAttemptRepository();
  const jobLogRepository = createJobLogRepository();
  const jobLayout = createJobLayout(options.storageRoot);
  const workers = options.workers ?? createDefaultWorkerRegistry();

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

  const deletionService = createDeletionService({
    client: options.client,
    operations: deletionRepository,
    policy: quarantinePolicyRepository,
    usage: storedPathUsage,
    audit,
    clock: options.clock,
    storageRoot: options.storageRoot,
    ...(options.freeSpaceReader === undefined
      ? {}
      : { freeSpaceReader: options.freeSpaceReader }),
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
  });

  // Диагностика хранилища сравнивает файлы на диске с метаданными: файл без
  // владельца не описан ни одной строкой `assets`, `scenes` или `episodes`.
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
    workers,
    audit,
    clock: options.clock,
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
    ...(options.jobTimeouts === undefined ? {} : { timeouts: options.jobTimeouts }),
    ...(options.resourceGuard === undefined ? {} : { resourceGuard: options.resourceGuard }),
  });

  return {
    audit,
    storage,
    workers,
    jobLayout,
    jobs: jobService,
    jobManager,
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
      episodes: episodeRepository,
      characters: characterRepository,
      jobs: jobDependencyRepository,
      projects: projectRepository,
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
    assets: assetService,
    assetImporter,
    deletion: deletionService,
    storageDiagnostics,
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
