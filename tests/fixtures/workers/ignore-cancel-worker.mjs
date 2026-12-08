/**
 * Fixture-worker: игнорирует запрос отмены.
 *
 * Сценарий TC-06-08: worker не подтверждает отмену, backend принудительно
 * завершает процесс, задача переходит в `cancelled`.
 */
import { createFixtureWorker, sendStarted } from './worker-kit.mjs';

createFixtureWorker({
  workerId: 'ignore-cancel-worker',
  capabilities: ['diagnostic.demo'],
  onRun(message, context) {
    sendStarted(context);
    setInterval(() => undefined, 1_000);
  },
  onCancel() {
    // Отмена намеренно игнорируется: подтверждение не отправляется.
  },
});
