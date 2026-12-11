/**
 * Порт доступа к каноническим материалам и их версиям.
 *
 * Граница модуля (ADR-052): сервис canonical workflow знает только форму строк
 * и операции над ними; SQL и Drizzle живут в реализации порта.
 *
 * Статус `canonical_assets.status` сервис не пишет: это денормализованный кэш,
 * который пересчитывают триггеры `trg_canonical_version_*` (ADR-029).
 */
import type { ApprovalStatus, CanonicalKind } from '@mig-studio/shared';
import type { TransactionClient } from '@mig-studio/database';

/** Строка таблицы `canonical_assets`. */
export type CanonicalAssetRecord = {
  readonly id: string;
  readonly projectId: string;
  readonly characterId: string;
  readonly kind: CanonicalKind;
  readonly name: string;
  readonly description: string;
  readonly status: ApprovalStatus;
  readonly createdAt: number;
  readonly updatedAt: number;
};

/** Значения для вставки строки `canonical_assets`. */
export interface NewCanonicalAssetRecord {
  readonly id: string;
  readonly projectId: string;
  readonly characterId: string;
  readonly kind: CanonicalKind;
  readonly name: string;
  readonly description: string;
  readonly status: ApprovalStatus;
  readonly createdAt: number;
  readonly updatedAt: number;
}

/** Строка таблицы `canonical_asset_versions`. */
export type CanonicalVersionRecord = {
  readonly id: string;
  readonly canonicalAssetId: string;
  readonly versionNumber: number;
  readonly originalFilename: string;
  readonly storedPath: string;
  readonly mimeType: string;
  readonly sizeBytes: number;
  readonly checksumSha256: string;
  readonly status: ApprovalStatus;
  readonly replacementReason: string | null;
  readonly createdBy: string;
  readonly createdAt: number;
  readonly submittedAt: number | null;
  readonly approvedAt: number | null;
  readonly archivedAt: number | null;
};

/** Значения для вставки строки `canonical_asset_versions`. */
export interface NewCanonicalVersionRecord {
  readonly id: string;
  readonly canonicalAssetId: string;
  readonly versionNumber: number;
  readonly originalFilename: string;
  readonly storedPath: string;
  readonly mimeType: string;
  readonly sizeBytes: number;
  readonly checksumSha256: string;
  readonly status: ApprovalStatus;
  readonly replacementReason: string | null;
  readonly createdBy: string;
  readonly createdAt: number;
  readonly submittedAt: number | null;
  readonly approvedAt: number | null;
  readonly archivedAt: number | null;
}

/** Порт канонических материалов и их версий. */
export interface CanonicalRepository {
  /** Создаёт канонический материал. */
  insertAsset(executor: TransactionClient, record: NewCanonicalAssetRecord): void;
  /** Возвращает канонический материал или `null`. */
  findAssetById(executor: TransactionClient, canonicalAssetId: string): CanonicalAssetRecord | null;
  /**
   * Возвращает канонический материал персонажа по виду или `null`.
   *
   * Уникальный индекс `uq_canonical_assets_character_kind` допускает не более
   * одного материала каждого вида у персонажа.
   */
  findAssetByCharacterAndKind(
    executor: TransactionClient,
    projectId: string,
    characterId: string,
    kind: CanonicalKind,
  ): CanonicalAssetRecord | null;
  /** Возвращает канонические материалы проекта. */
  listAssetsByProject(executor: TransactionClient, projectId: string): CanonicalAssetRecord[];
  /** Обновляет отображаемое имя и описание канонического материала. */
  updateAsset(
    executor: TransactionClient,
    canonicalAssetId: string,
    patch: {
      readonly name?: string;
      readonly description?: string;
      readonly updatedAt: number;
    },
  ): void;

  /** Создаёт версию канонического материала. */
  insertVersion(executor: TransactionClient, record: NewCanonicalVersionRecord): void;
  /** Возвращает версию или `null`. */
  findVersionById(executor: TransactionClient, versionId: string): CanonicalVersionRecord | null;
  /** Возвращает версии канонического материала от новых к старым. */
  listVersionsByAsset(
    executor: TransactionClient,
    canonicalAssetId: string,
  ): CanonicalVersionRecord[];
  /**
   * Возвращает версии нескольких канонических материалов одним чтением.
   *
   * Ключ карты — идентификатор материала, значение — его версии от новых к
   * старым. Материал без версий в карте отсутствует.
   */
  listVersionsByAssets(
    executor: TransactionClient,
    canonicalAssetIds: readonly string[],
  ): Map<string, CanonicalVersionRecord[]>;
  /** Возвращает утверждённую версию канонического материала или `null`. */
  findApprovedVersion(
    executor: TransactionClient,
    canonicalAssetId: string,
  ): CanonicalVersionRecord | null;
  /** Возвращает следующий порядковый номер версии. */
  nextVersionNumber(executor: TransactionClient, canonicalAssetId: string): number;
  /**
   * Переводит версию в новый статус.
   *
   * `WHERE status = <ожидаемый>` делает переход условным: если статус версии
   * изменился параллельной операцией, строка не обновляется, а сервис
   * сообщает о конфликте (ADR-029).
   */
  updateVersionStatus(
    executor: TransactionClient,
    versionId: string,
    expectedStatus: ApprovalStatus,
    nextStatus: ApprovalStatus,
    timestamps: {
      readonly submittedAt?: number | null;
      readonly approvedAt?: number | null;
      readonly archivedAt?: number | null;
    },
  ): boolean;
  /**
   * Фиксирует причину замены ранее утверждённого материала.
   *
   * Поле не входит в неизменяемое содержимое версии: причина становится
   * известна в момент утверждения замены и сохраняется вместе с решением.
   */
  updateVersionReplacementReason(
    executor: TransactionClient,
    versionId: string,
    replacementReason: string,
  ): void;
}
