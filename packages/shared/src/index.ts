/**
 * Общие базовые типы M&G Studio.
 *
 * Граница пакета (ADR-002, план §4.1): пакет не зависит от Node.js API, Fastify,
 * Drizzle и Vue. Здесь нет SQL, Zod-схем, файловых операций и доменных правил —
 * только типы и value types, которые переиспользуются всеми остальными пакетами.
 */

/**
 * Nominal-типизация значения: позволяет отличить идентификатор одного вида
 * сущности от другого на уровне типов, не меняя структуру самого значения.
 */
export type Brand<TValue, TBrand extends string> = TValue & {
  readonly __brand: TBrand;
};

export type ProjectId = Brand<string, 'ProjectId'>;
export type EpisodeId = Brand<string, 'EpisodeId'>;
export type SceneId = Brand<string, 'SceneId'>;
export type CharacterId = Brand<string, 'CharacterId'>;
export type AssetId = Brand<string, 'AssetId'>;
export type CanonicalAssetId = Brand<string, 'CanonicalAssetId'>;
export type CanonicalVersionId = Brand<string, 'CanonicalVersionId'>;
export type JobId = Brand<string, 'JobId'>;
export type JobAttemptId = Brand<string, 'JobAttemptId'>;
export type DeletionOperationId = Brand<string, 'DeletionOperationId'>;
