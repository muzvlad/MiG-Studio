/**
 * Реализация порта `output_profiles` поверх Drizzle.
 */
import { and, eq } from 'drizzle-orm';

import { outputProfiles, type TransactionClient } from '@mig-studio/database';
import type {
  OutputProfileAspectRatio,
  OutputProfileCodec,
  OutputProfileContainer,
  OutputProfileRole,
} from '@mig-studio/shared';

import type {
  NewOutputProfileRecord,
  OutputProfileRecord,
  OutputProfileRepository,
} from './output-profile-repository.js';

/** Создаёт repository таблицы `output_profiles`. */
export function createOutputProfileRepository(): OutputProfileRepository {
  return {
    insert(executor: TransactionClient, record: NewOutputProfileRecord): void {
      executor.insert(outputProfiles).values(record).run();
    },

    findById(
      executor: TransactionClient,
      projectId: string,
      profileId: string,
    ): OutputProfileRecord | null {
      const row = executor
        .select()
        .from(outputProfiles)
        .where(
          and(
            eq(outputProfiles.projectId, projectId),
            eq(outputProfiles.id, profileId),
          ),
        )
        .get();
      return row ?? null;
    },

    listByProject(executor: TransactionClient, projectId: string): OutputProfileRecord[] {
      return executor
        .select()
        .from(outputProfiles)
        .where(eq(outputProfiles.projectId, projectId))
        .all();
    },

    listActiveMasters(executor: TransactionClient): OutputProfileRecord[] {
      return executor
        .select()
        .from(outputProfiles)
        .where(and(eq(outputProfiles.role, 'master'), eq(outputProfiles.status, 'active')))
        .all();
    },

    findActiveByRole(
      executor: TransactionClient,
      projectId: string,
      role: string,
    ): OutputProfileRecord | null {
      const row = executor
        .select()
        .from(outputProfiles)
        .where(
          and(
            eq(outputProfiles.projectId, projectId),
            eq(outputProfiles.role, role as OutputProfileRole),
            eq(outputProfiles.status, 'active'),
          ),
        )
        .get();
      return row ?? null;
    },

    update(
      executor: TransactionClient,
      profileId: string,
      patch: {
        readonly name?: string;
        readonly aspectRatio?: OutputProfileAspectRatio;
        readonly width?: number;
        readonly height?: number;
        readonly exportContainer?: OutputProfileContainer;
        readonly codec?: OutputProfileCodec;
        readonly bitrate?: string;
        readonly subtitleSettingsJson?: string;
        readonly reframePolicyJson?: string;
        readonly revision: number;
        readonly updatedAt: number;
      },
    ): void {
      const values: {
        name?: string;
        aspectRatio?: OutputProfileAspectRatio;
        width?: number;
        height?: number;
        exportContainer?: OutputProfileContainer;
        codec?: OutputProfileCodec;
        bitrate?: string;
        subtitleSettingsJson?: string;
        reframePolicyJson?: string;
        revision: number;
        updatedAt: number;
      } = { revision: patch.revision, updatedAt: patch.updatedAt };
      if (patch.name !== undefined) {
        values.name = patch.name;
      }
      if (patch.aspectRatio !== undefined) {
        values.aspectRatio = patch.aspectRatio;
      }
      if (patch.width !== undefined) {
        values.width = patch.width;
      }
      if (patch.height !== undefined) {
        values.height = patch.height;
      }
      if (patch.exportContainer !== undefined) {
        values.exportContainer = patch.exportContainer;
      }
      if (patch.codec !== undefined) {
        values.codec = patch.codec;
      }
      if (patch.bitrate !== undefined) {
        values.bitrate = patch.bitrate;
      }
      if (patch.subtitleSettingsJson !== undefined) {
        values.subtitleSettingsJson = patch.subtitleSettingsJson;
      }
      if (patch.reframePolicyJson !== undefined) {
        values.reframePolicyJson = patch.reframePolicyJson;
      }
      executor.update(outputProfiles).set(values).where(eq(outputProfiles.id, profileId)).run();
    },

    archive(executor: TransactionClient, profileId: string, updatedAt: number): void {
      executor
        .update(outputProfiles)
        .set({ status: 'archived', updatedAt })
        .where(eq(outputProfiles.id, profileId))
        .run();
    },
  };
}
