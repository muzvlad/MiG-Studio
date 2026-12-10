/**
 * REST-маршруты обзора производства.
 *
 * Маршрут `GET /api/v1/dashboard` из `docs/ARCHITECTURE.md` §6.2: он не
 * меняет состояние и не пишет `audit_logs`.
 */
import type { BackendApp } from '../../backend-app.js';
import { parseOptionalIdQuery } from '../../http/domain-input.js';
import type { DashboardService } from './dashboard-service.js';

/** Зависимости маршрутов обзора. */
export interface DashboardRoutesOptions {
  readonly dashboard: DashboardService;
}

/** Регистрирует маршруты обзора производства. */
export function registerDashboardRoutes(app: BackendApp, options: DashboardRoutesOptions): void {
  app.get('/api/v1/dashboard', async (request) => {
    const projectId = parseOptionalIdQuery(request.query, 'projectId');
    return options.dashboard.get(projectId);
  });
}
