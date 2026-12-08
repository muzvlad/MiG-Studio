/**
 * Разбор входных данных доменного слоя.
 *
 * Fastify проверяет транспортную часть запроса, а доменные ограничения
 * (граница Bible, роли профилей, идентификаторы сущностей) проверяет модуль.
 * Ошибка разбора — ожидаемый доменный отказ: она возвращается с кодом
 * `DOMAIN_VALIDATION_FAILED` и списком отклонённых полей, без stack trace и
 * внутренних имён (`docs/ARCHITECTURE.md` §6.3).
 */
import { z } from 'zod';

import { entityIdSchema } from '@mig-studio/contracts';

import { DomainError } from '../modules/domain-error.js';

/** Отклонённое поле и причина отказа. */
export interface DomainValidationIssue {
  readonly path: string;
  readonly message: string;
}

/** Разбирает тело запроса по доменной схеме. */
export function parseDomainBody<TSchema extends z.ZodType>(
  schema: TSchema,
  body: unknown,
): z.infer<TSchema> {
  const result = schema.safeParse(body);
  if (result.success) {
    return result.data;
  }

  const issues: DomainValidationIssue[] = result.error.issues.map((issue) => ({
    path: issue.path.map((segment) => String(segment)).join('.'),
    message: issue.message,
  }));

  throw new DomainError('DOMAIN_VALIDATION_FAILED', { details: { issues } });
}

/**
 * Извлекает идентификатор сущности из параметров маршрута.
 *
 * Некорректный идентификатор означает, что запрошенного ресурса не существует:
 * ответ `404 NOT_FOUND` не выдаёт информации о внутренних правилах хранения.
 */
export function parseIdParam(params: unknown, name: string): string {
  if (typeof params !== 'object' || params === null) {
    throw new DomainError('NOT_FOUND');
  }

  const value = (params as Record<string, unknown>)[name];
  const result = entityIdSchema.safeParse(value);
  if (!result.success) {
    throw new DomainError('NOT_FOUND');
  }
  return result.data;
}
