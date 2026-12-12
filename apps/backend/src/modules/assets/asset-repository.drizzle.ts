/**
 * Реализация портов каталога ассетов и связей со сценами поверх Drizzle.
 */
import { and, asc, eq, inArray, like } from 'drizzle-orm';
import { sql } from 'drizzle-orm';

import { assets, sceneAssets, type TransactionClient } from '@mig-studio/database';

import {
  DEFAULT_ASSET_LIST_LIMIT,
  type AssetListFilter,
  type AssetRecord,
  type AssetRepository,
  type AssetSceneLink,
  type AssetSceneLinkRepository,
  type NewAssetRecord,
  type NewAssetSceneLink,
} from './asset-repository.js';

/** Создаёт repository таблицы `assets`. */
export function createAssetRepository(): AssetRepository {
  return {
    insert(executor: TransactionClient, record: NewAssetRecord): void {
      executor.insert(assets).values(record).run();
    },

    findById(executor: TransactionClient, assetId: string): AssetRecord | null {
      const row = executor.select().from(assets).where(eq(assets.id, assetId)).get();
      return row ?? null;
    },

    findByIds(executor: TransactionClient, assetIds: readonly string[]): AssetRecord[] {
      if (assetIds.length === 0) {
        return [];
      }
      return executor
        .select()
        .from(assets)
        .where(inArray(assets.id, [...assetIds]))
        .all();
    },

    findByChecksum(
      executor: TransactionClient,
      projectId: string,
      checksumSha256: string,
    ): AssetRecord | null {
      const row = executor
        .select()
        .from(assets)
        .where(and(eq(assets.projectId, projectId), eq(assets.checksumSha256, checksumSha256)))
        .get();
      return row ?? null;
    },

    listByProject(
      executor: TransactionClient,
      projectId: string,
      filter: AssetListFilter,
    ): AssetRecord[] {
      const conditions = [eq(assets.projectId, projectId)];

      if (filter.category !== undefined) {
        conditions.push(eq(assets.category, filter.category));
      }
      if (filter.status !== undefined) {
        conditions.push(eq(assets.status, filter.status));
      }
      if (filter.episodeId !== undefined) {
        conditions.push(eq(assets.episodeId, filter.episodeId));
      }
      if (filter.search !== undefined && filter.search !== '') {
        conditions.push(like(assets.name, `%${escapeLikePattern(filter.search)}%`));
      }

      const query = executor
        .select()
        .from(assets)
        .where(and(...conditions))
        .orderBy(asc(assets.createdAt), asc(assets.id));

      // Выборка ограничена: ответ не растёт с размером библиотеки.
      return query
        .limit(filter.limit ?? DEFAULT_ASSET_LIST_LIMIT)
        .offset(filter.offset ?? 0)
        .all();
    },

    update(
      executor: TransactionClient,
      assetId: string,
      patch: {
        readonly name?: string;
        readonly category?: AssetRecord['category'];
        readonly description?: string;
        readonly status?: AssetRecord['status'];
        readonly episodeId?: string | null;
        readonly metadataJson?: string;
        readonly updatedAt: number;
      },
    ): void {
      const values: {
        name?: string;
        category?: AssetRecord['category'];
        description?: string;
        status?: AssetRecord['status'];
        episodeId?: string | null;
        metadataJson?: string;
        updatedAt: number;
      } = { updatedAt: patch.updatedAt };

      if (patch.name !== undefined) {
        values.name = patch.name;
      }
      if (patch.category !== undefined) {
        values.category = patch.category;
      }
      if (patch.description !== undefined) {
        values.description = patch.description;
      }
      if (patch.status !== undefined) {
        values.status = patch.status;
      }
      if (patch.episodeId !== undefined) {
        values.episodeId = patch.episodeId;
      }
      if (patch.metadataJson !== undefined) {
        values.metadataJson = patch.metadataJson;
      }

      executor.update(assets).set(values).where(eq(assets.id, assetId)).run();
    },

    delete(executor: TransactionClient, assetId: string): void {
      executor.delete(assets).where(eq(assets.id, assetId)).run();
    },

    findIdsByStoredPaths(
      executor: TransactionClient,
      storedPaths: readonly string[],
      excludedAssetId: string | null,
    ): Map<string, string[]> {
      const usage = new Map<string, string[]>();
      if (storedPaths.length === 0) {
        return usage;
      }

      const rows = executor
        .select({ id: assets.id, storedPath: assets.storedPath })
        .from(assets)
        .where(inArray(assets.storedPath, [...storedPaths]))
        .all();

      for (const row of rows) {
        if (excludedAssetId !== null && row.id === excludedAssetId) {
          continue;
        }
        const existing = usage.get(row.storedPath);
        if (existing === undefined) {
          usage.set(row.storedPath, [row.id]);
        } else {
          existing.push(row.id);
        }
      }

      return usage;
    },

    findRevisionSuccessors(
      executor: TransactionClient,
      projectId: string,
      assetIds: readonly string[],
    ): Map<string, string> {
      const successors = new Map<string, string>();
      if (assetIds.length === 0) {
        return successors;
      }

      // Преемник ассета хранит ссылку на предшественника в `metadata_json`.
      // Выборка ограничена перечисленными ассетами: чтение всех ассетов
      // проекта ради одной страницы каталога не нужно.
      const rows = executor
        .select({
          id: assets.id,
          supersedesAssetId: sql<string | null>`json_extract(${assets.metadataJson}, '$.revision.supersedesAssetId')`,
        })
        .from(assets)
        .where(
          and(
            eq(assets.projectId, projectId),
            inArray(
              sql<string | null>`json_extract(${assets.metadataJson}, '$.revision.supersedesAssetId')`,
              [...assetIds],
            ),
          ),
        )
        .all();

      for (const row of rows) {
        if (row.supersedesAssetId !== null && row.supersedesAssetId !== '') {
          successors.set(row.supersedesAssetId, row.id);
        }
      }
      return successors;
    },

    listStoredPaths(executor: TransactionClient): string[] {
      return executor.select({ storedPath: assets.storedPath }).from(assets).all().map(
        (row) => row.storedPath,
      );
    },

    promoteToCanonical(
      executor: TransactionClient,
      assetId: string,
      patch: {
        readonly canonicalVersionId: string;
        readonly storedPath: string;
        readonly status: AssetRecord['status'];
        readonly updatedAt: number;
      },
    ): void {
      executor
        .update(assets)
        .set({
          isCanonical: 1,
          canonicalVersionId: patch.canonicalVersionId,
          storedPath: patch.storedPath,
          status: patch.status,
          updatedAt: patch.updatedAt,
        })
        .where(and(eq(assets.id, assetId), eq(assets.isCanonical, 0)))
        .run();
    },

    findIdByCanonicalVersion(executor: TransactionClient, versionId: string): string | null {
      const row = executor
        .select({ id: assets.id })
        .from(assets)
        .where(eq(assets.canonicalVersionId, versionId))
        .get();
      return row?.id ?? null;
    },

    findIdsByCanonicalVersions(
      executor: TransactionClient,
      versionIds: readonly string[],
    ): Map<string, string> {
      const assetIdsByVersion = new Map<string, string>();
      if (versionIds.length === 0) {
        return assetIdsByVersion;
      }

      const rows = executor
        .select({ id: assets.id, canonicalVersionId: assets.canonicalVersionId })
        .from(assets)
        .where(inArray(assets.canonicalVersionId, [...versionIds]))
        .all();

      for (const row of rows) {
        if (row.canonicalVersionId === null) {
          continue;
        }
        // Первая projection-строка выигрывает: одиночный поиск версии тоже
        // возвращает одну строку, поэтому поведение не меняется.
        if (!assetIdsByVersion.has(row.canonicalVersionId)) {
          assetIdsByVersion.set(row.canonicalVersionId, row.id);
        }
      }

      return assetIdsByVersion;
    },
  };
}

