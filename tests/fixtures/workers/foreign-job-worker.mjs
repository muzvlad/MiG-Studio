/**
 * Fixture-worker: отправляет сообщение с чужим `jobId`.
 *
 * Сценарий TC-06-04: worker не может влиять на задачу, которая ему не
 * назначена: сообщение игнорируется, чужая задача остаётся в `queued`.
 */
import { createFixtureWorker, sendHeartbeat, sendStarted } from './worker-kit.mjs';

createFixtureWorker({
  workerId: 'foreign-job-worker',
  capabilities: ['diagnostic.demo'],
  onRun(message, context) {
    sendStarted(context);

    context.send({
      type: 'progress',
      protocolVersion: context.state.protocolVersion,
      jobId: '00000000-0000-4000-8000-000000000000',
      attempt: message.attempt,
      attemptId: message.attemptId,
      fencingToken: message.fencingToken,
      progress: 99,
      stage: 'foreign',
    });

    const timer = setInterval(() => {
      sendHeartbeat(context);
    }, 50);
    timer.unref();
  },
});
