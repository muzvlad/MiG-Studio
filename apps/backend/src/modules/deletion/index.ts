export {
  createDeletionRepository,
} from './deletion-repository.drizzle.js';
export type {
  DeletionManifestEntryRecord,
  DeletionOperationRecord,
  DeletionRepository,
  NewDeletionManifestEntryRecord,
  NewDeletionOperationRecord,
} from './deletion-repository.js';

export type {
  DeletionMetadataHandler,
  DeletionTarget,
  StoredPathUsageReader,
} from './deletion-handler.js';

export {
  assetRootPath,
  assertDeletableRoot,
  episodeRootPath,
  quarantineRootPath,
  resolveOrphanTarget,
  sceneRootPath,
  type OrphanTarget,
} from './deletion-roots.js';

export {
  createDeletionService,
  computeManifestDigest,
  isOrphanPayload,
  toManifestEntryResponse,
  toOperationResponse,
  type DeletionRecoveryReport,
  type DeletionService,
  type DeletionServiceOptions,
  type ManifestRow,
  type OrphanFileCandidate,
  type OrphanQuarantineFailure,
  type OrphanQuarantineReport,
} from './deletion-service.js';

export {
  createStorageDiagnosticsService,
  ORPHAN_MAX_AGE_HOURS,
  type OrphanStorageFile,
  type StorageDiagnosticsOptions,
  type StorageDiagnosticsReport,
  type StorageDiagnosticsService,
  type StorageOwnerReader,
} from './storage-diagnostics.js';

export {
  registerStorageDiagnosticsRoutes,
  type StorageDiagnosticsRoutesOptions,
} from './storage-diagnostics-routes.js';

export {
  registerDeletionRoutes,
  type DeletionRoutesOptions,
} from './deletion-routes.js';

export {
  createQuarantinePolicyRepository,
  QUARANTINE_POLICY_SETTING_KEY,
  type QuarantinePolicy,
  type QuarantinePolicyRepository,
} from './quarantine-policy-repository.js';
