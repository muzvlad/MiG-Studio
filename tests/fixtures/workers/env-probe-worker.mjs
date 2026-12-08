/**
 * Fixture-worker: сообщает об окружении, в котором он запущен.
 *
 * Сценарий TC-06-10: worker получает только allowlist переменных окружения и
 * не имеет доступа к API repository backend'а. Отчёт записывается в
 * temp-каталог попытки и публикуется как обычный результат.
 */
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { createFixtureWorker, sendStarted } from './worker-kit.mjs';

createFixtureWorker({
  workerId: 'env-probe-worker',
  capabilities: ['diagnostic.demo'],
  onRun(message, context) {
    sendStarted(context);

    const report = {
      environment: Object.keys(process.env)
        .filter((name) => name.startsWith('MIG_'))
        .sort(),
      workerId: context.state.jobId,
      attemptId: context.state.attemptId,
      fencingToken: context.state.fencingToken,
    };
    const content = `${JSON.stringify(report, null, 2)}\n`;
    const fileName = 'environment.json';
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
