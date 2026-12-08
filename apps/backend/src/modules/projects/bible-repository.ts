/**
 * Порт доступа к таблице `project_bible`.
 *
 * Bible — отдельная проектная сущность (ADR-022, ADR-035), поэтому у неё свой
 * repository: секции обновляются независимо от проекта и Production Settings.
 */
import type { projectBible, TransactionClient } from '@mig-studio/database';

/** Строка таблицы `project_bible`. */
export type BibleRecord = typeof projectBible.$inferSelect;

/** Значения для вставки строки `project_bible`. */
export type NewBibleRecord = typeof projectBible.$inferInsert;

/** Порт таблицы `project_bible`. */
export interface BibleRepository {
  /** Создаёт Bible проекта. */
  insert(executor: TransactionClient, record: NewBibleRecord): void;
  /** Возвращает Bible проекта или `null`. */
  findByProject(executor: TransactionClient, projectId: string): BibleRecord | null;
  /** Заменяет указанные секции Bible. */
  updateSections(
    executor: TransactionClient,
    projectId: string,
    sections: {
      readonly visualStyleJson?: string;
      readonly scriptRulesJson?: string;
      readonly metadataJson?: string;
      readonly updatedAt: number;
    },
  ): void;
}
