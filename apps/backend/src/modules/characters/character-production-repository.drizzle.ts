/**
 * Реализация портов производственного профиля персонажа поверх Drizzle.
 */
import { and, desc, eq, sql } from 'drizzle-orm';

import {
  characterProductionProfiles,
  characterProductionProfileVersions,
  sceneCharacterProfileReferences,
  type TransactionClient,
} from '@mig-studio/database';

import type {
  CharacterProductionProfileRecord,
  CharacterProductionProfileVersionRecord,
  CharacterProductionRepository,
  NewCharacterProductionProfileRecord,
  NewCharacterProductionProfileVersionRecord,
  NewSceneCharacterProfileReferenceRecord,
  SceneCharacterProfileReferenceRecord,
} from './character-production-repository.js';

/** Создаёт repository производственного профиля. */
export function createCharacterProductionRepository(): CharacterProductionRepository {
  return {
    insertProfile(
      executor: TransactionClient,
      record: NewCharacterProductionProfileRecord,
    ): void {
      executor.insert(characterProductionProfiles).values(record).run();
    },

    findProfileById(
      executor: TransactionClient,
      profileId: string,
    ): CharacterProductionProfileRecord | null {
      const row = executor
        .select()
        .from(characterProductionProfiles)
        .where(eq(characterProductionProfiles.id, profileId))
        .get();
      return row ?? null;
    },

    findProfileByCharacter(
      executor: TransactionClient,
      projectId: string,
      characterId: string,
    ): CharacterProductionProfileRecord | null {
      const row = executor
        .select()
        .from(characterProductionProfiles)
        .where(
          and(
            eq(characterProductionProfiles.projectId, projectId),
            eq(characterProductionProfiles.characterId, characterId),
          ),
        )
        .get();
      return row ?? null;
    },

    touchProfile(executor: TransactionClient, profileId: string, updatedAt: number): void {
      executor
        .update(characterProductionProfiles)
        .set({ updatedAt })
        .where(eq(characterProductionProfiles.id, profileId))
        .run();
    },

    insertVersion(
      executor: TransactionClient,
      record: NewCharacterProductionProfileVersionRecord,
    ): void {
      executor.insert(characterProductionProfileVersions).values(record).run();
    },

    findVersionById(
      executor: TransactionClient,
      versionId: string,
    ): CharacterProductionProfileVersionRecord | null {
      const row = executor
        .select()
        .from(characterProductionProfileVersions)
        .where(eq(characterProductionProfileVersions.id, versionId))
        .get();
      return row ?? null;
    },

    listVersionsByProfile(
      executor: TransactionClient,
      profileId: string,
    ): CharacterProductionProfileVersionRecord[] {
      return executor
        .select()
        .from(characterProductionProfileVersions)
        .where(eq(characterProductionProfileVersions.profileId, profileId))
        .orderBy(desc(characterProductionProfileVersions.versionNumber))
        .all();
    },

    findApprovedVersion(
      executor: TransactionClient,
      profileId: string,
    ): CharacterProductionProfileVersionRecord | null {
      const row = executor
        .select()
        .from(characterProductionProfileVersions)
        .where(
          and(
            eq(characterProductionProfileVersions.profileId, profileId),
            eq(characterProductionProfileVersions.status, 'approved'),
          ),
        )
        .get();
      return row ?? null;
    },

    nextVersionNumber(executor: TransactionClient, profileId: string): number {
      const row = executor
        .select({
          max: sql<number | null>`max(${characterProductionProfileVersions.versionNumber})`,
        })
        .from(characterProductionProfileVersions)
        .where(eq(characterProductionProfileVersions.profileId, profileId))
        .get();
      return (row?.max ?? 0) + 1;
    },

    updateVersionDocument(
      executor: TransactionClient,
      versionId: string,
      documentJson: string,
    ): boolean {
      const result = executor
        .update(characterProductionProfileVersions)
        .set({ documentJson })
        .where(
          and(
            eq(characterProductionProfileVersions.id, versionId),
            eq(characterProductionProfileVersions.status, 'draft'),
          ),
        )
        .run();
      return result.changes === 1;
    },

    updateVersionStatus(
      executor: TransactionClient,
      versionId: string,
      expectedStatus: CharacterProductionProfileVersionRecord['status'],
      nextStatus: CharacterProductionProfileVersionRecord['status'],
      timestamps: {
        readonly submittedAt?: number | null;
        readonly approvedAt?: number | null;
        readonly archivedAt?: number | null;
      },
    ): boolean {
      const values: {
        status: CharacterProductionProfileVersionRecord['status'];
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
        .update(characterProductionProfileVersions)
        .set(values)
        .where(
          and(
            eq(characterProductionProfileVersions.id, versionId),
            eq(characterProductionProfileVersions.status, expectedStatus),
          ),
        )
        .run();

      return result.changes === 1;
    },

    listReferencesByScene(
      executor: TransactionClient,
      sceneId: string,
    ): SceneCharacterProfileReferenceRecord[] {
      return executor
        .select()
        .from(sceneCharacterProfileReferences)
        .where(eq(sceneCharacterProfileReferences.sceneId, sceneId))
        .all();
    },

    findReference(
      executor: TransactionClient,
      sceneId: string,
      characterId: string,
    ): SceneCharacterProfileReferenceRecord | null {
      const row = executor
        .select()
        .from(sceneCharacterProfileReferences)
        .where(
          and(
            eq(sceneCharacterProfileReferences.sceneId, sceneId),
            eq(sceneCharacterProfileReferences.characterId, characterId),
          ),
        )
        .get();
      return row ?? null;
    },

    insertReference(
      executor: TransactionClient,
      record: NewSceneCharacterProfileReferenceRecord,
    ): void {
      executor.insert(sceneCharacterProfileReferences).values(record).run();
    },

    deleteReference(executor: TransactionClient, sceneId: string, characterId: string): void {
      executor
        .delete(sceneCharacterProfileReferences)
        .where(
          and(
            eq(sceneCharacterProfileReferences.sceneId, sceneId),
            eq(sceneCharacterProfileReferences.characterId, characterId),
          ),
        )
        .run();
    },

    countReferencesByVersion(executor: TransactionClient, versionId: string): number {
      const row = executor
        .select({ count: sql<number>`count(*)` })
        .from(sceneCharacterProfileReferences)
        .where(eq(sceneCharacterProfileReferences.versionId, versionId))
        .get();
      return row?.count ?? 0;
    },
  };
}
