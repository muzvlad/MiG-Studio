/**
 * Часы как инфраструктурный порт.
 *
 * Модули не вызывают `Date.now()` напрямую: время передаётся явно, поэтому
 * audit-записи и будущие доменные операции можно проверить детерминированно.
 */
export interface Clock {
  /** Текущее время, Unix epoch в миллисекундах. */
  now(): number;
}

/** Системные часы. */
export function createClock(): Clock {
  return {
    now(): number {
      return Date.now();
    },
  };
}

/**
 * Форматирует момент времени для ответа API.
 *
 * В БД время хранится в Unix epoch (миллисекунды), в JSON-ответе используется
 * ISO-8601 в UTC: формат однозначен и не зависит от локали клиента.
 */
export function toIsoTimestamp(epochMilliseconds: number): string {
  return new Date(epochMilliseconds).toISOString();
}
