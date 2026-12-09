/**
 * REST-маршруты канонического workflow.
 *
 * Группа `/projects/:projectId/canonical-assets` и
 * `/canonical-assets/:canonicalAssetId` из `docs/ARCHITECTURE.md` §6.2.
 *
 * Содержимое версии отдаётся потоком по проверенному пути: no-follow
 * исключает выход за пределы storage root через символическую ссылку
 * (ADR-048), а наружу не выдаётся абсолютный путь файла.
 */
import { createReadStream } from 'node:fs';

import {
  canonicalVersionCreateRequestSchema,
  canonicalVersionDecisionRequestSchema,
} from '@mig-studio/contracts';
import { assertNoFollow, resolveStoragePath } from '@mig-studio/media-core';

import type { BackendApp } from '../../backend-app.js';
import { parseDomainBody, parseIdParam } from '../../http/domain-input.js';
import { DomainError } from '../domain-error.js';
import type { CanonicalService } from './canonical-service.js';

/** Зависимости маршрутов канонического workflow. */
export interface CanonicalRoutesOptions {
  readonly canonical: CanonicalService;
  /** Корень storage: используется для потоковой выдачи содержимого версии. */
  readonly storageRoot: string;
}

/** Регистрирует маршруты канонического workflow. */
export function registerCanonicalRoutes(app: BackendApp, options: CanonicalRoutesOptions): void {
  app.get('/api/v1/projects/:projectId/canonical-assets', async (request) => {
    const projectId = parseIdParam(request.params, 'projectId');
    return options.canonical.listByProject(projectId);
  });

  app.get('/api/v1/canonical-assets/:canonicalAssetId', async (request) => {
    const canonicalAssetId = parseIdParam(request.params, 'canonicalAssetId');
    return options.canonical.get(canonicalAssetId);
  });

  app.post('/api/v1/projects/:projectId/canonical-assets/:characterId/versions', async (request, reply) => {
    const projectId = parseIdParam(request.params, 'projectId');
    const characterId = parseIdParam(request.params, 'characterId');
    const input = parseDomainBody(canonicalVersionCreateRequestSchema, request.body);
    const created = await options.canonical.createVersion(projectId, characterId, input);
    return reply.status(201).send(created);
  });

  app.post('/api/v1/canonical-assets/:canonicalAssetId/versions/:versionId/submit', async (request) => {
    const canonicalAssetId = parseIdParam(request.params, 'canonicalAssetId');
    const versionId = parseIdParam(request.params, 'versionId');
    return options.canonical.submit(canonicalAssetId, versionId);
  });

  app.post('/api/v1/canonical-assets/:canonicalAssetId/versions/:versionId/approve', async (request) => {
    const canonicalAssetId = parseIdParam(request.params, 'canonicalAssetId');
    const versionId = parseIdParam(request.params, 'versionId');
    const input = parseDomainBody(canonicalVersionDecisionRequestSchema, request.body ?? {});
    return await options.canonical.approve(canonicalAssetId, versionId, input);
  });

  app.post('/api/v1/canonical-assets/:canonicalAssetId/versions/:versionId/reject', async (request) => {
    const canonicalAssetId = parseIdParam(request.params, 'canonicalAssetId');
    const versionId = parseIdParam(request.params, 'versionId');
    const input = parseDomainBody(canonicalVersionDecisionRequestSchema, request.body ?? {});
    return options.canonical.reject(canonicalAssetId, versionId, input);
  });

  app.post('/api/v1/canonical-assets/:canonicalAssetId/versions/:versionId/archive', async (request) => {
    const canonicalAssetId = parseIdParam(request.params, 'canonicalAssetId');
    const versionId = parseIdParam(request.params, 'versionId');
    return options.canonical.archive(canonicalAssetId, versionId);
  });

  app.post('/api/v1/canonical-assets/:canonicalAssetId/versions/:versionId/restore', async (request) => {
    const canonicalAssetId = parseIdParam(request.params, 'canonicalAssetId');
    const versionId = parseIdParam(request.params, 'versionId');
    return await options.canonical.restore(canonicalAssetId, versionId);
  });

  app.get('/api/v1/canonical-assets/:canonicalAssetId/versions/:versionId/content', async (request, reply) => {
    const canonicalAssetId = parseIdParam(request.params, 'canonicalAssetId');
    const versionId = parseIdParam(request.params, 'versionId');
    const canonicalAsset = options.canonical.get(canonicalAssetId);
    const version = canonicalAsset.versions.find((item) => item.id === versionId);

    if (version === undefined) {
      throw new DomainError('CANONICAL_VERSION_NOT_FOUND');
    }

    const absolutePath = resolveStoragePath(options.storageRoot, version.storedPath);
    assertNoFollow(absolutePath);

    reply.header('content-type', version.mimeType);
    reply.header('content-length', String(version.sizeBytes));
    reply.header('cache-control', 'no-store');
    return reply.send(createReadStream(absolutePath));
  });
}
