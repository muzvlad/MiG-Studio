/**
 * Fixture-worker: handshake проходит, worker остаётся живым.
 *
 * Сценарий TC-06-01: после успешного handshake backend фиксирует
 * `jobs.worker_id`, `jobs.protocol_version` и статус `running`, а задание
 * отправляется worker'у.
 */
import { createFixtureWorker, sendHeartbeat, sendStarted } from './worker-kit.mjs';

createFixtureWorker({
  workerId: 'stable-worker',
  capabilities: ['diagnostic.demo'],
  onRun(message, context) {
    sendStarted(context);

    const timer = setInterval(() => {
      sendHeartbeat(context);
    }, 50);
    timer.unref();
  },
});
