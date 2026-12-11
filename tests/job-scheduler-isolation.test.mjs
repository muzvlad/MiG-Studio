/**
 * Тесты изоляции подзадач планировщика Job Manager.
 *
 * Тик планировщика выполняет три независимые обязанности: пинг worker'ов,
 * проверку потерянных worker'ов и запуск очереди. Раньше они делили один
 * `catch`: сбой первой отменял остальные, и отказ повторялся каждый тик.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  createHarness,
  delay,
  inject,
  loadModules,
  MUTATION_HEADERS,
  selectRow,
  selectRows,
  waitForJobStatus,
} from './lib/backend-harness.mjs';
import { createFixtureRegistry, FAST_JOB_TIMEOUTS } from './lib/worker-fixtures.mjs';

/**
 * Часы, сбиваемые по требованию теста.
 *
 * Сбой `now()` имитирует падение подзадачи тика: планировщик читает время в
 * начале каждой подзадачи, поэтому сбой попадает именно в первую подзадачу
 * тика — `pingWorkers`. Пока часы не сдвинуты, таймаут worker'а не наступает.
 */
function createFailableClock(baseTime) {
  const state = { current: baseTime, failNext: false };

  return {
    state,
    now() {
      if (state.failNext) {
        state.failNext = false;
        throw new Error('сбой часов планировщика');
      }
      return state.current;
    },
  };
}

/** Создаёт студию с fixture-worker'ом, который не отправляет heartbeat. */
async function harnessFor(t) {
  const modules = await loadModules();
  const workers = createFixtureRegistry(modules, { file: 'silent-worker.mjs' });
  const clock = createFailableClock(1_700_000_000_000);
  const harness = await createHarness({ workers, jobTimeouts: FAST_JOB_TIMEOUTS, clock });

  t.after(async () => {
    await harness.cleanup();
  });

  return harness;
}

/** Ставит задачу в очередь. */
async function enqueue(harness, body) {
  const response = await inject(harness, {
    method: 'POST',
    url: '/api/v1/jobs',
    headers: MUTATION_HEADERS,
    payload: body,
  });
  assert.equal(response.statusCode, 201, response.body);
  return response.json();
}

/** Ждёт сообщения в журнале задачи. */
async function waitForLogMessage(harness, jobId, message, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    const response = await inject(harness, {
      method: 'GET',
      url: `/api/v1/jobs/${jobId}/logs`,
    });
    if (response.statusCode === 200) {
      const found = response.json().items.find((entry) => entry.message === message);
      if (found !== undefined) {
        return found;
      }
    }
    await delay(25);
  }

  throw new Error(`в журнале задачи ${jobId} не появилось сообщение «${message}»`);
}

/** Ждёт появления заданного числа попыток задачи. */
async function waitForAttempts(harness, jobId, count, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    const rows = selectRows(harness, 'SELECT * FROM job_attempts WHERE job_id = ?', jobId);
    if (rows.length >= count) {
      return rows;
    }
    await delay(25);
  }

  throw new Error(`задача ${jobId} не набрала ${count} попыток за ${timeoutMs} мс`);
}

test('сбой пинга не отменяет проверку потерянных worker\'ов и запуск очереди', async (t) => {
  const harness = await harnessFor(t);
  await harness.startManager();

  const job = await enqueue(harness, { type: 'diagnostic.demo', maxAttempts: 2 });
  await waitForJobStatus(harness, job.id, 'running');
  // Worker подтвердил handshake: с этого момента часы читает только тик.
  await waitForLogMessage(harness, job.id, 'Worker начал работу');

  // Часы уходят за пределы таймаута worker'а, а следующий вызов времени
  // падает: это сбой `pingWorkers` в тике планировщика.
  harness.clock.state.current = 1_700_000_000_000 + 60_000;
  harness.clock.state.failNext = true;

  // Проверка потерянных worker'ов отработала: задача переочередирована и
  // запущена снова, то есть обе последующие подзадачи тика выполнены.
  const attempts = await waitForAttempts(harness, job.id, 2);
  assert.equal(attempts.length >= 2, true);

  const events = harness.lines.filter((line) => line.event === 'job_manager.tick_step_failed');
  assert.ok(events.length >= 1, 'в логе нет события о сбое подзадачи тика');
  assert.equal(events[0].step, 'ping_workers');
});

test('сбой подзадачи тика фиксируется в логе и не останавливает планировщик', async (t) => {
  const harness = await harnessFor(t);
  await harness.startManager();

  const job = await enqueue(harness, { type: 'diagnostic.demo', maxAttempts: 2 });
  await waitForJobStatus(harness, job.id, 'running');
  await waitForLogMessage(harness, job.id, 'Worker начал работу');

  harness.clock.state.current = 1_700_000_000_000 + 60_000;
  harness.clock.state.failNext = true;

  await waitForAttempts(harness, job.id, 2);

  const event = harness.lines.find((line) => line.event === 'job_manager.tick_step_failed');
  assert.ok(event, 'в логе нет события о сбое подзадачи тика');
  assert.equal(event.level, 50, 'сбой подзадачи записан уровнем error');
  assert.equal(event.step, 'ping_workers');

  // Планировщик продолжает работать: следующая задача запускается штатно.
  const second = await enqueue(harness, { type: 'diagnostic.demo', maxAttempts: 1 });
  const running = await waitForJobStatus(harness, second.id, 'running');
  assert.equal(running.status, 'running');

  const first = selectRow(harness, 'SELECT * FROM jobs WHERE id = ?', job.id);
  assert.notEqual(first.status, 'queued', 'первая задача не была разрешена');
});
