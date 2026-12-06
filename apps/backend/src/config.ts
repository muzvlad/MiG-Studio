/**
 * Конфигурация backend.
 *
 * Порт переопределяется `MIG_BACKEND_PORT` (архитектура §10.7). Адрес
 * прослушивания фиксирован: backend поднимается только на loopback, иначе
 * локальный API станет доступен другим устройствам в сети.
 */

export const BACKEND_HOST = '127.0.0.1';

export const DEFAULT_BACKEND_PORT = 3210;

export interface BackendConfig {
  readonly host: typeof BACKEND_HOST;
  readonly port: number;
}

/**
 * Читает конфигурацию из окружения.
 *
 * Некорректный порт — ошибка конфигурации: процесс завершается с кодом `1`,
 * а не поднимается на неожиданном адресе.
 */
export function loadBackendConfig(env: NodeJS.ProcessEnv = process.env): BackendConfig {
  const rawPort = env['MIG_BACKEND_PORT'];

  if (rawPort === undefined || rawPort.trim() === '') {
    return { host: BACKEND_HOST, port: DEFAULT_BACKEND_PORT };
  }

  const port = Number(rawPort);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    throw new Error(`MIG_BACKEND_PORT должен быть целым числом от 1 до 65535, получено: ${rawPort}`);
  }

  return { host: BACKEND_HOST, port };
}