/** Создаёт repository связи ассетов со сценами. */
export function createAssetSceneLinkRepository(): AssetSceneLinkRepository {
  return {
    find(
      executor: TransactionClient,
      sceneId: string,
      assetId: string,
    ): AssetSceneLink | null {
      const row = executor
        .select()
        .from(sceneAssets)
        .where(and(eq(sceneAssets.sceneId, sceneId), eq(sceneAssets.assetId, assetId)))
        .get();
      return row ?? null;
    },

    insert(executor: TransactionClient, link: NewAssetSceneLink): void {
      executor.insert(sceneAssets).values(link).run();
    },

    delete(executor: TransactionClient, sceneId: string, assetId: string): void {
      executor
        .delete(sceneAssets)
        .where(and(eq(sceneAssets.sceneId, sceneId), eq(sceneAssets.assetId, assetId)))
        .run();
    },

    deleteByAsset(executor: TransactionClient, assetId: string): void {
      executor.delete(sceneAssets).where(eq(sceneAssets.assetId, assetId)).run();
    },

    listByAsset(executor: TransactionClient, assetId: string): AssetSceneLink[] {
      return executor.select().from(sceneAssets).where(eq(sceneAssets.assetId, assetId)).all();
    },

    listByAssets(
      executor: TransactionClient,
      assetIds: readonly string[],
    ): AssetSceneLink[] {
      if (assetIds.length === 0) {
        return [];
      }
      return executor
        .select()
        .from(sceneAssets)
        .where(inArray(sceneAssets.assetId, [...assetIds]))
        .all();
    },
  };
}

/** Экранирует специальные символы шаблона LIKE. */
function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, (character) => `\\${character}`);
}
