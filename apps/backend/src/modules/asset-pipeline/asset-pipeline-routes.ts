/**
 * REST-маршруты конвейера обработки графических ассетов (SPEC-061, P0).
 *
 * Группа `/api/v1/asset-pipeline`: импорт, анализ, удаление фона,
 * сегментация, обработка контуров, экспорт.
 *
 * Маршруты только разбирают вход и вызывают сервис конвейера. Доменная
 * логика живет в `asset-pipeline-service.ts`.
 */
import { z } from 'zod';

import {
  assetPipelineBackgroundRemoveSchema,
  assetPipelineEdgeRefineSchema,
  assetPipelineExportSchema,
  assetPipelineMaskEditSchema,
  assetPipelineMaskExportSchema,
  assetPipelineReconstructSchema,
  assetPipelineSegmentSchema,
} from '@mig-studio/contracts';

import type { BackendApp } from '../../backend-app.js';
import { parseDomainBody, parseIdParam } from '../../http/domain-input.js';
import { DomainError } from '../domain-error.js';
import type { AssetPipelineService } from './asset-pipeline-service.js';

/** Зависимости маршрутов конвейера ассетов. */
export interface AssetPipelineRoutesOptions {
  readonly assetPipelineService: AssetPipelineService;
}

/** Регистрирует маршруты конвейера обработки ассетов. */
export function registerAssetPipelineRoutes(app: BackendApp, options: AssetPipelineRoutesOptions): void {
  /** Импорт изображения. */
  app.post('/api/v1/projects/:projectId/asset-pipeline/import', async (request, reply) => {
    const projectId = parseIdParam(request.params, 'projectId');

    const parts = await request.parts();
    let fileBuffer: Buffer | null = null;
    let fileName = '';

    for await (const part of parts) {
      if (part.type === 'file') {
        const chunks: Buffer[] = [];
        for await (const chunk of part.file) {
          chunks.push(Buffer.from(chunk));
        }
        fileBuffer = Buffer.concat(chunks);
        fileName = part.filename ?? 'unknown';
      }
    }

    if (!fileBuffer) {
      return reply.status(400).send({ error: 'file is required' });
    }

    try {
      const result = await options.assetPipelineService.importImage(projectId, fileBuffer, fileName);
      return reply.status(201).send(result);
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'неизвестная ошибка импорта';
      throw new DomainError('ASSET_IMPORT_FAILED', { message });
    }
  });

  /** Анализ изображения. */
  app.post('/api/v1/asset-pipeline/analyze', async (request) => {
    const body = parseDomainBody(
      z.object({
        assetId: z.string().min(1),
        storedPath: z.string().min(1),
      }),
      request.body as any,
    );

    const result = await options.assetPipelineService.analyzeImage(body.storedPath);
    return result;
  });

  /** Удаление фона. */
  app.post('/api/v1/asset-pipeline/background-remove', async (request) => {
    const input = parseDomainBody(assetPipelineBackgroundRemoveSchema, request.body as any);

    try {
      const result = await options.assetPipelineService.removeBackground(input);
      return result;
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'неизвестная ошибка удаления фона';
      if (message.includes('недоступна')) {
        throw new DomainError('MODEL_UNAVAILABLE', { message });
      }
      throw new DomainError('BACKGROUND_REMOVAL_FAILED', { message });
    }
  });

  /** Сегментация объектов. */
  app.post('/api/v1/asset-pipeline/segment', async (request) => {
    const input = parseDomainBody(assetPipelineSegmentSchema, request.body as any);

    try {
      const result = await options.assetPipelineService.segmentObjects(input);
      return result;
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'неизвестная ошибка сегментации';
      if (message.includes('недоступна')) {
        throw new DomainError('MODEL_UNAVAILABLE', { message });
      }
      throw new DomainError('SEGMENTATION_FAILED', { message });
    }
  });

  /** Обработка контуров. */
  app.post('/api/v1/asset-pipeline/edge-refine', async (request) => {
    const input = parseDomainBody(assetPipelineEdgeRefineSchema, request.body as any);

    try {
      const result = await options.assetPipelineService.refineEdges(input);
      return result;
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'неизвестная ошибка обработки контуров';
      throw new DomainError('EDGE_REFINEMENT_FAILED', { message });
    }
  });

  /** Экспорт результата. */
  app.post('/api/v1/asset-pipeline/export', async (request) => {
    const input = parseDomainBody(assetPipelineExportSchema, request.body as any);

    try {
      const result = await options.assetPipelineService.exportImage(input);
      return result;
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'неизвестная ошибка экспорта';
      throw new DomainError('ASSET_EXPORT_FAILED', { message });
    }
  });

  /** Сохранение отредактированной маски. */
  app.post('/api/v1/asset-pipeline/save-mask', async (request) => {
    const input = parseDomainBody(assetPipelineMaskEditSchema, request.body as any);

    try {
      const result = await options.assetPipelineService.saveMask(input);
      return result;
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'неизвестная ошибка сохранения маски';
      throw new DomainError('ASSET_EXPORT_FAILED', { message });
    }
  });

  /** Экспорт маскированного объекта с прозрачностью. */
  app.post('/api/v1/asset-pipeline/export-masked-object', async (request) => {
    const input = parseDomainBody(assetPipelineMaskExportSchema, request.body as any);

    try {
      const result = await options.assetPipelineService.exportMaskedObject(input);
      return result;
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'неизвестная ошибка экспорта маски';
      throw new DomainError('ASSET_EXPORT_FAILED', { message });
    }
  });

  /** Реконструкция скрытых областей (инпейнтинг). */
  app.post('/api/v1/asset-pipeline/reconstruct', async (request) => {
    const input = parseDomainBody(assetPipelineReconstructSchema, request.body as any);

    try {
      const result = await options.assetPipelineService.reconstructImage(input);
      return result;
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : 'неизвестная ошибка реконструкции';
      if (message.includes('недоступна')) {
        throw new DomainError('MODEL_UNAVAILABLE', { message });
      }
      throw new DomainError('RECONSTRUCTION_FAILED', { message });
    }
  });

  /** Проверка доступности моделей. */
  app.get('/api/v1/asset-pipeline/models', async () => {
    return options.assetPipelineService.checkAllModels();
  });
}
