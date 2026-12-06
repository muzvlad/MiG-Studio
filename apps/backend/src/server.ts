/**
 * Сборка Fastify-инстанса.
 *
 * Функция `buildServer` создаёт приложение один раз и не запускает его:
 * так один и тот же код используется и в production-запуске, и в тестах.
 * Регистрация маршрутов по доменам и browser perimeter появляются на этапах 3–5.
 */
import Fastify, { type FastifyInstance } from 'fastify';
import { registerHealthRoute } from './modules/health/health-route.js';

export function buildServer(): FastifyInstance {
  // Штатный JSON-логгер Fastify. Собственный адаптер логирования с requestId
  // и раздельными потоками логов появится на этапе 3.
  const app = Fastify({ logger: true });

  registerHealthRoute(app);

  return app;
}
