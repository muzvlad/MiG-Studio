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
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  openStorageConnection,
  runMigrations,
  type ManagedConnection,
} from '@mig-studio/database';

import type { BackendApp } from '../backend-app.js';
import { loadBackendConfig, type BackendConfig } from '../config.js';
import { createClock, createLogger, type Clock } from '../infrastructure/index.js';
import { createAuditModule, createAuditRepository, type AuditModule } from '../modules/audit/index.js';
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

  // Создаём logger مبكراً для использования в lock.
  const clock = createClock();
  const loggerOptions =
    options.loggerDestination === undefined
      ? { level: config.logLevel }
      : { level: config.logLevel, destination: options.loggerDestination };
  const logger = createLogger(loggerOptions);

  const connection = openStorageConnection({ storageRoot: config.storageRoot });
  
  // Single-instance lock: создаём lock-файл с PID в storage root.
  // Если lock занят живым процессом — отказываемся стартовать.
  const lockPath = join(config.storageRoot, 'backend.lock');
  const myPid = process.pid.toString();
  let existingPid = '';
  if (existsSync(lockPath)) {
    try {
      existingPid = readFileSync(lockPath, 'utf8').trim();
      // Проверяем, жив ли процесс с этим PID.
      process.kill(Number(existingPid), 0);
      // Если kill не бросил исключение — процесс жив.
      connection.close();
      throw new Error(`Backend уже запущен (PID ${existingPid}), lock: ${lockPath}`);
    } catch (e: unknown) {
      const err = e as NodeJS.ErrnoException;
      if (err.code === 'ESRCH' || err.code === 'EPERM') {
        // Процесса нет или нет прав — lock устарел, перезаписываем.
        logger.warn({ event: 'backend.lock_stale', stalePid: existingPid }, 'устаревший lock, перезаписываем');
      } else if (e instanceof Error && e.message.includes('Backend уже запущен')) {
        throw e;
      }
    }
  }
  writeFileSync(lockPath, myPid, 'utf8');

  try {
    runMigrations(connection.client);
  } catch (error: unknown) {
    try {
      if (existsSync(lockPath)) {
        unlinkSync(lockPath);
      }
    } catch {
      // Lock-файл мог быть уже удалён.
    }
    connection.close();
    throw error;
  }

  try {
    const appVersion = readApplicationVersion();
    const startedAt = clock.now();

    const composition = createBackendComposition({
      client: connection.client,
      clock,
      storageRoot: config.storageRoot,
      resourceGuard: config.resourceGuard,
      logger,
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

    const audit = createAuditModule({
      client: connection.client,
      clock,
      repository: createAuditRepository(),
    });

    reportOutputProfileDiagnostics(logger, composition);
    probeProductionEngines(logger, composition);

    let shuttingDown = false;
    const shutdown = async (): Promise<void> => {
      if (shuttingDown) {
        return;
      }
      shuttingDown = true;

      try {
        await composition.jobManager.stop();
        await composition.maintenance.stop();
        await app.close();
      } finally {
        connection.close();
        try {
          if (existsSync(lockPath)) {
            unlinkSync(lockPath);
          }
        } catch {
          // Lock-файл мог быть уже удалён.
        }
        logger.flush();
      }
    };

    try {
      await composition.jobManager.start();
      await composition.maintenance.start();
      await runDeletionRecovery(logger, composition);
      await quarantineOrphanFiles(logger, composition);
      await app.listen({ host: config.host, port: config.port });
    } catch (error: unknown) {
      await shutdown();
      throw error;
    }

    return { app, config, logger, clock, connection, audit, shutdown };
  } catch (error: unknown) {
    try {
      if (existsSync(lockPath)) {
        unlinkSync(lockPath);
      }
    } catch {
      // Lock-файл мог быть уже удалён.
    }
    connection.close();
    throw error;
  }
}

/** Останавливает runtime. Отдельная функция — публичная граница lifecycle. */
export async function shutdown(runtime: BackendRuntime): Promise<void> {
  await runtime.shutdown();
}

/**
 * Продолжает незавершённые операции карантина после запуска backend.
 *
 * Операция, прерванная аварией между перемещением файла и коммитом транзакции,
 * доводится до терминального состояния: файлы либо возвращаются на место, либо
 * операция остаётся в карантине до решения пользователя (ADR-037, ADR-048).
 */
async function runDeletionRecovery(
  logger: pino.Logger,
  composition: BackendComposition,
): Promise<void> {
  const report = await composition.deletion.runRecovery();

  if (
    report.completedOperationIds.length === 0 &&
    report.abortedOperationIds.length === 0 &&
    report.pendingOperationIds.length === 0
  ) {
    return;
  }

  logger.warn(
    {
      event: 'deletion.recovery',
      completedOperationIds: report.completedOperationIds,
      abortedOperationIds: report.abortedOperationIds,
      pendingOperationIds: report.pendingOperationIds,
    },
    'операции карантина продолжены после запуска',
  );
}

/**
 * Переносит файлы storage без владельца в карантин.
 *
 * Файл, не описанный ни одной строкой metadata, — orphan: его судьбу решает
 * оператор. Старые файлы (старше порога диагностики) переносятся в карантин
 * через обычную операцию удаления: байты не уничтожаются, операция остаётся в
 * журнале, файл можно вернуть (TC-09-10).
 *
 * Сбой переноса не мешает старту: данные принадлежат пользователю, а файл без
 * владельца не должен превращать студию в неработоспособное состояние.
 */
async function quarantineOrphanFiles(
  logger: pino.Logger,
  composition: BackendComposition,
): Promise<void> {
  const report = await composition.storageDiagnostics.scan();
  const thresholdMs = report.orphanMaxAgeHours * 60 * 60 * 1000;

  const stale = report.orphans.filter((orphan) => {
    const modifiedAt = Date.parse(orphan.modifiedAt);
    return Number.isFinite(modifiedAt) && report.checkedAt - modifiedAt >= thresholdMs;
  });

  if (stale.length === 0) {
    if (report.orphans.length > 0) {
      logger.warn(
        {
          event: 'storage.orphans_detected',
          count: report.orphans.length,
          orphanMaxAgeHours: report.orphanMaxAgeHours,
        },
        'в хранилище найдены файлы без владельца',
      );
    }
    return;
  }

  try {
    const result = await composition.deletion.quarantineOrphanFiles(
      stale.map((orphan) => ({ relativePath: orphan.relativePath })),
    );

    if (result.operations.length > 0) {
      logger.warn(
        {
          event: 'storage.orphans_quarantined',
          operationIds: result.operations.map((operation) => operation.id),
          count: result.operations.length,
        },
        'файлы без владельца перенесены в карантин',
      );
    }

    if (result.failures.length > 0) {
      logger.warn(
        {
          event: 'storage.orphans_quarantine_failed',
          failures: result.failures,
          count: result.failures.length,
        },
        'перенос части файлов без владельца в карантин не выполнен',
      );
    }
  } catch (error: unknown) {
    logger.warn(
      { event: 'storage.orphans_quarantine_failed', error },
      'перенос файлов без владельца в карантин не выполнен',
    );
  }
}

/**
 * Проверяет локальные движки производства после старта.
 *
 * Проверка идёт в фоне и не задерживает открытие студии: пользователь может
 * сразу работать, а результат проверки появится в статусе движков. Сбой
 * проверки не мешает старту — студия работает и без локальных инструментов.
 */
function probeProductionEngines(
  logger: pino.Logger,
  composition: BackendComposition,
): void {
  void composition.production.refreshEngines().catch((error: unknown) => {
    logger.warn(
      { event: 'production.engines_probe_failed', error },
      'проверка движков производства не выполнена',
    );
  });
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
