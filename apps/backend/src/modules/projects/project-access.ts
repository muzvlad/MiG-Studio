/**
 * Доступ к проекту из других доменных модулей.
 *
 * Модули эпизодов, сцен и персонажей должны знать, что проект существует и не
 * архивирован (ADR-038). Им нужен только статус, поэтому зависимость узкая:
 * чтение проекта не открывает доступ к остальным его сущностям.
 */
import type { ProjectStatus } from '@mig-studio/shared';
import type { TransactionClient } from '@mig-studio/database';

import { DomainError } from '../domain-error.js';
import type { ProjectStatusReader } from './project-repository.js';

/** Возвращает статус проекта или отказывает с `404`. */
export function readProjectStatus(
  reader: ProjectStatusReader,
  executor: TransactionClient,
  projectId: string,
): ProjectStatus {
  const status = reader.findStatus(executor, projectId);
  if (status === null) {
    throw new DomainError('NOT_FOUND');
  }
  return status;
}

/**
 * Проверяет, что проект доступен для изменения.
 *
 * Архивный проект доступен только для чтения: изменяющие операции отклоняются
 * `409 PROJECT_ARCHIVED`.
 */
export function requireActiveProject(
  reader: ProjectStatusReader,
  executor: TransactionClient,
  projectId: string,
): void {
  assertProjectStatus(readProjectStatus(reader, executor, projectId));
}

/** Запрещает изменяющую операцию для архивного проекта. */
export function assertProjectStatus(status: ProjectStatus): void {
  if (status === 'archived') {
    throw new DomainError('PROJECT_ARCHIVED');
  }
}
