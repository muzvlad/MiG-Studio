/**
 * Файловые операции публикации: атомарное перемещение и no-follow.
 *
 * Граница пакета (ADR-002, план §4.4): это единственное место, где backend
 * перемещает файлы результата. Перемещение выполняется rename в пределах
 * одного тома; существующий файл не перезаписывается — иначе результат
 * другой попытки был бы уничтожен (ADR-047).
 */
import { existsSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { dirname } from 'node:path';

import { assertNoFollow } from './paths.js';

/** Ошибка файловой операции публикации. */
export class FileOperationError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'FileOperationError';
  }
}

/**
 * Перемещает файл атомарно.
 *
 * Исходный и целевой пути должны находиться на одном томе: `rename` иначе
 * завершится ошибкой `EXDEV`. Целевой файл не перезаписывается — это
 * гарантия того, что результат другой попытки не будет уничтожен.
 */
export function atomicMove(source: string, destination: string): void {
  assertNoFollow(source);
  assertNoFollow(destination);

  if (!existsSync(source)) {
    throw new FileOperationError('исходный файл не найден');
  }
  if (existsSync(destination)) {
    throw new FileOperationError('целевой файл уже существует');
  }

  mkdirSync(dirname(destination), { recursive: true });

  try {
    renameSync(source, destination);
  } catch (error: unknown) {
    throw new FileOperationError('перемещение файла не выполнено', { cause: error });
  }
}

/**
 * Удаляет каталог с его содержимым.
 *
 * Используется для temp-каталога попытки: незавершённые файлы не переиспользуются
 * следующей попыткой (ADR-034, §10.5.6).
 */
export function removeDirectory(directory: string): void {
  rmSync(directory, { recursive: true, force: true });
}
