/**
 * Закрытые перечни значений домена (этап 2 «Data foundation», план §7.4).
 *
 * Граница пакета (ADR-002, план §4.1): здесь нет SQL, Zod-схем, файловых операций
 * и доменных правил — только value types. Перечни используются одновременно как
 * CHECK-constraints в SQLite и как TypeScript-типы колонок, поэтому список
 * значений не дублируется вручную ни в схеме, ни в слое доступа к данным.
 *
 * Источник значений: `docs/DATABASE_SCHEMA.md` §4. Список колонок, для которых
 * перечень НЕ ограничивается CHECK-constraint'ом, зафиксирован в комментариях
 * к соответствующим константам.
 */

/** Статус проекта: `projects.status` (§4.1). */
export const PROJECT_STATUS_VALUES = ['active', 'archived'] as const;
export type ProjectStatus = (typeof PROJECT_STATUS_VALUES)[number];

/**
 * Жизненный цикл материала, требующего утверждения: `characters.approval_status`
 * (§4.3), `canonical_assets.status` (§4.4), `canonical_asset_versions.status` (§4.5),
 * `assets.status` (§4.6). Один словарь на четыре колонки: значения совпадают,
 * а различать их — разные сущности, а не разные состояния.
 */
export const APPROVAL_STATUS_VALUES = ['draft', 'pending_approval', 'approved', 'archived'] as const;
export type ApprovalStatus = (typeof APPROVAL_STATUS_VALUES)[number];

/** Роль канонического материала: `canonical_assets.kind` (§4.4), `scene_canonical_references.role` (§4.11). */
export const CANONICAL_KIND_VALUES = ['model_sheet', 'turnaround', 'reference'] as const;
export type CanonicalKind = (typeof CANONICAL_KIND_VALUES)[number];

/** Категория обычного ассета: `assets.category` (§4.6). */
export const ASSET_CATEGORY_VALUES = [
  'characters',
  'character_poses',
  'character_expressions',
  'backgrounds',
  'props',
  'audio',
  'music',
  'sound_effects',
  'animations',
  'fonts',
  'other',
] as const;
export type AssetCategory = (typeof ASSET_CATEGORY_VALUES)[number];

/** Статус эпизода: `episodes.status` (§4.7). */
export const EPISODE_STATUS_VALUES = [
  'idea',
  'scripting',
  'storyboard',
  'production',
  'review',
  'completed',
  'archived',
] as const;
export type EpisodeStatus = (typeof EPISODE_STATUS_VALUES)[number];

/**
 * Роль профиля выдачи: `output_profiles.role` (§4.19).
 *
 * `episodes.primary_profile_role` и `episodes.secondary_profile_role` (§4.7) НЕ ограничены
 * CHECK-constraint'ом: документ прямо фиксирует, что роли хранятся текстом, поскольку
 * допустимый набор может расширяться, и ограничение выполняется allowlist'ом ролей в API.
 */
export const OUTPUT_PROFILE_ROLE_VALUES = ['master', 'adapted'] as const;
export type OutputProfileRole = (typeof OUTPUT_PROFILE_ROLE_VALUES)[number];

/** Соотношение сторон профиля выдачи: `output_profiles.aspect_ratio` (§4.19). */
export const OUTPUT_PROFILE_ASPECT_RATIO_VALUES = ['16:9', '9:16'] as const;
export type OutputProfileAspectRatio = (typeof OUTPUT_PROFILE_ASPECT_RATIO_VALUES)[number];

/**
 * Соотношение сторон рабочего холста: `production_settings.master_aspect_ratio` (§4.17).
 *
 * В Foundation allowlist состоит из единственного значения `16:9` (ADR-044): произвольные
 * master-форматы не проектируются, вертикальный `9:16` существует только как адаптированный
 * Output Profile.
 */
export const MASTER_ASPECT_RATIO_VALUES = ['16:9'] as const;
export type MasterAspectRatio = (typeof MASTER_ASPECT_RATIO_VALUES)[number];

