/**
 * Entrypoint обвязки Python worker'а.
 *
 * Python-приложение, Python-пакеты и обмен JSON Lines на этапе 1 не создаются:
 * здесь зафиксированы только точка входа и версия протокола. Полноценный запуск
 * worker'а появляется вместе с Job Manager и Worker Protocol (этап 5).
 */
import { WORKER_PROTOCOL_VERSION } from './protocol.js';

const workerName = 'python-worker';

function printVersion(): void {
  process.stdout.write(`${workerName} 0.1.0 (protocol ${WORKER_PROTOCOL_VERSION})\n`);
}

if (process.argv.includes('--version')) {
  printVersion();
} else {
  process.stdout.write(
    `${workerName}: протокол ${WORKER_PROTOCOL_VERSION} появится на этапе 5 (Job Manager и Worker Protocol).\n`,
  );
}
