/**
 * Реализация порта `locations` поверх Drizzle.
 */
import { and, eq, ne, sql } from 'drizzle-orm';

import { locations, type TransactionClient } from '@mig-studio/database';
import type { ApprovalStatus } from '@mig-studio/shared';

import type {
  LocationRecord,
  LocationRepository,
  NewLocationRecord,
} from './location-repository.js';

/** Создаёт repository таблицы `locations`. */
export function createLocationRepository(): LocationRepository {
  return {
    insert(executor: TransactionClient, record: NewLocationRecord): void {
      executor.insert(locations).values(record).run();
    },

    findById(executor: TransactionClient, locationId: string): LocationRecord | null {
      const row = executor
        .select()
        .from(locations)
        .where(eq(locations.id, locationId))
        .get();
      return row ?? null;
    },

    findByName(
      executor: TransactionClient,
      projectId: string,
      name: string,
    ): LocationRecord | null {
      const row = executor
        .select()
        .from(locations)
        .where(
          and(
            eq(locations.projectId, projectId),
            eq(locations.name, name),
            ne(locations.status, 'archived'),
          ),
        )
        .get();
      return row ?? null;
    },

    listByProject(executor: TransactionClient, projectId: string): LocationRecord[] {
      return executor
        .select()
        .from(locations)
        .where(eq(locations.projectId, projectId))
        .orderBy(sql`lower(${locations.name})`, sql`${locations.createdAt}`)
        .all();
    },

    findIdsByBackgroundAsset(
      executor: TransactionClient,
      assetId: string,
    ): string[] {
      return executor
        .select({ id: locations.id })
        .from(locations)
        .where(eq(locations.backgroundAssetId, assetId))
        .all()
        .map((row) => row.id);
    },

    update(
      executor: TransactionClient,
      locationId: string,
      patch: {
        readonly name?: string;
        readonly description?: string;
        readonly backgroundAssetId?: string | null;
        readonly updatedAt: number;
      },
    ): void {
      const values: {
        name?: string;
        description?: string;
        backgroundAssetId?: string | null;
        updatedAt: number;
      } = { updatedAt: patch.updatedAt };
      if (patch.name !== undefined) {
        values.name = patch.name;
      }
      if (patch.description !== undefined) {
        values.description = patch.description;
      }
      if (patch.backgroundAssetId !== undefined) {
        values.backgroundAssetId = patch.backgroundAssetId;
      }
      executor.update(locations).set(values).where(eq(locations.id, locationId)).run();
    },

    updateStatus(
      executor: TransactionClient,
      locationId: string,
      expectedStatus: ApprovalStatus,
      nextStatus: ApprovalStatus,
      updatedAt: number,
    ): boolean {
      const result = executor
        .update(locations)
        .set({ status: nextStatus, updatedAt })
        .where(and(eq(locations.id, locationId), eq(locations.status, expectedStatus)))
        .run();
      return result.changes > 0;
    },
  };
}