/** Контейнер выдачи: `output_profiles.export_container` (§4.19). */
export const OUTPUT_PROFILE_CONTAINER_VALUES = ['mp4', 'mov', 'mkv', 'webm'] as const;
export type OutputProfileContainer = (typeof OUTPUT_PROFILE_CONTAINER_VALUES)[number];

/** Кодек выдачи: `output_profiles.codec` (§4.19). */
export const OUTPUT_PROFILE_CODEC_VALUES = ['h264', 'h265', 'vp9', 'av1'] as const;
export type OutputProfileCodec = (typeof OUTPUT_PROFILE_CODEC_VALUES)[number];

/** Статус профиля выдачи: `output_profiles.status` (§4.19). */
export const OUTPUT_PROFILE_STATUS_VALUES = ['active', 'archived'] as const;
export type OutputProfileStatus = (typeof OUTPUT_PROFILE_STATUS_VALUES)[number];

/** Режим субтитров: `output_profiles.subtitle_settings_json.mode` (§4.19). */
export const SUBTITLE_MODE_VALUES = ['none', 'burn_in', 'sidecar'] as const;
export type SubtitleMode = (typeof SUBTITLE_MODE_VALUES)[number];

/** Политика перекадрирования: `output_profiles.reframe_policy_json.policy` (§4.19). */
export const REFRAME_POLICY_VALUES = ['fit_center_safe_area', 'crop_center', 'letterbox'] as const;
export type ReframePolicy = (typeof REFRAME_POLICY_VALUES)[number];

/** Готовность сцены: `scenes.readiness_status` (§4.8). */
export const SCENE_READINESS_STATUS_VALUES = [
  'draft',
  'ready_for_assets',
  'ready_for_animation',
  'ready_for_render',
  'approved',
] as const;
export type SceneReadinessStatus = (typeof SCENE_READINESS_STATUS_VALUES)[number];

/**
 * Тип слоя композиции сцены (Stage 12).
 *
 * Слои хранятся в документе композиции сцены (`scenes.metadata_json`), а не в
 * отдельных таблицах: слой — часть описания сцены, а не самостоятельная
 * сущность.
 */
export const SCENE_LAYER_KIND_VALUES = ['background', 'character', 'prop'] as const;
export type SceneLayerKind = (typeof SCENE_LAYER_KIND_VALUES)[number];

/**
 * Шаблон анимации слоя (Stage 12).
 *
 * Шаблоны описывают движение, вычисляемое по времени кадра: `idle` — дыхание,
 * `talking` — движение во время речи, `gesture_*` — базовые жесты.
 */
export const SCENE_ANIMATION_VALUES = [
  'static',
  'idle',
  'talking',
  'gesture_wave',
  'gesture_point',
  'gesture_nod',
] as const;
export type SceneAnimation = (typeof SCENE_ANIMATION_VALUES)[number];

/**
 * Категория анимационного клипа (Stage 15).
 *
 * Категория определяет, в каких сценах клип используется по умолчанию:
 * `idle` — фоновое движение, `talk` — движение во время реплики, остальные
 * категории выбираются постановщиком вручную.
 */
export const ANIMATION_CLIP_CATEGORY_VALUES = [
  'idle',
  'walk',
  'run',
  'talk',
  'gesture',
  'emotion',
  'custom',
] as const;
export type AnimationClipCategory = (typeof ANIMATION_CLIP_CATEGORY_VALUES)[number];

/**
 * Режим интерполяции между ключевыми кадрами клипа (Stage 15).
 *
 * `linear` — плавное движение, `step` — дискретное переключение позы.
 */
export const ANIMATION_INTERPOLATION_VALUES = ['linear', 'step'] as const;
export type AnimationInterpolation = (typeof ANIMATION_INTERPOLATION_VALUES)[number];

/**
 * Тип кадра (Stage 16).
 *
 * Тип кадра — постановочная характеристика сцены: одна сцена равна одному
 * кадру, поэтому отдельной таблицы «кадр» нет.
 */
