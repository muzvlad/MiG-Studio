/**
 * REST-маршруты домена ассетов.
 *
 * Группа `/projects/:projectId/assets` и `/assets/:assetId` из
 * `docs/ARCHITECTURE.md` §6.2. Импорт принимает multipart-поток: содержимое
 * файла читается частями и не попадает в память целиком.
 *
 * Параметры импорта (`category`, `episodeId`, `description`) передаются в
 * query-строке: multipart-поля не используются, иначе их порядок относительно
 * файлов влиял бы на результат импорта.
 */
import { createReadStream } from 'node:fs';

import {
  assetImportQuerySchema,
  assetImportResponseSchema,
  assetListQuerySchema,
  assetSceneLinkRequestSchema,
  assetUpdateRequestSchema,
} from '@mig-studio/contracts';
import { assertNoFollow, resolveStoragePath } from '@mig-studio/media-core';
import type { FastifyRequest } from 'fastify';

import type { BackendApp } from '../../backend-app.js';
import { parseDomainBody, parseIdParam } from '../../http/domain-input.js';
import { DomainError } from '../domain-error.js';
import type { AssetImportService, IncomingAssetFile } from './asset-import-service.js';
import type { AssetService } from './asset-service.js';

/** Зависимости маршрутов ассетов. */
export interface AssetRoutesOptions {
  readonly assets: AssetService;
  readonly importer: AssetImportService;
  /** Корень storage: используется для потоковой выдачи содержимого. */
  readonly storageRoot: string;
}

/** Регистрирует маршруты домена ассетов. */
export function registerAssetRoutes(app: BackendApp, options: AssetRoutesOptions): void {
  app.get('/api/v1/assets/limits', async () => {
    return options.importer.readLimits();
  });

  app.get('/api/v1/projects/:projectId/assets', async (request) => {
    const projectId = parseIdParam(request.params, 'projectId');
    const query = parseDomainBody(assetListQuerySchema, request.query ?? {});
    return options.assets.list(projectId, query);
  });

  app.post('/api/v1/projects/:projectId/assets/import', async (request, reply) => {
    const projectId = parseIdParam(request.params, 'projectId');
    const query = parseDomainBody(assetImportQuerySchema, request.query ?? {});

    const response = await options.importer.importFiles(
      projectId,
      readMultipartFiles(request),
      {
        category: query.category ?? 'other',
        ...(query.episodeId === undefined ? {} : { episodeId: query.episodeId }),
        ...(query.description === undefined ? {} : { description: query.description }),
      },
    );

    return reply.status(201).send(assetImportResponseSchema.parse(response));
  });

  app.get('/api/v1/assets/:assetId', async (request) => {
    const assetId = parseIdParam(request.params, 'assetId');
    return options.assets.get(assetId);
  });

  app.patch('/api/v1/assets/:assetId', async (request) => {
    const assetId = parseIdParam(request.params, 'assetId');
    const input = parseDomainBody(assetUpdateRequestSchema, request.body);
    return options.assets.update(assetId, input);
  });

  app.post('/api/v1/assets/:assetId/archive', async (request) => {
    const assetId = parseIdParam(request.params, 'assetId');
    return options.assets.archive(assetId);
  });

  app.post('/api/v1/assets/:assetId/scenes', async (request) => {
    const assetId = parseIdParam(request.params, 'assetId');
    const input = parseDomainBody(assetSceneLinkRequestSchema, request.body);
    return options.assets.linkScene(assetId, input);
  });

  app.delete('/api/v1/assets/:assetId/scenes/:sceneId', async (request) => {
    const assetId = parseIdParam(request.params, 'assetId');
    const sceneId = parseIdParam(request.params, 'sceneId');
    return options.assets.unlinkScene(assetId, sceneId);
  });

  app.get('/api/v1/assets/:assetId/content', async (request, reply) => {
    const assetId = parseIdParam(request.params, 'assetId');
    const asset = options.assets.get(assetId);
    const absolutePath = resolveStoragePath(options.storageRoot, asset.storedPath);

    // Содержимое отдаётся потоком по проверенному пути: no-follow исключает
    // выход за пределы storage root через символическую ссылку (ADR-048).
    assertNoFollow(absolutePath);

    reply.header('content-type', asset.mimeType);
    reply.header('content-length', String(asset.sizeBytes));
    reply.header('cache-control', 'no-store');
    return reply.send(createReadStream(absolutePath));
  });

  app.delete('/api/v1/assets/:assetId', async (request) => {
    const assetId = parseIdParam(request.params, 'assetId');
    await options.assets.remove(assetId);
    return { deleted: true, assetId };
  });
}

/**
 * Отдаёт файлы multipart-запроса как асинхронный поток.
 *
 * Файлы обрабатываются по мере чтения: буфер multipart-разбора не растёт.
 */
async function* readMultipartFiles(request: FastifyRequest): AsyncGenerator<IncomingAssetFile> {
  let sawField = false;

  for await (const part of request.parts()) {
    if (part.type === 'field') {
      sawField = true;
      continue;
    }

    if (sawField) {
      throw new DomainError('DOMAIN_VALIDATION_FAILED', {
        message: 'Multipart-поля не поддерживаются: параметры импорта передаются в query.',
      });
    }

    yield { filename: part.filename, stream: part.file };
  }
}
