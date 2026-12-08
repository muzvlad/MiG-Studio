/**
 * Worker Protocol: схемы сообщений между backend'ом и worker-процессом.
 *
 * Транспорт — JSON Lines поверх stdin/stdout: одно сообщение — одна строка JSON
 * (`docs/ARCHITECTURE.md` §10.5, ADR-034). Схемы живут в контрактах, потому что
 * их используют обе стороны: backend проверяет каждое входящее сообщение, а
 * worker строит исходящие по той же схеме.
 *
 * Все сообщения worker'а содержат `attemptId` и `fencingToken`: без этой пары
 * нельзя отличить текущую попытку от устаревшей (ADR-043). Финальный путь
 * результата в протоколе отсутствует: единственный write target worker'а —
 * temp-каталог его попытки (ADR-047).
 */
import { z } from 'zod';

import { JOB_LOG_LEVEL_VALUES, JOB_TYPE_VALUES } from '@mig-studio/shared';

/** Поддерживаемая версия протокола. */
export const WORKER_PROTOCOL_VERSION = '1.0';

/** Идентификатор попытки: UUID. */
const attemptIdSchema = z.uuid();

/** Fencing token попытки: положительное целое число. */
const fencingTokenSchema = z.number().int().positive();

/** Ссылка на файл результата внутри temp-каталога попытки. */
export const workerResultFileSchema = z.object({
  /** Относительный путь файла внутри temp-каталога попытки. */
  path: z.string().min(1).max(512),
  /** SHA-256 файла в виде 64 hex-символов. */
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  /** Размер файла в байтах. */
  size: z.number().int().nonnegative(),
});

/** Ссылка на файл результата внутри temp-каталога попытки. */
export type WorkerResultFile = z.infer<typeof workerResultFileSchema>;

/** Backend → Worker: подтверждение handshake. */
export const workerHelloAckSchema = z.object({
  type: z.literal('hello-ack'),
  protocolVersion: z.string().min(1),
  jobId: z.string().min(1),
  attemptId: attemptIdSchema,
  fencingToken: fencingTokenSchema,
  accepted: z.boolean(),
  /** Причина отказа: машинный код из реестра ошибок. */
  errorCode: z.string().min(1).optional(),
});

/** Backend → Worker: подтверждение handshake. */
export type WorkerHelloAck = z.infer<typeof workerHelloAckSchema>;

/** Backend → Worker: запуск работы. */
export const workerRunSchema = z.object({
  type: z.literal('run'),
  protocolVersion: z.string().min(1),
  jobId: z.string().min(1),
  jobType: z.enum(JOB_TYPE_VALUES),
  attempt: z.number().int().min(1),
  attemptId: attemptIdSchema,
  fencingToken: fencingTokenSchema,
  /** Относительный путь temp-каталога попытки внутри storage. */
  attemptTempDir: z.string().min(1),
  payload: z.record(z.string(), z.unknown()),
  /** Allowlist параметров окружения: структура данных, не shell-строка. */
  env: z.record(z.string(), z.string()),
});

/** Backend → Worker: запуск работы. */
export type WorkerRun = z.infer<typeof workerRunSchema>;

/** Backend → Worker: запрос graceful cancellation. */
export const workerCancelSchema = z.object({
  type: z.literal('cancel'),
  protocolVersion: z.string().min(1),
  jobId: z.string().min(1),
  attemptId: attemptIdSchema,
  fencingToken: fencingTokenSchema,
  reason: z.string().min(1).max(500),
});

/** Backend → Worker: запрос graceful cancellation. */
export type WorkerCancel = z.infer<typeof workerCancelSchema>;

/** Backend → Worker: проверка живости. */
export const workerPingSchema = z.object({
  type: z.literal('ping'),
  protocolVersion: z.string().min(1),
  jobId: z.string().min(1),
  attemptId: attemptIdSchema,
  fencingToken: fencingTokenSchema,
});

/** Backend → Worker: проверка живости. */
export type WorkerPing = z.infer<typeof workerPingSchema>;

/** Worker → Backend: первое сообщение, handshake. */
export const workerHelloSchema = z.object({
  type: z.literal('hello'),
  protocolVersion: z.string().min(1),
  workerId: z.string().min(1).max(200),
  attemptId: attemptIdSchema,
  fencingToken: fencingTokenSchema,
  /** Возможности worker'а: список поддерживаемых типов задач и инструментов. */
  capabilities: z.array(z.string().min(1).max(100)).max(100),
  /** Одноразовый токен запуска, переданный в окружении процесса. */
  token: z.string().min(1).max(200),
});

/** Worker → Backend: первое сообщение, handshake. */
export type WorkerHello = z.infer<typeof workerHelloSchema>;

