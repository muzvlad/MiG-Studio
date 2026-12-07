/**
 * Реальное состояние backend и базы данных.
 *
 * Ответ разделяет два разных факта: «HTTP-слой приложения работает» и «база
 * данных доступна». Если база закрыта или сломана, HTTP-статус остаётся 200,
 * а `status` становится `degraded`: health-проверка не выдаёт фиктивный `ok`.
 *
 * Проверка дешёвая: `SELECT 1` и версия схемы. Полный `integrity_check` в
 * каждый запрос не входит — это диагностика, а не health. Абсолютный путь к
 * файлу БД и текст SQL наружу не выдаются.
 */
import {
  resolveAppliedSchemaVersion,
  type ManagedConnection,
} from '@mig-studio/database';
import {
  healthResponseSchema,
  versionResponseSchema,
  type HealthResponse,
  type HealthDatabaseStatus,
  type VersionResponse,
} from '@mig-studio/contracts';

import type { Clock } from '../../infrastructure/clock.js';

/** Имя сервиса в health и version. */
const SERVICE_NAME = 'mig-studio-backend';

export interface HealthServiceOptions {
  readonly connection: ManagedConnection;
  readonly clock: Clock;
  readonly startedAt: number;
  readonly version: string;
}

export interface HealthService {
  /** Снимает состояние backend и БД. */
  getHealth(): HealthResponse;
  /** Возвращает версию приложения и безопасную информацию о сборке. */
  getVersion(): VersionResponse;
}

export function createHealthService(options: HealthServiceOptions): HealthService {
  return {
    getHealth(): HealthResponse {
      const database = readDatabaseState(options.connection);
      const uptimeSeconds =
        Math.max(0, options.clock.now() - options.startedAt) / 1000;

      return healthResponseSchema.parse({
        status: database.status === 'ok' ? 'ok' : 'degraded',
        service: SERVICE_NAME,
        uptimeSeconds: Math.round(uptimeSeconds * 1000) / 1000,
        database,
      });
    },

    getVersion(): VersionResponse {
      const database = readDatabaseState(options.connection);

      return versionResponseSchema.parse({
        service: SERVICE_NAME,
        version: options.version,
        schemaVersion: database.schemaVersion,
        build: {
          nodeVersion: process.versions.node,
        },
      });
    },
  };
}

interface DatabaseState {
  readonly status: HealthDatabaseStatus;
  readonly schemaVersion: string | null;
}

/** Проверяет доступность БД, не раскрывая причину отказа наружу. */
function readDatabaseState(connection: ManagedConnection): DatabaseState {
  if (!connection.isOpen) {
    return { status: 'unavailable', schemaVersion: null };
  }

  try {
    connection.sqlite.prepare('SELECT 1 AS ok').get();
    return {
      status: 'ok',
      schemaVersion: resolveAppliedSchemaVersion(connection.sqlite),
    };
  } catch {
    return { status: 'unavailable', schemaVersion: null };
  }
}
