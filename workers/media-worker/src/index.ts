/**
 * Entrypoint Node.js worker'а.
 *
 * На этапе 1 worker — это отдельный собираемый процесс без протокола: очередь,
 * handshake, heartbeat, fencing, retries и публикация результата появляются
 * вместе с Job Manager и Worker Protocol (этап 5).
 *
 * Процесс не должен падать из-за отсутствия функциональности, поэтому он
 * сообщает о своём состоянии и завершает работу с кодом `0`.
 */
const workerName = 'media-worker';

function printVersion(): void {
  process.stdout.write(`${workerName} 0.1.0\n`);
}

if (process.argv.includes('--version')) {
  printVersion();
} else {
  process.stdout.write(
    `${workerName}: протокол worker'а появится на этапе 5 (Job Manager и Worker Protocol).\n`,
  );
}
