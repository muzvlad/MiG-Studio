/**
 * Реализация порта связи сцены с персонажем поверх Drizzle.
 */
import { and, eq } from 'drizzle-orm';

import { sceneCharacters, type TransactionClient } from '@mig-studio/database';

import type {
  NewSceneCharacterLink,
  SceneCharacterLink,
  SceneCharacterRepository,
} from './scene-character-repository.js';

/** Создаёт repository связи сцены с персонажем. */
export function createSceneCharacterRepository(): SceneCharacterRepository {
  return {
    find(
      executor: TransactionClient,
      sceneId: string,
      characterId: string,
    ): SceneCharacterLink | null {
      const row = executor
        .select()
        .from(sceneCharacters)
        .where(
          and(
            eq(sceneCharacters.sceneId, sceneId),
            eq(sceneCharacters.characterId, characterId),
          ),
        )
        .get();
      return row ?? null;
    },

    insert(executor: TransactionClient, link: NewSceneCharacterLink): void {
      executor.insert(sceneCharacters).values(link).run();
    },
  };
}
