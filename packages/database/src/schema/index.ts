/**
 * Схема базы данных M&G Studio — единственный источник правды.
 *
 * Соответствие: `docs/DATABASE_SCHEMA.md` §4 (34 таблицы, 324 колонки,
 * 53 nullable, 271 `NOT NULL`, 89 индексов, 57 внешних ключа).
 *
 * Модули сгруппированы по доменам и образуют ациклический граф зависимостей:
 * `project-scope` ← `animation-scope`/`character-scope` ← `content-scope` ←
 * `production-scope`, `deletion-scope` независимы. Порядок таблиц внутри модуля
 * и порядок внешних ключей соответствуют `docs/IMPLEMENTATION_PLAN.md` §9.2.
 */
import {
  animationClips,
} from './animation-scope.js';
import {
  canonicalAssetVersions,
  canonicalAssets,
  characterProductionProfileVersions,
  characterProductionProfiles,
  characters,
} from './character-scope.js';
import {
  assets,
  episodes,
  episodeAudioTracks,
  episodeScripts,
  episodeTransitions,
  locations,
  sceneAssets,
  sceneCanonicalReferences,
  sceneCharacterProfileReferences,
  sceneCharacters,
  scenes,
  scriptLines,
} from './content-scope.js';
import {
  deletionManifestEntries,
  deletionOperations,
} from './deletion-scope.js';
import {
  generationModels,
  jobAttempts,
  jobLogs,
  jobs,
  videoModels,
  videoVariants,
  voiceModels,
} from './production-scope.js';
import {
  appSettings,
  auditLogs,
  integrations,
  outputProfiles,
  productionSettings,
  projectBible,
  projects,
} from './project-scope.js';

export * from './project-scope.js';
export * from './animation-scope.js';
export * from './character-scope.js';
export * from './content-scope.js';
export * from './production-scope.js';
export * from './deletion-scope.js';

export {
  atLeastCheck,
  bitrateFormatCheck,
  booleanCheck,
  inListCheck,
  jsonValidCheck,
  nonNegativeCheck,
  notEarlierThanCheck,
  positiveCheck,
  positiveEvenCheck,
  rangeCheck,
  sha256LengthCheck,
  type NamedColumn,
} from './checks.js';

/**
 * Набор таблиц для relational-запросов Drizzle.
 *
 * Объект перечисляет те же таблицы, что и точечные экспорты модулей: это один
 * и тот же набор объектов, а не вторая копия схемы.
 */
export const schema = {
  appSettings,
  auditLogs,
  integrations,
  outputProfiles,
  productionSettings,
  projectBible,
  projects,
  animationClips,
  canonicalAssets,
  canonicalAssetVersions,
  characters,
  characterProductionProfiles,
  characterProductionProfileVersions,
  assets,
  episodes,
  locations,
  episodeScripts,
  episodeTransitions,
  episodeAudioTracks,
  scenes,
  sceneCharacters,
  sceneAssets,
  sceneCanonicalReferences,
  sceneCharacterProfileReferences,
  scriptLines,
  voiceModels,
  generationModels,
  videoModels,
  videoVariants,
  jobs,
  jobAttempts,
  jobLogs,
  deletionOperations,
  deletionManifestEntries,
} as const;

/** Тип набора таблиц, по которому выводятся типы запросов. */
export type DatabaseSchema = typeof schema;

/** Имена таблиц в каноническом порядке описания схемы. */
export const TABLE_NAMES = Object.keys(schema) as ReadonlyArray<keyof DatabaseSchema>;