export const SHOT_TYPE_VALUES = [
  'establishing',
  'wide',
  'medium',
  'close',
  'insert',
  'over_the_shoulder',
  'two_shot',
  'pov',
] as const;
export type ShotType = (typeof SHOT_TYPE_VALUES)[number];

/**
 * Движение камеры (Stage 16).
 *
 * `static` — кадр без движения камеры; остальные значения описывают
 * постановочное движение, а не реализацию рендера.
 */
export const CAMERA_MOVEMENT_VALUES = [
  'static',
  'pan',
  'tilt',
  'dolly',
  'zoom',
  'handheld',
  'crane',
] as const;
export type CameraMovement = (typeof CAMERA_MOVEMENT_VALUES)[number];

/**
 * Вид строки сценария (Stage 16).
 *
 * `action` — описание действия в кадре, `dialogue` — реплика персонажа.
 */
export const SCRIPT_LINE_KIND_VALUES = ['action', 'dialogue'] as const;
export type ScriptLineKind = (typeof SCRIPT_LINE_KIND_VALUES)[number];

/**
 * Тип перехода между кадрами (Stage 17).
 *
 * Жёсткая склейка в перечне отсутствует: её обозначает отсутствие строки
 * перехода, а не запись с отдельным типом.
 */
export const TIMELINE_TRANSITION_VALUES = [
  'dissolve',
  'fade_to_black',
  'wipe_left',
  'wipe_right',
] as const;
export type TimelineTransition = (typeof TIMELINE_TRANSITION_VALUES)[number];

/**
 * Вид аудиодорожки эпизода (Stage 17).
 *
 * `music` — музыкальная дорожка, `sound_effects` — звуковые эффекты.
 */
export const AUDIO_TRACK_KIND_VALUES = ['music', 'sound_effects'] as const;
export type AudioTrackKind = (typeof AUDIO_TRACK_KIND_VALUES)[number];

/**
 * Код находки контроля качества (Stage 18).
 *
 * Находка — не отказ API, а описание состояния: поэтому коды находок живут
 * отдельно от кодов доменных отказов (`packages/contracts/src/errors.ts`).
 */
export const PREFLIGHT_FINDING_CODES = [
  'PREFLIGHT_SCENE_EMPTY',
  'PREFLIGHT_ASSET_INVALID',
  'PREFLIGHT_ASSET_FILE_MISSING',
  'PREFLIGHT_CANONICAL_INVALID',
  'PREFLIGHT_CHARACTER_PROFILE_INVALID',
  'PREFLIGHT_CLIP_INVALID',
  'PREFLIGHT_CLIP_STATIC',
  'PREFLIGHT_AUDIO_MISSING',
  'PREFLIGHT_AUDIO_EMPTY',
  'PREFLIGHT_DIALOGUE_OVERFLOW',
  'PREFLIGHT_SNAPSHOT_INVALID',
  'PREFLIGHT_MASTER_PROFILE_MISSING',
  'PREFLIGHT_ADAPTED_PROFILE_MISSING',
  'PREFLIGHT_SAFE_AREA_VIOLATION',
  'PREFLIGHT_RENDER_MISSING',
  'PREFLIGHT_RENDER_STALE',
  'PREFLIGHT_AUDIO_TRACK_INVALID',
] as const;
export type PreflightFindingCode = (typeof PREFLIGHT_FINDING_CODES)[number];

/**
 * Серьёзность находки контроля качества (Stage 18).
 *
 * `error` блокирует сборку эпизода, `warning` — нет.
 */
export const PREFLIGHT_SEVERITIES = ['error', 'warning'] as const;
export type PreflightSeverity = (typeof PREFLIGHT_SEVERITIES)[number];

/**
 * Статус задачи: `jobs.status` (§4.12).
 *
 * `jobs.type` НЕ ограничивается CHECK-constraint'ом: новые worker types должны
 * добавляться без изменения базовой таблицы, валидный тип проверяется registry при enqueue.
 */
export const JOB_STATUS_VALUES = ['queued', 'running', 'completed', 'failed', 'cancelled'] as const;
export type JobStatus = (typeof JOB_STATUS_VALUES)[number];

