/**
 * Fixture-worker: отправляет `completed` с устаревшим fencing token.
 *
 * Сценарий TC-14-05: позднее сообщение от устаревшей попытки отклоняется с
 * `STALE_ATTEMPT_REJECTED`, состояние задачи не меняется.
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { createHash } from 'node:crypto';

import { createFixtureWorker, sendHeartbeat, sendStarted } from './worker-kit.mjs';

createFixtureWorker({
  workerId: 'stale-token-worker',
  capabilities: ['diagnostic.demo'],
  onRun(message, context) {
    sendStarted(context);

    const fileName = 'result.txt';
    const absolutePath = join(process.cwd(), fileName);
    const content = 'устаревший результат';
    writeFileSync(absolutePath, content, 'utf8');
    const sha256 = createHash('sha256').update(content).digest('hex');

    const timer = setInterval(() => {
      sendHeartbeat(context);
    }, 50);
    timer.unref();

    context.send({
      type: 'completed',
      protocolVersion: context.state.protocolVersion,
      jobId: message.jobId,
      attempt: message.attempt,
      attemptId: message.attemptId,
      fencingToken: Math.max(1, message.fencingToken - 1),
      output: [{ path: fileName, sha256, size: Buffer.byteLength(content, 'utf8') }],
    });
  },
});
