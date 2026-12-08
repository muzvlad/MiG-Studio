/**
 * Реализация порта `projects` поверх Drizzle.
 *
 * Реализация живёт рядом с модулем-потребителем (ADR-052): пакет
 * `@mig-studio/database` остаётся слоем хранения без доменных правил.
 */
import { asc, eq } from 'drizzle-orm';

import { projects, type TransactionClient } from '@mig-studio/database';

import type {
  NewProjectRecord,
  ProjectRecord,
  ProjectRepository,
} from './project-repository.js';

/** Создаёт repository таблицы `projects`. */
export function createProjectRepository(): ProjectRepository {
  return {
    insert(executor: TransactionClient, record: NewProjectRecord): void {
      executor.insert(projects).values(record).run();
    },

    findById(executor: TransactionClient, projectId: string): ProjectRecord | null {
      const row = executor
        .select()
        .from(projects)
        .where(eq(projects.id, projectId))
        .get();
      return row ?? null;
    },

    findStatus(executor: TransactionClient, projectId: string) {
      const row = executor
        .select({ status: projects.status })
        .from(projects)
        .where(eq(projects.id, projectId))
        .get();
      return row?.status ?? null;
    },

    list(executor: TransactionClient): ProjectRecord[] {
      return executor.select().from(projects).orderBy(asc(projects.updatedAt)).all();
    },

    update(
      executor: TransactionClient,
      projectId: string,
      patch: { readonly name?: string; readonly description?: string; readonly updatedAt: number },
    ): void {
      const values: { name?: string; description?: string; updatedAt: number } = {
        updatedAt: patch.updatedAt,
      };
      if (patch.name !== undefined) {
        values.name = patch.name;
      }
      if (patch.description !== undefined) {
        values.description = patch.description;
      }
      executor.update(projects).set(values).where(eq(projects.id, projectId)).run();
    },

    updateStatus(
      executor: TransactionClient,
      projectId: string,
      status: ProjectRecord['status'],
      updatedAt: number,
    ): void {
      executor
        .update(projects)
        .set({ status, updatedAt })
        .where(eq(projects.id, projectId))
        .run();
    },
  };
}
