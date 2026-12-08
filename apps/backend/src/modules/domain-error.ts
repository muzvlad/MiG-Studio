/**
 * Доменный отказ модулей.
 *
 * Модуль сообщает машинный код из единого реестра `packages/contracts`, а не
 * HTTP-статус: статус и безопасное сообщение выводятся из реестра в
 * HTTP-слое (`docs/ARCHITECTURE.md` §6.3). Класс лежит в слое модулей, чтобы
 * домен не зависел от HTTP-фреймворка.
 */
import type { ApiErrorCode } from '@mig-studio/contracts';

/** Опции доменного отказа. */
export interface DomainErrorOptions {
  /** Безопасное сообщение; если не задано, берётся сообщение реестра. */
  readonly message?: string;
  /** Безопасные машинные детали ответа. */
  readonly details?: Readonly<Record<string, unknown>>;
  /** Причина отказа для диагностики; наружу не выдаётся. */
  readonly cause?: unknown;
}

/** Ожидаемый отказ доменного модуля. */
export class DomainError extends Error {
  readonly code: ApiErrorCode;

  readonly details: Readonly<Record<string, unknown>> | undefined;

  constructor(code: ApiErrorCode, options: DomainErrorOptions = {}) {
    super(options.message ?? '', { cause: options.cause });
    this.name = 'DomainError';
    this.code = code;
    this.details = options.details;
  }

  /** Сообщение домена или `undefined`, если используется безопасный текст реестра. */
  get domainMessage(): string | undefined {
    return this.message === '' ? undefined : this.message;
  }
}
