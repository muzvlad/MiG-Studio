/**
 * REST-маршруты домена эпизодов.
 *
 * Группа `/projects/:projectId/episodes` и `/episodes/:episodeId` из
 * `docs/ARCHITECTURE.md` §6.2. Удаление доступно только для статуса `idea`;
 * остальные эпизоды архивируются.
 */
import { episodeCreateRequestSchema, episodeUpdateRequestSchema } from '@mig-studio/contracts';

import type { BackendApp } from '../../backend-app.js';
import { parseDomainBody, parseIdParam } from '../../http/domain-input.js';
import type { EpisodeService } from './episode-service.js';

/** Зависимости маршрутов эпизодов. */
export interface EpisodeRoutesOptions {
  readonly episodes: EpisodeService;
}

/** Регистрирует маршруты домена эпизодов. */
export function registerEpisodeRoutes(app: BackendApp, options: EpisodeRoutesOptions): void {
  app.get('/api/v1/projects/:projectId/episodes', async (request) => {
    const projectId = parseIdParam(request.params, 'projectId');
    return options.episodes.listByProject(projectId);
  });

  app.post('/api/v1/projects/:projectId/episodes', async (request, reply) => {
    const projectId = parseIdParam(request.params, 'projectId');
    const input = parseDomainBody(episodeCreateRequestSchema, request.body);
    const episode = options.episodes.create(projectId, input);
    return reply.status(201).send(episode);
  });

  app.get('/api/v1/episodes/:episodeId', async (request) => {
    const episodeId = parseIdParam(request.params, 'episodeId');
    return options.episodes.get(episodeId);
  });

  app.patch('/api/v1/episodes/:episodeId', async (request) => {
    const episodeId = parseIdParam(request.params, 'episodeId');
    const input = parseDomainBody(episodeUpdateRequestSchema, request.body);
    return options.episodes.update(episodeId, input);
  });

  app.post('/api/v1/episodes/:episodeId/archive', async (request) => {
    const episodeId = parseIdParam(request.params, 'episodeId');
    return options.episodes.archive(episodeId);
  });

  app.delete('/api/v1/episodes/:episodeId', async (request) => {
    const episodeId = parseIdParam(request.params, 'episodeId');
    await options.episodes.remove(episodeId);
    return { deleted: true, episodeId };
  });
}
