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
  'OUTPUT_PROFILE_IN_USE',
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
  'INTEGRATION_NOT_FOUND',
  'VOICE_MODEL_DUPLICATE',
  'VOICE_MODEL_NOT_FOUND',
  'RESOURCE_GUARD_FAILED',
  'ASSET_TYPE_NOT_ALLOWED',
  'ASSET_TYPE_MISMATCH',
  'ASSET_IMPORT_LIMIT_EXCEEDED',
  'ASSET_IMPORT_FAILED',
  'ASSET_VERSION_CONFLICT',
  'DELETE_TARGET_IN_USE',
  'DELETE_ROOT_NOT_ALLOWED',
  'CANONICAL_DELETE_FORBIDDEN',
  'MANIFEST_INCONSISTENT',
  'QUARANTINE_MOVE_FAILED',
  'QUARANTINE_WRITE_FAILED',
  'DESTINATION_CHECKSUM_MISMATCH',
  'QUARANTINE_CHECKSUM_MISMATCH',
  'QUARANTINE_RESTORE_IMPOSSIBLE',
  'QUARANTINE_RESTORE_TARGET_EXISTS',
  'QUARANTINE_STATE_CHANGED',
  'FILE_IN_USE',
  'FILE_ALREADY_MISSING',
  'INSUFFICIENT_SPACE_FOR_QUARANTINE',
  'DELETION_RECOVERY_FAILED',
  'CANONICAL_ASSET_NOT_FOUND',
  'CANONICAL_VERSION_NOT_FOUND',
  'CANONICAL_ENTITY_CONFLICT',
  'CANONICAL_VERSION_ALREADY_APPROVED',
  'CANONICAL_VERSION_NOT_APPROVABLE',
  'CANONICAL_VERSION_NOT_SUBMITTABLE',
  'CANONICAL_VERSION_NOT_ARCHIVABLE',
  'CANONICAL_VERSION_NOT_RESTORABLE',
  'CANONICAL_VERSION_SUPERSEDED',
  'CANONICAL_CHECKSUM_MISMATCH',
  'CANONICAL_FILE_MISSING',
  'CANONICAL_APPROVAL_CONFLICT',
  'CANONICAL_REPLACEMENT_REASON_REQUIRED',
  'CANONICAL_REPLACEMENT_NOT_CONFIRMED',
  'CANONICAL_SOURCE_ASSET_INVALID',
  'CANONICAL_ASSET_ARCHIVE_FORBIDDEN',
  'CANONICAL_REFERENCE_INVALID',
  'CHARACTER_PROFILE_NOT_FOUND',
  'CHARACTER_PROFILE_INVALID',
  'CHARACTER_PROFILE_VERSION_IMMUTABLE',
  'CHARACTER_PROFILE_NOT_APPROVABLE',
  'CHARACTER_PROFILE_IN_USE',
  'SCENE_COMPOSITION_INVALID',
  'ANIMATION_CLIP_NOT_FOUND',
  'ANIMATION_CLIP_INVALID',
  'ANIMATION_CLIP_IMMUTABLE',
  'ANIMATION_CLIP_NOT_APPROVABLE',
  'LOCATION_NOT_FOUND',
  'LOCATION_INVALID',
  'EPISODE_SCRIPT_NOT_FOUND',
  'EPISODE_SCRIPT_IMMUTABLE',
  'EPISODE_SCRIPT_NOT_APPROVABLE',
  'SCRIPT_LINE_INVALID',
  'TIMELINE_TRANSITION_INVALID',
  'AUDIO_TRACK_INVALID',
  'ASSEMBLY_EMPTY',
  'ASSEMBLY_SCENE_RENDER_MISSING',
  'ASSEMBLY_FAILED',
  'PREFLIGHT_FAILED',
  'TTS_ENGINE_UNAVAILABLE',
  'TTS_GENERATION_FAILED',
  'RENDER_ENGINE_UNAVAILABLE',
  'RENDER_SCENE_EMPTY',
  'RENDER_SCENE_FAILED',
  'GENERATION_ENDPOINT_NOT_LOCAL',
  'GENERATION_ENDPOINT_UNAVAILABLE',
  'GENERATION_MODEL_NOT_FOUND',
  'GENERATION_MODEL_NOT_APPROVED',
  'GENERATION_MODEL_LICENSE_RESTRICTED',
  'GENERATION_MODEL_FILE_MISSING',
  'GENERATION_FAILED',
  'GENERATION_ASSET_REGISTRATION_FAILED',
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
 *
 * Коды этапа 7 (Asset Manager, карантин) описывают отказ импорта и отказ
 * workflow удаления. Коды ADR-042/ADR-046/ADR-048, перечисленные в
 * `docs/ARCHITECTURE.md` §6.3, добавлены в этот же реестр: второй список
 * кодов удаления не создаётся.
 *
 * Коды этапа 8 (canonical workflow) описывают отказ операции с канонической
 * версией: недопустимый статус, несовпадение checksum, отсутствующий файл,
 * вытесненная версия и конфликт параллельного утверждения (ADR-029).
 *
 * Код этапа 10 `CANONICAL_REFERENCE_INVALID` описывает отказ привязки сцены к
 * недопустимой канонической версии и блокировку production render по
 * архивированной или вытесненной версии (`docs/ARCHITECTURE.md` §9.4).
 *
 * Коды этапа 12 описывают отказы производственного конвейера: недопустимая
 * композиция сцены, недоступный локальный движок голоса, ошибка генерации
 * аудио, недоступный FFmpeg и пустая сцена рендера.
 *
 * Коды этапа 14 описывают отказы производственного профиля персонажа:
 * отсутствующий профиль или версия, нарушение доменных правил документа,
 * попытка изменить неизменяемую версию, недопустимый статус версии и
 * использование версии сценой (ADR-060).
 *
 * Коды этапа 15 описывают отказы анимационной библиотеки: отсутствующий клип,
 * нарушение доменных правил документа клипа, попытку изменить нечерновиковый
 * клип и недопустимый статус клипа (ADR-061).
 *
 * Коды этапа 16 описывают отказы сценария и раскадровки: отсутствующая
 * локация, недопустимый фон локации, отсутствующий сценарий, попытку изменить
 * утверждённый сценарий, недопустимый переход статуса сценария и нарушение
 * правил строки сценария (ADR-062).
 *
 * Коды этапа 17 описывают отказы монтажа: недопустимый переход между кадрами,
 * недопустимую аудиодорожку, пустой эпизод, отсутствие готовых рендеров сцен
 * и ошибку самой сборки (ADR-063).
 *
 * Код этапа 18 `PREFLIGHT_FAILED` описывает отказ сборки эпизода, который не
 * проходит контроль качества: у сцены нет материала, голоса, утверждённого
 * профиля или актуального рендера (ADR-064).
 *
 * Коды этапа 19 описывают отказы локальной генерации изображений: адрес
 * сервера вне loopback, недоступный ComfyUI, отсутствующая или неутверждённая
 * модель, ограничение лицензии, отсутствующий файл чекпойнта, сбой самой
 * генерации и сбой регистрации результата в каталоге материалов (ADR-065).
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
  OUTPUT_PROFILE_IN_USE: 409,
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
  INTEGRATION_NOT_FOUND: 404,
  VOICE_MODEL_DUPLICATE: 409,
  VOICE_MODEL_NOT_FOUND: 404,
  RESOURCE_GUARD_FAILED: 409,
  ASSET_TYPE_NOT_ALLOWED: 415,
  ASSET_TYPE_MISMATCH: 422,
  ASSET_IMPORT_LIMIT_EXCEEDED: 413,
  ASSET_IMPORT_FAILED: 500,
  ASSET_VERSION_CONFLICT: 409,
  DELETE_TARGET_IN_USE: 409,
  DELETE_ROOT_NOT_ALLOWED: 409,
  CANONICAL_DELETE_FORBIDDEN: 409,
  MANIFEST_INCONSISTENT: 409,
  QUARANTINE_MOVE_FAILED: 500,
  QUARANTINE_WRITE_FAILED: 500,
  DESTINATION_CHECKSUM_MISMATCH: 500,
  QUARANTINE_CHECKSUM_MISMATCH: 409,
  QUARANTINE_RESTORE_IMPOSSIBLE: 409,
  QUARANTINE_RESTORE_TARGET_EXISTS: 409,
  QUARANTINE_STATE_CHANGED: 409,
  FILE_IN_USE: 409,
  FILE_ALREADY_MISSING: 409,
  INSUFFICIENT_SPACE_FOR_QUARANTINE: 409,
  DELETION_RECOVERY_FAILED: 500,
  CANONICAL_ASSET_NOT_FOUND: 404,
  CANONICAL_VERSION_NOT_FOUND: 404,
  CANONICAL_ENTITY_CONFLICT: 409,
  CANONICAL_VERSION_ALREADY_APPROVED: 409,
  CANONICAL_VERSION_NOT_APPROVABLE: 409,
  CANONICAL_VERSION_NOT_SUBMITTABLE: 409,
  CANONICAL_VERSION_NOT_ARCHIVABLE: 409,
  CANONICAL_VERSION_NOT_RESTORABLE: 409,
  CANONICAL_VERSION_SUPERSEDED: 409,
  CANONICAL_CHECKSUM_MISMATCH: 409,
  CANONICAL_FILE_MISSING: 409,
  CANONICAL_APPROVAL_CONFLICT: 409,
  CANONICAL_REPLACEMENT_REASON_REQUIRED: 409,
  CANONICAL_REPLACEMENT_NOT_CONFIRMED: 409,
  CANONICAL_SOURCE_ASSET_INVALID: 409,
  CANONICAL_ASSET_ARCHIVE_FORBIDDEN: 409,
  CANONICAL_REFERENCE_INVALID: 409,
  CHARACTER_PROFILE_NOT_FOUND: 404,
  CHARACTER_PROFILE_INVALID: 422,
  CHARACTER_PROFILE_VERSION_IMMUTABLE: 409,
  CHARACTER_PROFILE_NOT_APPROVABLE: 409,
  CHARACTER_PROFILE_IN_USE: 409,
  SCENE_COMPOSITION_INVALID: 422,
  ANIMATION_CLIP_NOT_FOUND: 404,
  ANIMATION_CLIP_INVALID: 422,
  ANIMATION_CLIP_IMMUTABLE: 409,
  ANIMATION_CLIP_NOT_APPROVABLE: 409,
  LOCATION_NOT_FOUND: 404,
  LOCATION_INVALID: 422,
  EPISODE_SCRIPT_NOT_FOUND: 404,
  EPISODE_SCRIPT_IMMUTABLE: 409,
  EPISODE_SCRIPT_NOT_APPROVABLE: 409,
  SCRIPT_LINE_INVALID: 422,
  TIMELINE_TRANSITION_INVALID: 422,
  AUDIO_TRACK_INVALID: 422,
  ASSEMBLY_EMPTY: 409,
  ASSEMBLY_SCENE_RENDER_MISSING: 409,
  ASSEMBLY_FAILED: 500,
  PREFLIGHT_FAILED: 422,
  TTS_ENGINE_UNAVAILABLE: 409,
  TTS_GENERATION_FAILED: 500,
  RENDER_ENGINE_UNAVAILABLE: 409,
  RENDER_SCENE_EMPTY: 422,
  RENDER_SCENE_FAILED: 500,
  GENERATION_ENDPOINT_NOT_LOCAL: 422,
  GENERATION_ENDPOINT_UNAVAILABLE: 409,
  GENERATION_MODEL_NOT_FOUND: 404,
  GENERATION_MODEL_NOT_APPROVED: 422,
  GENERATION_MODEL_LICENSE_RESTRICTED: 422,
  GENERATION_MODEL_FILE_MISSING: 409,
  GENERATION_FAILED: 500,
  GENERATION_ASSET_REGISTRATION_FAILED: 500,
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
