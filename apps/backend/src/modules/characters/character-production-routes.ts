/**
 * REST-маршруты производственного профиля персонажа.
 *
 * Группа `/characters/:characterId/production-profile` и
 * `/scenes/:sceneId/character-profiles` из `docs/ARCHITECTURE.md` §6.2.
 *
 * Профиль и его версии принадлежат персонажу, а привязка версии — сцене:
 * маршруты разделены по владельцу связи, поэтому сцена помнит ту версию
 * профиля, которую утвердили, и новая версия её не меняет молча.
 */
import {
  characterProfileVersionCreateRequestSchema,
  characterProfileVersionUpdateRequestSchema,
  sceneCharacterProfileReferenceCreateRequestSchema,
} from '@mig-studio/contracts';

import type { BackendApp } from '../../backend-app.js';
import { parseDomainBody, parseIdParam } from '../../http/domain-input.js';
import type { CharacterProductionService } from './character-production-service.js';

/** Зависимости маршрутов производственного профиля. */
export interface CharacterProductionRoutesOptions {
  readonly profiles: CharacterProductionService;
}

/** Регистрирует маршруты производственного профиля. */
export function registerCharacterProductionRoutes(
  app: BackendApp,
  options: CharacterProductionRoutesOptions,
): void {
  app.get('/api/v1/characters/:characterId/production-profile', async (request) => {
    const characterId = parseIdParam(request.params, 'characterId');
    return options.profiles.getProfile(characterId);
  });

  app.post('/api/v1/characters/:characterId/production-profile/versions', async (request, reply) => {
    const characterId = parseIdParam(request.params, 'characterId');
    const input = parseDomainBody(characterProfileVersionCreateRequestSchema, request.body ?? {});
    const profile = options.profiles.createVersion(characterId, input);
    return reply.status(201).send(profile);
  });

  app.get(
    '/api/v1/characters/:characterId/production-profile/versions/:versionId',
    async (request) => {
      const characterId = parseIdParam(request.params, 'characterId');
      const versionId = parseIdParam(request.params, 'versionId');
      return options.profiles.getVersion(characterId, versionId);
    },
  );

  app.put(
    '/api/v1/characters/:characterId/production-profile/versions/:versionId',
    async (request) => {
      const characterId = parseIdParam(request.params, 'characterId');
      const versionId = parseIdParam(request.params, 'versionId');
      const input = parseDomainBody(characterProfileVersionUpdateRequestSchema, request.body);
      return options.profiles.updateVersion(characterId, versionId, input.document);
    },
  );

  app.post(
    '/api/v1/characters/:characterId/production-profile/versions/:versionId/submit',
    async (request) => {
      const characterId = parseIdParam(request.params, 'characterId');
      const versionId = parseIdParam(request.params, 'versionId');
      return options.profiles.submitVersion(characterId, versionId);
    },
  );

  app.post(
    '/api/v1/characters/:characterId/production-profile/versions/:versionId/approve',
    async (request) => {
      const characterId = parseIdParam(request.params, 'characterId');
      const versionId = parseIdParam(request.params, 'versionId');
      return options.profiles.approveVersion(characterId, versionId);
    },
  );

  app.post(
    '/api/v1/characters/:characterId/production-profile/versions/:versionId/archive',
    async (request) => {
      const characterId = parseIdParam(request.params, 'characterId');
      const versionId = parseIdParam(request.params, 'versionId');
      return options.profiles.archiveVersion(characterId, versionId);
    },
  );

  app.get('/api/v1/scenes/:sceneId/character-profiles', async (request) => {
    const sceneId = parseIdParam(request.params, 'sceneId');
    return options.profiles.listSceneReferences(sceneId);
  });

  app.put('/api/v1/scenes/:sceneId/character-profiles/:characterId', async (request, reply) => {
    const sceneId = parseIdParam(request.params, 'sceneId');
    const characterId = parseIdParam(request.params, 'characterId');
    const input = parseDomainBody(
      sceneCharacterProfileReferenceCreateRequestSchema,
      request.body,
    );
    const reference = options.profiles.bindSceneVersion(sceneId, characterId, input);
    return reply.status(201).send(reference);
  });

  app.delete('/api/v1/scenes/:sceneId/character-profiles/:characterId', async (request, reply) => {
    const sceneId = parseIdParam(request.params, 'sceneId');
    const characterId = parseIdParam(request.params, 'characterId');
    options.profiles.unbindSceneVersion(sceneId, characterId);
    return reply.status(204).send();
  });
}
