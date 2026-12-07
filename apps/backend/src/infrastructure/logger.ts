/**
 * Структурированный JSON-логгер backend.
 *
 * Используется pino — тот же логгер, который Fastify применяет по умолчанию.
 * Прямая зависимость объявлена, чтобы не опираться на транзитивный пакет.
 *
 * Логгер не пишет тело запроса, cookies, заголовки авторизации и абсолютные
 * пути: redaction настроена как страховка, а request logging формирует только
 * перечисленные в `ARCHITECTURE.md` §15 безопасные поля.
 */
import pino from 'pino';

/** Имя сервиса в каждой записи лога. */
export const BACKEND_SERVICE_NAME = 'mig-studio-backend';

/** Уровни логирования, которые принимает конфигурация. */
export const LOG_LEVEL_VALUES = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;

export type LogLevel = (typeof LOG_LEVEL_VALUES)[number];

export interface CreateLoggerOptions {
  /** Уровень логирования. По умолчанию `info`. */
  readonly level?: LogLevel;
  /** Поток вывода. По умолчанию stdout; тесты передают свой поток. */
  readonly destination?: pino.DestinationStream;
}

/**
 * Создаёт JSON-логгер.
 *
 * `timestamp` — ISO-строка; `service` присутствует в каждой записи. Значения
 * `pid` и `hostname` не добавляются: они не нужны локальному однопроцессному
 * приложению и раскрывают окружение без пользы для диагностики.
 */
export function createLogger(options: CreateLoggerOptions = {}): pino.Logger {
  return pino(
    {
      level: options.level ?? 'info',
      base: { service: BACKEND_SERVICE_NAME },
      // Поле называется `timestamp`, как в `docs/ARCHITECTURE.md` §15, а не
      // стандартным для pino `time`.
      timestamp: () => `,"timestamp":"${new Date().toISOString()}"`,
      redact: {
        paths: [
          'req.headers.cookie',
          'req.headers.authorization',
          'res.headers["set-cookie"]',
        ],
        censor: '[redacted]',
      },
    },
    options.destination,
  );
}
