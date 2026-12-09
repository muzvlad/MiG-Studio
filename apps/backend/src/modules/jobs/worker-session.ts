/**
 * Сессия worker-процесса: запуск, обмен сообщениями и завершение.
 *
 * Worker — отдельный процесс, запущенный backend'ом: backend остаётся
 * единственным владельцем SQLite, worker не открывает БД и не обращается к
 * repository backend'а (ADR-002, ADR-034). Обмен идёт по stdin/stdout в формате
 * JSON Lines: одно сообщение — одна строка JSON.
 *
 * Сессия готовится отдельно от запуска: backend регистрирует сессию в
 * реестре активных до старта процесса, иначе сообщение `hello` могло бы
 * прийти раньше, чем сессия зарегистрирована, и было бы потеряно.
 */
import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';

import type { BackendMessage } from '@mig-studio/contracts';

/** Результат завершения worker-процесса. */
export interface WorkerExitResult {
  readonly code: number | null;
  readonly signal: NodeJS.Signals | null;
}

/** Параметры сессии worker'а. */
export interface WorkerSessionOptions {
  /** Спецификация запуска процесса. */
  readonly command: string;
  /** Аргументы запуска; пользовательские данные сюда не попадают. */
  readonly args: readonly string[];
  readonly jobId: string;
  readonly jobType: string;
  readonly attemptId: string;
  readonly attemptNumber: number;
  readonly fencingToken: number;
  /** Абсолютный путь temp-каталога попытки: рабочий каталог процесса. */
  readonly attemptTempPath: string;
  readonly storageRoot: string;
  readonly protocolVersion: string;
  /** Одноразовый токен запуска: worker обязан предъявить его в handshake. */
  readonly token: string;
  /** Дополнительные переменные окружения процесса. */
  readonly env?: Readonly<Record<string, string>>;
  /** Обработчик входящей строки протокола. */
  readonly onLine: (line: string) => void;
  /** Обработчик завершения процесса. */
  readonly onExit: (result: WorkerExitResult) => void;
  /** Обработчик ошибки запуска процесса. */
  readonly onFailure: (error: unknown) => void;
}

/** Сессия worker-процесса. */
export interface WorkerSession {
  readonly jobId: string;
  readonly attemptId: string;
  readonly fencingToken: number;
  /** Запускает процесс. */
  start(): void;
  /** Отправляет сообщение worker'у. */
  send(message: BackendMessage): void;
  /** Завершает процесс принудительно. */
  terminate(): void;
}

/** Предел собранного stderr: диагностика не должна расти без ограничений. */
const MAX_STDERR_BYTES = 64 * 1024;

/**
 * Готовит сессию worker-процесса.
 *
 * Процесс запускается без shell (`shell: false`) с массивом аргументов:
 * пользовательские данные в строку команды не попадают (R-29).
 */
export function createWorkerSession(options: WorkerSessionOptions): WorkerSession {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    ...(options.env ?? {}),
    MIG_STORAGE_ROOT: options.storageRoot,
    MIG_WORKER_TOKEN: options.token,
    MIG_WORKER_PROTOCOL_VERSION: options.protocolVersion,
    MIG_WORKER_JOB_ID: options.jobId,
    MIG_WORKER_JOB_TYPE: options.jobType ?? '',
    MIG_WORKER_ATTEMPT_ID: options.attemptId,
    MIG_WORKER_ATTEMPT_NUMBER: String(options.attemptNumber),
    MIG_WORKER_FENCING_TOKEN: String(options.fencingToken),
  };

  let child: ChildProcessWithoutNullStreams | null = null;
  let pending = '';
  let stderrBytes = 0;

  const session: WorkerSession = {
    jobId: options.jobId,
    attemptId: options.attemptId,
    fencingToken: options.fencingToken,

    start(): void {
      try {
        child = spawn(options.command, [...options.args], {
          shell: false,
          cwd: options.attemptTempPath,
          env,
          stdio: ['pipe', 'pipe', 'pipe'],
          windowsHide: true,
        });
      } catch (error: unknown) {
        options.onFailure(error);
        return;
      }

      const process = child;

      process.stdout.setEncoding('utf8');
      process.stdout.on('data', (chunk: string) => {
        pending += chunk;
        let newlineIndex = pending.indexOf('\n');
        while (newlineIndex >= 0) {
          const line = pending.slice(0, newlineIndex);
          pending = pending.slice(newlineIndex + 1);
          if (line.trim() !== '') {
            options.onLine(line);
          }
          newlineIndex = pending.indexOf('\n');
        }
      });

      process.stderr.setEncoding('utf8');
      process.stderr.on('data', (chunk: string) => {
        stderrBytes += Buffer.byteLength(chunk, 'utf8');
        if (stderrBytes > MAX_STDERR_BYTES) {
          return;
        }
      });

      process.on('error', (error: unknown) => {
        options.onFailure(error);
      });

      // Ошибка записи в stdin закрытого worker'а (EPIPE) приходит отдельным
      // событием потока и без обработчика завершает процесс backend'а.
      // Канал закрылся, потому что worker уже завершился: его состояние
      // разберут обработчик выхода и проверка потерянных worker'ов.
      process.stdin.on('error', (error: NodeJS.ErrnoException) => {
        if (error.code === 'EPIPE' || error.code === 'ERR_STREAM_DESTROYED') {
          return;
        }
        options.onFailure(error);
      });

      process.on('close', (code: number | null, signal: NodeJS.Signals | null) => {
        if (pending.trim() !== '') {
          options.onLine(pending);
          pending = '';
        }
        options.onExit({ code, signal });
      });
    },

    send(message: BackendMessage): void {
      if (child === null || child.stdin.destroyed) {
        return;
      }
      try {
        child.stdin.write(`${JSON.stringify(message)}\n`);
      } catch {
        // Канал worker'а закрылся между проверкой и записью: состояние
        // worker'а разберёт обработчик выхода и проверка потерянных worker'ов.
      }
    },

    terminate(): void {
      if (child === null) {
        return;
      }
      if (child.exitCode !== null || child.signalCode !== null) {
        return;
      }
      child.kill();
    },
  };

  return session;
}
