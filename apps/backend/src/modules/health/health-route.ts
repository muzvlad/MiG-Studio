/**
 * Health-модуль backend.
 *
 * На этапе 1 модуль отвечает только на `GET /api/v1/health` и проверяет, что
 * процесс поднялся. Диагностика схемы БД и storage появляется вместе с
 * backend kernel (этап 3) — сейчас она была бы фиктивной.
 */
import type { FastifyInstance } from 'fastify';
import { healthResponseSchema } from '@mig-studio/contracts';

export function registerHealthRoute(app: FastifyInstance): void {
  app.get('/api/v1/health', async () => {
    return healthResponseSchema.parse({
      status: 'ok',
      service: 'mig-studio-backend',
      uptimeSeconds: Math.round(process.uptime() * 1000) / 1000,
    });
  });
}
