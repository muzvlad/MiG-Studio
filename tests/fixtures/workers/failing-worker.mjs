/**
 * Fixture-worker: сообщает нормализованную ошибку.
 *
 * Сценарий TC-06-12/TC-06-06: worker отправляет `failed`, backend переводит
 * задачу в очередь для повторной попытки либо в `failed` с
 * `RETRY_LIMIT_EXCEEDED`, когда попытки исчерпаны.
 */
import { createFixtureWorker, sendStarted } from './worker-kit.mjs';

createFixtureWorker({
  workerId: 'failing-worker',
  capabilities: ['diagnostic.demo'],
  onRun(message, context) {
    sendStarted(context);
    context.send({
      type: 'failed',
      protocolVersion: context.state.protocolVersion,
      jobId: message.jobId,
      attempt: message.attempt,
      attemptId: message.attemptId,
      fencingToken: message.fencingToken,
      errorCode: 'RENDER_ADAPTER_UNAVAILABLE',
      errorMessage: 'Исполнитель не смог выполнить задачу',
    });
    process.exit(0);
  },
});
