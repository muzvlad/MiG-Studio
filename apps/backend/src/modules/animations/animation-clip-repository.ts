/**
 * Порт доступа к библиотеке анимационных клипов.
 *
 * Граница модуля (ADR-052): сервис клипов знает только форму строк и операции
 * над ними; SQL и Drizzle живут в реализации порта.
 *
 * Статус клипа меняется условным UPDATE (`WHERE status = <ожидаемый>`):
 * параллельная операция не может проскочить между проверкой и записью.
 */
import type { animationClips, TransactionClient } from '@mig-studio/database';
import type { ApprovalStatus, AnimationClipCategory } from '@mig-studio/shared';

/** Строка таблицы `animation_clips`. */
export type AnimationClipRecord = typeof animationClips.$inferSelect;

/** Значения для вставки строки `animation_clips`. */
export type NewAnimationClipRecord = typeof animationClips.$inferInsert;

/** Порт библиотеки анимационных клипов. */
export interface AnimationClipRepository {
  /** Создаёт клип. */
  insertClip(executor: TransactionClient, record: NewAnimationClipRecord): void;
  /** Возвращает клип по идентификатору или `null`. */
  findClipById(executor: TransactionClient, clipId: string): AnimationClipRecord | null;
  /** Возвращает клипы проекта от новых к старым. */
  listClipsByProject(executor: TransactionClient, projectId: string): AnimationClipRecord[];
  /** Возвращает утверждённый клип с именем или `null`. */
  findApprovedClipByName(
    executor: TransactionClient,
    projectId: string,
    name: string,
  ): AnimationClipRecord | null;
  /**
   * Возвращает утверждённый клип категории или `null`.
   *
   * Категория используется для клипов по умолчанию: `idle` — фоновое движение,
   * `talk` — движение во время реплики. Если утверждённых клипов несколько,
   * выбирается самый новый.
   */
  findApprovedClipByCategory(
    executor: TransactionClient,
    projectId: string,
    category: AnimationClipCategory,
  ): AnimationClipRecord | null;
  /**
   * Записывает документ клипа.
   *
   * Документ меняется только у черновика: условный UPDATE по статусу не даёт
   * изменить клип, который уже ушёл на утверждение.
   */
  updateClipDocument(
    executor: TransactionClient,
    clipId: string,
    documentJson: string,
    durationMs: number,
    loop: boolean,
    updatedAt: number,
  ): boolean;
  /** Переводит клип в новый статус. */
  updateClipStatus(
    executor: TransactionClient,
    clipId: string,
    expectedStatus: ApprovalStatus,
    nextStatus: ApprovalStatus,
    timestamps: {
      readonly submittedAt?: number | null;
      readonly approvedAt?: number | null;
      readonly archivedAt?: number | null;
    },
  ): boolean;
}
