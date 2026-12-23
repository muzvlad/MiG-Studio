export { createCompositionRepository } from './composition-repository.drizzle.js';
export {
  COMPOSITION_METADATA_KEY,
  type CompositionRepository,
} from './composition-repository.js';

export {
  createProductionAssetImporter,
  createProductionService,
  resolveVoiceModelPath,
  type ProductionAssetImporter,
  type ProductionAssetReader,
  type ProductionAudioDurationStore,
  type ProductionCanonicalReader,
  type ProductionEnginesStatus,
  type ProductionJobEnqueuer,
  type ProductionService,
  type ProductionServiceOptions,
  type ProductionVoiceModelReader,
} from './production-service.js';

export {
  createFfmpegAvailability,
  type FfmpegAvailabilityOptions,
  type FfmpegAvailabilityService,
  type FfmpegAvailabilityStatus,
} from './ffmpeg-availability.js';

export {
  buildRenderSnapshot,
  type RenderSnapshotContext,
  type SnapshotAssetReader,
  type SnapshotCanonicalReader,
  type SnapshotProfileReader,
  type SnapshotSettingsReader,
} from './render-snapshot.js';

export {
  inspectSceneFrame,
  type SceneFrameInspection,
  type SceneFrameInspectionResult,
} from './render-state.js';

export { computeSceneRenderFingerprint } from './render-fingerprint.js';

export {
  parseCharacterProfileDocument,
  parseAnimationClipDocument,
  collectClipRoles,
  collectClipPartIds,
  findUnsupportedClipRoles,
  findUnsupportedClipPartIds,
  inspectAnimationClipProfileCompatibility,
  assertAnimationClipFitsProfile,
  assertClipHasMotion,
  extractCharacterRoles,
  type AnimationClipProfileCompatibility,
} from './animation-resolution.js';

export {
  createVoiceGenerationService,
  type TtsEngineStatus,
  type TtsProvider,
  type VoiceGenerationOptions,
  type VoiceGenerationRequest,
  type VoiceGenerationResult,
  type VoiceGenerationService,
} from './voice-generation.js';

export {
  registerProductionRoutes,
  type ProductionRoutesOptions,
} from './production-routes.js';
