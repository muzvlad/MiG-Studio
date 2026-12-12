/**
 * Публичная граница модуля монтажа и сборки эпизода.
 */
export {
  createEpisodeAudioTrackRepository,
  createEpisodeTransitionRepository,
} from './assembly-repository.drizzle.js';
export type {
  EpisodeAudioTrackRecord,
  EpisodeAudioTrackRepository,
  EpisodeTransitionRecord,
  EpisodeTransitionRepository,
  NewEpisodeAudioTrackRecord,
  NewEpisodeTransitionRecord,
} from './assembly-repository.js';
export {
  createAssemblyService,
  PREVIEW_HEIGHT,
  PREVIEW_WIDTH,
  type AssemblyAssetReader,
  type AssemblyCharacterReader,
  type AssemblyCompositionReader,
  type AssemblyEpisodeReader,
  type AssemblyJobEnqueuer,
  type AssemblyProfileReader,
  type AssemblySceneCharacterReader,
  type AssemblySceneReader,
  type AssemblyService,
  type AssemblyServiceOptions,
  type AssemblySettingsReader,
  type SceneRenderEnqueuer,
  type SceneRenderReader,
  type SceneRenderCandidate,
} from './assembly-service.js';
export { registerAssemblyRoutes, type AssemblyRoutesOptions } from './assembly-routes.js';
export { createSceneRenderReader } from './scene-render-reader.js';
