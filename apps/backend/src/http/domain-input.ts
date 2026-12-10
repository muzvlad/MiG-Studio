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

/**
 * Извлекает необязательный идентификатор из query-строки.
 *
 * Отсутствие параметра — штатный случай: обзор без выбранного проекта
 * возвращает пустую сводку, а не ошибку.
 */
export function parseOptionalIdQuery(query: unknown, name: string): string | null {
  if (typeof query !== 'object' || query === null) {
    return null;
  }

  const value = (query as Record<string, unknown>)[name];
  if (value === undefined || value === null || value === '') {
    return null;
  }

  const result = entityIdSchema.safeParse(value);
  if (!result.success) {
    throw new DomainError('NOT_FOUND');
  }
  return result.data;
}

/**
 * Извлекает значение параметра из закрытого списка.
 *
 * Значение вне allowlist'а — доменный отказ: перечисление допустимых значений
 * остаётся в домене, а HTTP-слой только разбирает вход.
 */
export function parseEnumParam<T extends string>(
  params: unknown,
  name: string,
  allowed: readonly T[],
): T {
  if (typeof params !== 'object' || params === null) {
    throw new DomainError('NOT_FOUND');
  }

  const value = (params as Record<string, unknown>)[name];
  if (typeof value !== 'string') {
    throw new DomainError('NOT_FOUND');
  }

  const match = allowed.find((candidate) => candidate === value);
  if (match === undefined) {
    throw new DomainError('DOMAIN_VALIDATION_FAILED', {
      details: {
        issues: [{ path: name, message: 'Неизвестное значение параметра.' }],
      },
    });
  }
  return match;
}
