/**
 * Fixture-worker: выполняет задачу генерации видео.
 *
 * Worker записывает в temp-каталог попытки MP4 с настоящим заголовком
 * контейнера `ftyp` и сообщает результат. Проверяется путь публикации и
 * регистрации материала: содержимое файла здесь не оценивается — это делает
 * настоящий worker (см. `workers/media-worker/tests/generate-video.test.mjs`).
 */
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { createFixtureWorker, sendStarted } from './worker-kit.mjs';

/** Заголовок MP4-контейнера: блок `ftyp` размером 32 байта. */
const MP4_HEADER = Buffer.from([
  0x00, 0x00, 0x00, 0x20, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d,
  0x00, 0x00, 0x02, 0x00, 0x69, 0x73, 0x6f, 0x6d, 0x69, 0x73, 0x6f, 0x6d,
  0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00,
]);

createFixtureWorker({
  workerId: 'video-worker',
  capabilities: ['generate_video'],
  onRun(message, context) {
    sendStarted(context);

    const fileName = 'wan-video.mp4';
    const content = MP4_HEADER;
    writeFileSync(join(process.cwd(), fileName), content);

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
          size: content.byteLength,
        },
      ],
    });
    process.exit(0);
  },
});
