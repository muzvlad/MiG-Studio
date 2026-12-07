/**
 * Публичный интерфейс пакета контрактов.
 *
 * Граница пакета (ADR-002, план §4.2): здесь нет SQL, файловых операций и
 * серверных реализационных типов. Frontend и backend используют одни и те же
 * схемы, поэтому контракт не может разойтись с реализацией молча.
 */
export {
  healthDatabaseStatusSchema,
  healthResponseSchema,
  healthStatusSchema,
  type HealthDatabaseStatus,
  type HealthResponse,
  type HealthStatus,
} from './health.js';

export {
  API_ERROR_CODE_VALUES,
  API_ERROR_HTTP_STATUS,
  apiErrorResponseSchema,
  type ApiErrorCode,
  type ApiErrorResponse,
} from './errors.js';

export { versionResponseSchema, type VersionResponse } from './version.js';
