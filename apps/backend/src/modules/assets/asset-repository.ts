/**
 * Порт доступа к каталогу ассетов и их связям со сценами.
 *
 * Граница модуля (ADR-052): сервис ассетов знает только форму строк и операции
 * над ними; SQL и Drizzle живут в реализации порта.
 */
import type { AssetCategory, ApprovalStatus } from '@mig-studio/shared';
import type { TransactionClient } from '@mig-studio/database';

/** Строка таблицы `assets`. */
export type AssetRecord = {
  readonly id: string;
  readonly projectId: string;
  readonly episodeId: string | null;
  readonly canonicalVersionId: string | null;
  readonly name: string;
  readonly category: AssetCategory;
  readonly description: string;
  readonly storedPath: string;
  readonly mimeType: string;
  readonly sizeBytes: number;
  readonly checksumSha256: string;
  readonly status: ApprovalStatus;
  readonly isCanonical: number;
  readonly metadataJson: string;
  readonly createdAt: number;
  readonly updatedAt: number;
};

/** Значения для вставки строки `assets`. */
export interface NewAssetRecord {
  readonly id: string;
  readonly projectId: string;
  readonly episodeId: string | null;
  readonly canonicalVersionId: string | null;
  readonly name: string;
  readonly category: AssetCategory;
  readonly description: string;
  readonly storedPath: string;
  readonly mimeType: string;
  readonly sizeBytes: number;
  readonly checksumSha256: string;
  readonly status: ApprovalStatus;
  readonly isCanonical: number;
  readonly metadataJson: string;
  readonly createdAt: number;
  readonly updatedAt: number;
}

/** Фильтры выборки ассетов проекта. */
export interface AssetListFilter {
  readonly category?: AssetCategory;
  readonly status?: ApprovalStatus;
  readonly episodeId?: string;
  readonly search?: string;
}

/** Связь ассета со сценой. */
export interface AssetSceneLink {
  readonly projectId: string;
  readonly sceneId: string;
  readonly assetId: string;
  readonly purpose: string | null;
  readonly createdAt: number;
}

/** Значения для вставки связи ассета со сценой. */
export interface NewAssetSceneLink {
  readonly projectId: string;
  readonly sceneId: string;
  readonly assetId: string;
  readonly purpose: string | null;
  readonly createdAt: number;
}

/** Порт каталога ассетов. */
export interface AssetRepository {
  /** Создаёт ассет. */
  insert(executor: TransactionClient, record: NewAssetRecord): void;
  /** Возвращает ассет или `null`. */
  findById(executor: TransactionClient, assetId: string): AssetRecord | null;
  /** Возвращает ассет проекта с указанным checksum или `null`. */
  findByChecksum(
    executor: TransactionClient,
    projectId: string,
    checksumSha256: string,
  ): AssetRecord | null;
  /** Возвращает ассеты проекта с учётом фильтров. */
  listByProject(
    executor: TransactionClient,
    projectId: string,
    filter: AssetListFilter,
  ): AssetRecord[];
  /** Обновляет ассет. */
  update(
    executor: TransactionClient,
    assetId: string,
    patch: {
      readonly name?: string;
      readonly category?: AssetCategory;
      readonly description?: string;
      readonly status?: ApprovalStatus;
      readonly episodeId?: string | null;
      readonly metadataJson?: string;
      readonly updatedAt: number;
    },
  ): void;
  /** Удаляет ассет. */
  delete(executor: TransactionClient, assetId: string): void;
  /**
   * Возвращает идентификаторы ассетов, ссылающихся на перечисленные пути.
   *
   * Используется preflight карантина: файл, на который ссылается другая живая
   * сущность, удалять нельзя (ADR-042).
   */
  findIdsByStoredPaths(
    executor: TransactionClient,
    storedPaths: readonly string[],
    excludedAssetId: string | null,
  ): Map<string, string[]>;
  /**
   * Возвращает связи ревизий проекта: предшественник → преемник.
   *
   * Ревизия обычного ассета хранится в `assets.metadata_json`: отдельной
   * таблицы для неё нет, поэтому связь собирается чтением метаданных.
   */
  findRevisionLinks(
    executor: TransactionClient,
    projectId: string,
  ): Map<string, string>;
  /**
   * Возвращает пути файлов всех ассетов студии.
   *
   * Используется диагностикой хранилища: файл, не указанный ни в одном
   * `stored_path`, не имеет владельца (TC-09-10).
   */
  listStoredPaths(executor: TransactionClient): string[];
  /**
   * Переводит ассет в projection-строку канонической версии.
   *
   * Перевод выполняется один раз и только для обычного ассета: содержимое
   * (checksum, MIME, размер) не меняется, меняется только ссылка на
   * каноническую версию и путь файла. Повторный перевод или попытка изменить
   * содержимое projection-строки отклоняются базой данных
   * (`trg_canonical_projection_content_immutable`).
   */
  promoteToCanonical(
    executor: TransactionClient,
    assetId: string,
    patch: {
      readonly canonicalVersionId: string;
      readonly storedPath: string;
      readonly status: ApprovalStatus;
      readonly updatedAt: number;
    },
  ): void;
  /**
   * Возвращает идентификатор projection-строки версии или `null`.
   *
   * Связь двусторонняя: строка `assets` хранит `canonical_version_id`, а версия
   * хранит путь и checksum того же файла.
   */
  findIdByCanonicalVersion(executor: TransactionClient, versionId: string): string | null;
}

/** Порт связи ассетов со сценами. */
export interface AssetSceneLinkRepository {
  /** Возвращает связь или `null`. */
  find(
    executor: TransactionClient,
    sceneId: string,
    assetId: string,
  ): AssetSceneLink | null;
  /** Создаёт связь. */
  insert(executor: TransactionClient, link: NewAssetSceneLink): void;
  /** Удаляет связь. */
  delete(executor: TransactionClient, sceneId: string, assetId: string): void;
  /** Удаляет все связи ассета. */
  deleteByAsset(executor: TransactionClient, assetId: string): void;
  /** Возвращает связи ассета. */
  listByAsset(executor: TransactionClient, assetId: string): AssetSceneLink[];
}
