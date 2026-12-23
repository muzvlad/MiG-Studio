/**
 * Порт реестра видеомоделей.
 *
 * Граница модуля: сервис знает про наборы файлов видеодвижка, а не про SQL.
 * Реализация живёт в `video-model-repository.drizzle.ts`.
 */
import type { TransactionClient, videoModels } from '@mig-studio/database';
import type {
  CommercialUseStatus,
  VideoModelProvider,
  VideoModelStatus,
} from '@mig-studio/shared';

/** Строка таблицы `video_models`. */
export type VideoModelRecord = typeof videoModels.$inferSelect;

/** Значения для вставки строки `video_models`. */
export type NewVideoModelRecord = typeof videoModels.$inferInsert;

/** Параметры выборки реестра видеомоделей. */
export interface VideoModelListFilter {
  readonly projectId?: string;
  /** Вместе с моделями проекта вернуть и глобальные. */
  readonly includeGlobal?: boolean;
  readonly status?: VideoModelStatus;
}

/** Порт реестра видеомоделей. */
export interface VideoModelRepository {
  list(executor: TransactionClient, filter: VideoModelListFilter): VideoModelRecord[];
  findById(executor: TransactionClient, modelId: string): VideoModelRecord | null;
  insert(executor: TransactionClient, record: NewVideoModelRecord): void;
  update(
    executor: TransactionClient,
    modelId: string,
    patch: Partial<{
      name: string;
      version: string;
      diffusionModelFileName: string;
      diffusionModelSizeBytes: number;
      diffusionModelSha256: string;
      textEncoderFileName: string;
      textEncoderSizeBytes: number;
      textEncoderSha256: string;
      vaeFileName: string;
      vaeSizeBytes: number;
      vaeSha256: string;
      licenseId: string;
      licenseSummary: string;
      sourceUrl: string;
      commercialUseStatus: CommercialUseStatus;
      status: VideoModelStatus;
      updatedAt: number;
    }>,
  ): void;
}

/** Провайдер видеомодели: в реестре только локальный ComfyUI. */
export type VideoProvider = VideoModelProvider;
