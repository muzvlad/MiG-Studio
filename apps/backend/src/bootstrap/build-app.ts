/**
 * Сборка Fastify-приложения без listener.
 *
 * `buildApp` — единственная функция, которая создаёт HTTP-слой. Она не открывает
 * БД, не применяет миграции и не занимает порт: зависимости передаются явно,
 * поэтому тесты используют тот же код, что и production-запуск.
 */
import Fastify, { LogController } from 'fastify';
import multipart from '@fastify/multipart';
import type pino from 'pino';
import type { ManagedConnection } from '@mig-studio/database';

import type { BackendApp } from '../backend-app.js';
import type { BackendConfig } from '../config.js';
import { createHealthService, registerHealthRoutes } from '../modules/health/index.js';
import {
  registerCharacterProductionRoutes,
  registerCharacterRoutes,
  registerCanonicalRoutes,
} from '../modules/characters/index.js';
import { registerDashboardRoutes } from '../modules/dashboard/index.js';
import { registerAnimationClipRoutes } from '../modules/animations/index.js';
import { registerAssetRoutes } from '../modules/assets/index.js';
import { registerDeletionRoutes, registerStorageDiagnosticsRoutes } from '../modules/deletion/index.js';
import {
  registerEpisodeRoutes,
  registerSceneRoutes,
} from '../modules/episodes/index.js';
import { registerJobRoutes } from '../modules/jobs/index.js';
import { registerGenerationRoutes } from '../modules/generation/index.js';
import { registerVideoGenerationRoutes } from '../modules/video-generation/index.js';
import { registerIntegrationRoutes, registerVoiceRoutes } from '../modules/integrations/index.js';
import { registerProductionRoutes } from '../modules/production/index.js';
import { registerAssetProcessingRoutes } from '../modules/asset-processing/asset-processing-routes.js';
import { registerAssetPipelineRoutes } from '../modules/asset-pipeline/index.js';
import { registerProjectRoutes } from '../modules/projects/index.js';
import { registerScriptRoutes } from '../modules/script/index.js';
import { registerAssemblyRoutes } from '../modules/assembly/index.js';
import {
  generateRequestId,
  registerErrorHandling,
  registerPerimeter,
  registerRenderAssets,
  registerRequestLogging,
  registerStaticAssets,
} from '../http/index.js';
import type { Clock } from '../infrastructure/clock.js';
import {
  createBackendComposition,
  type BackendComposition,
} from './composition.js';

/** Предел тела JSON-запроса: тело больше лимита даёт `413 PAYLOAD_TOO_LARGE`. */
export const DEFAULT_JSON_BODY_LIMIT = 1024 * 1024;

/**
 * Жёсткий предел размера одного файла multipart-запроса.
 *
 * Бизнес-лимит импорта задаётся в `app_settings.import_limits` и проверяется
 * доменным сервисом по ходу потока. Значение ниже — только защита диска от
 * запроса, который больше не обслуживается доменным правилом.
 */
export const MULTIPART_HARD_FILE_LIMIT = 8 * 1024 * 1024 * 1024;

/** Предел числа файлов в одном multipart-запросе. */
export const MULTIPART_MAX_FILES = 64;

/** Предел числа полей в одном multipart-запросе. */
export const MULTIPART_MAX_FIELDS = 16;

export interface BuildAppOptions {
  readonly config: BackendConfig;
  readonly connection: ManagedConnection;
  readonly logger: pino.Logger;
  readonly clock: Clock;
  readonly startedAt: number;
  readonly appVersion: string;
  /**
   * Готовая композиция доменного ядра.
   *
   * Если не передана, она собирается здесь: тесты и production используют один
   * и тот же путь сборки, а подмена композиции возможна только явным переданием.
   */
  readonly composition?: BackendComposition;
}

export function buildApp(options: BuildAppOptions): BackendApp {
  const app = Fastify({
    loggerInstance: options.logger,
    // Запросы логируются вручную в `request-logging.ts`: единый формат и
    // только безопасные поля. Опция верхнего уровня устарела в Fastify 5.
    logController: new LogController({ disableRequestLogging: true }),
    requestIdHeader: false,
    genReqId: () => generateRequestId(),
    bodyLimit: DEFAULT_JSON_BODY_LIMIT,
    // Прокси не поддерживается: адрес удалённого сокета берётся напрямую,
    // `X-Forwarded-*` не влияют на perimeter.
    trustProxy: false,
  });

  registerRequestLogging(app);
  registerPerimeter(app, options.config);
  registerErrorHandling(app);

  // Multipart-парсер: тело импорта читается потоком, а не целиком.
  app.register(multipart, {
    limits: {
      fileSize: MULTIPART_HARD_FILE_LIMIT,
      files: MULTIPART_MAX_FILES,
      fields: MULTIPART_MAX_FIELDS,
      parts: MULTIPART_MAX_FILES + MULTIPART_MAX_FIELDS,
    },
    throwFileSizeLimit: true,
  });

  const healthService = createHealthService({
    connection: options.connection,
    clock: options.clock,
    startedAt: options.startedAt,
    version: options.appVersion,
  });
  registerHealthRoutes(app, healthService);

  const composition =
    options.composition ??
    createBackendComposition({
      client: options.connection.client,
      clock: options.clock,
      storageRoot: options.config.storageRoot,
    });

  registerProjectRoutes(app, {
    projects: composition.projects,
    bible: composition.bible,
    productionSettings: composition.productionSettings,
    outputProfiles: composition.outputProfiles,
  });
  registerEpisodeRoutes(app, { episodes: composition.episodes });
  registerSceneRoutes(app, { scenes: composition.scenes });
  registerCharacterRoutes(app, { characters: composition.characters });
  registerCanonicalRoutes(app, {
    canonical: composition.canonical,
    storageRoot: options.config.storageRoot,
  });
  registerCharacterProductionRoutes(app, { profiles: composition.characterProfiles });
  registerAnimationClipRoutes(app, { clips: composition.animationClips });
  registerAssetRoutes(app, {
    assets: composition.assets,
    importer: composition.assetImporter,
    storageRoot: options.config.storageRoot,
  });
  registerDeletionRoutes(app, { deletion: composition.deletion });
  registerStorageDiagnosticsRoutes(app, { diagnostics: composition.storageDiagnostics });
  registerJobRoutes(app, {
    jobs: composition.jobs,
    manager: composition.jobManager,
    layout: composition.jobLayout,
  });
  registerProductionRoutes(app, { production: composition.production });
  registerAssetProcessingRoutes(app, {
    assetProcessingService: composition.assetProcessingService,
  });
  registerAssetPipelineRoutes(app, {
    assetPipelineService: composition.assetPipelineService,
  });
  registerScriptRoutes(app, {
    locations: composition.locations,
    storyboard: composition.storyboard,
  });
  registerAssemblyRoutes(app, { assembly: composition.assembly });

  registerIntegrationRoutes(app, { integrations: composition.integrations });
  registerVoiceRoutes(app, { voices: composition.voices });
  registerGenerationRoutes(app, { generation: composition.generation });
  registerVideoGenerationRoutes(app, { video: composition.videoGeneration });
  registerDashboardRoutes(app, { dashboard: composition.dashboard });

  // Production-сборка студии: один сервер отдаёт API, собранный frontend и
  // опубликованные результаты задач.
  registerStaticAssets(app, options.config.frontendDist);
  registerRenderAssets(app, options.config.storageRoot);

  return app;
}
