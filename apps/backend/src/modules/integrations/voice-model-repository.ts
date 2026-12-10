/**
 * Репозиторий voice-моделей.
 */
import type { CommercialUseStatus, VoiceModelProvider, VoiceModelStatus } from '@mig-studio/shared';
import type { TransactionClient, voiceModels } from '@mig-studio/database';

export type VoiceModelRecord = typeof voiceModels.$inferSelect;
export type NewVoiceModelRecord = typeof voiceModels.$inferInsert;

export interface VoiceModelListFilter {
  readonly projectId?: string;
  readonly includeGlobal?: boolean;
  readonly status?: VoiceModelStatus;
}

export interface VoiceModelRepository {
  list(executor: TransactionClient, filter: VoiceModelListFilter): VoiceModelRecord[];
  findById(executor: TransactionClient, voiceId: string): VoiceModelRecord | null;
  insert(executor: TransactionClient, record: NewVoiceModelRecord): void;
  update(
    executor: TransactionClient,
    voiceId: string,
    patch: Partial<{
      name: string;
      provider: VoiceModelProvider;
      language: string;
      version: string;
      modelFileName: string;
      voicesRootLabel: string;
      modelCardAssetId: string;
      datasetLicense: string;
      baseModel: string;
      trainingChainJson: string;
      commercialUseStatus: CommercialUseStatus;
      status: VoiceModelStatus;
      updatedAt: number;
    }>,
  ): void;
}
