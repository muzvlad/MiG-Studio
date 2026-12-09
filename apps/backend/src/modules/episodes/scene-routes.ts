/**
 * REST-маршруты домена сцен.
 *
 * Группа `/episodes/:episodeId/scenes` и `/scenes/:sceneId` из
 * `docs/ARCHITECTURE.md` §6.2. Связь сцены с персонажем оформлена отдельным
 * маршрутом: она принадлежит сцене, а не персонажу.
 */
import {
  sceneCharacterLinkRequestSchema,
  sceneCreateRequestSchema,
  sceneUpdateRequestSchema,
} from '@mig-studio/contracts';

import type { BackendApp } from '../../backend-app.js';
import { parseDomainBody, parseIdParam } from '../../http/domain-input.js';
import type { SceneService } from './scene-service.js';

/** Зависимости маршрутов сцен. */
export interface SceneRoutesOptions {
  readonly scenes: SceneService;
}

/** Регистрирует маршруты домена сцен. */
export function registerSceneRoutes(app: BackendApp, options: SceneRoutesOptions): void {
  app.get('/api/v1/episodes/:episodeId/scenes', async (request) => {
    const episodeId = parseIdParam(request.params, 'episodeId');
    return options.scenes.listByEpisode(episodeId);
  });

  app.post('/api/v1/episodes/:episodeId/scenes', async (request, reply) => {
    const episodeId = parseIdParam(request.params, 'episodeId');
    const input = parseDomainBody(sceneCreateRequestSchema, request.body);
    const scene = options.scenes.create(episodeId, input);
    return reply.status(201).send(scene);
  });

  app.get('/api/v1/scenes/:sceneId', async (request) => {
    const sceneId = parseIdParam(request.params, 'sceneId');
    return options.scenes.get(sceneId);
  });

  app.patch('/api/v1/scenes/:sceneId', async (request) => {
    const sceneId = parseIdParam(request.params, 'sceneId');
    const input = parseDomainBody(sceneUpdateRequestSchema, request.body);
    return options.scenes.update(sceneId, input);
  });

  app.delete('/api/v1/scenes/:sceneId', async (request) => {
    const sceneId = parseIdParam(request.params, 'sceneId');
    await options.scenes.remove(sceneId);
    return { deleted: true, sceneId };
  });

  app.post('/api/v1/scenes/:sceneId/characters', async (request, reply) => {
    const sceneId = parseIdParam(request.params, 'sceneId');
    const input = parseDomainBody(sceneCharacterLinkRequestSchema, request.body);
    options.scenes.linkCharacter(sceneId, input.characterId);
    return reply.status(204).send();
  });
}
