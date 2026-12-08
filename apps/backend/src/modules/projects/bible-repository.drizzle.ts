/**
 * Реализация порта `project_bible` поверх Drizzle.
 */
import { eq } from 'drizzle-orm';

import { projectBible, type TransactionClient } from '@mig-studio/database';

import type { BibleRecord, BibleRepository, NewBibleRecord } from './bible-repository.js';

/** Создаёт repository таблицы `project_bible`. */
export function createBibleRepository(): BibleRepository {
  return {
    insert(executor: TransactionClient, record: NewBibleRecord): void {
      executor.insert(projectBible).values(record).run();
    },

    findByProject(executor: TransactionClient, projectId: string): BibleRecord | null {
      const row = executor
        .select()
        .from(projectBible)
        .where(eq(projectBible.projectId, projectId))
        .get();
      return row ?? null;
    },

    updateSections(
      executor: TransactionClient,
      projectId: string,
      sections: {
        readonly visualStyleJson?: string;
        readonly scriptRulesJson?: string;
        readonly metadataJson?: string;
        readonly updatedAt: number;
      },
    ): void {
      const values: {
        visualStyleJson?: string;
        scriptRulesJson?: string;
        metadataJson?: string;
        updatedAt: number;
      } = { updatedAt: sections.updatedAt };
      if (sections.visualStyleJson !== undefined) {
        values.visualStyleJson = sections.visualStyleJson;
      }
      if (sections.scriptRulesJson !== undefined) {
        values.scriptRulesJson = sections.scriptRulesJson;
      }
      if (sections.metadataJson !== undefined) {
        values.metadataJson = sections.metadataJson;
      }
      executor
        .update(projectBible)
        .set(values)
        .where(eq(projectBible.projectId, projectId))
        .run();
    },
  };
}
