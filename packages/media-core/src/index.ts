/**
 * Общие примитивы медиапайплайна.
 *
 * Граница пакета (ADR-002, план §4.4): здесь живут файловые и медиа-инварианты,
 * общие для Asset Manager, канонических материалов, карантина и публикации
 * результатов. Пакет не зависит от HTTP-фреймворка и Vue и не знает про
 * доменные таблицы БД.
 *
 * Реализованы примитивы, необходимые публикации результата задачи (этап 5):
 * `hashFile`, `hashStream`, `resolveStoragePath`, `canonicalizeRelativePath`,
 * `atomicMove` и `assertNoFollow`. Построение манифеста удаления
 * (`buildDeletionManifest`) остаётся за этапом 7.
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
  resolveStoragePath,
  toStorageRelativePath,
} from './paths.js';

export { FileOperationError, atomicMove, removeDirectory } from './filesystem.js';