/** Уровень записи журнала: `job_logs.level` (§4.13). */
export const JOB_LOG_LEVEL_VALUES = ['debug', 'info', 'warn', 'error'] as const;
export type JobLogLevel = (typeof JOB_LOG_LEVEL_VALUES)[number];

/**
 * Тип задачи: `jobs.type` (§4.12).
 *
 * `jobs.type` НЕ ограничивается CHECK-constraint'ом: новые worker types должны
 * добавляться без изменения базовой таблицы, валидный тип проверяется registry
 * при enqueue. Перечень нужен контрактам (тело `POST /jobs`) и реестру типов
 * модуля `jobs`: расхождение между перечнем и registry проверяется тестом.
 */
export const JOB_TYPE_VALUES = [
  'generate_image',
  'generate_video',
  'generate_audio',
  'prepare_animation',
  'render_scene',
  'assemble_episode',
  'export_video',
  'quality_check',
  'diagnostic.demo',
  'diagnostic.publish',
] as const;
export type JobType = (typeof JOB_TYPE_VALUES)[number];

/**
 * Статус попытки выполнения задачи: `job_attempts.status` (§4.21).
 *
 * `publishing` — попытка захватила право на публикацию (ADR-047).
 */
export const JOB_ATTEMPT_STATUS_VALUES = [
  'assigned',
  'running',
  'publishing',
  'succeeded',
  'failed',
  'cancelled',
  'superseded',
] as const;
export type JobAttemptStatus = (typeof JOB_ATTEMPT_STATUS_VALUES)[number];

/** Вид внешнего инструмента: `integrations.kind` (§4.14). */
export const INTEGRATION_KIND_VALUES = ['ai', 'tts', 'animation', 'render', 'media'] as const;
export type IntegrationKind = (typeof INTEGRATION_KIND_VALUES)[number];

/** Состояние доступности внешнего инструмента: `integrations.status` (§4.14). */
export const INTEGRATION_STATUS_VALUES = [
  'available',
  'unavailable',
  'misconfigured',
  'error',
  'not_checked',
] as const;
export type IntegrationStatus = (typeof INTEGRATION_STATUS_VALUES)[number];

/**
 * Тип сущности в журнале действий: `audit_logs.entity_type` (§4.15).
 *
 * `audit_logs.actor` НЕ ограничивается CHECK-constraint'ом: допускается `local_user`
 * или integration key.
 */
export const AUDIT_ENTITY_TYPE_VALUES = [
  'project',
  'character',
  'canonical_asset',
  'canonical_asset_version',
  'asset',
  'episode',
  'scene',
  'job',
  'settings',
  'production_settings',
  'output_profile',
  'voice_model',
  'generation_model',
  'video_model',
  'video_variant',
  'animation_clip',
  'location',
  'episode_script',
  'deletion_operation',
] as const;
export type AuditEntityType = (typeof AUDIT_ENTITY_TYPE_VALUES)[number];

/** Провайдер TTS-модели: `voice_models.provider` (§4.18). */
export const VOICE_MODEL_PROVIDER_VALUES = ['piper'] as const;
export type VoiceModelProvider = (typeof VOICE_MODEL_PROVIDER_VALUES)[number];

/** Допустимость коммерческого использования голоса: `voice_models.commercial_use_status` (§4.18). */
export const COMMERCIAL_USE_STATUS_VALUES = ['approved', 'review_required', 'not_allowed'] as const;
export type CommercialUseStatus = (typeof COMMERCIAL_USE_STATUS_VALUES)[number];

/** Статус записи реестра голосов: `voice_models.status` (§4.18). */
export const VOICE_MODEL_STATUS_VALUES = ['draft', 'approved', 'archived'] as const;
export type VoiceModelStatus = (typeof VOICE_MODEL_STATUS_VALUES)[number];

