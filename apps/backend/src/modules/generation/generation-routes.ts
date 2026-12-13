/**
 * REST-маршруты локальной генерации изображений.
 *
 * Маршруты отражают границы этапа: ComfyUI необязателен, его отсутствие не
 * ломает студию, а модель генерации нельзя использовать без подтверждённой
 * лицензии.
 */
import {
  generationModelCreateRequestSchema,
  generationModelListQuerySchema,
  generationModelUpdateRequestSchema,
  imageGenerationRequestSchema,
} from '@mig-studio/contracts';

import type { BackendApp } from '../../backend-app.js';
import { parseDomainBody, parseIdParam } from '../../http/domain-input.js';
import { DomainError } from '../domain-error.js';
import type { GenerationService } from './generation-service.js';

/** Тело настройки локального сервера генерации. */
export interface GenerationSettingsRequest {
  readonly endpoint?: string | null;
  readonly root?: string | null;
}

export interface GenerationRoutesOptions {
  readonly generation: GenerationService;
}

export function registerGenerationRoutes(app: BackendApp, options: GenerationRoutesOptions): void {
  const generation = options.generation;

  app.get('/api/v1/generation/settings', async () => generation.readSettings());

  // Состояние локального сервера — свойство машины, а не проекта: тот же
  // ComfyUI обслуживает все проекты студии.
  app.get('/api/v1/generation/status', async () => generation.readStatus());

  app.put('/api/v1/generation/settings', async (request) => {
    const body = request.body as GenerationSettingsRequest | undefined;
    if (body === undefined || body === null || typeof body !== 'object') {
      throw new DomainError('DOMAIN_VALIDATION_FAILED', {
        message: 'Тело запроса настроек пусто.',
      });
    }
    const current = generation.readSettings();
    return generation.writeSettings({
      endpoint: body.endpoint === undefined ? current.endpoint : body.endpoint,
      root: body.root === undefined ? current.root : body.root,
    });
  });

  app.get('/api/v1/projects/:projectId/generation/status', async (request) => {
    parseIdParam(request.params, 'projectId');
    return generation.readStatus();
  });

  app.get('/api/v1/projects/:projectId/generation/models', async (request) => {
    const projectId = parseIdParam(request.params, 'projectId');
    const query = parseDomainBody(generationModelListQuerySchema, request.query ?? {});
    return generation.listModels({ ...query, projectId });
  });

  app.post('/api/v1/projects/:projectId/generation/models', async (request, reply) => {
    const projectId = parseIdParam(request.params, 'projectId');
    const input = parseDomainBody(generationModelCreateRequestSchema, request.body);
    const created = generation.createModel({ ...input, projectId });
    return reply.status(201).send(created);
  });

  app.post('/api/v1/generation/models', async (request, reply) => {
    const input = parseDomainBody(generationModelCreateRequestSchema, request.body);
    const created = generation.createModel(input);
    return reply.status(201).send(created);
  });

  app.patch('/api/v1/generation/models/:modelId', async (request) => {
    const modelId = parseIdParam(request.params, 'modelId');
    const input = parseDomainBody(generationModelUpdateRequestSchema, request.body);
    return generation.updateModel(modelId, input);
  });

  app.post('/api/v1/generation/models/:modelId/approve', async (request) => {
    const modelId = parseIdParam(request.params, 'modelId');
    return generation.approveModel(modelId);
  });

  app.post('/api/v1/generation/models/:modelId/archive', async (request) => {
    const modelId = parseIdParam(request.params, 'modelId');
    return generation.archiveModel(modelId);
  });

  app.post('/api/v1/projects/:projectId/generation/images', async (request, reply) => {
    const projectId = parseIdParam(request.params, 'projectId');
    const input = parseDomainBody(imageGenerationRequestSchema, request.body);
    const enqueued = await generation.generateImage(projectId, input);
    return reply.status(202).send(enqueued);
  });

  app.get('/api/v1/projects/:projectId/generation/images', async (request) => {
    const projectId = parseIdParam(request.params, 'projectId');
    return generation.listImages(projectId);
  });
}
