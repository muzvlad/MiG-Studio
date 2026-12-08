/**
 * Порт доступа к таблице `projects`.
 *
 * Repository скрывает SQL-выражения и не выходит за свою доменную таблицу
 * (`docs/ARCHITECTURE.md` §6.1, ADR-052). Методы принимают `TransactionClient`:
 * транзакцию открывает модуль, поэтому чтение и запись одной операции видят
 * одинаковое состояние.
 */
import type { ProjectStatus } from '@mig-studio/shared';
import type { projects, TransactionClient } from '@mig-studio/database';

/** Строка таблицы `projects`. */
export type ProjectRecord = typeof projects.$inferSelect;

/** Значения для вставки строки `projects`. */
export type NewProjectRecord = typeof projects.$inferInsert;

/**
 * Узкий порт чтения статуса проекта.
 *
 * Его используют модули эпизодов, сцен и персонажей: им нужно знать, что
 * проект не архивирован, но не нужно читать остальные поля проекта.
 */
export interface ProjectStatusReader {
  /** Возвращает статус проекта или `null`, если проекта нет. */
  findStatus(executor: TransactionClient, projectId: string): ProjectStatus | null;
}

/** Порт таблицы `projects`. */
export interface ProjectRepository extends ProjectStatusReader {
  /** Создаёт проект. */
  insert(executor: TransactionClient, record: NewProjectRecord): void;
  /** Возвращает проект или `null`. */
  findById(executor: TransactionClient, projectId: string): ProjectRecord | null;
  /** Возвращает все проекты, свежие — первыми. */
  list(executor: TransactionClient): ProjectRecord[];
  /** Обновляет имя и описание проекта. */
  update(
    executor: TransactionClient,
    projectId: string,
    patch: { readonly name?: string; readonly description?: string; readonly updatedAt: number },
  ): void;
  /** Меняет статус проекта. */
  updateStatus(
    executor: TransactionClient,
    projectId: string,
    status: ProjectStatus,
    updatedAt: number,
  ): void;
}
