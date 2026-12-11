/**
 * REST-маршруты диагностики хранилища.
 *
 * Группа `/diagnostics/storage` из `docs/ARCHITECTURE.md` §6.2. Диагностика
 * отвечает на вопрос «что лежит в storage без владельца»: файлы, не описанные
 * ни одной строкой metadata (TC-09-10).
 *
 * Ответ не содержит абсолютных путей: наружу отдаётся путь файла внутри
 * storage root.
 */
import { storageDiagnosticsResponseSchema } from '@mig-studio/contracts';

import type { BackendApp } from '../../backend-app.js';
import type { StorageDiagnosticsService } from './storage-diagnostics.js';

/** Зависимости маршрутов диагностики хранилища. */
export interface StorageDiagnosticsRoutesOptions {
  readonly diagnostics: StorageDiagnosticsService;
}

/** Регистрирует маршруты диагностики хранилища. */
export function registerStorageDiagnosticsRoutes(
  app: BackendApp,
  options: StorageDiagnosticsRoutesOptions,
): void {
  app.get('/api/v1/diagnostics/storage', async () => {
    const report = await options.diagnostics.scan();
    return storageDiagnosticsResponseSchema.parse({
      orphans: report.orphans,
      orphanMaxAgeHours: report.orphanMaxAgeHours,
      checkedAt: new Date(report.checkedAt).toISOString(),
    });
  });
}
