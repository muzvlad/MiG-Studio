/**
 * Тип относительного пути внутри storage root.
 *
 * Отдельный файл нужен, чтобы пути и хеширование не импортировали публичный
 * индекс пакета: иначе возникает циклическая зависимость модулей.
 */
import type { Brand } from '@mig-studio/shared';

/**
 * Относительный путь внутри storage root.
 *
 * Абсолютные пути и выход за пределы storage root недопустимы: это отражает
 * тип, а не runtime-проверку, которая выполняется в `resolveStoragePath`.
 */
export type StorageRelativePath = Brand<string, 'StorageRelativePath'>;
