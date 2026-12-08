/**
 * REST-маршруты домена персонажей.
 *
 * Группа `/projects/:projectId/characters` и `/characters/:characterId` из
 * `docs/ARCHITECTURE.md` §6.2. Канонические материалы персонажа появляются на
 * этапе 8, поэтому на этом этапе доступен только CRUD.
 */
import { characterCreateRequestSchema, characterUpdateRequestSchema } from '@mig-studio/contracts';

import type { BackendApp } from '../../backend-app.js';
import { parseDomainBody, parseIdParam } from '../../http/domain-input.js';
import type { CharacterService } from './character-service.js';

/** Зависимости маршрутов персонажей. */
export interface CharacterRoutesOptions {
  readonly characters: CharacterService;
}

/** Регистрирует маршруты домена персонажей. */
export function registerCharacterRoutes(app: BackendApp, options: CharacterRoutesOptions): void {
  app.get('/api/v1/projects/:projectId/characters', async (request) => {
    const projectId = parseIdParam(request.params, 'projectId');
    return options.characters.listByProject(projectId);
  });

  app.post('/api/v1/projects/:projectId/characters', async (request, reply) => {
    const projectId = parseIdParam(request.params, 'projectId');
    const input = parseDomainBody(characterCreateRequestSchema, request.body);
    const character = options.characters.create(projectId, input);
    return reply.status(201).send(character);
  });

  app.get('/api/v1/characters/:characterId', async (request) => {
    const characterId = parseIdParam(request.params, 'characterId');
    return options.characters.get(characterId);
  });

  app.patch('/api/v1/characters/:characterId', async (request) => {
    const characterId = parseIdParam(request.params, 'characterId');
    const input = parseDomainBody(characterUpdateRequestSchema, request.body);
    return options.characters.update(characterId, input);
  });
}
