/**
 * Browser HTTP perimeter.
 *
 * Реализует таблицу решений `docs/ARCHITECTURE.md` §14.1.1 целиком и строго в
 * указанном порядке: первая не пройденная проверка определяет ответ. Хук
 * выполняется до маршрутизации, поэтому отклонённый запрос не достигает
 * обработчика, не меняет БД и не пишет `audit_logs`.
 *
 * `Sec-Fetch-Dest` не проверяется, `X-Forwarded-*` не используются, bind
 * остаётся loopback. CORS выдаётся только доверенному dev-origin и не
 * считается CSRF-защитой (§14.1 п. 8).
 */
import type { ApiErrorCode } from '@mig-studio/contracts';

import type { BackendApp } from '../backend-app.js';
import type { BackendConfig } from '../config.js';
import { ApiError } from './error-mapper.js';

/** Методы, которые обязаны проходить проверку `X-Mig-Request`. */
const MUTATING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/** Заголовки, которые разрешены в CORS-preflight доверенного dev-origin. */
const CORS_ALLOWED_HEADERS = 'accept, content-type, x-mig-request';

/** Методы, которые разрешены в CORS-preflight доверенного dev-origin. */
const CORS_ALLOWED_METHODS = 'GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS';

interface PerimeterRules {
  /** Точные значения `Host`, включая порт. */
  readonly allowedHosts: ReadonlySet<string>;
  /** Разрешённые origin приложения и dev-frontend. */
  readonly allowedOrigins: ReadonlySet<string>;
  /** Origin, для которых выдаются CORS-заголовки. */
  readonly devOrigins: ReadonlySet<string>;
}

/**
 * Собирает allowlist из конфигурации.
 *
 * `Host` обязан совпадать с адресом backend вместе с портом. Явно настроенный
 * dev-frontend добавляется в allowlist `Host` со своим собственным портом:
 * порт из allowlist'а не подставляется в записи backend. Это основная защита
 * от DNS rebinding — чужой домен остаётся в `Host` и отклоняется.
 */
export function createPerimeterRules(
  config: Pick<BackendConfig, 'port' | 'devOrigins'>,
): PerimeterRules {
  const allowedHosts = new Set<string>([
    `127.0.0.1:${config.port}`,
    `localhost:${config.port}`,
  ]);
  const allowedOrigins = new Set<string>([
    `http://127.0.0.1:${config.port}`,
    `http://localhost:${config.port}`,
  ]);
  const devOrigins = new Set<string>();

  for (const origin of config.devOrigins) {
    const url = new URL(origin);
    const port = url.port === '' ? defaultPort(url.protocol) : url.port;
    allowedHosts.add(`${url.hostname}:${port}`);
    allowedOrigins.add(url.origin);
    devOrigins.add(url.origin);
  }

  return { allowedHosts, allowedOrigins, devOrigins };
}

export function registerPerimeter(app: BackendApp, config: BackendConfig): void {
  const rules = createPerimeterRules(config);

  app.addHook('onRequest', async (request, reply) => {
    /**
     * Отклоняет запрос и фиксирует класс отказа в backend log.
     *
     * Отклонение perimeter — событие безопасности, поэтому оно попадает в лог
     * даже на уровне `warn`: без записи нельзя отличить «запрос отклонён
     * периметром» от «запрос не дошёл до студии» (TC-16-13).
     */
    function reject(code: ApiErrorCode): never {
      request.log.warn(
        { event: 'perimeter.rejected', errorCode: code, requestId: request.id },
        'запрос отклонён browser perimeter',
      );
      throw new ApiError(code);
    }

    // 1. Loopback-адрес удалённого сокета. `X-Forwarded-*` не доверяем.
    const remoteAddress = request.socket.remoteAddress;
    if (!isLoopbackAddress(remoteAddress)) {
      reject('REMOTE_ADDRESS_NOT_ALLOWED');
    }

    // 2. Host с точным портом.
    const hostHeader = readSingleHeader(request.headers.host);
    if (hostHeader.multiple || hostHeader.value === undefined) {
      reject('HOST_NOT_ALLOWED');
    }
    if (!rules.allowedHosts.has(hostHeader.value.toLowerCase())) {
      reject('HOST_NOT_ALLOWED');
    }

    // 3. Origin: `null` отклоняется всегда, значение вне allowlist — тоже.
    const originHeader = readSingleHeader(request.headers.origin);
    if (originHeader.multiple) {
      reject('ORIGIN_NOT_ALLOWED');
    }
    const origin = originHeader.value;
    if (origin === 'null') {
      reject('ORIGIN_NOT_ALLOWED');
    }
    if (origin !== undefined && !rules.allowedOrigins.has(origin)) {
      reject('ORIGIN_NOT_ALLOWED');
    }

    // 4. Fetch Metadata: cross-site допустим только для доверенного Origin.
    const fetchSite = readSingleHeader(request.headers['sec-fetch-site']).value;
    const originIsTrusted = origin !== undefined && rules.allowedOrigins.has(origin);
    if (fetchSite === 'cross-site' && !originIsTrusted) {
      reject('CROSS_SITE_REQUEST_BLOCKED');
    }

    const isMutating = MUTATING_METHODS.has(request.method);

    // 5. Навигационный POST не может изменить состояние.
    const fetchMode = readSingleHeader(request.headers['sec-fetch-mode']).value;
    if (fetchMode === 'navigate' && isMutating) {
      reject('CROSS_SITE_REQUEST_BLOCKED');
    }

    // 6-7. Custom header на изменяющих методах.
    if (isMutating) {
      const requestMarker = readSingleHeader(request.headers['x-mig-request']);
      if (requestMarker.multiple || requestMarker.value === undefined) {
        reject('CSRF_HEADER_MISSING');
      }
      if (requestMarker.value !== '1') {
        reject('CSRF_HEADER_INVALID');
      }
    }

    // CORS: только для доверенного dev-origin. Для same-origin заголовки не нужны.
    if (origin !== undefined && rules.devOrigins.has(origin)) {
      reply.header('access-control-allow-origin', origin);
      reply.header('vary', 'Origin');
    }

    if (request.method === 'OPTIONS') {
      reply.header('access-control-allow-methods', CORS_ALLOWED_METHODS);
      reply.header('access-control-allow-headers', CORS_ALLOWED_HEADERS);
      reply.code(204).send();
      return reply;
    }

    return undefined;
  });
}

interface SingleHeader {
  readonly value: string | undefined;
  readonly multiple: boolean;
}

/** Читает заголовок, который обязан иметь одно значение. */
function readSingleHeader(value: string | string[] | undefined): SingleHeader {
  if (value === undefined) {
    return { value: undefined, multiple: false };
  }
  if (Array.isArray(value)) {
    return { value: undefined, multiple: true };
  }
  return { value, multiple: false };
}

/** Проверяет, что адрес удалённого сокета — loopback. */
function isLoopbackAddress(address: string | undefined): boolean {
  return (
    address === '127.0.0.1' ||
    address === '::1' ||
    address === '::ffff:127.0.0.1'
  );
}

/** Порт по умолчанию для схемы origin. */
function defaultPort(protocol: string): string {
  return protocol === 'https:' ? '443' : '80';
}