/** Провайдер модели генерации изображений: `generation_models.provider` (§4.19). */
export const GENERATION_MODEL_PROVIDER_VALUES = ['comfyui'] as const;
export type GenerationModelProvider = (typeof GENERATION_MODEL_PROVIDER_VALUES)[number];

/** Статус записи реестра моделей генерации: `generation_models.status` (§4.19). */
export const GENERATION_MODEL_STATUS_VALUES = ['draft', 'approved', 'archived'] as const;
export type GenerationModelStatus = (typeof GENERATION_MODEL_STATUS_VALUES)[number];

/**
 * Провайдер модели локальной генерации видео: `video_models.provider` (§4.28).
 *
 * В реестре только локальный ComfyUI: студия не обращается к облачным сервисам.
 */
export const VIDEO_MODEL_PROVIDER_VALUES = ['comfyui'] as const;
export type VideoModelProvider = (typeof VIDEO_MODEL_PROVIDER_VALUES)[number];

/** Статус записи реестра видеомоделей: `video_models.status` (§4.28). */
export const VIDEO_MODEL_STATUS_VALUES = ['draft', 'approved', 'archived'] as const;
export type VideoModelStatus = (typeof VIDEO_MODEL_STATUS_VALUES)[number];

/**
 * Решение по варианту видео: `video_variants.decision` (§4.29).
 *
 * `pending` — вариант создан, но ещё не принят; решение пользователя фиксирует
 * пригодность клипа, и только принятый вариант считается пригодным материалом.
 */
export const VIDEO_VARIANT_DECISION_VALUES = ['pending', 'accepted', 'rejected'] as const;
export type VideoVariantDecision = (typeof VIDEO_VARIANT_DECISION_VALUES)[number];

/**
 * Профиль локальной генерации видео: `video_generation_profiles`.
 *
 * Профили подбираются экспериментально: `draft` — быстрый предпросмотр,
 * `production` — официальный параметр Wan 2.2 TI2V-5B, `custom` — заданные
 * пользователем значения. Значения профилей фиксируются в снимке задачи.
 */
export const VIDEO_GENERATION_PROFILE_VALUES = ['draft', 'production', 'custom'] as const;
export type VideoGenerationProfile = (typeof VIDEO_GENERATION_PROFILE_VALUES)[number];

/**
 * Режим локальной генерации видео: `video_generation_modes`.
 *
 * `i2v` — генерация по ключевому кадру, `t2v` — по текстовому описанию.
 */
export const VIDEO_GENERATION_MODE_VALUES = ['i2v', 't2v'] as const;
export type VideoGenerationMode = (typeof VIDEO_GENERATION_MODE_VALUES)[number];

/** Тип удаляемой сущности: `deletion_operations.entity_type` (§4.20). */
export const DELETION_ENTITY_TYPE_VALUES = ['asset', 'scene', 'episode'] as const;
export type DeletionEntityType = (typeof DELETION_ENTITY_TYPE_VALUES)[number];

/** Область удаления: `deletion_operations.scope` (§4.20.1). */
export const DELETION_SCOPE_VALUES = ['file', 'tree'] as const;
export type DeletionScope = (typeof DELETION_SCOPE_VALUES)[number];

/**
 * Состояние операции удаления: `deletion_operations.state` (§4.20).
 *
 * CHECK-constraint в БД НЕ выражается: allowlist контролируется сервисным слоем (ADR-048).
 * Перечень приведён здесь как value type для сервисного слоя и диагностики.
 */
export const DELETION_STATE_VALUES = [
  'prepared',
  'moving',
  'metadata_deleted',
  'restoring',
  'deleting',
  'completed',
  'restored',
  'aborted',
] as const;
export type DeletionState = (typeof DELETION_STATE_VALUES)[number];

/** Состояние записи манифеста удаления: `deletion_manifest_entries.move_state` (§4.22). */
export const DELETION_MOVE_STATE_VALUES = [
  'pending',
  'moved',
  'verified',
  'deleted',
  'restored',
  'missing',
  'failed',
] as const;
export type DeletionMoveState = (typeof DELETION_MOVE_STATE_VALUES)[number];
