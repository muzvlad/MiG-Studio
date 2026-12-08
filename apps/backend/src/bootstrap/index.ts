export { readApplicationVersion } from './app-info.js';
export { buildApp, DEFAULT_JSON_BODY_LIMIT, type BuildAppOptions } from './build-app.js';
export {
  createBackendComposition,
  type BackendComposition,
  type BackendCompositionOptions,
} from './composition.js';
export {
  bootstrap,
  shutdown,
  type BackendRuntime,
  type BootstrapOptions,
} from './bootstrap.js';
