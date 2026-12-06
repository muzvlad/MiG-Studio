/**
 * Entrypoint backend.
 *
 * Отвечает только за запуск и корректное завершение процесса: бизнес-логики
 * здесь нет, она живёт в backend-модулях.
 */
import { buildServer } from './server.js';
import { loadBackendConfig } from './config.js';

async function main(): Promise<void> {
  const config = loadBackendConfig();
  const app = buildServer();

  let shuttingDown = false;
  const shutdown = async (signal: NodeJS.Signals): Promise<void> => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    app.log.info({ signal }, 'получен сигнал завершения, останавливаю сервер');
    await app.close();
  };

  process.once('SIGINT', () => {
    void shutdown('SIGINT');
  });
  process.once('SIGTERM', () => {
    void shutdown('SIGTERM');
  });

  await app.listen({ host: config.host, port: config.port });
  app.log.info({ host: config.host, port: config.port }, 'backend запущен');
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`backend не запустился: ${message}\n`);
  process.exitCode = 1;
});
