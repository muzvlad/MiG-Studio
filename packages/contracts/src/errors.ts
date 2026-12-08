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

/** Коды ошибок, известные на этапе backend kernel и на этапе доменного ядра. */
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
  'DOMAIN_VALIDATION_FAILED',
  'CROSS_PROJECT_REFERENCE',
  'PROJECT_ARCHIVED',
  'PROJECT_ARCHIVE_BLOCKED',
  'EPISODE_NUMBER_CONFLICT',
  'EPISODE_DELETE_BLOCKED',
  'EPISODE_DELETE_NOT_ALLOWED',
  'EPISODE_DELETE_FAILED',
  'SCENE_DELETE_BLOCKED',
  'SCENE_DELETE_FAILED',
  'SCENE_ORDER_CONFLICT',
  'CHARACTER_NAME_CONFLICT',
  'OUTPUT_PROFILE_ROLE_CONFLICT',
  'OUTPUT_PROFILE_NAME_CONFLICT',
  'OUTPUT_PROFILE_MASTER_MISMATCH',
  'OUTPUT_PROFILE_ASPECT_MISMATCH',
  'OUTPUT_PROFILE_ROLE_MISSING',
  'OUTPUT_PROFILE_WRITE_FAILED',
  'MASTER_FORMAT_IMMUTABLE',
  'MASTER_ASPECT_RATIO_NOT_ALLOWED',
  'STALE_ATTEMPT_REJECTED',
  'ATTEMPT_FENCING_VIOLATION',
  'ATTEMPT_NOT_PUBLISHABLE',
  'ATTEMPT_NOT_STARTED',
  'ADAPTATION_CHECK_FAILED',
  'WORKER_PROTOCOL_MISMATCH',
  'WORKER_LOST',
  'RETRY_LIMIT_EXCEEDED',
  'RENDER_ADAPTER_UNAVAILABLE',
  'RESOURCE_GUARD_FAILED',
] as const;

export type ApiErrorCode = (typeof API_ERROR_CODE_VALUES)[number];

/**
 * HTTP-статус каждого кода.
 *
 * `VALIDATION_FAILED`, `NOT_FOUND`, `METHOD_NOT_ALLOWED` и `INTERNAL_ERROR`
 * покрывают транспортные отказы Fastify; остальные коды зафиксированы
 * документацией perimeter'а и разделом 6.3 `docs/ARCHITECTURE.md`.
 *
 * Доменные коды этапа 4 (проекты, Bible, Production Settings, Output Profiles,
 * эпизоды, сцены, персонажи) добавлены вместе с модулями, которые их вводят.
 * Коды этапа 5 (Job Manager, Worker Protocol, публикация результата) — это
 * одновременно коды отказа API и машинные коды в `jobs.error_code`: реестр
 * остаётся единственным списком известных кодов.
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
  DOMAIN_VALIDATION_FAILED: 422,
  CROSS_PROJECT_REFERENCE: 409,
  PROJECT_ARCHIVED: 409,
  PROJECT_ARCHIVE_BLOCKED: 409,
  EPISODE_NUMBER_CONFLICT: 409,
  EPISODE_DELETE_BLOCKED: 409,
  EPISODE_DELETE_NOT_ALLOWED: 409,
  EPISODE_DELETE_FAILED: 500,
  SCENE_DELETE_BLOCKED: 409,
  SCENE_DELETE_FAILED: 500,
  SCENE_ORDER_CONFLICT: 409,
  CHARACTER_NAME_CONFLICT: 409,
  OUTPUT_PROFILE_ROLE_CONFLICT: 409,
  OUTPUT_PROFILE_NAME_CONFLICT: 409,
  OUTPUT_PROFILE_MASTER_MISMATCH: 409,
  OUTPUT_PROFILE_ASPECT_MISMATCH: 409,
  OUTPUT_PROFILE_ROLE_MISSING: 409,
  OUTPUT_PROFILE_WRITE_FAILED: 500,
  MASTER_FORMAT_IMMUTABLE: 409,
  MASTER_ASPECT_RATIO_NOT_ALLOWED: 409,
  STALE_ATTEMPT_REJECTED: 409,
  ATTEMPT_FENCING_VIOLATION: 409,
  ATTEMPT_NOT_PUBLISHABLE: 409,
  ATTEMPT_NOT_STARTED: 409,
  ADAPTATION_CHECK_FAILED: 422,
  WORKER_PROTOCOL_MISMATCH: 409,
  WORKER_LOST: 409,
  RETRY_LIMIT_EXCEEDED: 409,
  RENDER_ADAPTER_UNAVAILABLE: 409,
  RESOURCE_GUARD_FAILED: 409,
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
