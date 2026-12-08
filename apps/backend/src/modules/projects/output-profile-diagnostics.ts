/**
 * Startup-диагностика Output Profiles.
 *
 * Растр master-профиля обязан совпадать с рабочим холстом
 * `production_settings` (`docs/ARCHITECTURE.md` §7.6). Проверка выполняется при
 * записи профиля сервисом и повторно при старте: после аварии незавершённая
 * правка не должна оставлять профиль в промежуточном состоянии.
 *
 * Расхождение — диагностика, а не причина отказать в старте: данные принадлежат
 * пользователю, и повреждённая строка не должна превращать студию в
 * неработоспособное состояние.
 */
import { withTransaction, type DatabaseClient } from '@mig-studio/database';

import type { OutputProfileRepository } from './output-profile-repository.js';
import type { ProductionSettingsRepository } from './production-settings-repository.js';

/** Расхождение master-профиля с рабочим холстом. */
export interface OutputProfileDiagnostic {
  readonly projectId: string;
  readonly profileId: string;
  readonly reason: 'master_raster_mismatch';
  readonly expected: {
    readonly width: number;
    readonly height: number;
    readonly aspectRatio: string;
  };
  readonly actual: {
    readonly width: number;
    readonly height: number;
    readonly aspectRatio: string;
  };
}

/** Собирает диагностику master-профилей. */
export function collectOutputProfileDiagnostics(
  client: DatabaseClient,
  outputProfiles: OutputProfileRepository,
  productionSettings: ProductionSettingsRepository,
): OutputProfileDiagnostic[] {
  return withTransaction(client, (tx) => {
    const settingsByProject = new Map(
      productionSettings.listAll(tx).map((settings) => [settings.projectId, settings]),
    );

    const diagnostics: OutputProfileDiagnostic[] = [];

    for (const profile of outputProfiles.listActiveMasters(tx)) {
      const settings = settingsByProject.get(profile.projectId);
      if (settings === undefined) {
        continue;
      }

      if (
        profile.width === settings.masterWidth &&
        profile.height === settings.masterHeight &&
        profile.aspectRatio === settings.masterAspectRatio
      ) {
        continue;
      }

      diagnostics.push({
        projectId: profile.projectId,
        profileId: profile.id,
        reason: 'master_raster_mismatch',
        expected: {
          width: settings.masterWidth,
          height: settings.masterHeight,
          aspectRatio: settings.masterAspectRatio,
        },
        actual: {
          width: profile.width,
          height: profile.height,
          aspectRatio: profile.aspectRatio,
        },
      });
    }

    return diagnostics;
  });
}
