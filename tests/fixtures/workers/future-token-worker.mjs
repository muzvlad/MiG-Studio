/**
 * Fixture-worker: отправляет `completed` с fencing token впереди текущего.
 *
 * Сценарий TC-14-05 (вторая часть): значение больше текущего токена не может
 * быть выдано backend'ом и означает подмену протокола — сообщение
 * отклоняется с `ATTEMPT_FENCING_VIOLATION`.
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { createHash } from 'node:crypto';

import { createFixtureWorker, sendHeartbeat, sendStarted } from './worker-kit.mjs';

createFixtureWorker({
  workerId: 'future-token-worker',
  capabilities: ['diagnostic.demo'],
  onRun(message, context) {
    sendStarted(context);

    const fileName = 'result.txt';
    const absolutePath = join(process.cwd(), fileName);
    const content = 'будущий результат';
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
      fencingToken: message.fencingToken + 1,
      output: [{ path: fileName, sha256, size: Buffer.byteLength(content, 'utf8') }],
    });
  },
});
