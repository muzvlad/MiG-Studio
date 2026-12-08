/**
 * REST-маршруты домена проекта.
 *
 * Группы `/projects`, `/projects/:projectId/bible`,
 * `/projects/:projectId/production-settings` и `/projects/:projectId/output-profiles`
 * из `docs/ARCHITECTURE.md` §6.2. Маршрут только разбирает вход и вызывает один
 * use case: доменные правила живут в сервисах модуля.
 */
import {
  bibleUpdateRequestSchema,
  outputProfileCreateRequestSchema,
  outputProfileUpdateRequestSchema,
  productionSettingsUpdateRequestSchema,
  projectCreateRequestSchema,
  projectUpdateRequestSchema,
} from '@mig-studio/contracts';

import type { BackendApp } from '../../backend-app.js';
import { parseDomainBody, parseIdParam } from '../../http/domain-input.js';
import type { BibleService } from './bible-service.js';
import type { OutputProfileService } from './output-profile-service.js';
import type { ProductionSettingsService } from './production-settings-service.js';
import type { ProjectService } from './project-service.js';

/** Зависимости маршрутов домена проекта. */
export interface ProjectRoutesOptions {
  readonly projects: ProjectService;
  readonly bible: BibleService;
  readonly productionSettings: ProductionSettingsService;
  readonly outputProfiles: OutputProfileService;
}

/** Регистрирует маршруты домена проекта. */
export function registerProjectRoutes(app: BackendApp, options: ProjectRoutesOptions): void {
  app.get('/api/v1/projects', async () => {
    return options.projects.list();
  });

  app.post('/api/v1/projects', async (request, reply) => {
    const input = parseDomainBody(projectCreateRequestSchema, request.body);
    const project = options.projects.create(input);
    return reply.status(201).send(project);
  });

  app.get('/api/v1/projects/:projectId', async (request) => {
    const projectId = parseIdParam(request.params, 'projectId');
    return options.projects.get(projectId);
  });

  app.patch('/api/v1/projects/:projectId', async (request) => {
    const projectId = parseIdParam(request.params, 'projectId');
    const input = parseDomainBody(projectUpdateRequestSchema, request.body);
    return options.projects.update(projectId, input);
  });

  app.post('/api/v1/projects/:projectId/archive', async (request) => {
    const projectId = parseIdParam(request.params, 'projectId');
    return options.projects.archive(projectId);
  });

  app.post('/api/v1/projects/:projectId/unarchive', async (request) => {
    const projectId = parseIdParam(request.params, 'projectId');
    return options.projects.unarchive(projectId);
  });

  app.get('/api/v1/projects/:projectId/bible', async (request) => {
    const projectId = parseIdParam(request.params, 'projectId');
    return options.bible.get(projectId);
  });

  app.put('/api/v1/projects/:projectId/bible', async (request) => {
    const projectId = parseIdParam(request.params, 'projectId');
    const input = parseDomainBody(bibleUpdateRequestSchema, request.body);
    return options.bible.update(projectId, input);
  });

  app.get('/api/v1/projects/:projectId/production-settings', async (request) => {
    const projectId = parseIdParam(request.params, 'projectId');
    return options.productionSettings.get(projectId);
  });

  app.put('/api/v1/projects/:projectId/production-settings', async (request) => {
    const projectId = parseIdParam(request.params, 'projectId');
    const input = parseDomainBody(productionSettingsUpdateRequestSchema, request.body);
    return options.productionSettings.update(projectId, input);
  });

  app.get('/api/v1/projects/:projectId/output-profiles', async (request) => {
    const projectId = parseIdParam(request.params, 'projectId');
    return options.outputProfiles.list(projectId);
  });

  app.post('/api/v1/projects/:projectId/output-profiles', async (request, reply) => {
    const projectId = parseIdParam(request.params, 'projectId');
    const input = parseDomainBody(outputProfileCreateRequestSchema, request.body);
    const profile = options.outputProfiles.create(projectId, input);
    return reply.status(201).send(profile);
  });

  app.get('/api/v1/projects/:projectId/output-profiles/:profileId', async (request) => {
    const projectId = parseIdParam(request.params, 'projectId');
    const profileId = parseIdParam(request.params, 'profileId');
    return options.outputProfiles.get(projectId, profileId);
  });

  app.patch('/api/v1/projects/:projectId/output-profiles/:profileId', async (request) => {
    const projectId = parseIdParam(request.params, 'projectId');
    const profileId = parseIdParam(request.params, 'profileId');
    const input = parseDomainBody(outputProfileUpdateRequestSchema, request.body);
    return options.outputProfiles.update(projectId, profileId, input);
  });

  app.post('/api/v1/projects/:projectId/output-profiles/:profileId/archive', async (request) => {
    const projectId = parseIdParam(request.params, 'projectId');
    const profileId = parseIdParam(request.params, 'profileId');
    return options.outputProfiles.archive(projectId, profileId);
  });
}
