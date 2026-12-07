/**
 * Граница запуска внешнего процесса.
 *
 * Stage 3 вводит только базовую границу: `spawn` с массивом аргументов и
 * `shell: false`. Worker Protocol, очереди, retry и разбор сообщений появятся
 * на Stage 5. Пользовательские данные не попадают в строку команды, потому что
 * строка команды не формируется вовсе.
 */
import { spawn } from 'node:child_process';

/** Предел собранного вывода по умолчанию: 1 MiB на поток. */
export const DEFAULT_MAX_OUTPUT_BYTES = 1024 * 1024;

/** Таймаут по умолчанию: 30 секунд. */
export const DEFAULT_TIMEOUT_MS = 30_000;

export interface ProcessRunOptions {
  /** Таймаут в миллисекундах. */
  readonly timeoutMs?: number;
  /** Предел вывода на поток в байтах. */
  readonly maxOutputBytes?: number;
  /** Рабочий каталог процесса. */
  readonly cwd?: string;
  /** Окружение процесса. По умолчанию — окружение backend. */
  readonly env?: NodeJS.ProcessEnv;
}

export interface ProcessRunResult {
  /** Код завершения; `null`, если процесс был убит сигналом. */
  readonly code: number | null;
  /** Сигнал завершения. */
  readonly signal: NodeJS.Signals | null;
  /** Собранный stdout в UTF-8. */
  readonly stdout: string;
  /** Собранный stderr в UTF-8. */
  readonly stderr: string;
  /** Признак срабатывания таймаута. */
  readonly timedOut: boolean;
  /** Признак обрезанного вывода. */
  readonly truncated: boolean;
}

export interface ProcessRunner {
  /**
   * Запускает процесс и дожидается завершения.
   *
   * Ошибка запуска (например, отсутствующий executable) отклоняет промис;
   * ненулевой код завершения возвращается в результате, а не превращается
   * в исключение.
   */
  run(
    command: string,
    args: readonly string[],
    options?: ProcessRunOptions,
  ): Promise<ProcessRunResult>;
}

/** Создаёт process runner без shell. */
export function createProcessRunner(): ProcessRunner {
  return {
    run(command, args, options = {}) {
      const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
      const maxOutputBytes = options.maxOutputBytes ?? DEFAULT_MAX_OUTPUT_BYTES;

      if (!Number.isInteger(timeoutMs) || timeoutMs <= 0) {
        return Promise.reject(new Error('timeoutMs должен быть положительным целым числом'));
      }
      if (!Number.isInteger(maxOutputBytes) || maxOutputBytes <= 0) {
        return Promise.reject(new Error('maxOutputBytes должен быть положительным целым числом'));
      }
      if (args.some((argument) => typeof argument !== 'string')) {
        return Promise.reject(new Error('аргументы процесса обязаны быть строками'));
      }

      return new Promise<ProcessRunResult>((resolve, reject) => {
        const child = spawn(command, [...args], {
          shell: false,
          cwd: options.cwd,
          env: options.env ?? process.env,
          stdio: ['ignore', 'pipe', 'pipe'],
          windowsHide: true,
        });

        let stdout = '';
        let stderr = '';
        let stdoutBytes = 0;
        let stderrBytes = 0;
        let truncated = false;
        let timedOut = false;
        let settled = false;

        const timer = setTimeout(() => {
          timedOut = true;
          child.kill();
        }, timeoutMs);

        const finish = (result: ProcessRunResult): void => {
          if (settled) {
            return;
          }
          settled = true;
          clearTimeout(timer);
          resolve(result);
        };

        child.stdout.setEncoding('utf8');
        child.stderr.setEncoding('utf8');

        child.stdout.on('data', (chunk: string) => {
          const remaining = maxOutputBytes - stdoutBytes;
          if (remaining <= 0) {
            truncated = true;
            return;
          }
          const slice = chunk.slice(0, remaining);
          stdout += slice;
          stdoutBytes += Buffer.byteLength(slice, 'utf8');
          if (slice.length < chunk.length) {
            truncated = true;
          }
        });

        child.stderr.on('data', (chunk: string) => {
          const remaining = maxOutputBytes - stderrBytes;
          if (remaining <= 0) {
            truncated = true;
            return;
          }
          const slice = chunk.slice(0, remaining);
          stderr += slice;
          stderrBytes += Buffer.byteLength(slice, 'utf8');
          if (slice.length < chunk.length) {
            truncated = true;
          }
        });

        child.on('error', (error) => {
          if (settled) {
            return;
          }
          settled = true;
          clearTimeout(timer);
          reject(error);
        });

        child.on('close', (code, signal) => {
          finish({ code, signal, stdout, stderr, timedOut, truncated });
        });
      });
    },
  };
}
