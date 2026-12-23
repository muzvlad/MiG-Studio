/**
 * Fixture-worker: первая попытка генерации видео сбоит, вторая успешна.
 *
 * Проверяется автоматическая повторная попытка задачи `generate_video`:
 * задача возвращается в очередь, счётчик попыток растёт, а результат второй
 * попытки публикуется и связывается с вариантом сцены.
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
  workerId: 'video-flaky-worker',
  capabilities: ['generate_video'],
  onRun(message, context) {
    sendStarted(context);

    if (message.attempt === 1) {
      context.send({
        type: 'failed',
        protocolVersion: context.state.protocolVersion,
        jobId: message.jobId,
        attempt: message.attempt,
        attemptId: message.attemptId,
        fencingToken: message.fencingToken,
        errorCode: 'VIDEO_ENDPOINT_UNAVAILABLE',
        errorMessage: 'Локальный видеодвижок перезапустился',
      });
      process.exit(0);
      return;
    }

    const fileName = 'wan-video.mp4';
    writeFileSync(join(process.cwd(), fileName), MP4_HEADER);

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
          sha256: createHash('sha256').update(MP4_HEADER).digest('hex'),
          size: MP4_HEADER.byteLength,
        },
      ],
    });
    process.exit(0);
  },
});
