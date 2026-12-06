/**
 * Общие примитивы медиапайплайна.
 *
 * Граница пакета (ADR-002, план §4.4): здесь живут файловые и медиа-инварианты,
 * общие для Asset Manager, канонических материалов, карантина и публикации
 * результатов. Пакет не зависит от HTTP-фреймворка и Vue и не знает про
 * доменные таблицы БД.
 *
 * На этапе 1 зафиксирован только тип пути: реализация `hashFile`, `hashStream`,
 * `resolveStoragePath`, `canonicalizeRelativePath`, `buildDeletionManifest`,
 * `atomicMove` и `assertNoFollow` появляется вместе с Asset Manager и
 * безопасным удалением (этапы 7–8).
 */
import type { Brand } from '@mig-studio/shared';

/**
 * Относительный путь внутри storage root.
 *
 * Абсолютные пути и выход за пределы storage root недопустимы: это отражает
 * тип, а не runtime-проверку, которая появится вместе с `resolveStoragePath`.
 */
export type StorageRelativePath = Brand<string, 'StorageRelativePath'>;
