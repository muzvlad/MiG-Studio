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
import { createJobDependencyRepository } from '../modules/jobs/index.js';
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
  const jobRepository = createJobDependencyRepository();
  const episodeRepository = createEpisodeRepository();
  const episodeAssetRepository = createEpisodeAssetReferenceRepository();
  const sceneRepository = createSceneRepository();
  const sceneCharacterRepository = createSceneCharacterRepository();
  const characterRepository = createCharacterRepository();

  return {
    audit,
    storage,
    projects: createProjectService({
      client: options.client,
      projects: projectRepository,
      bible: bibleRepository,
      productionSettings: productionSettingsRepository,
      outputProfiles: outputProfileRepository,
      jobs: jobRepository,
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
      jobs: jobRepository,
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
      jobs: jobRepository,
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
