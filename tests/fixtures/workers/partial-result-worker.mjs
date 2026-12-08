/**
 * Fixture-worker: записывает частичный результат и завершается без `completed`.
 *
 * Сценарий TC-06-12: worker упал после записи в свой temp-каталог. Backend не
 * фиксирует `output_json` со ссылкой на незавершённый файл, а temp-каталог
 * попытки удаляется при переочередивании.
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { createFixtureWorker, sendStarted } from './worker-kit.mjs';

createFixtureWorker({
  workerId: 'partial-result-worker',
  capabilities: ['diagnostic.demo'],
  onRun() {
    sendStarted({
      state: {
        protocolVersion: process.env['MIG_WORKER_PROTOCOL_VERSION'] ?? '1.0',
        jobId: process.env['MIG_WORKER_JOB_ID'] ?? '',
        attemptNumber: Number(process.env['MIG_WORKER_ATTEMPT_NUMBER'] ?? '1'),
        attemptId: process.env['MIG_WORKER_ATTEMPT_ID'] ?? '',
        fencingToken: Number(process.env['MIG_WORKER_FENCING_TOKEN'] ?? '1'),
      },
      send: (message) => {
        process.stdout.write(`${JSON.stringify(message)}\n`);
      },
    });

    writeFileSync(join(process.cwd(), 'partial.bin'), 'неполный результат', 'utf8');
    process.exit(1);
  },
});
