/**
 * Entrypoint Node.js worker'а.
 *
 * Worker — отдельный процесс, запущенный backend'ом. Он не открывает SQLite и
 * не знает про доменные таблицы: backend остаётся единственной точкой записи
 * в базу (ADR-002, ADR-034).
 *
 * Жизненный цикл процесса:
 * 1. `hello` с токеном запуска и версией протокола;
 * 2. `hello-ack` от backend'а: отказ → выход с кодом 2, несовместимый worker
 *    не должен работать наполовину;
 * 3. `run` с заданием: выполнение, heartbeat, `completed` или `failed`;
 * 4. `cancel` — graceful прекращение работы с подтверждением `cancelled`.
 */
import { resolve } from 'node:path';

import { WORKER_PROTOCOL_VERSION } from '@mig-studio/contracts';
import type { BackendMessage, WorkerMessage, WorkerRun } from '@mig-studio/contracts';

import { createWorkerProtocol, type WorkerProtocol } from './protocol.js';
import { terminateActiveRender } from './render-scene.js';
import { TaskFailure, executeTask } from './tasks.js';

/** Идентификатор worker'а в handshake. */
const WORKER_ID = 'media-worker';

/** Возможности worker'а: типы задач, которые он выполняет. */
const CAPABILITIES = [
  'diagnostic.demo',
  'diagnostic.publish',
  'render_scene',
  'assemble_episode',
  'generate_image',
  'generate_video',
];

/** Интервал heartbeat: не реже одного раза в 15 секунд (§10.5.4). */
const HEARTBEAT_INTERVAL_MS = 10_000;

/** Состояние процесса. */
interface WorkerState {
  readonly token: string;
  readonly jobId: string;
  readonly jobType: string;
  readonly attemptId: string;
  readonly attemptNumber: number;
  readonly fencingToken: number;
  readonly storageRoot: string;
  cancelled: boolean;
  run: WorkerRun | null;
}

/** Читает обязательное значение окружения. */
function readEnv(name: string): string {
  const value = process.env[name];
  if (value === undefined || value === '') {
    process.stderr.write(`worker: отсутствует переменная окружения ${name}\n`);
    process.exit(2);
  }
  return value;
}

/** Запускает worker. */
async function main(): Promise<void> {
  const state: WorkerState = {
    token: readEnv('MIG_WORKER_TOKEN'),
    jobId: readEnv('MIG_WORKER_JOB_ID'),
    jobType: readEnv('MIG_WORKER_JOB_TYPE'),
    attemptId: readEnv('MIG_WORKER_ATTEMPT_ID'),
    attemptNumber: Number(readEnv('MIG_WORKER_ATTEMPT_NUMBER')),
    fencingToken: Number(readEnv('MIG_WORKER_FENCING_TOKEN')),
    storageRoot: readEnv('MIG_STORAGE_ROOT'),
    cancelled: false,
    run: null,
  };

  const protocol = createWorkerProtocol({ input: process.stdin, output: process.stdout });

  // Аварийный выход не должен оставлять процесс FFmpeg работать в фоне.
  process.on('exit', terminateActiveRender);

  const send = (message: WorkerMessage): void => {
    protocol.send(message);
  };

  const heartbeatTimer = setInterval(() => {
    if (state.run === null) {
      return;
    }
    send({
      type: 'heartbeat',
      protocolVersion: state.run.protocolVersion,
      jobId: state.run.jobId,
      attempt: state.run.attempt,
      attemptId: state.run.attemptId,
      fencingToken: state.run.fencingToken,
      timestamp: new Date().toISOString(),
    });
  }, HEARTBEAT_INTERVAL_MS);
  heartbeatTimer.unref();

  protocol.onMessage((message: BackendMessage) => {
    void handleBackendMessage(message, state, protocol, send);
  });

  send({
    type: 'hello',
    protocolVersion: WORKER_PROTOCOL_VERSION,
    workerId: WORKER_ID,
    attemptId: state.attemptId,
    fencingToken: state.fencingToken,
    capabilities: [...CAPABILITIES],
    token: state.token,
  });

  process.stdin.resume();
}

/** Обрабатывает сообщение backend'а. */
async function handleBackendMessage(
  message: BackendMessage,
  state: WorkerState,
  protocol: WorkerProtocol,
  send: (message: WorkerMessage) => void,
): Promise<void> {
  if (message.type === 'hello-ack') {
    if (!message.accepted) {
      process.stderr.write(`worker: handshake отклонён (${message.errorCode ?? 'без кода'})\n`);
      protocol.close();
      await flushAndExit(2);
    }
    return;
  }

  if (message.type === 'ping') {
    sendHeartbeat(state, send);
    return;
  }

  if (message.type === 'cancel') {
    state.cancelled = true;
    // FFmpeg останавливается до выхода: иначе процесс кодирования продолжил бы
    // работать в фоне после отмены задачи.
    terminateActiveRender();
    if (state.run !== null) {
      send({
        type: 'cancelled',
        protocolVersion: state.run.protocolVersion,
        jobId: state.run.jobId,
        attempt: state.run.attempt,
        attemptId: state.run.attemptId,
        fencingToken: state.run.fencingToken,
        reason: 'Отмена запрошена backend\'ом',
      });
      protocol.close();
      await flushAndExit(0);
    }
    return;
  }

  if (message.type === 'run') {
    state.run = message;
    await runTask(message, state, protocol, send);
  }
}

/** Выполняет задание и завершает процесс. */
async function runTask(
  run: WorkerRun,
  state: WorkerState,
  protocol: WorkerProtocol,
  send: (message: WorkerMessage) => void,
): Promise<void> {
  const attemptTempPath = resolve(state.storageRoot, ...run.attemptTempDir.split('/'));

  try {
    await executeTask({
      run,
      attemptTempPath,
      storageRoot: state.storageRoot,
      send,
      isCancelled: () => state.cancelled,
    });
    protocol.close();
    await flushAndExit(0);
  } catch (error: unknown) {
    const code = error instanceof TaskFailure ? error.code : 'INTERNAL_ERROR';
    const message = error instanceof Error ? error.message : 'Неизвестная ошибка worker\'а';

    send({
      type: 'failed',
      protocolVersion: run.protocolVersion,
      jobId: run.jobId,
      attempt: run.attempt,
      attemptId: run.attemptId,
      fencingToken: run.fencingToken,
      errorCode: code,
      errorMessage: message,
    });
    protocol.close();
    await flushAndExit(0);
  }
}

/** Отправляет heartbeat по запросу backend'а. */
function sendHeartbeat(state: WorkerState, send: (message: WorkerMessage) => void): void {
  const run = state.run;
  if (run === null) {
    return;
  }
  send({
    type: 'heartbeat',
    protocolVersion: run.protocolVersion,
    jobId: run.jobId,
    attempt: run.attempt,
    attemptId: run.attemptId,
    fencingToken: run.fencingToken,
    timestamp: new Date().toISOString(),
  });
}

/**
 * Завершает процесс после сброса stdout.
 *
 * `process.exit` может обрезать неотправленные данные, поэтому выход
 * выполняется только после того, как последнее сообщение ушло в поток.
 */
async function flushAndExit(code: number): Promise<never> {
  await new Promise<void>((resolvePromise) => {
    if (process.stdout.writableLength === 0) {
      resolvePromise();
      return;
    }
    process.stdout.write('', () => {
      resolvePromise();
    });
  });
  process.exit(code);
}

void main().catch(() => {
  process.stderr.write('worker: непредвиденная ошибка процесса\n');
  process.exit(2);
});
