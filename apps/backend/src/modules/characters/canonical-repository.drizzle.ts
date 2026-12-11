/**
 * Реализация портов канонических материалов и их версий поверх Drizzle.
 */
import { and, desc, eq, inArray, sql } from 'drizzle-orm';

import { canonicalAssetVersions, canonicalAssets, type TransactionClient } from '@mig-studio/database';

import type {
  CanonicalAssetRecord,
  CanonicalRepository,
  CanonicalVersionRecord,
  NewCanonicalAssetRecord,
  NewCanonicalVersionRecord,
} from './canonical-repository.js';

/** Создаёт repository канонических материалов. */
export function createCanonicalRepository(): CanonicalRepository {
  return {
    insertAsset(executor: TransactionClient, record: NewCanonicalAssetRecord): void {
      executor.insert(canonicalAssets).values(record).run();
    },

    findAssetById(
      executor: TransactionClient,
      canonicalAssetId: string,
    ): CanonicalAssetRecord | null {
      const row = executor
        .select()
        .from(canonicalAssets)
        .where(eq(canonicalAssets.id, canonicalAssetId))
        .get();
      return row ?? null;
    },

    findAssetByCharacterAndKind(
      executor: TransactionClient,
      projectId: string,
      characterId: string,
      kind: CanonicalAssetRecord['kind'],
    ): CanonicalAssetRecord | null {
      const row = executor
        .select()
        .from(canonicalAssets)
        .where(
          and(
            eq(canonicalAssets.projectId, projectId),
            eq(canonicalAssets.characterId, characterId),
            eq(canonicalAssets.kind, kind),
          ),
        )
        .get();
      return row ?? null;
    },

    listAssetsByProject(
      executor: TransactionClient,
      projectId: string,
    ): CanonicalAssetRecord[] {
      return executor
        .select()
        .from(canonicalAssets)
        .where(eq(canonicalAssets.projectId, projectId))
        .orderBy(canonicalAssets.createdAt, canonicalAssets.id)
        .all();
    },

    updateAsset(
      executor: TransactionClient,
      canonicalAssetId: string,
      patch: {
        readonly name?: string;
        readonly description?: string;
        readonly updatedAt: number;
      },
    ): void {
      const values: {
        name?: string;
        description?: string;
        updatedAt: number;
      } = { updatedAt: patch.updatedAt };

      if (patch.name !== undefined) {
        values.name = patch.name;
      }
      if (patch.description !== undefined) {
        values.description = patch.description;
      }

      executor
        .update(canonicalAssets)
        .set(values)
        .where(eq(canonicalAssets.id, canonicalAssetId))
        .run();
    },

    insertVersion(executor: TransactionClient, record: NewCanonicalVersionRecord): void {
      executor.insert(canonicalAssetVersions).values(record).run();
    },

    findVersionById(
      executor: TransactionClient,
      versionId: string,
    ): CanonicalVersionRecord | null {
      const row = executor
        .select()
        .from(canonicalAssetVersions)
        .where(eq(canonicalAssetVersions.id, versionId))
        .get();
      return row ?? null;
    },

    listVersionsByAsset(
      executor: TransactionClient,
      canonicalAssetId: string,
    ): CanonicalVersionRecord[] {
      return executor
        .select()
        .from(canonicalAssetVersions)
        .where(eq(canonicalAssetVersions.canonicalAssetId, canonicalAssetId))
        .orderBy(desc(canonicalAssetVersions.versionNumber))
        .all();
    },

    listVersionsByAssets(
      executor: TransactionClient,
      canonicalAssetIds: readonly string[],
    ): Map<string, CanonicalVersionRecord[]> {
      const versionsByAsset = new Map<string, CanonicalVersionRecord[]>();
      if (canonicalAssetIds.length === 0) {
        return versionsByAsset;
      }

      const rows = executor
        .select()
        .from(canonicalAssetVersions)
        .where(inArray(canonicalAssetVersions.canonicalAssetId, [...canonicalAssetIds]))
        .orderBy(desc(canonicalAssetVersions.versionNumber))
        .all();

      for (const row of rows) {
        const bucket = versionsByAsset.get(row.canonicalAssetId);
        if (bucket === undefined) {
          versionsByAsset.set(row.canonicalAssetId, [row]);
          continue;
        }
        bucket.push(row);
      }

      return versionsByAsset;
    },

    findApprovedVersion(
      executor: TransactionClient,
      canonicalAssetId: string,
    ): CanonicalVersionRecord | null {
      const row = executor
        .select()
        .from(canonicalAssetVersions)
        .where(
          and(
            eq(canonicalAssetVersions.canonicalAssetId, canonicalAssetId),
            eq(canonicalAssetVersions.status, 'approved'),
          ),
        )
        .get();
      return row ?? null;
    },

    nextVersionNumber(executor: TransactionClient, canonicalAssetId: string): number {
      const row = executor
        .select({ max: sql<number | null>`max(${canonicalAssetVersions.versionNumber})` })
        .from(canonicalAssetVersions)
        .where(eq(canonicalAssetVersions.canonicalAssetId, canonicalAssetId))
        .get();
      return (row?.max ?? 0) + 1;
    },

    updateVersionStatus(
      executor: TransactionClient,
      versionId: string,
      expectedStatus: CanonicalVersionRecord['status'],
      nextStatus: CanonicalVersionRecord['status'],
      timestamps: {
        readonly submittedAt?: number | null;
        readonly approvedAt?: number | null;
        readonly archivedAt?: number | null;
      },
    ): boolean {
      const values: {
        status: CanonicalVersionRecord['status'];
        submittedAt?: number | null;
        approvedAt?: number | null;
        archivedAt?: number | null;
      } = { status: nextStatus };

      if (timestamps.submittedAt !== undefined) {
        values.submittedAt = timestamps.submittedAt;
      }
      if (timestamps.approvedAt !== undefined) {
        values.approvedAt = timestamps.approvedAt;
      }
      if (timestamps.archivedAt !== undefined) {
        values.archivedAt = timestamps.archivedAt;
      }

      const result = executor
        .update(canonicalAssetVersions)
        .set(values)
        .where(
          and(
            eq(canonicalAssetVersions.id, versionId),
            eq(canonicalAssetVersions.status, expectedStatus),
          ),
        )
        .run();

      return result.changes === 1;
    },

    updateVersionReplacementReason(
      executor: TransactionClient,
      versionId: string,
      replacementReason: string,
    ): void {
      executor
        .update(canonicalAssetVersions)
        .set({ replacementReason })
        .where(eq(canonicalAssetVersions.id, versionId))
        .run();
    },
  };
}
