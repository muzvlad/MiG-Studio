/**
 * Общие базовые типы M&G Studio.
 *
 * Граница пакета (ADR-002, план §4.1): пакет не зависит от Node.js API, Fastify,
 * Drizzle и Vue. Здесь нет SQL, Zod-схем, файловых операций и доменных правил —
 * только типы и value types, которые переиспользуются всеми остальными пакетами.
 */

/**
 * Nominal-типизация значения: позволяет отличить идентификатор одного вида
 * сущности от другого на уровне типов, не меняя структуру самого значения.
 */
export type Brand<TValue, TBrand extends string> = TValue & {
  readonly __brand: TBrand;
};

export type ProjectId = Brand<string, 'ProjectId'>;
export type EpisodeId = Brand<string, 'EpisodeId'>;
export type SceneId = Brand<string, 'SceneId'>;
export type CharacterId = Brand<string, 'CharacterId'>;
export type AssetId = Brand<string, 'AssetId'>;
export type CanonicalAssetId = Brand<string, 'CanonicalAssetId'>;
export type CanonicalVersionId = Brand<string, 'CanonicalVersionId'>;
export type JobId = Brand<string, 'JobId'>;
export type JobAttemptId = Brand<string, 'JobAttemptId'>;
export type DeletionOperationId = Brand<string, 'DeletionOperationId'>;

export {
  ANIMATION_CLIP_CATEGORY_VALUES,
  ANIMATION_INTERPOLATION_VALUES,
  APPROVAL_STATUS_VALUES,
  ASSET_CATEGORY_VALUES,
  AUDIT_ENTITY_TYPE_VALUES,
  AUDIO_TRACK_KIND_VALUES,
  CAMERA_MOVEMENT_VALUES,
  CANONICAL_KIND_VALUES,
  COMMERCIAL_USE_STATUS_VALUES,
  DELETION_ENTITY_TYPE_VALUES,
  DELETION_MOVE_STATE_VALUES,
  DELETION_SCOPE_VALUES,
  DELETION_STATE_VALUES,
  EPISODE_STATUS_VALUES,
  GENERATION_MODEL_PROVIDER_VALUES,
  GENERATION_MODEL_STATUS_VALUES,
  INTEGRATION_KIND_VALUES,
  INTEGRATION_STATUS_VALUES,
  JOB_ATTEMPT_STATUS_VALUES,
  JOB_LOG_LEVEL_VALUES,
  JOB_STATUS_VALUES,
  JOB_TYPE_VALUES,
  MASTER_ASPECT_RATIO_VALUES,
  OUTPUT_PROFILE_ASPECT_RATIO_VALUES,
  OUTPUT_PROFILE_CODEC_VALUES,
  OUTPUT_PROFILE_CONTAINER_VALUES,
  OUTPUT_PROFILE_ROLE_VALUES,
  OUTPUT_PROFILE_STATUS_VALUES,
  PREFLIGHT_FINDING_CODES,
  PREFLIGHT_SEVERITIES,
  PROJECT_STATUS_VALUES,
  REFRAME_POLICY_VALUES,
  SCENE_ANIMATION_VALUES,
  SCENE_LAYER_KIND_VALUES,
  SCENE_READINESS_STATUS_VALUES,
  SCRIPT_LINE_KIND_VALUES,
  SHOT_TYPE_VALUES,
  SUBTITLE_MODE_VALUES,
  TIMELINE_TRANSITION_VALUES,
  VOICE_MODEL_PROVIDER_VALUES,
  VOICE_MODEL_STATUS_VALUES,
  VIDEO_GENERATION_MODE_VALUES,
  VIDEO_GENERATION_PROFILE_VALUES,
  VIDEO_MODEL_PROVIDER_VALUES,
  VIDEO_MODEL_STATUS_VALUES,
  VIDEO_VARIANT_DECISION_VALUES,
} from './enums.js';

export type {
  CharacterProfileBone,
  CharacterProfileBoneState,
  CharacterProfileDocument,
  CharacterProfilePart,
  CharacterProfilePartState,
  CharacterProfilePose,
  CharacterProfilePoseTransform,
  CharacterProfileRigState,
  CharacterProfileVoice,
} from './rig.js';

