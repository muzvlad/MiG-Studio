/**
 * Контракт health-endpoint'а (ADR-004, архитектура §6.2: `GET /api/v1/health`).
 *
 * Контракт — единственный источник истины для формы ответа: backend собирает
 * ответ и проверяет его этой схемой, frontend разбирает ответ той же схемой.
 *
 * `status` описывает backend в целом, `database.status` — только доступность
 * базы. Эти состояния не смешиваются: приложение может работать, пока база
 * недоступна, и health обязан показать это без фиктивного `ok`.
 */
import { z } from 'zod';

export const healthStatusSchema = z.enum(['ok', 'degraded']);

export type HealthStatus = z.infer<typeof healthStatusSchema>;

export const healthDatabaseStatusSchema = z.enum(['ok', 'unavailable']);

export type HealthDatabaseStatus = z.infer<typeof healthDatabaseStatusSchema>;

export const healthResponseSchema = z.object({
  status: healthStatusSchema,
  service: z.literal('mig-studio-backend'),
  uptimeSeconds: z.number().nonnegative(),
  database: z.object({
    status: healthDatabaseStatusSchema,
    schemaVersion: z.string().min(1).nullable(),
  }),
});

export type HealthResponse = z.infer<typeof healthResponseSchema>;
