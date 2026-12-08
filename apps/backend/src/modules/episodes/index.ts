export { createEpisodeAssetReferenceRepository } from './episode-asset-repository.drizzle.js';
export type { EpisodeAssetReferenceRepository } from './episode-asset-repository.js';

export { createEpisodeRepository } from './episode-repository.drizzle.js';
export type {
  EpisodeRecord,
  EpisodeRepository,
  NewEpisodeRecord,
} from './episode-repository.js';
export {
  createEpisodeService,
  type EpisodeService,
  type EpisodeServiceOptions,
} from './episode-service.js';

export { createSceneCharacterRepository } from './scene-character-repository.drizzle.js';
export type {
  NewSceneCharacterLink,
  SceneCharacterLink,
  SceneCharacterRepository,
} from './scene-character-repository.js';

export { createSceneRepository } from './scene-repository.drizzle.js';
export type {
  NewSceneRecord,
  SceneRecord,
  SceneRepository,
} from './scene-repository.js';
export {
  createSceneService,
  type SceneService,
  type SceneServiceOptions,
} from './scene-service.js';

export {
  registerEpisodeRoutes,
  type EpisodeRoutesOptions,
} from './episode-routes.js';
export {
  registerSceneRoutes,
  type SceneRoutesOptions,
} from './scene-routes.js';
