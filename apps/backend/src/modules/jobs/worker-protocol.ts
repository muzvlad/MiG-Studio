/**
 * Разбор сообщений Worker Protocol на стороне backend'а.
 *
 * Каждое входящее сообщение проверяется Zod-схемой своего типа: сообщение
 * неизвестного типа, с чужим `jobId`, с неверной версией протокола, с
 * нарушенной схемой или с несовпадающей парой `attemptId`/`fencingToken`
 * логируется в `job_logs` и игнорируется — состояние задачи не меняется
 * (`docs/ARCHITECTURE.md` §10.5.3).
 *
 * Версия протокола проверяется не здесь, а в Job Manager: несовпадение версии
 * в `hello` — это отказ handshake с ответом `hello-ack`, а не «неизвестное
 * сообщение». Поэтому разбор возвращает сообщение как есть, а решение о
 * приёме принимает вызывающий код.
 */
import { WORKER_PROTOCOL_VERSION, workerMessageSchema } from '@mig-studio/contracts';
import type { WorkerMessage } from '@mig-studio/contracts';

/** Результат разбора строки протокола. */
export type ParsedWorkerLine =
  | { readonly kind: 'message'; readonly message: WorkerMessage }
  | { readonly kind: 'unknown'; readonly reason: string }
  | { readonly kind: 'invalid'; readonly reason: string };

/** Разбирает одну строку JSON Lines. */
export function parseWorkerLine(line: string): ParsedWorkerLine {
  const trimmed = line.trim();
  if (trimmed.length === 0) {
    return { kind: 'invalid', reason: 'empty_line' };
  }

  let payload: unknown;
  try {
    payload = JSON.parse(trimmed);
  } catch {
    return { kind: 'invalid', reason: 'malformed_json' };
  }

  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) {
    return { kind: 'invalid', reason: 'not_an_object' };
  }

  const type = (payload as { readonly type?: unknown }).type;
  if (typeof type !== 'string') {
    return { kind: 'invalid', reason: 'missing_type' };
  }

  if (!WORKER_MESSAGE_TYPES.has(type)) {
    return { kind: 'unknown', reason: `unknown_type:${type}` };
  }

  const result = workerMessageSchema.safeParse(payload);
  if (!result.success) {
    return { kind: 'invalid', reason: 'schema_violation' };
  }

  return { kind: 'message', message: result.data };
}

/** Известные типы сообщений worker'а. */
const WORKER_MESSAGE_TYPES: ReadonlySet<string> = new Set([
  'hello',
  'started',
  'heartbeat',
  'progress',
  'log',
  'completed',
  'failed',
  'cancelled',
]);

/** Поддерживаемая версия протокола — переиспользуется при ответе backend'а. */
export const SUPPORTED_PROTOCOL_VERSION = WORKER_PROTOCOL_VERSION;
