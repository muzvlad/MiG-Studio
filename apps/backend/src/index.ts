/**
 * Entrypoint backend.
 *
 * Отвечает только за запуск, обработку сигналов и корректное завершение.
 * Composition root, HTTP-слой и модули живут в отдельных файлах.
 */
import { bootstrap, shutdown } from './bootstrap/index.js';

async function main(): Promise<void> {
  const runtime = await bootstrap();

  runtime.logger.info(
    {
      event: 'backend.started',
      host: runtime.config.host,
      port: runtime.config.port,
      storageRoot: 'configured',
    },
    'backend запущен',
  );

  let stopping = false;
  const stop = async (signal: NodeJS.Signals): Promise<void> => {
    if (stopping) {
      return;
    }
    stopping = true;

    runtime.logger.info({ event: 'backend.stopping', signal }, 'получен сигнал завершения');

    try {
      await shutdown(runtime);
    } catch (error: unknown) {
      runtime.logger.error(
        {
          event: 'backend.shutdown_failed',
          errorName: error instanceof Error ? error.name : 'UnknownError',
        },
        'backend завершился с ошибкой shutdown',
      );
      process.exitCode = 1;
    }
  };

  process.once('SIGINT', () => {
    void stop('SIGINT');
  });
  process.once('SIGTERM', () => {
    void stop('SIGTERM');
  });
}

main().catch((error: unknown) => {
  const name = error instanceof Error ? error.name : 'UnknownError';
  const message = error instanceof Error ? error.message : String(error);
  process.stderr.write(`backend не запустился: ${name}: ${message}\n`);
  process.exitCode = 1;
});
