/**
 * REST-маршруты производственного конвейера сцены.
 *
 * Маршруты группы `/scenes/:sceneId` из `docs/ARCHITECTURE.md` §6.2:
 * композиция сцены, локальная генерация голоса и постановка рендера.
 * Маршрут только разбирает вход и вызывает один use case: доменные правила
 * живут в сервисе модуля `production`.
 */
import {
  sceneCompositionUpdateRequestSchema,
  sceneDialogueVoiceRequestSchema,
  sceneRenderRequestSchema,
} from '@mig-studio/contracts';

import type { BackendApp } from '../../backend-app.js';
import { parseDomainBody, parseIdParam } from '../../http/domain-input.js';
import type { ProductionService } from './production-service.js';

/** Зависимости маршрутов производства. */
export interface ProductionRoutesOptions {
  readonly production: ProductionService;
}

/** Регистрирует маршруты производственного конвейера. */
export function registerProductionRoutes(app: BackendApp, options: ProductionRoutesOptions): void {
  app.get('/api/v1/scenes/:sceneId/composition', async (request) => {
    const sceneId = parseIdParam(request.params, 'sceneId');
    return options.production.readComposition(sceneId);
  });

  app.put('/api/v1/scenes/:sceneId/composition', async (request) => {
    const sceneId = parseIdParam(request.params, 'sceneId');
    const input = parseDomainBody(sceneCompositionUpdateRequestSchema, request.body);
    return options.production.updateComposition(sceneId, input);
  });

  app.post('/api/v1/scenes/:sceneId/dialogue/:lineId/voice', async (request, reply) => {
    const sceneId = parseIdParam(request.params, 'sceneId');
    const lineId = parseIdParam(request.params, 'lineId');
    const input = parseDomainBody(sceneDialogueVoiceRequestSchema, request.body ?? {});
    const response = await options.production.generateVoice(sceneId, lineId, input);
    return reply.status(201).send(response);
  });

  app.post('/api/v1/scenes/:sceneId/render', async (request, reply) => {
    const sceneId = parseIdParam(request.params, 'sceneId');
    const input = parseDomainBody(sceneRenderRequestSchema, request.body ?? {});
    const response = await options.production.renderScene(sceneId, input);
    return reply.status(202).send(response);
  });

  app.get('/api/v1/production/engines', async () => {
    return options.production.readEngines();
  });

  app.post('/api/v1/production/engines/refresh', async () => {
    return options.production.refreshEngines();
  });
}
