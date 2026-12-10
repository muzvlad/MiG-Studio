/**
 * REST-маршруты домена сцен.
 *
 * Группа `/episodes/:episodeId/scenes` и `/scenes/:sceneId` из
 * `docs/ARCHITECTURE.md` §6.2. Связь сцены с персонажем оформлена отдельным
 * маршрутом: она принадлежит сцене, а не персонажу.
 */
import {
  sceneCanonicalReferenceCreateRequestSchema,
  sceneCharacterLinkRequestSchema,
  sceneCreateRequestSchema,
  sceneUpdateRequestSchema,
} from '@mig-studio/contracts';

import { CANONICAL_KIND_VALUES } from '@mig-studio/shared';

import type { BackendApp } from '../../backend-app.js';
import { parseDomainBody, parseEnumParam, parseIdParam } from '../../http/domain-input.js';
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

  app.get('/api/v1/scenes/:sceneId/characters', async (request) => {
    const sceneId = parseIdParam(request.params, 'sceneId');
    return options.scenes.listCharacters(sceneId);
  });

  app.get('/api/v1/scenes/:sceneId/canonical-references', async (request) => {
    const sceneId = parseIdParam(request.params, 'sceneId');
    return options.scenes.listCanonicalReferences(sceneId);
  });

  app.post('/api/v1/scenes/:sceneId/canonical-references', async (request, reply) => {
    const sceneId = parseIdParam(request.params, 'sceneId');
    const input = parseDomainBody(sceneCanonicalReferenceCreateRequestSchema, request.body);
    const reference = options.scenes.bindCanonicalVersion(sceneId, input);
    return reply.status(201).send(reference);
  });

  app.delete('/api/v1/scenes/:sceneId/canonical-references/:characterId/:role', async (request, reply) => {
    const sceneId = parseIdParam(request.params, 'sceneId');
    const characterId = parseIdParam(request.params, 'characterId');
    const role = parseEnumParam(request.params, 'role', CANONICAL_KIND_VALUES);
    options.scenes.unbindCanonicalVersion(sceneId, characterId, role);
    return reply.status(204).send();
  });
}
