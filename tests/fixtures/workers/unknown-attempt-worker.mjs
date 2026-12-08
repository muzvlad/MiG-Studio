/**
 * Fixture-worker: отправляет `completed` с несуществующим `attemptId`.
 *
 * Сценарий TC-14-06: попытка должна существовать в БД, иначе сообщение не
 * является допустимым источником результата.
 */
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { createFixtureWorker, sendHeartbeat, sendStarted } from './worker-kit.mjs';

createFixtureWorker({
  workerId: 'unknown-attempt-worker',
  capabilities: ['diagnostic.demo'],
  onRun(message, context) {
    sendStarted(context);

    const content = 'результат неизвестной попытки';
    writeFileSync(join(process.cwd(), 'result.txt'), content, 'utf8');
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
      attemptId: '99999999-9999-4999-8999-999999999999',
      fencingToken: message.fencingToken,
      output: [{ path: 'result.txt', sha256, size: Buffer.byteLength(content, 'utf8') }],
    });
  },
});
