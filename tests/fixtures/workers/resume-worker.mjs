/**
 * Fixture-worker: первая попытка падает после записи файла, вторая завершается.
 *
 * Сценарий TC-06-09: повторная попытка не создаёт дубликат результата —
 * незавершённый файл первой попытки не переиспользуется и не публикуется,
 * в финальном каталоге оказывается ровно один файл.
 */
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { createFixtureWorker, sendStarted } from './worker-kit.mjs';

createFixtureWorker({
  workerId: 'resume-worker',
  capabilities: ['diagnostic.demo'],
  onRun(message, context) {
    sendStarted(context);

    if (message.attempt === 1) {
      writeFileSync(join(process.cwd(), 'result.txt'), 'незавершённый результат', 'utf8');
      process.exit(1);
      return;
    }

    const content = 'завершённый результат';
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
