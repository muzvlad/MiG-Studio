/**
 * Публичная граница пакета `@mig-studio/database`.
 *
 * Граница пакета (ADR-002, план §4.3): здесь живут схема, миграции, DB client,
 * transaction helpers и диагностика. Бизнес-правил, HTTP и файловых операций
 * домена пакет не содержит.
 *
 * Наружу выставляется только то, что действительно нужно другим workspace:
 * внутренние файлы пакета импортировать через произвольные относительные пути
 * запрещено.
 */
export {
  DATABASE_DIRECTORY_NAME,
  DATABASE_FILE_NAME,
  STORAGE_DIRECTORIES,
  ensureStorageLayout,
  resolveDatabasePath,
  toDatabaseLabel,
  type DatabaseConfig,
} from './connection/database-config.js';

export {
  DatabaseConnectionError,
  SQLITE_PRAGMAS,
  openDatabaseConnection,
  openStorageConnection,
  type ManagedConnection,
  type OpenConnectionOptions,
} from './connection/open-connection.js';

export {
  BACKUP_DIRECTORY_NAME,
  createDatabaseBackup,
  databaseFileExists,
  type CreateDatabaseBackupOptions,
  type DatabaseBackupResult,
} from './connection/backup-database.js';

export { createDbClient, type DatabaseClient, type DatabaseSchema } from './client/create-db-client.js';

export {
  withTransaction,
  type TransactionClient,
  type TransactionExecutor,
} from './transactions/with-transaction.js';

export {
  MIGRATIONS_TABLE_NAME,
  assertMigrationsFolder,
  listAppliedMigrations,
  listMigrationTags,
  resolveAppliedSchemaVersion,
  resolveMigrationsFolder,
  runMigrations,
  type AppliedMigration,
  type RunMigrationsOptions,
} from './migrations/run-migrations.js';

export {
  collectDatabaseDiagnostics,
  type CollectDiagnosticsOptions,
  type DatabaseDiagnostics,
  type DatabasePragmaState,
  type ForeignKeyViolation,
} from './diagnostics/collect-diagnostics.js';

export {
  createTemporaryDatabase,
  type CreateTemporaryDatabaseOptions,
  type TemporaryDatabase,
} from './testing/create-temp-database.js';

export { schema, TABLE_NAMES } from './schema/index.js';

export {
  animationClips,
  appSettings,
  assets,
  auditLogs,
  canonicalAssets,
  canonicalAssetVersions,
  characters,
  characterProductionProfiles,
  characterProductionProfileVersions,
  deletionManifestEntries,
  deletionOperations,
  episodeAudioTracks,
  episodeScripts,
  episodeTransitions,
  episodes,
  generationModels,
  integrations,
  jobAttempts,
  jobLogs,
  jobs,
  locations,
  outputProfiles,
  productionSettings,
  projectBible,
  projects,
  sceneAssets,
  sceneCanonicalReferences,
  sceneCharacterProfileReferences,
  sceneCharacters,
  scenes,
  scriptLines,
  videoModels,
  videoVariants,
  voiceModels,
} from './schema/index.js';
