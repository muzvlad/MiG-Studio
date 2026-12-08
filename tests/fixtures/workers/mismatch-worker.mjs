/**
 * Fixture-worker: объявляет несовместимую версию протокола.
 *
 * Сценарий TC-06-02: backend отклоняет handshake и завершает процесс с кодом
 * выхода 2, задача переходит в `failed` с `WORKER_PROTOCOL_MISMATCH`.
 */
import { createFixtureWorker } from './worker-kit.mjs';

createFixtureWorker({
  workerId: 'mismatch-worker',
  protocolVersion: '0.9',
  capabilities: ['diagnostic.demo'],
});
