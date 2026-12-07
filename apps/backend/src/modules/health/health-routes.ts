/**
 * Маршруты health и version.
 *
 * Оба маршрута безопасны и не пишут `audit_logs`: это технический опрос, а не
 * пользовательское действие.
 */
import type { BackendApp } from '../../backend-app.js';
import type { HealthService } from './health-service.js';

export function registerHealthRoutes(app: BackendApp, service: HealthService): void {
  app.get('/api/v1/health', async () => {
    return service.getHealth();
  });

  app.get('/api/v1/version', async () => {
    return service.getVersion();
  });
}
