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
