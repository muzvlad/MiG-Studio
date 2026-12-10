/**
 * Реализация порта привязок сцены к каноническим версиям поверх Drizzle.
 */
import { and, eq } from 'drizzle-orm';

import { sceneCanonicalReferences, type TransactionClient } from '@mig-studio/database';
import type { CanonicalKind } from '@mig-studio/shared';

import type {
  NewSceneCanonicalReferenceLink,
  SceneCanonicalReferenceLink,
  SceneCanonicalReferenceRepository,
} from './scene-canonical-reference-repository.js';

/** Создаёт repository привязок сцены к каноническим версиям. */
export function createSceneCanonicalReferenceRepository(): SceneCanonicalReferenceRepository {
  return {
    listByScene(
      executor: TransactionClient,
      sceneId: string,
    ): SceneCanonicalReferenceLink[] {
      return executor
        .select()
        .from(sceneCanonicalReferences)
        .where(eq(sceneCanonicalReferences.sceneId, sceneId))
        .all();
    },

    find(
      executor: TransactionClient,
      sceneId: string,
      characterId: string,
      role: CanonicalKind,
    ): SceneCanonicalReferenceLink | null {
      const row = executor
        .select()
        .from(sceneCanonicalReferences)
        .where(
          and(
            eq(sceneCanonicalReferences.sceneId, sceneId),
            eq(sceneCanonicalReferences.characterId, characterId),
            eq(sceneCanonicalReferences.role, role),
          ),
        )
        .get();
      return row ?? null;
    },

    insert(executor: TransactionClient, link: NewSceneCanonicalReferenceLink): void {
      executor.insert(sceneCanonicalReferences).values(link).run();
    },

    delete(
      executor: TransactionClient,
      sceneId: string,
      characterId: string,
      role: CanonicalKind,
    ): void {
      executor
        .delete(sceneCanonicalReferences)
        .where(
          and(
            eq(sceneCanonicalReferences.sceneId, sceneId),
            eq(sceneCanonicalReferences.characterId, characterId),
            eq(sceneCanonicalReferences.role, role),
          ),
        )
        .run();
    },
  };
}
