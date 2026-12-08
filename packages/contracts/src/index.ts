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

export {
  bibleResponseSchema,
  bibleSectionSchema,
  bibleUpdateRequestSchema,
  collectBibleSectionViolations,
  type BibleResponse,
  type BibleSection,
  type BibleSectionViolation,
  type BibleUpdateRequest,
} from './bible.js';

export {
  entityIdSchema,
  outputProfileCreateRequestSchema,
  outputProfileResponseSchema,
  outputProfileUpdateRequestSchema,
  productionSettingsResponseSchema,
  productionSettingsUpdateRequestSchema,
  projectCreateRequestSchema,
  projectResponseSchema,
  projectUpdateRequestSchema,
  reframePolicySchema,
  safeAreaSchema,
  subtitleSettingsSchema,
  type OutputProfileCreateRequest,
  type OutputProfileResponse,
  type OutputProfileUpdateRequest,
  type ProductionSettingsResponse,
  type ProductionSettingsUpdateRequest,
  type ProjectCreateRequest,
  type ProjectResponse,
  type ProjectUpdateRequest,
  type ReframePolicy,
  type SafeArea,
  type SubtitleSettings,
} from './projects.js';

export {
  characterCreateRequestSchema,
  characterResponseSchema,
  characterUpdateRequestSchema,
  episodeCreateRequestSchema,
  episodeResponseSchema,
  episodeUpdateRequestSchema,
  sceneCharacterLinkRequestSchema,
  sceneCreateRequestSchema,
  sceneResponseSchema,
  sceneUpdateRequestSchema,
  type CharacterCreateRequest,
  type CharacterResponse,
  type CharacterUpdateRequest,
  type EpisodeCreateRequest,
  type EpisodeResponse,
  type EpisodeUpdateRequest,
  type SceneCharacterLinkRequest,
  type SceneCreateRequest,
  type SceneResponse,
  type SceneUpdateRequest,
} from './content.js';
