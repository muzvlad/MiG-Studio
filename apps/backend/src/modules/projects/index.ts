export {
  DEFAULT_BIBLE_METADATA,
  DEFAULT_BIBLE_SCRIPT_RULES,
  DEFAULT_BIBLE_VISUAL_STYLE,
  DEFAULT_OUTPUT_PROFILES,
  DEFAULT_PRODUCTION_SETTINGS,
} from './project-defaults.js';

export {
  createBibleRepository,
} from './bible-repository.drizzle.js';
export type { BibleRecord, BibleRepository, NewBibleRecord } from './bible-repository.js';
export { createBibleService, type BibleService, type BibleServiceOptions } from './bible-service.js';

export {
  createOutputProfileRepository,
} from './output-profile-repository.drizzle.js';
export type {
  NewOutputProfileRecord,
  OutputProfileRecord,
  OutputProfileRepository,
} from './output-profile-repository.js';
export {
  createOutputProfileService,
  type OutputProfileService,
  type OutputProfileServiceOptions,
} from './output-profile-service.js';
export {
  collectOutputProfileDiagnostics,
  type OutputProfileDiagnostic,
} from './output-profile-diagnostics.js';

export {
  createProductionSettingsRepository,
} from './production-settings-repository.drizzle.js';
export type {
  NewProductionSettingsRecord,
  ProductionSettingsRecord,
  ProductionSettingsRepository,
} from './production-settings-repository.js';
export {
  MASTER_ASPECT_RATIO,
  createProductionSettingsService,
  type ProductionSettingsService,
  type ProductionSettingsServiceOptions,
} from './production-settings-service.js';

export { createProjectRepository } from './project-repository.drizzle.js';
export type {
  NewProjectRecord,
  ProjectRecord,
  ProjectRepository,
  ProjectStatusReader,
} from './project-repository.js';
export {
  createProjectService,
  type ProjectService,
  type ProjectServiceOptions,
} from './project-service.js';
export {
  assertProjectStatus,
  readProjectStatus,
  requireActiveProject,
  requireReadableProject,
} from './project-access.js';

export {
  registerProjectRoutes,
  type ProjectRoutesOptions,
} from './project-routes.js';
