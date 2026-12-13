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
  isWindowsReservedName,
  resolveStoragePath,
  toStorageRelativePath,
} from './paths.js';

export {
  canonicalJson,
  computeRenderFingerprint,
} from './render-fingerprint.js';

export {
  FileOperationError,
  atomicMove,
  copyFileExclusive,
  freeSpaceBytes,
  listStorageFiles,
  listStorageFilesAsync,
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
  type ManifestFileSystem,
  type ManifestPathStats,
} from './manifest.js';

export {
  FFMPEG_PATH_ENV,
  FFPROBE_PATH_ENV,
  LOCAL_TOOLS_DIRECTORY,
  PIPER_PATH_ENV,
  findFfmpeg,
  findFfprobe,
  findPiper,
  findPiperVoicesRoot,
  findWorkspaceRoot,
  listPiperVoiceModels,
  resolveVoiceModelPath,
  type ExternalTool,
  type VoiceModelLookup,
} from './external-tools.js';

export {
  InvalidPngError,
  NonLoopbackEndpointError,
  PNG_SIGNATURE,
  alignDimensionToMultipleOfEight,
  assertPngDimensions,
  buildTextToImageWorkflow,
  isLoopbackHostname,
  normalizeLoopbackEndpoint,
  readPngDimensions,
  type ComfyUiWorkflow,
  type ComfyUiWorkflowNode,
  type PngDimensions,
  type TextToImageWorkflowInput,
} from './image-generation.js';

export {
  COMFYUI_CHECKPOINTS_DIRECTORY,
  COMFYUI_ENDPOINT_ENV,
  COMFYUI_ENDPOINT_SETTING_KEY,
  COMFYUI_PROBE_TIMEOUT_MS,
  COMFYUI_ROOT_ENV,
  COMFYUI_ROOT_SETTING_KEY,
  DEFAULT_COMFYUI_ENDPOINT,
  assertLoopbackEndpoint,
  listComfyUiCheckpoints,
  probeComfyUi,
  readComfyUiVersion,
  resolveCheckpointPath,
  resolveComfyUiEndpoint,
  resolveComfyUiRoot,
  type ComfyUiProbeResult,
} from './comfy-ui.js';
