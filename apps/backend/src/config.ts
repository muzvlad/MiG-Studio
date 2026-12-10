/**
 * Конфигурация backend.
 *
 * Адрес прослушивания фиксирован: backend поднимается только на loopback,
 * иначе локальный API станет доступен другим устройствам в сети. Порт,
 * storage root, dev-origin и уровень логов переопределяются переменными
 * окружения из `docs/ARCHITECTURE.md` §6.4.
 *
 * Читаются только известные ключи: неизвестные переменные не влияют на
 * поведение, а некорректные значения приводят к ошибке конфигурации, а не к
 * запуску на неожиданном адресе.
 */
import { isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { LOG_LEVEL_VALUES, type LogLevel } from './infrastructure/logger.js';

export const BACKEND_HOST = '127.0.0.1';

export const DEFAULT_BACKEND_PORT = 3210;

/** Корень репозитория: storage по умолчанию лежит рядом с исходниками. */
const REPOSITORY_ROOT = fileURLToPath(new URL('../../../', import.meta.url));

/** Storage root по умолчанию — `<repo>/storage`, как у корневых скриптов. */
export const DEFAULT_STORAGE_ROOT = join(REPOSITORY_ROOT, 'storage');

/** Dev-origin по умолчанию: Vite dev server (§6.4). */
export const DEFAULT_DEV_ORIGINS = ['http://127.0.0.1:5173', 'http://localhost:5173'] as const;

/** Каталог собранного frontend по умолчанию: production-сборка отдаётся backend'ом. */
export const DEFAULT_FRONTEND_DIST = join(REPOSITORY_ROOT, 'apps', 'frontend', 'dist');

export interface BackendConfig {
  readonly host: typeof BACKEND_HOST;
  readonly port: number;
  readonly storageRoot: string;
  readonly devOrigins: readonly string[];
  readonly logLevel: LogLevel;
  /**
   * Каталог собранного frontend.
   *
   * Пустая строка — frontend не отдаётся: backend работает как API-сервер.
   * Это режим тестов и development без собранного клиента.
   */
  readonly frontendDist: string;
  /**
   * Пороги resource guard перед тяжёлой задачей.
   *
   * Значения по умолчанию — из `docs/ARCHITECTURE.md` §10.4. На машине с
   * небольшим объёмом памяти порог по умолчанию не пройти, поэтому пороги
   * настраиваются окружением.
   */
  readonly resourceGuard: {
    readonly minimumFreeDiskBytes: number;
    readonly minimumFreeMemoryBytes: number;
  };
}

/** Пороги resource guard по умолчанию: `docs/ARCHITECTURE.md` §10.4. */
export const DEFAULT_RESOURCE_GUARD_THRESHOLDS = {
  minimumFreeDiskBytes: 2 * 1024 * 1024 * 1024,
  minimumFreeMemoryBytes: 4 * 1024 * 1024 * 1024,
} as const;

/**
 * Читает конфигурацию из окружения.
 *
 * `cwd` передаётся явно, чтобы относительный `MIG_STORAGE_ROOT` разрешался от
 * каталога запуска, а тесты не зависели от текущего каталога процесса.
 */
export function loadBackendConfig(
  env: NodeJS.ProcessEnv = process.env,
  cwd: string = process.cwd(),
): BackendConfig {
  return {
    host: BACKEND_HOST,
    port: parsePort(env['MIG_BACKEND_PORT']),
    storageRoot: resolveStorageRoot(env['MIG_STORAGE_ROOT'], cwd),
    devOrigins: parseDevOrigins(env['MIG_DEV_ORIGIN']),
    logLevel: parseLogLevel(env['MIG_LOG_LEVEL']),
    frontendDist: resolveFrontendDist(env['MIG_FRONTEND_DIST'], cwd),
    resourceGuard: {
      minimumFreeDiskBytes: parseByteThreshold(
        env['MIG_MIN_FREE_DISK_BYTES'],
        DEFAULT_RESOURCE_GUARD_THRESHOLDS.minimumFreeDiskBytes,
        'MIG_MIN_FREE_DISK_BYTES',
      ),
      minimumFreeMemoryBytes: parseByteThreshold(
        env['MIG_MIN_FREE_MEMORY_BYTES'],
        DEFAULT_RESOURCE_GUARD_THRESHOLDS.minimumFreeMemoryBytes,
        'MIG_MIN_FREE_MEMORY_BYTES',
      ),
    },
  };
}

/**
 * Разбирает порог в байтах.
 *
 * Неверное значение — ошибка конфигурации: молчаливый откат к порогу по
 * умолчанию скрыл бы причину отказа тяжёлой задачи.
 */
function parseByteThreshold(
  rawValue: string | undefined,
  fallback: number,
  name: string,
): number {
  if (rawValue === undefined || rawValue.trim() === '') {
    return fallback;
  }

  const value = Number(rawValue.trim());
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${name} должен быть целым числом байт не меньше нуля`);
  }

  return value;
}

/**
 * Разбирает каталог собранного frontend.
 *
 * Пустое значение отключает раздачу: backend остаётся API-сервером. Это
 * режим тестов и development без собранного клиента. Относительный путь
 * разрешается от каталога запуска, как и остальные пути конфигурации.
 */
function resolveFrontendDist(rawDist: string | undefined, cwd: string): string {
  if (rawDist === undefined) {
    return resolve(DEFAULT_FRONTEND_DIST);
  }

  const trimmed = rawDist.trim();
  if (trimmed === '') {
    return '';
  }
  return isAbsolute(trimmed) ? resolve(trimmed) : resolve(cwd, trimmed);
}

/** Разбирает и проверяет порт. */
function parsePort(rawPort: string | undefined): number {
  if (rawPort === undefined || rawPort.trim() === '') {
    return DEFAULT_BACKEND_PORT;
  }

  const port = Number(rawPort.trim());
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error('MIG_BACKEND_PORT должен быть целым числом от 1 до 65535');
  }

  return port;
}

/**
 * Разрешает storage root.
 *
 * Относительный путь разрешается от каталога запуска, как это делает shell для
 * пользовательских путей. Абсолютный путь возвращается без изменений.
 */
function resolveStorageRoot(rawStorageRoot: string | undefined, cwd: string): string {
  if (rawStorageRoot === undefined || rawStorageRoot.trim() === '') {
    return resolve(DEFAULT_STORAGE_ROOT);
  }

  const trimmed = rawStorageRoot.trim();
  return isAbsolute(trimmed) ? resolve(trimmed) : resolve(cwd, trimmed);
}

/**
 * Разбирает список доверенных dev-origin.
 *
 * Значением считается origin без пути и завершающего слэша. Неверный формат —
 * ошибка конфигурации: молча проигнорировать origin значило бы ослабить
 * perimeter незаметно для оператора.
 */
function parseDevOrigins(rawOrigins: string | undefined): readonly string[] {
  if (rawOrigins === undefined || rawOrigins.trim() === '') {
    return DEFAULT_DEV_ORIGINS;
  }

  const origins: string[] = [];
  for (const entry of rawOrigins.split(',')) {
    const trimmed = entry.trim();
    if (trimmed === '') {
      continue;
    }

    let url: URL;
    try {
      url = new URL(trimmed);
    } catch {
      throw new Error('MIG_DEV_ORIGIN содержит некорректный origin');
    }

    const isHttp = url.protocol === 'http:' || url.protocol === 'https:';
    const isOriginOnly =
      url.pathname === '/' &&
      url.search === '' &&
      url.hash === '' &&
      url.username === '' &&
      url.password === '';

    if (!isHttp || !isOriginOnly) {
      throw new Error('MIG_DEV_ORIGIN обязан содержать только http(s)-origin без пути');
    }

    origins.push(url.origin);
  }

  if (origins.length === 0) {
    throw new Error('MIG_DEV_ORIGIN не содержит ни одного origin');
  }

  return origins;
}

/** Разбирает уровень логирования. */
function parseLogLevel(rawLevel: string | undefined): LogLevel {
  if (rawLevel === undefined || rawLevel.trim() === '') {
    return 'info';
  }

  const level = rawLevel.trim();
  if (!(LOG_LEVEL_VALUES as readonly string[]).includes(level)) {
    throw new Error(`MIG_LOG_LEVEL должен быть одним из: ${LOG_LEVEL_VALUES.join(', ')}`);
  }

  return level as LogLevel;
}
