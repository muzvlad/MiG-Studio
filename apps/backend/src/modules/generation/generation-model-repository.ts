/**
 * Репозиторий реестра моделей генерации изображений.
 *
 * Граница модуля: сервис знает про модели, а не про SQL. Реализация живёт в
 * `generation-model-repository.drizzle.ts`.
 */
import type {
  CommercialUseStatus,
  GenerationModelProvider,
  GenerationModelStatus,
} from '@mig-studio/shared';
import type { TransactionClient, generationModels } from '@mig-studio/database';

export type GenerationModelRecord = typeof generationModels.$inferSelect;
export type NewGenerationModelRecord = typeof generationModels.$inferInsert;

/** Параметры выборки реестра моделей. */
export interface GenerationModelListFilter {
  readonly projectId?: string;
  /** Вместе с моделями проекта вернуть и глобальные. */
  readonly includeGlobal?: boolean;
  readonly status?: GenerationModelStatus;
}

/** Репозиторий реестра моделей генерации. */
export interface GenerationModelRepository {
  list(
    executor: TransactionClient,
    filter: GenerationModelListFilter,
  ): GenerationModelRecord[];
  findById(executor: TransactionClient, modelId: string): GenerationModelRecord | null;
  insert(executor: TransactionClient, record: NewGenerationModelRecord): void;
  update(
    executor: TransactionClient,
    modelId: string,
    patch: Partial<{
      name: string;
      version: string;
      modelFileName: string;
      licenseId: string;
      licenseSummary: string;
      sourceUrl: string;
      commercialUseStatus: CommercialUseStatus;
      status: GenerationModelStatus;
      updatedAt: number;
    }>,
  ): void;
}

/** Провайдер модели генерации: в реестре только локальный ComfyUI. */
export type GenerationProvider = GenerationModelProvider;
