/**
 * Fixture-worker: handshake проходит, но heartbeat worker не отправляет.
 *
 * Сценарий TC-06-05: зависший worker не должен оставлять задачу в состоянии
 * `running` бесконечно.
 */
import { createFixtureWorker, sendStarted } from './worker-kit.mjs';

createFixtureWorker({
  workerId: 'silent-worker',
  capabilities: ['diagnostic.demo'],
  onRun(message, context) {
    sendStarted(context);
    // Heartbeat намеренно не отправляется: процесс молчит до принудительного
    // завершения со стороны backend.
    setInterval(() => undefined, 1_000);
  },
});
