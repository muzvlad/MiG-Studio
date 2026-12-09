/**
 * REST-маршруты журнала карантина.
 *
 * Группа `/deletion-operations` из `docs/ARCHITECTURE.md` §6.2. Операция
 * удаления — часть пользовательского workflow: по ней видно, что удалено,
 * сколько это занимает и можно ли содержимое вернуть.
 */
import type { BackendApp } from '../../backend-app.js';
import { parseIdParam } from '../../http/domain-input.js';
import type { DeletionService } from './deletion-service.js';

/** Зависимости маршрутов карантина. */
export interface DeletionRoutesOptions {
  readonly deletion: DeletionService;
}

/** Регистрирует маршруты журнала карантина. */
export function registerDeletionRoutes(app: BackendApp, options: DeletionRoutesOptions): void {
  app.get('/api/v1/deletion-operations', async () => {
    return options.deletion.list();
  });

  app.get('/api/v1/deletion-operations/:operationId', async (request) => {
    const operationId = parseIdParam(request.params, 'operationId');
    return options.deletion.get(operationId);
  });

  app.post('/api/v1/deletion-operations/:operationId/restore', async (request) => {
    const operationId = parseIdParam(request.params, 'operationId');
    return options.deletion.restore(operationId);
  });

  app.post('/api/v1/deletion-operations/:operationId/purge', async (request) => {
    const operationId = parseIdParam(request.params, 'operationId');
    return options.deletion.cleanup(operationId);
  });

  app.post('/api/v1/deletion-operations/cleanup', async () => {
    return options.deletion.cleanup();
  });
}
