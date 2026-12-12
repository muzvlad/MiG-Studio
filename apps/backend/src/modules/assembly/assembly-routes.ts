/**
 * REST-маршруты монтажа, контроля качества и сборки эпизода.
 *
 * Группы `/episodes/:episodeId/timeline`, `/episodes/:episodeId/audio-tracks`,
 * `/episodes/:episodeId/render`, `/episodes/:episodeId/preflight` и
 * `/episodes/:episodeId/assembly` из `docs/ARCHITECTURE.md` §6.2.
 *
 * Таймлайн — производная модель: сервер собирает его из сцен эпизода,
 * переходов и аудиодорожек, поэтому отдельного хранилища таймлайна нет.
 */
import {
  audioTrackCreateRequestSchema,
  audioTrackUpdateRequestSchema,
  episodeAssemblyRequestSchema,
  timelineTransitionRequestSchema,
} from '@mig-studio/contracts';

import type { BackendApp } from '../../backend-app.js';
import { parseDomainBody, parseIdParam } from '../../http/domain-input.js';
import type { AssemblyService } from './assembly-service.js';

/** Зависимости маршрутов монтажа. */
export interface AssemblyRoutesOptions {
  readonly assembly: AssemblyService;
}

/** Регистрирует маршруты монтажа и сборки эпизода. */
export function registerAssemblyRoutes(app: BackendApp, options: AssemblyRoutesOptions): void {
  app.get('/api/v1/episodes/:episodeId/timeline', async (request) => {
    const episodeId = parseIdParam(request.params, 'episodeId');
    return options.assembly.readTimeline(episodeId);
  });

  app.put('/api/v1/episodes/:episodeId/timeline/transitions/:sceneId', async (request) => {
    const episodeId = parseIdParam(request.params, 'episodeId');
    const sceneId = parseIdParam(request.params, 'sceneId');
    const input = parseDomainBody(timelineTransitionRequestSchema, request.body ?? {});
    return options.assembly.saveTransition(episodeId, sceneId, input);
  });

  app.delete('/api/v1/episodes/:episodeId/timeline/transitions/:sceneId', async (request) => {
    const episodeId = parseIdParam(request.params, 'episodeId');
    const sceneId = parseIdParam(request.params, 'sceneId');
    return options.assembly.deleteTransition(episodeId, sceneId);
  });

  app.get('/api/v1/episodes/:episodeId/audio-tracks', async (request) => {
    const episodeId = parseIdParam(request.params, 'episodeId');
    return options.assembly.listAudioTracks(episodeId);
  });

  app.post('/api/v1/episodes/:episodeId/audio-tracks', async (request, reply) => {
    const episodeId = parseIdParam(request.params, 'episodeId');
    const input = parseDomainBody(audioTrackCreateRequestSchema, request.body ?? {});
    const track = options.assembly.createAudioTrack(episodeId, input);
    return reply.status(201).send(track);
  });

  app.put('/api/v1/episodes/:episodeId/audio-tracks/:trackId', async (request) => {
    const episodeId = parseIdParam(request.params, 'episodeId');
    const trackId = parseIdParam(request.params, 'trackId');
    const input = parseDomainBody(audioTrackUpdateRequestSchema, request.body ?? {});
    return options.assembly.updateAudioTrack(episodeId, trackId, input);
  });

  app.delete('/api/v1/episodes/:episodeId/audio-tracks/:trackId', async (request, reply) => {
    const episodeId = parseIdParam(request.params, 'episodeId');
    const trackId = parseIdParam(request.params, 'trackId');
    options.assembly.deleteAudioTrack(episodeId, trackId);
    return reply.status(204).send();
  });

  app.post('/api/v1/episodes/:episodeId/render', async (request) => {
    const episodeId = parseIdParam(request.params, 'episodeId');
    return options.assembly.renderEpisode(episodeId);
  });

  app.get('/api/v1/episodes/:episodeId/preflight', async (request) => {
    const episodeId = parseIdParam(request.params, 'episodeId');
    return options.assembly.preflight(episodeId);
  });

  app.post('/api/v1/episodes/:episodeId/assembly', async (request) => {
    const episodeId = parseIdParam(request.params, 'episodeId');
    const input = parseDomainBody(episodeAssemblyRequestSchema, request.body ?? {});
    return options.assembly.assembleEpisode(episodeId, input);
  });
}
