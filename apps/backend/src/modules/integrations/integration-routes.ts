/**
 * REST-маршруты Integration Registry.
 */
import { integrationRefreshRequestSchema } from '@mig-studio/contracts';

import type { BackendApp } from '../../backend-app.js';
import { parseDomainBody } from '../../http/domain-input.js';
import type { IntegrationService } from './integration-service.js';

export interface IntegrationRoutesOptions {
  readonly integrations: IntegrationService;
}

export function registerIntegrationRoutes(app: BackendApp, options: IntegrationRoutesOptions): void {
  app.get('/api/v1/integrations/status', async () => {
    return options.integrations.list();
  });

  app.post('/api/v1/integrations/status/refresh', async (request) => {
    const input = parseDomainBody(integrationRefreshRequestSchema, request.body ?? {});
    return options.integrations.refresh(input.keys);
  });
}
