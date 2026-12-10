/**
 * Drizzle-реализация репозитория интеграций.
 */
import { asc, eq } from 'drizzle-orm';

import { integrations, type TransactionClient } from '@mig-studio/database';

import type {
  IntegrationRecord,
  IntegrationRepository,
  NewIntegrationRecord,
} from './integration-repository.js';

export function createIntegrationRepository(): IntegrationRepository {
  return {
    list(executor: TransactionClient): IntegrationRecord[] {
      return executor.select().from(integrations).orderBy(asc(integrations.displayName)).all();
    },

    findByKey(executor: TransactionClient, key: string): IntegrationRecord | null {
      return executor.select().from(integrations).where(eq(integrations.key, key)).get() ?? null;
    },

    insert(executor: TransactionClient, record: NewIntegrationRecord): void {
      executor.insert(integrations).values(record).run();
    },

    update(
      executor: TransactionClient,
      key: string,
      patch: {
        readonly status: IntegrationRecord['status'];
        readonly version: string | null;
        readonly lastCheckedAt: number | null;
        readonly detailsJson: string;
        readonly updatedAt: number;
      },
    ): void {
      executor.update(integrations).set(patch).where(eq(integrations.key, key)).run();
    },
  };
}
