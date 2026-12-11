/**
 * Fixture-worker: сохраняет команду `run` вне temp-каталога попытки.
 *
 * Temp-каталог попытки удаляется сразу после публикации результата, поэтому
 * снимок команды `run` сохраняется в системный временный каталог: его можно
 * прочитать после завершения задачи. Задача завершается обычным результатом.
 */
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createFixtureWorker, sendStarted } from './worker-kit.mjs';

createFixtureWorker({
  workerId: 'run-type-dump-worker',
  capabilities: ['diagnostic.demo'],
  onRun(message, context) {
    sendStarted(context);

    const directory = join(tmpdir(), 'mig-studio-run-dumps');
    mkdirSync(directory, { recursive: true });
    writeFileSync(
      join(directory, `run-${message.jobId}.json`),
      JSON.stringify(message),
      'utf8',
    );

    const fileName = 'result.txt';
    const content = 'результат';
    writeFileSync(join(process.cwd(), fileName), content, 'utf8');

    context.send({
      type: 'completed',
      protocolVersion: context.state.protocolVersion,
      jobId: message.jobId,
      attempt: message.attempt,
      attemptId: message.attemptId,
      fencingToken: message.fencingToken,
      output: [
        {
          path: fileName,
          sha256: createHash('sha256').update(content).digest('hex'),
          size: Buffer.byteLength(content, 'utf8'),
        },
      ],
    });
    process.exit(0);
  },
});
