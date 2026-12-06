/**
 * Контракт health-endpoint'а (ADR-004, архитектура §6.2: `GET /api/v1/health`).
 *
 * Контракт — единственный источник истины для формы ответа: backend собирает
 * ответ и проверяет его этой схемой, frontend разбирает ответ той же схемой.
 */
import { z } from 'zod';

export const healthResponseSchema = z.object({
  status: z.literal('ok'),
  service: z.literal('mig-studio-backend'),
  uptimeSeconds: z.number().nonnegative(),
});

export type HealthResponse = z.infer<typeof healthResponseSchema>;
