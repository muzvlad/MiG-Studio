/**
 * Контракты Integration Registry (Stage 9).
 *
 * Статусы и диагностика инструментов возвращаются без абсолютных путей.
 * Проверка доступности выполняется явно (refresh) или по запросу статуса,
 * но не на старте приложения.
 */
import { z } from 'zod';

import { INTEGRATION_KIND_VALUES, INTEGRATION_STATUS_VALUES } from '@mig-studio/shared';

export const integrationStatusSchema = z.object({
  id: z.string().min(1),
  key: z.string().min(1),
  displayName: z.string().min(1),
  kind: z.enum(INTEGRATION_KIND_VALUES),
  status: z.enum(INTEGRATION_STATUS_VALUES),
  version: z.string().min(1).nullable(),
  lastCheckedAt: z.string().min(1).nullable(),
  /** Безопасная диагностика без путей/секретов. */
  details: z.record(z.string(), z.unknown()),
  /** Короткое человекочитаемое сообщение для UI. */
  message: z.string().nullable(),
});

export type IntegrationStatusResponse = z.infer<typeof integrationStatusSchema>;

export const integrationListResponseSchema = z.object({
  items: z.array(integrationStatusSchema),
});

export type IntegrationListResponse = z.infer<typeof integrationListResponseSchema>;

export const integrationRefreshRequestSchema = z.object({
  /** Ограничить проверку конкретными ключами; по умолчанию проверяются все. */
  keys: z.array(z.string().min(1)).max(20).optional(),
}).default({});

export type IntegrationRefreshRequest = z.infer<typeof integrationRefreshRequestSchema>;
