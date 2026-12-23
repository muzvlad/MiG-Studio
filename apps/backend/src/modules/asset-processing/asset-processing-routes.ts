/**
 * Маршруты обработки анимационных клипов (SPEC-058, motion validation).
 *
 * Маршруты только разбирают вход и вызывают один use case: доменные правила
 * живут в сервисе модуля animation-resolution.
 */
import type { BackendApp } from '../../backend-app.js';
import { parseDomainBody } from '../../http/domain-input.js';
import type { AssetProcessingService } from './asset-processing-service.js';
import { z } from 'zod';

/** Зависимости маршрутов обработки анимационных клипов. */
export interface AssetProcessingRoutesOptions {
  readonly assetProcessingService: AssetProcessingService;
}

/** Схема документа клипа для валидации временной шкалы. */
const timelineClipDocumentSchema = z.object({
  version: z.literal(1),
  durationMs: z.number().int().positive(),
  loop: z.boolean(),
  tracks: z.array(
    z.object({
      target: z.enum(['character', 'bone', 'part']),
      keyframes: z.array(
        z.object({
          timeMs: z.number(),
          rotation: z.number(),
          offsetX: z.number(),
          offsetY: z.number(),
          scale: z.number(),
          opacity: z.number(),
          interpolation: z.enum(['linear', 'step']),
        }),
      ),
    }),
  ).default([]),
});

/** Схема сегмента временной шкалы. */
const timelineSegmentSchema = z.object({
  document: timelineClipDocumentSchema,
  startMs: z.number().int().nonnegative(),
  endMs: z.number().int().nonnegative(),
});

/** Схема тела запроса валидации временной шкалы. */
const validateTimelineRequestSchema = z.object({
  segments: z.array(timelineSegmentSchema),
});

/** Регистрирует маршруты обработки анимационных клипов. */
export function registerAssetProcessingRoutes(app: BackendApp, options: AssetProcessingRoutesOptions): void {
  app.get('/api/v1/animation-resolution/validate-clip', async (request) => {
    const { clipId } = request.query as { clipId?: string };
    if (!clipId) {
      return { valid: false, error: 'clipId is required' };
    }
    const result = await options.assetProcessingService.validateClipMotion(clipId);
    return { valid: result.valid, report: result.report };
  });

  app.post('/api/v1/animation-resolution/validate-timeline', async (request) => {
    const { segments } = parseDomainBody(validateTimelineRequestSchema, request.body as any);
    const result = await options.assetProcessingService.validateTimelineMotion(segments);
    return { valid: result.valid, findings: result.findings };
  });
}
