/**
 * Fixture-worker: handshake проходит, но heartbeat worker не отправляет.
 *
 * Сценарий отмены задачи видео: worker молчит, поэтому отмена видна как
 * `cancelled`, а не как результат.
 */
import { createFixtureWorker, sendStarted } from './worker-kit.mjs';

createFixtureWorker({
  workerId: 'video-silent-worker',
  capabilities: ['generate_video'],
  onRun(message, context) {
    sendStarted(context);
    setInterval(() => undefined, 1_000);
  },
});