export {
  computeRigState,
  createEmptyCharacterProfileDocument,
  degreesToRadians,
  orderPartsByLayer,
} from './rig.js';

export type {
  BuildCharacterProfileOptions,
  CharacterManifestBone,
  CharacterManifestCharacter,
  CharacterManifestPart,
} from './character-manifest.js';

export {
  DEFAULT_MANIFEST_PARTS_DIRECTORY,
  LEGACY_MANIFEST_BONE_ROLES,
  buildCharacterProfileDocument,
  characterManifestPartPath,
  collectCharacterManifestBoneRoles,
  collectCharacterManifestIssues,
  collectCharacterManifestNotices,
  listCharacterManifestParts,
} from './character-manifest.js';

export type {
  AnimationClipDocument,
  AnimationDialogueTiming,
  AnimationKeyframe,
  AnimationSegment,
  AnimationState,
  AnimationTrack,
  AnimationTransform,
  CharacterAnimationSegment,
  DefaultAnimationSegmentsInput,
  SceneLayerMotion,
} from './animation.js';

export {
  applyCharacterTransform,
  applyPartAnimationOpacity,
  blendAnimationStates,
  buildAnimationPose,
  buildRoleByBone,
  createEmptyAnimationState,
  evaluateAnimationClip,
  evaluateCharacterState,
  evaluateSceneLayerMotion,
  findActiveSegment,
  findBoneByRole,
  findPreviousSegment,
  isAnimationRoleSupported,
  NEUTRAL_ANIMATION_TRANSFORM,
  resolveDefaultAnimationSegments,
} from './animation.js';

export type {
  AnimationClipCategory,
  AnimationInterpolation,
  ApprovalStatus,
  AssetCategory,
  AuditEntityType,
  AudioTrackKind,
  CameraMovement,
  CanonicalKind,
  CommercialUseStatus,
  DeletionEntityType,
  DeletionMoveState,
  DeletionScope,
  DeletionState,
  EpisodeStatus,
  GenerationModelProvider,
  GenerationModelStatus,
  IntegrationKind,
  IntegrationStatus,
  JobAttemptStatus,
  JobLogLevel,
  JobStatus,
  JobType,
  MasterAspectRatio,
  OutputProfileAspectRatio,
  OutputProfileCodec,
  OutputProfileContainer,
  OutputProfileRole,
  OutputProfileStatus,
  PreflightFindingCode,
  PreflightSeverity,
  ProjectStatus,
  ReframePolicy,
  SceneAnimation,
  SceneLayerKind,
  SceneReadinessStatus,
  ScriptLineKind,
  ShotType,
  SubtitleMode,
  TimelineTransition,
  VoiceModelProvider,
  VoiceModelStatus,
  VideoGenerationMode,
  VideoGenerationProfile,
  VideoModelProvider,
  VideoModelStatus,
  VideoVariantDecision,
} from './enums.js';

export type {
  ClipType,
  MotionThresholds,
  BoneMotionAnalysis,
  PartMotionAnalysis,
  ClipMotionReport,
} from './motion-validation.js';

export {
  analyzeClipMotion,
  validateClipMotion,
  validateTimelineMotion,
  DEFAULT_MOTION_THRESHOLDS,
} from './motion-validation.js';

export type {
  ScriptLineTimingInput,
  StoryboardShotTiming,
  StoryboardShotTimingInput,
} from './storyboard.js';

export {
  computeShotOverflowMs,
  computeStoryboardTiming,
  estimateDialogueDurationMs,
  estimateSpeechDurationMs,
  SPEECH_CHARS_PER_SECOND,
  SPEECH_LINE_PAUSE_MS,
  SPEECH_MIN_LINE_MS,
  sumShotDurationMs,
} from './storyboard.js';

export type {
  TimelineShotInput,
  TimelineShotTiming,
} from './timeline.js';

export {
  clampTransitionDurationMs,
  computeTimelineTiming,
  DEFAULT_TRANSITION_DURATION_MS,
  MAX_TRANSITION_DURATION_MS,
  sumTimelineDurationMs,
} from './timeline.js';
