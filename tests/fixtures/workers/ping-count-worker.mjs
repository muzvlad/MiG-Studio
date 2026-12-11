/**
 * Fixture-worker: считает полученные ping'и.
 *
 * Сценарий проверки частоты heartbeat: worker не отправляет heartbeat, но
 * записывает каждый ping в файл рабочего каталога. Backend обещает отправлять
 * ping не чаще интервала heartbeat (§10.5.4).
 */
import { appendFileSync } from 'node:fs';
import { join } from 'node:path';

import { createFixtureWorker, sendStarted } from './worker-kit.mjs';

createFixtureWorker({
  workerId: 'ping-count-worker',
  capabilities: ['diagnostic.demo'],
  onRun(message, context) {
    sendStarted(context);
    // Heartbeat намеренно не отправляется: процесс молчит до принудительного
    // завершения со стороны backend.
    setInterval(() => undefined, 1_000);
  },
  onPing(message, context) {
    appendFileSync(join(process.cwd(), 'pings.log'), `${Date.now()}\n`, 'utf8');
  },
});
