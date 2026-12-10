/**
 * Fixture-worker: тяжёлая задача, которая не завершается сама.
 *
 * Служит для проверки ограничения heavy concurrency: первая тяжёлая задача
 * остаётся в `running`, вторая тяжёлая задача не должна стартовать, пока
 * первая не освободит единственный слот.
 */
import { createFixtureWorker, sendStarted } from './worker-kit.mjs';

createFixtureWorker({
  workerId: 'heavy-worker',
  capabilities: ['generate_image'],
  onRun(message, context) {
    sendStarted(context);
    // Задача намеренно не завершается: тест управляет её отменой.
    setInterval(() => undefined, 1_000);
  },
});
