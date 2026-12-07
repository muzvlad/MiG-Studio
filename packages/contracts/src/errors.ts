/**
 * Единый реестр кодов ошибок API и конверт ответа об ошибке.
 *
 * Источник: `docs/ARCHITECTURE.md` §6.3 (формат ошибки) и §14.2 (ответы
 * perimeter'а). Реестр живёт в контрактах, а не в backend: frontend, backend и
 * тесты используют один список кодов, поэтому второй реестр не появляется.
 *
 * Доменные коды (проекты, ассеты, canonical workflow, карантин) добавляются в
 * этот же список вместе с модулем, который их вводит.
 */
import { z } from 'zod';

/** Коды ошибок, известные на этапе backend kernel. */
export const API_ERROR_CODE_VALUES = [
  'REMOTE_ADDRESS_NOT_ALLOWED',
  'HOST_NOT_ALLOWED',
  'ORIGIN_NOT_ALLOWED',
  'CROSS_SITE_REQUEST_BLOCKED',
  'CSRF_HEADER_MISSING',
  'CSRF_HEADER_INVALID',
  'PATH_OUTSIDE_STORAGE_ROOT',
  'PAYLOAD_TOO_LARGE',
  'VALIDATION_FAILED',
  'NOT_FOUND',
  'METHOD_NOT_ALLOWED',
  'INTERNAL_ERROR',
] as const;

export type ApiErrorCode = (typeof API_ERROR_CODE_VALUES)[number];

/**
 * HTTP-статус каждого кода.
 *
 * `VALIDATION_FAILED`, `NOT_FOUND`, `METHOD_NOT_ALLOWED` и `INTERNAL_ERROR`
 * покрывают транспортные отказы Fastify; остальные коды зафиксированы
 * документацией perimeter'а.
 */
export const API_ERROR_HTTP_STATUS: Readonly<Record<ApiErrorCode, number>> = {
  REMOTE_ADDRESS_NOT_ALLOWED: 403,
  HOST_NOT_ALLOWED: 403,
  ORIGIN_NOT_ALLOWED: 403,
  CROSS_SITE_REQUEST_BLOCKED: 403,
  CSRF_HEADER_MISSING: 403,
  CSRF_HEADER_INVALID: 403,
  PATH_OUTSIDE_STORAGE_ROOT: 400,
  PAYLOAD_TOO_LARGE: 413,
  VALIDATION_FAILED: 400,
  NOT_FOUND: 404,
  METHOD_NOT_ALLOWED: 405,
  INTERNAL_ERROR: 500,
};

/**
 * Конверт ошибки §6.3.
 *
 * `details` — только безопасные машинные данные: без stack trace, SQL,
 * абсолютных путей и секретов. `requestId` обязателен, чтобы ответ можно было
 * сопоставить с записью в логе.
 */
export const apiErrorResponseSchema = z.object({
  error: z.object({
    code: z.enum(API_ERROR_CODE_VALUES),
    message: z.string().min(1),
    details: z.record(z.string(), z.unknown()).optional(),
    requestId: z.string().min(1),
  }),
});

export type ApiErrorResponse = z.infer<typeof apiErrorResponseSchema>;
