/**
 * Fixture-worker: сообщает об отмене, но присылает результат.
 *
 * Сценарий TC-14-07: результат отменённой попытки не публикуется, задача
 * переходит в `cancelled`, финальный файл не создаётся.
 */
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { createFixtureWorker, sendStarted } from './worker-kit.mjs';

createFixtureWorker({
  workerId: 'cancel-then-complete-worker',
  capabilities: ['diagnostic.demo'],
  onRun(message, context) {
    sendStarted(context);
    setInterval(() => undefined, 1_000);
  },
  onCancel(message, context) {
    const content = 'результат после отмены';
    writeFileSync(join(process.cwd(), 'result.txt'), content, 'utf8');
    const sha256 = createHash('sha256').update(content).digest('hex');

    context.send({
      type: 'completed',
      protocolVersion: context.state.protocolVersion,
      jobId: message.jobId,
      attempt: message.attempt,
      attemptId: message.attemptId,
      fencingToken: message.fencingToken,
      output: [{ path: 'result.txt', sha256, size: Buffer.byteLength(content, 'utf8') }],
    });
    process.exit(0);
  },
});