/** Worker → Backend: подтверждение начала работы. */
export const workerStartedSchema = z.object({
  type: z.literal('started'),
  protocolVersion: z.string().min(1),
  jobId: z.string().min(1),
  attempt: z.number().int().min(1),
  attemptId: attemptIdSchema,
  fencingToken: fencingTokenSchema,
  startedAt: z.string().min(1),
});

/** Worker → Backend: подтверждение начала работы. */
export type WorkerStarted = z.infer<typeof workerStartedSchema>;

/** Worker → Backend: признак живости. */
export const workerHeartbeatSchema = z.object({
  type: z.literal('heartbeat'),
  protocolVersion: z.string().min(1),
  jobId: z.string().min(1),
  attempt: z.number().int().min(1),
  attemptId: attemptIdSchema,
  fencingToken: fencingTokenSchema,
  timestamp: z.string().min(1),
});

/** Worker → Backend: признак живости. */
export type WorkerHeartbeat = z.infer<typeof workerHeartbeatSchema>;

/** Worker → Backend: промежуточный прогресс. */
export const workerProgressSchema = z.object({
  type: z.literal('progress'),
  protocolVersion: z.string().min(1),
  jobId: z.string().min(1),
  attempt: z.number().int().min(1),
  attemptId: attemptIdSchema,
  fencingToken: fencingTokenSchema,
  progress: z.number().int().min(0).max(100),
  stage: z.string().min(1).max(200),
});

/** Worker → Backend: промежуточный прогресс. */
export type WorkerProgress = z.infer<typeof workerProgressSchema>;

/** Worker → Backend: сообщение в журнал задачи. */
export const workerLogSchema = z.object({
  type: z.literal('log'),
  protocolVersion: z.string().min(1),
  jobId: z.string().min(1),
  attempt: z.number().int().min(1),
  attemptId: attemptIdSchema,
  fencingToken: fencingTokenSchema,
  level: z.enum(JOB_LOG_LEVEL_VALUES),
  message: z.string().max(10_000),
});

/** Worker → Backend: сообщение в журнал задачи. */
export type WorkerLog = z.infer<typeof workerLogSchema>;

/** Worker → Backend: успешное завершение. */
export const workerCompletedSchema = z.object({
  type: z.literal('completed'),
  protocolVersion: z.string().min(1),
  jobId: z.string().min(1),
  attempt: z.number().int().min(1),
  attemptId: attemptIdSchema,
  fencingToken: fencingTokenSchema,
  /** Только ссылки на файлы внутри temp-каталога попытки. */
  output: z.array(workerResultFileSchema).min(1).max(64),
});

/** Worker → Backend: успешное завершение. */
export type WorkerCompleted = z.infer<typeof workerCompletedSchema>;

/** Worker → Backend: нормализованная ошибка. */
export const workerFailedSchema = z.object({
  type: z.literal('failed'),
  protocolVersion: z.string().min(1),
  jobId: z.string().min(1),
  attempt: z.number().int().min(1),
  attemptId: attemptIdSchema,
  fencingToken: fencingTokenSchema,
  /** Машинный код из единого реестра ошибок. */
  errorCode: z.string().min(1).max(100),
  /** Безопасное сообщение без абсолютных путей и stack trace. */
  errorMessage: z.string().max(1_000),
});

/** Worker → Backend: нормализованная ошибка. */
export type WorkerFailed = z.infer<typeof workerFailedSchema>;

/** Worker → Backend: подтверждение отмены. */
export const workerCancelledSchema = z.object({
  type: z.literal('cancelled'),
  protocolVersion: z.string().min(1),
  jobId: z.string().min(1),
  attempt: z.number().int().min(1),
  attemptId: attemptIdSchema,
  fencingToken: fencingTokenSchema,
  reason: z.string().min(1).max(500),
});

/** Worker → Backend: подтверждение отмены. */
export type WorkerCancelled = z.infer<typeof workerCancelledSchema>;

/** Объединение схем сообщений worker'а. */
export const workerMessageSchema = z.discriminatedUnion('type', [
  workerHelloSchema,
  workerStartedSchema,
  workerHeartbeatSchema,
  workerProgressSchema,
  workerLogSchema,
  workerCompletedSchema,
  workerFailedSchema,
  workerCancelledSchema,
]);

/** Сообщение worker'а любого известного типа. */
export type WorkerMessage = z.infer<typeof workerMessageSchema>;

/** Объединение схем сообщений backend'а. */
export const backendMessageSchema = z.discriminatedUnion('type', [
  workerHelloAckSchema,
  workerRunSchema,
  workerCancelSchema,
  workerPingSchema,
]);

/** Сообщение backend'а любого известного типа. */
export type BackendMessage = z.infer<typeof backendMessageSchema>;
