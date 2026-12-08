/**
 * Fixture-worker: первая попытка сообщает об ошибке, вторая завершается успешно.
 *
 * Сценарий TC-06-06: retry возвращает job в `queued`, число попыток
 * увеличивается, новая попытка получает новый `attemptId` и больший
 * `fencingToken`.
 */
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { createFixtureWorker, sendStarted } from './worker-kit.mjs';

createFixtureWorker({
  workerId: 'retry-worker',
  capabilities: ['diagnostic.demo'],
  onRun(message, context) {
    sendStarted(context);

    if (message.attempt === 1) {
      context.send({
        type: 'failed',
        protocolVersion: context.state.protocolVersion,
        jobId: message.jobId,
        attempt: message.attempt,
        attemptId: message.attemptId,
        fencingToken: message.fencingToken,
        errorCode: 'RENDER_ADAPTER_UNAVAILABLE',
        errorMessage: 'Первая попытка завершилась ошибкой',
      });
      process.exit(0);
      return;
    }

    const fileName = 'result.txt';
    const content = 'результат второй попытки';
    writeFileSync(join(process.cwd(), fileName), content, 'utf8');
    const sha256 = createHash('sha256').update(content).digest('hex');

    context.send({
      type: 'completed',
      protocolVersion: context.state.protocolVersion,
      jobId: message.jobId,
      attempt: message.attempt,
      attemptId: message.attemptId,
      fencingToken: message.fencingToken,
      output: [{ path: fileName, sha256, size: Buffer.byteLength(content, 'utf8') }],
    });
    process.exit(0);
  },
});
