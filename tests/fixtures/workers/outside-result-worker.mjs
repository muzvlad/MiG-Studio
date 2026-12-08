/**
 * Fixture-worker: объявляет результат вне temp-каталога попытки.
 *
 * Сценарий TC-14-04: результат вне изолированного каталога не публикуется,
 * задача остаётся в состоянии `running`. Worker продолжает посылать heartbeat,
 * чтобы состояние задаки не изменилось по таймауту.
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { createFixtureWorker, sendHeartbeat, sendStarted } from './worker-kit.mjs';

createFixtureWorker({
  workerId: 'outside-result-worker',
  capabilities: ['diagnostic.demo'],
  onRun(message, context) {
    sendStarted(context);

    const fileName = 'result.mp4';
    const absolutePath = join(process.cwd(), fileName);
    writeFileSync(absolutePath, 'содержимое результата', 'utf8');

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
      fencingToken: message.fencingToken,
      output: [
        {
          path: `../../renders/${message.jobId}/${fileName}`,
          sha256: 'a'.repeat(64),
          size: 19,
        },
      ],
    });
  },
});
