/**
 * Fixture-worker: отправляет сообщение неизвестного типа.
 *
 * Сценарий TC-06-03: неизвестный тип сообщения игнорируется, состояние job'а
 * не меняется, отклонение попадает в журнал задачи.
 */
import { createFixtureWorker, sendHeartbeat, sendStarted } from './worker-kit.mjs';

createFixtureWorker({
  workerId: 'unknown-message-worker',
  capabilities: ['diagnostic.demo'],
  onRun(message, context) {
    sendStarted(context);

    context.send({
      type: 'unknown-event',
      protocolVersion: context.state.protocolVersion,
      jobId: message.jobId,
      attempt: message.attempt,
      attemptId: message.attemptId,
      fencingToken: message.fencingToken,
    });

    const timer = setInterval(() => {
      sendHeartbeat(context);
    }, 50);
    timer.unref();
  },
});
