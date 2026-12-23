/**
 * REST-маршруты локальной генерации видео.
 *
 * Маршруты отражают границы этапа: ComfyUI необязателен, его отсутствие не
 * ломает студию, а видеомодель нельзя использовать без подтверждённой
 * лицензии и без проверенных файлов.
 */
import {
  videoGenerationRequestSchema,
  videoModelCreateRequestSchema,
  videoModelListQuerySchema,
  videoModelUpdateRequestSchema,
  videoVariantDecisionRequestSchema,
} from '@mig-studio/contracts';

import type { BackendApp } from '../../backend-app.js';
import { parseDomainBody, parseIdParam } from '../../http/domain-input.js';
import { DomainError } from '../domain-error.js';
import type { VideoGenerationService } from './video-generation-service.js';

export interface VideoGenerationRoutesOptions {
  readonly video: VideoGenerationService;
}

/** Регистрирует маршруты локальной генерации видео. */
export function registerVideoGenerationRoutes(
  app: BackendApp,
  options: VideoGenerationRoutesOptions,
): void {
  const video = options.video;

  // Состояние видеодвижка — свойство машины, а не проекта: тот же ComfyUI
  // обслуживает все проекты студии.
  app.get('/api/v1/video/status', async () => video.readStatus());

  app.get('/api/v1/video/models', async (request) => {
    const query = parseDomainBody(videoModelListQuerySchema, request.query ?? {});
    return video.listModels(query);
  });

  app.post('/api/v1/video/models', async (request, reply) => {
    const input = parseDomainBody(videoModelCreateRequestSchema, request.body);
    const created = video.createModel(input);
    return reply.status(201).send(created);
  });

  app.patch('/api/v1/video/models/:modelId', async (request) => {
    const modelId = parseIdParam(request.params, 'modelId');
    const input = parseDomainBody(videoModelUpdateRequestSchema, request.body);
    return video.updateModel(modelId, input);
  });

  app.post('/api/v1/video/models/:modelId/approve', async (request) => {
    const modelId = parseIdParam(request.params, 'modelId');
    return video.approveModel(modelId);
  });

  app.post('/api/v1/video/models/:modelId/archive', async (request) => {
    const modelId = parseIdParam(request.params, 'modelId');
    return video.archiveModel(modelId);
  });

  app.get('/api/v1/projects/:projectId/video/models', async (request) => {
    const projectId = parseIdParam(request.params, 'projectId');
    const query = parseDomainBody(videoModelListQuerySchema, request.query ?? {});
    return video.listModels({ ...query, projectId });
  });

  app.post('/api/v1/projects/:projectId/video/models', async (request, reply) => {
    const projectId = parseIdParam(request.params, 'projectId');
    const input = parseDomainBody(videoModelCreateRequestSchema, request.body);
    const created = video.createModel({ ...input, projectId });
    return reply.status(201).send(created);
  });

  app.post('/api/v1/projects/:projectId/video/generations', async (request, reply) => {
    const projectId = parseIdParam(request.params, 'projectId');
    const input = parseDomainBody(videoGenerationRequestSchema, request.body);
    const enqueued = await video.generateVideo(projectId, input);
    return reply.status(202).send(enqueued);
  });

  app.get('/api/v1/projects/:projectId/video/variants', async (request) => {
    const projectId = parseIdParam(request.params, 'projectId');
    const query = (request.query ?? {}) as Record<string, unknown>;
    const sceneId = query['sceneId'];
    if (sceneId !== undefined && (typeof sceneId !== 'string' || sceneId === '')) {
      throw new DomainError('DOMAIN_VALIDATION_FAILED', {
        message: 'Идентификатор сцены должен быть непустой строкой.',
        details: { issues: [{ path: 'sceneId', message: 'Некорректный идентификатор сцены.' }] },
      });
    }
    return video.listVariants(projectId, typeof sceneId === 'string' ? sceneId : undefined);
  });

  app.post('/api/v1/projects/:projectId/video/variants/:variantId/decision', async (request) => {
    const projectId = parseIdParam(request.params, 'projectId');
    const variantId = parseIdParam(request.params, 'variantId');
    const input = parseDomainBody(videoVariantDecisionRequestSchema, request.body);
    return video.decideVariant(projectId, variantId, input);
  });
}
