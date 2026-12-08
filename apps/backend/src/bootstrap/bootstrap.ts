/**
 * Composition root backend.
 *
 * Единственное место, где создаются экземпляры зависимостей. Порядок старта:
 * конфигурация → storage root → открытие SQLite → миграции → logger/clock →
 * HTTP-приложение → listener на loopback. При ошибке на любом шаге уже
 * созданные ресурсы закрываются.
 *
 * Shutdown идемпотентен: сначала останавливается HTTP, затем закрывается БД.
 * Глобальных singleton и скрытых импортов нет.
 */
import type pino from 'pino';
import {
  openStorageConnection,
  runMigrations,
  type ManagedConnection,
} from '@mig-studio/database';

import type { BackendApp } from '../backend-app.js';
import { loadBackendConfig, type BackendConfig } from '../config.js';
import { createClock, createLogger, type Clock } from '../infrastructure/index.js';
import { createAuditModule, type AuditModule } from '../modules/audit/index.js';
import { readApplicationVersion } from './app-info.js';
import { buildApp } from './build-app.js';
import { createBackendComposition, type BackendComposition } from './composition.js';

export interface BootstrapOptions {
  /** Окружение. По умолчанию — `process.env`. */
  readonly env?: NodeJS.ProcessEnv;
  /** Каталог запуска для относительного `MIG_STORAGE_ROOT`. */
  readonly cwd?: string;
  /** Поток логов. По умолчанию stdout; тесты передают свой поток. */
  readonly loggerDestination?: pino.DestinationStream;
}

export interface BackendRuntime {
  readonly app: BackendApp;
  readonly config: BackendConfig;
  readonly logger: pino.Logger;
  readonly clock: Clock;
  readonly connection: ManagedConnection;
  readonly audit: AuditModule;
  /** Останавливает HTTP и закрывает БД. Повторный вызов безопасен. */
  shutdown(): Promise<void>;
}

export async function bootstrap(options: BootstrapOptions = {}): Promise<BackendRuntime> {
  const config = loadBackendConfig(options.env ?? process.env, options.cwd ?? process.cwd());

  const connection = openStorageConnection({ storageRoot: config.storageRoot });
  try {
    runMigrations(connection.client);
  } catch (error: unknown) {
    connection.close();
    throw error;
  }

  try {
    const clock = createClock();
    const loggerOptions =
      options.loggerDestination === undefined
        ? { level: config.logLevel }
        : { level: config.logLevel, destination: options.loggerDestination };
    const logger = createLogger(loggerOptions);
    const appVersion = readApplicationVersion();
    const startedAt = clock.now();

    const composition = createBackendComposition({
      client: connection.client,
      clock,
      storageRoot: config.storageRoot,
    });

    const app = buildApp({
      config,
      connection,
      logger,
      clock,
      startedAt,
      appVersion,
      composition,
    });

    const audit = createAuditModule({ client: connection.client, clock });

    reportOutputProfileDiagnostics(logger, composition);

    let shuttingDown = false;
    const shutdown = async (): Promise<void> => {
      if (shuttingDown) {
        return;
      }
      shuttingDown = true;

      try {
        await composition.jobManager.stop();
        await app.close();
      } finally {
        connection.close();
        logger.flush();
      }
    };

    try {
      await composition.jobManager.start();
      await app.listen({ host: config.host, port: config.port });
    } catch (error: unknown) {
      await shutdown();
      throw error;
    }

    return { app, config, logger, clock, connection, audit, shutdown };
  } catch (error: unknown) {
    connection.close();
    throw error;
  }
}

/** Останавливает runtime. Отдельная функция — публичная граница lifecycle. */
export async function shutdown(runtime: BackendRuntime): Promise<void> {
  await runtime.shutdown();
}

/**
 * Пишет в лог расхождения master-профиля с рабочим холстом.
 *
 * Расхождение не мешает старту: данные принадлежат пользователю, а повреждённая
 * строка не должна превращать студию в неработоспособное состояние. Сообщение
 * содержит только идентификаторы проекта и профиля и ожидаемые/фактические
 * значения растра — безопасные машинные данные.
 */
function reportOutputProfileDiagnostics(
  logger: pino.Logger,
  composition: BackendComposition,
): void {
  const diagnostics = composition.collectOutputProfileDiagnostics();
  if (diagnostics.length === 0) {
    return;
  }

  for (const diagnostic of diagnostics) {
    logger.warn(
      {
        event: 'output_profile.master_mismatch',
        projectId: diagnostic.projectId,
        profileId: diagnostic.profileId,
        expected: diagnostic.expected,
        actual: diagnostic.actual,
      },
      'растр master-профиля не совпадает с рабочим холстом проекта',
    );
  }
}
