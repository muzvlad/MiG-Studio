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
import { createAuditModule, type AuditModule } from '../modules/audit/index.js';
import {
  createCharacterRepository,
  createCharacterService,
  type CharacterService,
} from '../modules/characters/index.js';
import {
  createEpisodeAssetReferenceRepository,
  createEpisodeRepository,
  createEpisodeService,
  createSceneCharacterRepository,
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

  const jobRepository = createJobRepository();
  const jobAttemptRepository = createJobAttemptRepository();
  const jobLogRepository = createJobLogRepository();
  const jobLayout = createJobLayout(options.storageRoot);
  const workers = options.workers ?? createDefaultWorkerRegistry();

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
    }),
    characters: createCharacterService({
      client: options.client,
      characters: characterRepository,
      projects: projectRepository,
      audit,
      clock: options.clock,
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
