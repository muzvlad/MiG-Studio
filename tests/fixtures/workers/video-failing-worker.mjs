/**
 * Fixture-worker: сообщает нормализованную ошибку по задаче видео.
 *
 * Проверяется поведение backend'а: сбой исполнителя переводит задачу в
 * `failed`, а вариант сцены остаётся видимым с причиной сбоя.
 */
import { createFixtureWorker, sendStarted } from './worker-kit.mjs';

createFixtureWorker({
  workerId: 'video-failing-worker',
  capabilities: ['generate_video'],
  onRun(message, context) {
    sendStarted(context);
    context.send({
      type: 'failed',
      protocolVersion: context.state.protocolVersion,
      jobId: message.jobId,
      attempt: message.attempt,
      attemptId: message.attemptId,
      fencingToken: message.fencingToken,
      errorCode: 'VIDEO_FAILED',
      errorMessage: 'Локальный видеодвижок не вернул результат',
    });
    process.exit(0);
  },
});
