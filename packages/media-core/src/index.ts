/**
 * Общие примитивы медиапайплайна.
 *
 * Граница пакета (ADR-002, план §4.4): здесь живут файловые и медиа-инварианты,
 * общие для Asset Manager, канонических материалов, карантина и публикации
 * результатов. Пакет не зависит от HTTP-фреймворка и Vue и не знает про
 * доменные таблицы БД.
 *
 * Реализованы примитивы публикации результата (этап 5) — `hashFile`,
 * `hashStream`, `resolveStoragePath`, `canonicalizeRelativePath`, `atomicMove`
 * и `assertNoFollow` — и примитивы этапа 7: определение типа файла по
 * содержимому (`detectMediaType`), построение манифеста удаления
 * (`buildDeletionManifest`) и файловые операции карантина.
 */
export type { StorageRelativePath } from './storage-path.js';

export {
  hashFile,
  hashStream,
} from './hashing.js';

export {
  InvalidStoragePathError,
  assertNoFollow,
  canonicalizeRelativePath,
  compareStoragePaths,
  resolveStoragePath,
  toStorageRelativePath,
} from './paths.js';

export {
  FileOperationError,
  atomicMove,
  copyFileExclusive,
  freeSpaceBytes,
  listStorageFiles,
  pathExists,
  removeDirectory,
  removeDirectoryIfEmpty,
  removeEmptyDirectoryTree,
  removeFile,
  type StorageFileEntry,
} from './filesystem.js';

export {
  ALLOWED_MEDIA_TYPES,
  MediaTypeMismatchError,
  UnsupportedMediaTypeError,
  detectMediaType,
  mediaTypeByExtension,
  type MediaKind,
  type MediaTypeDescriptor,
} from './mime.js';

export {
  InvalidManifestRootError,
  buildDeletionManifest,
  type BuildManifestOptions,
  type BuiltManifest,
  type ManifestFileEntry,
} from './manifest.js';
