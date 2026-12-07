/**
 * Тип Fastify-приложения backend.
 *
 * Логгер передаётся экземпляром pino, поэтому тип приложения фиксирует
 * конкретный логгер. Один псевдоним используется всеми регистраторами, чтобы
 * несовпадение generic-параметров не превращалось в `as`-приведение.
 */
import type {
  FastifyInstance,
  RawReplyDefaultExpression,
  RawRequestDefaultExpression,
  RawServerDefault,
} from 'fastify';
import type pino from 'pino';

export type BackendApp = FastifyInstance<
  RawServerDefault,
  RawRequestDefaultExpression<RawServerDefault>,
  RawReplyDefaultExpression<RawServerDefault>,
  pino.Logger
>;
