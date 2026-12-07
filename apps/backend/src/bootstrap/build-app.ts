/**
 * Сборка Fastify-приложения без listener.
 *
 * `buildApp` — единственная функция, которая создаёт HTTP-слой. Она не открывает
 * БД, не применяет миграции и не занимает порт: зависимости передаются явно,
 * поэтому тесты используют тот же код, что и production-запуск.
 */
import Fastify, { LogController } from 'fastify';
import type pino from 'pino';
import type { ManagedConnection } from '@mig-studio/database';

import type { BackendApp } from '../backend-app.js';
import type { BackendConfig } from '../config.js';
import { createHealthService, registerHealthRoutes } from '../modules/health/index.js';
import {
  generateRequestId,
  registerErrorHandling,
  registerPerimeter,
  registerRequestLogging,
} from '../http/index.js';
import type { Clock } from '../infrastructure/clock.js';

/** Предел тела JSON-запроса: тело больше лимита даёт `413 PAYLOAD_TOO_LARGE`. */
export const DEFAULT_JSON_BODY_LIMIT = 1024 * 1024;

export interface BuildAppOptions {
  readonly config: BackendConfig;
  readonly connection: ManagedConnection;
  readonly logger: pino.Logger;
  readonly clock: Clock;
  readonly startedAt: number;
  readonly appVersion: string;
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

  const healthService = createHealthService({
    connection: options.connection,
    clock: options.clock,
    startedAt: options.startedAt,
    version: options.appVersion,
  });
  registerHealthRoutes(app, healthService);

  return app;
}
