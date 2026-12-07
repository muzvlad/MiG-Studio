/**
 * Контракт version-endpoint'а (`GET /api/v1/version`).
 *
 * Документированного формата на момент Stage 3 не было: `docs/ARCHITECTURE.md`
 * §15 требует показать версию приложения и schema version, но не задаёт тело
 * ответа. Контракт фиксирует минимальное предложение и не расширяет публичный
 * API молча.
 *
 * Абсолютные пути, имена каталогов и параметры запуска не выдаются:
 * `nodeVersion` — единственная безопасная информация о сборке.
 */
import { z } from 'zod';

export const versionResponseSchema = z.object({
  service: z.literal('mig-studio-backend'),
  version: z.string().min(1),
  schemaVersion: z.string().min(1).nullable(),
  build: z.object({
    nodeVersion: z.string().min(1),
  }),
});

export type VersionResponse = z.infer<typeof versionResponseSchema>;
