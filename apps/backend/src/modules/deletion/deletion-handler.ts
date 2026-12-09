/**
 * Контракт обработчика metadata удаляемой сущности.
 *
 * Модуль карантина не знает, как устроены ассеты, сцены и эпизоды: он умеет
 * перемещать файлы, вести манифест и восстанавливать payload, а содержательную
 * часть удаления и восстановления metadata делегирует владельцу сущности
 * (`docs/ARCHITECTURE.md` §6.1, ADR-052).
 *
 * Обработчик объявляет корень удаляемого содержимого и снимок metadata,
 * достаточный для восстановления. Канонический workflow сюда не попадает:
 * канонические файлы удаляются отдельным privileged workflow (ADR-024).
 */
import type { TransactionClient } from '@mig-studio/database';
import type { DeletionEntityType, DeletionScope } from '@mig-studio/shared';

/** Корень удаляемого содержимого сущности. */
export interface DeletionTarget {
  /** Проект, которому принадлежит сущность. */
  readonly projectId: string;
  /** Канонический относительный путь корня удаляемого содержимого. */
  readonly rootPath: string;
  /** Область удаления: один файл или дерево каталога. */
  readonly scope: DeletionScope;
  /**
   * Относительный путь файла внутри корня.
   *
   * Заполняется только для `scope = 'file'`: состав манифеста такого удаления
   * задаётся `stored_path` сущности, а не обходом каталога.
   */
  readonly filePath?: string;
}

/** Обработчик metadata сущности, удаляемой через карантин. */
export interface DeletionMetadataHandler {
  /** Тип сущности, обслуживаемый обработчиком. */
  readonly entityType: DeletionEntityType;
  /** Возвращает корень удаляемого содержимого. */
  resolveTarget(executor: TransactionClient, entityId: string): DeletionTarget;
  /**
   * Выполняет проверки перед удалением.
   *
   * Ошибки блокировки (занятая сущность, активные задачи, canonical linkage)
   * выражаются `DomainError`: операция не создаётся, файлы не трогаются.
   */
  preflight(executor: TransactionClient, entityId: string): void;
  /** Удаляет metadata сущности и возвращает снимок для восстановления. */
  deleteMetadata(executor: TransactionClient, entityId: string): unknown;
  /**
   * Возвращает человекочитаемую подпись удалённой сущности.
   *
   * Подпись показывается в журнале карантина: оператор должен видеть, что
   * удалено, а не только идентификатор. Значение выводится из снимка
   * metadata, поэтому не зависит от состояния удалённой сущности.
   */
  describe(snapshot: unknown): string;
  /** Восстанавливает metadata сущности из снимка. */
  restoreMetadata(executor: TransactionClient, snapshot: unknown): void;
}

/**
 * Порт чтения использования файлов другими сущностями.
 *
 * Если файл из удаляемого дерева указан в `stored_path` другой живой сущности,
 * удаление отклоняется с `409 DELETE_TARGET_IN_USE` (ADR-042).
 */
export interface StoredPathUsageReader {
  /**
   * Возвращает идентификаторы ассетов, ссылающихся на перечисленные пути.
   *
   * Ключ карты — путь, значение — идентификаторы ассетов.
   */
  findAssetIdsByStoredPaths(
    executor: TransactionClient,
    storedPaths: readonly string[],
    excludedAssetId: string | null,
  ): Map<string, string[]>;
}
