/**
 * REST-маршруты библиотеки анимационных клипов.
 *
 * Группа `/projects/:projectId/animation-clips` из `docs/ARCHITECTURE.md` §6.2.
 *
 * Клип принадлежит проекту, а не персонажу: библиотека переиспользуемая,
 * поэтому один клип адресует кости по семантическим ролям и работает у любого
 * персонажа, чей профиль эти роли определяет.
 */
import {
  animationClipCreateRequestSchema,
  animationClipUpdateRequestSchema,
} from '@mig-studio/contracts';

import type { BackendApp } from '../../backend-app.js';
import { parseDomainBody, parseIdParam } from '../../http/domain-input.js';
import type { AnimationClipService } from './animation-clip-service.js';

/** Зависимости маршрутов библиотеки клипов. */
export interface AnimationClipRoutesOptions {
  readonly clips: AnimationClipService;
}

/** Регистрирует маршруты библиотеки анимационных клипов. */
export function registerAnimationClipRoutes(
  app: BackendApp,
  options: AnimationClipRoutesOptions,
): void {
  app.get('/api/v1/projects/:projectId/animation-clips', async (request) => {
    const projectId = parseIdParam(request.params, 'projectId');
    return options.clips.listClips(projectId);
  });

  app.get('/api/v1/projects/:projectId/animation-clips/:clipId', async (request) => {
    const projectId = parseIdParam(request.params, 'projectId');
    const clipId = parseIdParam(request.params, 'clipId');
    return options.clips.getClip(projectId, clipId);
  });

  app.post('/api/v1/projects/:projectId/animation-clips', async (request, reply) => {
    const projectId = parseIdParam(request.params, 'projectId');
    const input = parseDomainBody(animationClipCreateRequestSchema, request.body ?? {});
    const clip = options.clips.createClip(projectId, input);
    return reply.status(201).send(clip);
  });

  app.put('/api/v1/projects/:projectId/animation-clips/:clipId', async (request) => {
    const projectId = parseIdParam(request.params, 'projectId');
    const clipId = parseIdParam(request.params, 'clipId');
    const input = parseDomainBody(animationClipUpdateRequestSchema, request.body);
    return options.clips.updateClip(projectId, clipId, input);
  });

  app.post(
    '/api/v1/projects/:projectId/animation-clips/:clipId/submit',
    async (request) => {
      const projectId = parseIdParam(request.params, 'projectId');
      const clipId = parseIdParam(request.params, 'clipId');
      return options.clips.submitClip(projectId, clipId);
    },
  );

  app.post(
    '/api/v1/projects/:projectId/animation-clips/:clipId/approve',
    async (request) => {
      const projectId = parseIdParam(request.params, 'projectId');
      const clipId = parseIdParam(request.params, 'clipId');
      return options.clips.approveClip(projectId, clipId);
    },
  );

  app.post(
    '/api/v1/projects/:projectId/animation-clips/:clipId/archive',
    async (request) => {
      const projectId = parseIdParam(request.params, 'projectId');
      const clipId = parseIdParam(request.params, 'clipId');
      return options.clips.archiveClip(projectId, clipId);
    },
  );
}
