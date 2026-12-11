/**
 * Общий каркас fixture-worker'ов.
 *
 * Fixture-worker'ы реализуют минимальную часть Worker Protocol вручную:
 * они нужны для негативных сценариев (несовпадающая версия протокола,
 * потерянный heartbeat, результат вне temp-каталога, подмена fencing token),
 * которые невозможно получить от корректного встроенного worker'а.
 */
import { existsSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { join } from 'node:path';

/** Создаёт fixture-worker'а. */
export function createFixtureWorker(options = {}) {
  const state = {
    token: process.env['MIG_WORKER_TOKEN'] ?? '',
    jobId: process.env['MIG_WORKER_JOB_ID'] ?? '',
    jobType: process.env['MIG_WORKER_JOB_TYPE'] ?? '',
    attemptId: process.env['MIG_WORKER_ATTEMPT_ID'] ?? '',
    attemptNumber: Number(process.env['MIG_WORKER_ATTEMPT_NUMBER'] ?? '1'),
    fencingToken: Number(process.env['MIG_WORKER_FENCING_TOKEN'] ?? '1'),
    protocolVersion: options.protocolVersion ?? '1.0',
    run: null,
    accepted: false,
  };

  const reader = createInterface({ input: process.stdin, crlfDelay: Infinity });

  const send = (message) => {
    process.stdout.write(`${JSON.stringify(message)}\n`);
  };

  reader.on('line', (line) => {
    if (line.trim() === '') {
      return;
    }
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      return;
    }

    if (message.type === 'hello-ack') {
      state.accepted = message.accepted === true;
      options.onHelloAck?.(message, { state, send });
      if (!state.accepted) {
        process.exit(2);
      }
      return;
    }

    if (message.type === 'run') {
      state.run = message;
      options.onRun?.(message, { state, send });
      return;
    }

    if (message.type === 'cancel') {
      options.onCancel?.(message, { state, send });
      return;
    }

    if (message.type === 'ping') {
      options.onPing?.(message, { state, send });
    }
  });

  const sendHello = () => {
    send({
      type: 'hello',
      protocolVersion: state.protocolVersion,
      workerId: options.workerId ?? 'fixture-worker',
      attemptId: state.attemptId,
      fencingToken: state.fencingToken,
      capabilities: options.capabilities ?? ['diagnostic.demo'],
      token: state.token,
    });
  };

  if (options.helloGate === undefined) {
    sendHello();
  } else {
    // Handshake откладывается до появления файла-сигнала: путь разрешается
    // относительно рабочего каталога worker\'а — это temp-каталог попытки.
    const gate = join(process.cwd(), options.helloGate);
    const timer = setInterval(() => {
      if (!existsSync(gate)) {
        return;
      }
      clearInterval(timer);
      sendHello();
    }, 10);
    timer.unref();
  }

  process.stdin.resume();

  return { state, send, reader };
}

/** Отправляет сообщение `started`. */
export function sendStarted(context) {
  const { state, send } = context;
  send({
    type: 'started',
    protocolVersion: state.protocolVersion,
    jobId: state.run?.jobId ?? state.jobId,
    attempt: state.attemptNumber,
    attemptId: state.attemptId,
    fencingToken: state.fencingToken,
    startedAt: new Date().toISOString(),
  });
}

/** Отправляет heartbeat. */
export function sendHeartbeat(context, fencingToken = context.state.fencingToken) {
  const { state, send } = context;
  send({
    type: 'heartbeat',
    protocolVersion: state.protocolVersion,
    jobId: state.run?.jobId ?? state.jobId,
    attempt: state.attemptNumber,
    attemptId: state.attemptId,
    fencingToken,
    timestamp: new Date().toISOString(),
  });
}
