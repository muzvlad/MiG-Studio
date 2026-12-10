/**
 * Репозиторий интеграций.
 */
import type { IntegrationStatus } from '@mig-studio/shared';
import type { TransactionClient, integrations } from '@mig-studio/database';

export type IntegrationRecord = typeof integrations.$inferSelect;
export type NewIntegrationRecord = typeof integrations.$inferInsert;

export interface IntegrationRepository {
  list(executor: TransactionClient): IntegrationRecord[];
  findByKey(executor: TransactionClient, key: string): IntegrationRecord | null;
  insert(executor: TransactionClient, record: NewIntegrationRecord): void;
  update(
    executor: TransactionClient,
    key: string,
    patch: {
      readonly status: IntegrationStatus;
      readonly version: string | null;
      readonly lastCheckedAt: number | null;
      readonly detailsJson: string;
      readonly updatedAt: number;
    },
  ): void;
}
