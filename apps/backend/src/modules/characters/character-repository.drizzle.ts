/**
 * Реализация порта `characters` поверх Drizzle.
 */
import { and, eq, inArray } from 'drizzle-orm';

import { characters, type TransactionClient } from '@mig-studio/database';
import type { ApprovalStatus } from '@mig-studio/shared';

import type {
  CharacterRecord,
  CharacterRepository,
  NewCharacterRecord,
} from './character-repository.js';

/** Создаёт repository таблицы `characters`. */
export function createCharacterRepository(): CharacterRepository {
  return {
    insert(executor: TransactionClient, record: NewCharacterRecord): void {
      executor.insert(characters).values(record).run();
    },

    findById(executor: TransactionClient, characterId: string): CharacterRecord | null {
      const row = executor
        .select()
        .from(characters)
        .where(eq(characters.id, characterId))
        .get();
      return row ?? null;
    },

    findByName(
      executor: TransactionClient,
      projectId: string,
      name: string,
    ): CharacterRecord | null {
      const row = executor
        .select()
        .from(characters)
        .where(and(eq(characters.projectId, projectId), eq(characters.name, name)))
        .get();
      return row ?? null;
    },

    listByProject(executor: TransactionClient, projectId: string): CharacterRecord[] {
      return executor
        .select()
        .from(characters)
        .where(eq(characters.projectId, projectId))
        .all();
    },

    findNamesByIds(
      executor: TransactionClient,
      characterIds: readonly string[],
    ): Map<string, string> {
      const namesById = new Map<string, string>();
      if (characterIds.length === 0) {
        return namesById;
      }

      const rows = executor
        .select({ id: characters.id, name: characters.name })
        .from(characters)
        .where(inArray(characters.id, [...characterIds]))
        .all();

      for (const row of rows) {
        namesById.set(row.id, row.name);
      }

      return namesById;
    },

    update(
      executor: TransactionClient,
      characterId: string,
      patch: {
        readonly name?: string;
        readonly description?: string;
        readonly age?: string;
        readonly height?: string;
        readonly appearanceFeatures?: string;
        readonly personalityFeatures?: string;
        readonly speechStyle?: string;
        readonly approvalStatus?: ApprovalStatus;
        readonly additionalMetadataJson?: string;
        readonly updatedAt: number;
      },
    ): void {
      const values: {
        name?: string;
        description?: string;
        age?: string;
        height?: string;
        appearanceFeatures?: string;
        personalityFeatures?: string;
        speechStyle?: string;
        approvalStatus?: ApprovalStatus;
        additionalMetadataJson?: string;
        updatedAt: number;
      } = { updatedAt: patch.updatedAt };
      if (patch.name !== undefined) {
        values.name = patch.name;
      }
      if (patch.description !== undefined) {
        values.description = patch.description;
      }
      if (patch.age !== undefined) {
        values.age = patch.age;
      }
      if (patch.height !== undefined) {
        values.height = patch.height;
      }
      if (patch.appearanceFeatures !== undefined) {
        values.appearanceFeatures = patch.appearanceFeatures;
      }
      if (patch.personalityFeatures !== undefined) {
        values.personalityFeatures = patch.personalityFeatures;
      }
      if (patch.speechStyle !== undefined) {
        values.speechStyle = patch.speechStyle;
      }
      if (patch.approvalStatus !== undefined) {
        values.approvalStatus = patch.approvalStatus;
      }
      if (patch.additionalMetadataJson !== undefined) {
        values.additionalMetadataJson = patch.additionalMetadataJson;
      }
      executor.update(characters).set(values).where(eq(characters.id, characterId)).run();
    },
  };
}
