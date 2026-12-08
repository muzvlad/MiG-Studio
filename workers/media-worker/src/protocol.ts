/**
 * JSON Lines транспорт worker'а.
 *
 * Worker общается с backend'ом через stdin/stdout: одно сообщение — одна
 * строка JSON, `\n` обязателен, пустые строки игнорируются
 * (`docs/ARCHITECTURE.md` §10.5).
 */
import { createInterface } from 'node:readline';
import type { Readable, Writable } from 'node:stream';

import { backendMessageSchema, type BackendMessage, type WorkerMessage } from '@mig-studio/contracts';

/** Транспорт worker-протокола. */
export interface WorkerProtocol {
  /** Отправляет сообщение backend'у. */
  send(message: WorkerMessage): void;
  /** Подписывается на входящие сообщения backend'а. */
  onMessage(handler: (message: BackendMessage) => void): void;
  /** Завершает чтение входа. */
  close(): void;
}

/**
 * Создаёт транспорт worker-протокола.
 *
 * Входящие строки разбираются Zod-схемой сообщений backend'а: невалидная
 * строка игнорируется, а не прерывает работу worker'а.
 */
export function createWorkerProtocol(options: {
  readonly input: Readable;
  readonly output: Writable;
}): WorkerProtocol {
  const reader = createInterface({ input: options.input, crlfDelay: Infinity });
  const handlers: ((message: BackendMessage) => void)[] = [];

  reader.on('line', (line: string) => {
    if (line.trim() === '') {
      return;
    }

    let payload: unknown;
    try {
      payload = JSON.parse(line) as unknown;
    } catch {
      return;
    }

    const parsed = backendMessageSchema.safeParse(payload);
    if (!parsed.success) {
      return;
    }

    for (const handler of handlers) {
      handler(parsed.data);
    }
  });

  return {
    send(message: WorkerMessage): void {
      options.output.write(`${JSON.stringify(message)}\n`);
    },
    onMessage(handler: (message: BackendMessage) => void): void {
      handlers.push(handler);
    },
    close(): void {
      reader.close();
    },
  };
}
