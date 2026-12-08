/**
 * Fixture-worker: подтверждает отмену graceful-сигналом.
 *
 * Сценарий TC-06-07: worker отвечает `cancelled`, задача переходит в
 * `cancelled`, отмена зафиксирована в БД до подтверждения.
 */
import { createFixtureWorker, sendStarted } from './worker-kit.mjs';

createFixtureWorker({
  workerId: 'cancel-worker',
  capabilities: ['diagnostic.demo'],
  onRun(message, context) {
    sendStarted(context);
    setInterval(() => undefined, 1_000);
  },
  onCancel(message, context) {
    context.send({
      type: 'cancelled',
      protocolVersion: context.state.protocolVersion,
      jobId: message.jobId,
      attempt: message.attempt,
      attemptId: message.attemptId,
      fencingToken: message.fencingToken,
      reason: 'Отмена подтверждена fixture-worker\'ом',
    });
    process.exit(0);
  },
});
