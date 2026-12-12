/**
 * Реализация портов библиотеки анимационных клипов поверх Drizzle.
 */
import { and, desc, eq } from 'drizzle-orm';

import { animationClips, type TransactionClient } from '@mig-studio/database';
import type { ApprovalStatus, AnimationClipCategory } from '@mig-studio/shared';

import type {
  AnimationClipRecord,
  AnimationClipRepository,
  NewAnimationClipRecord,
} from './animation-clip-repository.js';

/** Создаёт repository библиотеки анимационных клипов. */
export function createAnimationClipRepository(): AnimationClipRepository {
  return {
    insertClip(executor: TransactionClient, record: NewAnimationClipRecord): void {
      executor.insert(animationClips).values(record).run();
    },

    findClipById(
      executor: TransactionClient,
      clipId: string,
    ): AnimationClipRecord | null {
      const row = executor
        .select()
        .from(animationClips)
        .where(eq(animationClips.id, clipId))
        .get();
      return row ?? null;
    },

    listClipsByProject(
      executor: TransactionClient,
      projectId: string,
    ): AnimationClipRecord[] {
      return executor
        .select()
        .from(animationClips)
        .where(eq(animationClips.projectId, projectId))
        .orderBy(desc(animationClips.createdAt))
        .all();
    },

    findApprovedClipByName(
      executor: TransactionClient,
      projectId: string,
      name: string,
    ): AnimationClipRecord | null {
      const row = executor
        .select()
        .from(animationClips)
        .where(
          and(
            eq(animationClips.projectId, projectId),
            eq(animationClips.name, name),
            eq(animationClips.status, 'approved'),
          ),
        )
        .get();
      return row ?? null;
    },

    findApprovedClipByCategory(
      executor: TransactionClient,
      projectId: string,
      category: AnimationClipCategory,
    ): AnimationClipRecord | null {
      const row = executor
        .select()
        .from(animationClips)
        .where(
          and(
            eq(animationClips.projectId, projectId),
            eq(animationClips.category, category),
            eq(animationClips.status, 'approved'),
          ),
        )
        .orderBy(desc(animationClips.approvedAt))
        .get();
      return row ?? null;
    },

    updateClipDocument(
      executor: TransactionClient,
      clipId: string,
      documentJson: string,
      durationMs: number,
      loop: boolean,
      updatedAt: number,
    ): boolean {
      const result = executor
        .update(animationClips)
        .set({ documentJson, durationMs, loop: loop ? 1 : 0, updatedAt })
        .where(
          and(eq(animationClips.id, clipId), eq(animationClips.status, 'draft')),
        )
        .run();
      return result.changes === 1;
    },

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
    ): boolean {
      const values: {
        status: ApprovalStatus;
        submittedAt?: number | null;
        approvedAt?: number | null;
        archivedAt?: number | null;
      } = { status: nextStatus };

      if (timestamps.submittedAt !== undefined) {
        values.submittedAt = timestamps.submittedAt;
      }
      if (timestamps.approvedAt !== undefined) {
        values.approvedAt = timestamps.approvedAt;
      }
      if (timestamps.archivedAt !== undefined) {
        values.archivedAt = timestamps.archivedAt;
      }

      const result = executor
        .update(animationClips)
        .set(values)
        .where(
          and(eq(animationClips.id, clipId), eq(animationClips.status, expectedStatus)),
        )
        .run();

      return result.changes === 1;
    },
  };
}
