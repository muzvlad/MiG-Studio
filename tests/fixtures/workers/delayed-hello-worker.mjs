/**
 * Fixture-worker: handshake отправляется только после файла-сигнала.
 *
 * Сценарий проверки handshake: тест удаляет задачу, пока worker ждёт, и
 * убеждается, что backend отклоняет handshake вместо подмены типа задачи.
 * Ответ backend'а сохраняется в файл рабочего каталога.
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { createFixtureWorker } from './worker-kit.mjs';

createFixtureWorker({
  workerId: 'delayed-hello-worker',
  capabilities: ['diagnostic.demo'],
  helloGate: 'release.txt',
  onHelloAck(message, context) {
    writeFileSync(join(process.cwd(), 'hello-ack.json'), JSON.stringify(message), 'utf8');
  },
});
