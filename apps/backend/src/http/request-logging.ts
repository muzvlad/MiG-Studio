/**
 * Структурированное логирование запросов.
 *
 * Запись формируется вручную: Fastify не логирует запросы сам, потому что
 * `disableRequestLogging` включён. В лог попадают только безопасные поля из
 * `docs/ARCHITECTURE.md` §15: маршрут-шаблон, метод, статус, длительность и
 * идентификатор запроса. Тело, query-значения, cookies и заголовки не пишутся.
 */
import type { BackendApp } from '../backend-app.js';

/** Округление длительности до микросекунд. */
function roundDuration(durationMs: number): number {
  return Math.round(durationMs * 1000) / 1000;
}

export function registerRequestLogging(app: BackendApp): void {
  app.addHook('onResponse', async (request, reply) => {
    request.log.info(
      {
        event: 'request.completed',
        requestId: request.id,
        method: request.method,
        route: request.routeOptions.url ?? null,
        status: reply.statusCode,
        durationMs: roundDuration(reply.elapsedTime),
      },
      'запрос завершён',
    );
  });
}
