/**
 * Доступ к проекту из других доменных модулей.
 *
 * Модули эпизодов, сцен и персонажей должны знать, что проект существует и не
 * архивирован (ADR-038). Им нужен только статус, поэтому зависимость узкая:
 * чтение проекта не открывает доступ к остальным его сущностям.
 *
 * Политика доступа к архивному проекту едина для всех модулей (ADR-058):
 * чтение разрешено, запись запрещена. Поэтому чтение проверяет только
 * существование проекта (`requireReadableProject`), а запись — активный
 * статус (`requireActiveProject`).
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
 * Проверяет, что проект существует и доступен для чтения.
 *
 * Архивный проект читается: архив означает «сделано, но не в работе», а не
 * «недоступно». Политика одинакова для всех модулей (ADR-058).
 */
export function requireReadableProject(
  reader: ProjectStatusReader,
  executor: TransactionClient,
  projectId: string,
): void {
  readProjectStatus(reader, executor, projectId);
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
