/**
 * REST-маршруты сценария и раскадровки.
 *
 * Группы `/projects/:projectId/locations`, `/episodes/:episodeId/script`,
 * `/scenes/:sceneId/script-lines` и `/episodes/:episodeId/storyboard` из
 * `docs/ARCHITECTURE.md` §6.2.
 *
 * Раскадровка — производная модель: сервер собирает её из сцен эпизода,
 * поэтому отдельного хранилища и отдельной сущности «кадр» у неё нет.
 */
import {
  episodeScriptCreateRequestSchema,
  episodeScriptUpdateRequestSchema,
  locationCreateRequestSchema,
  locationUpdateRequestSchema,
  scriptLineCreateRequestSchema,
  scriptLineOrderRequestSchema,
  scriptLineUpdateRequestSchema,
} from '@mig-studio/contracts';

import type { BackendApp } from '../../backend-app.js';
import { parseDomainBody, parseIdParam } from '../../http/domain-input.js';
import type { LocationService } from './location-service.js';
import type { StoryboardService } from './storyboard-service.js';

/** Зависимости маршрутов сценария и раскадровки. */
export interface ScriptRoutesOptions {
  readonly locations: LocationService;
  readonly storyboard: StoryboardService;
}

/** Регистрирует маршруты сценария и раскадровки. */
export function registerScriptRoutes(app: BackendApp, options: ScriptRoutesOptions): void {
  app.get('/api/v1/projects/:projectId/locations', async (request) => {
    const projectId = parseIdParam(request.params, 'projectId');
    return options.locations.listLocations(projectId);
  });

  app.post('/api/v1/projects/:projectId/locations', async (request, reply) => {
    const projectId = parseIdParam(request.params, 'projectId');
    const input = parseDomainBody(locationCreateRequestSchema, request.body ?? {});
    const location = options.locations.createLocation(projectId, input);
    return reply.status(201).send(location);
  });

  app.get('/api/v1/projects/:projectId/locations/:locationId', async (request) => {
    const projectId = parseIdParam(request.params, 'projectId');
    const locationId = parseIdParam(request.params, 'locationId');
    return options.locations.getLocation(projectId, locationId);
  });

  app.put('/api/v1/projects/:projectId/locations/:locationId', async (request) => {
    const projectId = parseIdParam(request.params, 'projectId');
    const locationId = parseIdParam(request.params, 'locationId');
    const input = parseDomainBody(locationUpdateRequestSchema, request.body);
    return options.locations.updateLocation(projectId, locationId, input);
  });

  app.post(
    '/api/v1/projects/:projectId/locations/:locationId/approve',
    async (request) => {
      const projectId = parseIdParam(request.params, 'projectId');
      const locationId = parseIdParam(request.params, 'locationId');
      return options.locations.approveLocation(projectId, locationId);
    },
  );

  app.post(
    '/api/v1/projects/:projectId/locations/:locationId/archive',
    async (request) => {
      const projectId = parseIdParam(request.params, 'projectId');
      const locationId = parseIdParam(request.params, 'locationId');
      return options.locations.archiveLocation(projectId, locationId);
    },
  );

  app.get('/api/v1/episodes/:episodeId/script', async (request) => {
    const episodeId = parseIdParam(request.params, 'episodeId');
    return options.storyboard.getScript(episodeId);
  });

  app.post('/api/v1/episodes/:episodeId/script', async (request, reply) => {
    const episodeId = parseIdParam(request.params, 'episodeId');
    const input = parseDomainBody(episodeScriptCreateRequestSchema, request.body ?? {});
    const script = options.storyboard.createScript(episodeId, input);
    return reply.status(201).send(script);
  });

  app.put('/api/v1/episodes/:episodeId/script', async (request) => {
    const episodeId = parseIdParam(request.params, 'episodeId');
    const input = parseDomainBody(episodeScriptUpdateRequestSchema, request.body);
    return options.storyboard.updateScript(episodeId, input);
  });

  app.post('/api/v1/episodes/:episodeId/script/submit', async (request) => {
    const episodeId = parseIdParam(request.params, 'episodeId');
    return options.storyboard.submitScript(episodeId);
  });

  app.post('/api/v1/episodes/:episodeId/script/approve', async (request) => {
    const episodeId = parseIdParam(request.params, 'episodeId');
    return options.storyboard.approveScript(episodeId);
  });

  app.post('/api/v1/episodes/:episodeId/script/archive', async (request) => {
    const episodeId = parseIdParam(request.params, 'episodeId');
    return options.storyboard.archiveScript(episodeId);
  });

  app.get('/api/v1/scenes/:sceneId/script-lines', async (request) => {
    const sceneId = parseIdParam(request.params, 'sceneId');
    return options.storyboard.listLines(sceneId);
  });

  app.post('/api/v1/scenes/:sceneId/script-lines', async (request, reply) => {
    const sceneId = parseIdParam(request.params, 'sceneId');
    const input = parseDomainBody(scriptLineCreateRequestSchema, request.body ?? {});
    const line = options.storyboard.createLine(sceneId, input);
    return reply.status(201).send(line);
  });

  app.put('/api/v1/scenes/:sceneId/script-lines/order', async (request) => {
    const sceneId = parseIdParam(request.params, 'sceneId');
    const input = parseDomainBody(scriptLineOrderRequestSchema, request.body);
    return options.storyboard.reorderLines(sceneId, input);
  });

  app.put('/api/v1/scenes/:sceneId/script-lines/:lineId', async (request) => {
    const sceneId = parseIdParam(request.params, 'sceneId');
    const lineId = parseIdParam(request.params, 'lineId');
    const input = parseDomainBody(scriptLineUpdateRequestSchema, request.body);
    return options.storyboard.updateLine(sceneId, lineId, input);
  });

  app.delete('/api/v1/scenes/:sceneId/script-lines/:lineId', async (request, reply) => {
    const sceneId = parseIdParam(request.params, 'sceneId');
    const lineId = parseIdParam(request.params, 'lineId');
    options.storyboard.deleteLine(sceneId, lineId);
    return reply.status(204).send();
  });

  app.get('/api/v1/episodes/:episodeId/storyboard', async (request) => {
    const episodeId = parseIdParam(request.params, 'episodeId');
    return options.storyboard.readStoryboard(episodeId);
  });

  app.post('/api/v1/scenes/:sceneId/script/sync', async (request) => {
    const sceneId = parseIdParam(request.params, 'sceneId');
    return options.storyboard.syncToComposition(sceneId);
  });
}
