/**
 * REST-маршруты производственного конвейера сцены.
 *
 * Маршруты группы `/scenes/:sceneId` из `docs/ARCHITECTURE.md` §6.2:
 * композиция сцены, локальная генерация голоса и постановка рендера.
 * Маршрут только разбирает вход и вызывает один use case: доменные правила
 * живут в сервисе модуля `production`.
 */
import {
  sceneCompositionUpdateRequestSchema,
  sceneDialogueVoiceRequestSchema,
  sceneRenderRequestSchema,
} from '@mig-studio/contracts';

import type { BackendApp } from '../../backend-app.js';
import { parseDomainBody, parseIdParam } from '../../http/domain-input.js';
import { join } from 'node:path';
import type { ProductionService } from './production-service.js';

/** Зависимости маршрутов производства. */
export interface ProductionRoutesOptions {
  readonly production: ProductionService;
}

/** Регистрирует маршруты производственного конвейера. */
export function registerProductionRoutes(app: BackendApp, options: ProductionRoutesOptions): void {
  app.get('/api/v1/scenes/:sceneId/composition', async (request) => {
    const sceneId = parseIdParam(request.params, 'sceneId');
    return options.production.readComposition(sceneId);
  });

  app.put('/api/v1/scenes/:sceneId/composition', async (request) => {
    const sceneId = parseIdParam(request.params, 'sceneId');
    const input = parseDomainBody(sceneCompositionUpdateRequestSchema, request.body);
    return options.production.updateComposition(sceneId, input);
  });

  app.post('/api/v1/scenes/:sceneId/dialogue/:lineId/voice', async (request, reply) => {
    const sceneId = parseIdParam(request.params, 'sceneId');
    const lineId = parseIdParam(request.params, 'lineId');
    const input = parseDomainBody(sceneDialogueVoiceRequestSchema, request.body ?? {});
    const response = await options.production.generateVoice(sceneId, lineId, input);
    return reply.status(201).send(response);
  });

  app.post('/api/v1/scenes/:sceneId/render', async (request, reply) => {
    const sceneId = parseIdParam(request.params, 'sceneId');
    const input = parseDomainBody(sceneRenderRequestSchema, request.body ?? {});
    const response = await options.production.renderScene(sceneId, input);
    return reply.status(202).send(response);
  });

  app.get('/api/v1/production/engines', async () => {
    return options.production.readEngines();
  });

  app.post('/api/v1/production/engines/refresh', async () => {
    return options.production.refreshEngines();
  });

  /** Скачать готовый MP4 анимационного ядра (legacy Miron/Gera demo). */
  app.get('/api/v1/projects/:projectId/animation-core-test/download', async (_request, reply) => {
    const { createReadStream, existsSync, statSync } = await import('node:fs');
    const filePath = join(process.cwd(), 'docs', 'art', 'characters', 'miron-gera', 'deliverables', 'miron-core-test.mp4');
    if (!existsSync(filePath)) {
      return reply.status(404).send({ error: 'NOT_FOUND' });
    }
    const stats = statSync(filePath);
    return reply
      .header('Content-Type', 'video/mp4')
      .header('Content-Length', String(stats.size))
      .send(createReadStream(filePath));
  });

  /** Рендер анимационного ядра (legacy Miron/Gera demo, Animation Core Test). */
  app.post('/api/v1/projects/:projectId/animation-core-test/render', async (request) => {
    const projectId = parseIdParam(request.params, 'projectId');
    const { spawn } = await import('node:child_process');
    const { join } = await import('node:path');

    const scriptPath = join(process.cwd(), 'scripts', 'animation-core-test.mjs');
    const child = spawn('node', [scriptPath], {
      cwd: process.cwd(),
      stdio: ['pipe', 'pipe', 'pipe'],
    });

    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (data) => { stdout += data.toString(); });
    child.stderr.on('data', (data) => { stderr += data.toString(); });

    child.on('close', (code) => {
      if (code === 0) {
        console.log('Animation core test completed:', stdout);
      } else {
        console.error('Animation core test failed:', stderr);
      }
    });

    return { jobId: `animation-core-test-${projectId}`, status: 'rendering' };
  });
}
