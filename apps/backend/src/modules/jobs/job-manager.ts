/**
 * Job Manager: планировщик, worker-сессии, heartbeat, retry и отмена.
 *
 * Job Manager — единственный владелец жизненного цикла выполнения задачи.
 * Он выбирает `queued`-задачи, выделяет для каждой адресуемую попытку
 * (`job_attempts`), запускает worker-процесс, проверяет каждое входящее
 * сообщение по fencing-паре `attemptId`/`fencingToken` и передаёт результат
 * публикатору (ADR-043, ADR-047).
 *
 * Границы модуля:
 * - worker не пишет в SQLite: база обновляется только здесь;
 * - тяжёлые типы выполняются с concurrency 1 (§10.2);
 * - единственный write target worker'а — temp-каталог его попытки.
 */
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';

import {
  API_ERROR_CODE_VALUES,
  WORKER_PROTOCOL_VERSION,
  type ApiErrorCode,
  type JobResponse,
  type WorkerMessage,
} from '@mig-studio/contracts';
import { withTransaction, type DatabaseClient } from '@mig-studio/database';
import { removeDirectory } from '@mig-studio/media-core';
import { JOB_TYPE_VALUES, type JobType } from '@mig-studio/shared';

import type { Clock } from '../../infrastructure/clock.js';
import type { AuditModule } from '../audit/audit-module.js';
import { DomainError } from '../domain-error.js';
import type { WorkerRegistry } from '../integrations/worker-registry.js';
import type { JobAttemptRecord, JobAttemptRepository } from './job-attempt-repository.js';
import type { JobLayout } from './job-layout.js';
import type { JobMaterializer } from './job-materializer.js';
import type { JobLogRepository } from './job-log-repository.js';
import {
  applyCancellation,
  publishAttemptResult,
  type JobPublisherOptions,
} from './job-publisher.js';
import type { JobRecord, JobRepository } from './job-repository.js';
import { recoverJobs } from './job-recovery.js';
import { findJobTypeDefinition } from './job-types.js';
import { appendJobLog, appendStandaloneJobLog, isTerminal, type JobService } from './job-service.js';
import {
  checkResources,
  DEFAULT_RESOURCE_GUARD_OPTIONS,
  type ResourceGuardOptions,
} from './resource-guard.js';
import { parseWorkerLine } from './worker-protocol.js';
import { createWorkerSession, type WorkerSession } from './worker-session.js';

/** Таймауты Job Manager. */
export interface JobManagerTimeouts {
  /** Как часто backend ожидает heartbeat от worker'а. */
  readonly heartbeatIntervalMs: number;
  /** Через сколько без heartbeat worker считается потерянным. */
  readonly workerTimeoutMs: number;
  /** Окно ожидания подтверждения отмены. */
  readonly cancelWindowMs: number;
  /** Инвал планировщика. */
  readonly schedulerIntervalMs: number;
}

/** Значения по умолчанию из `docs/ARCHITECTURE.md` §10.5.4. */
export const DEFAULT_JOB_MANAGER_TIMEOUTS: JobManagerTimeouts = {
  heartbeatIntervalMs: 15_000,
  workerTimeoutMs: 60_000,
  cancelWindowMs: 30_000,
  schedulerIntervalMs: 1_000,
};

/** Минимальный логгер, нужный модулю. */
export interface JobManagerLogger {
  info(bindings: Record<string, unknown>, message?: string): void;
  warn(bindings: Record<string, unknown>, message?: string): void;
  error(bindings: Record<string, unknown>, message?: string): void;
}

/** Задержка между попытками удаления temp-каталога попытки. */
const TEMP_CLEANUP_RETRY_MS = 100;

/** Предел повторов удаления temp-каталога попытки. */
const TEMP_CLEANUP_MAX_ATTEMPTS = 20;

/** Зависимости Job Manager. */
export interface JobManagerOptions {
  readonly client: DatabaseClient;
  readonly jobs: JobRepository;
  readonly attempts: JobAttemptRepository;
  readonly logs: JobLogRepository;
  readonly layout: JobLayout;
  readonly storageRoot: string;
  readonly clock: Clock;
  readonly audit: AuditModule;
  readonly workers: WorkerRegistry;
  readonly service: JobService;
  /**
   * Регистрация результата задачи в каталоге материалов.
   *
   * Публикация переносит файл в каталог результата задачи; материализатор
   * переносит его дальше — в каталог материалов студии. Отсутствие
   * материализатора не ломает публикацию.
   */
  readonly materializer?: JobMaterializer;
  readonly timeouts?: Partial<JobManagerTimeouts>;
  readonly resourceGuard?: Partial<ResourceGuardOptions>;
  /** Подменяемый генератор идентификатора попытки. */
  readonly generateId?: () => string;
  readonly logger?: JobManagerLogger;
}

/** Публичный интерфейс Job Manager. */
export interface JobManager {
  /** Запускает планировщик. */
  start(): Promise<void>;
  /** Останавливает планировщик и завершает активные worker-сессии. */
  stop(): Promise<void>;
  /**
   * Отменяет задачу.
   *
   * Запрос отмены фиксируется в БД до отправки `cancel` worker'у; вызов
   * дожидается терминального состояния в пределах окна отмены.
   */
  cancel(jobId: string): Promise<JobResponse>;
  /** Признак работающего планировщика. */
  readonly active: boolean;
}

/** Активная worker-сессия. */
interface ActiveSession {
  readonly jobId: string;
  readonly attemptId: string;
  readonly attemptNumber: number;
  readonly fencingToken: number;
  readonly heavy: boolean;
  readonly descriptorKey: string;
  readonly token: string;
  readonly session: WorkerSession;
  readonly terminal: Deferred;
  lastHeartbeatAt: number;
  /** Момент последней отправки `ping`: ограничивает частоту пингов. */
  lastPingAt: number;
  /** Код отказа handshake; `null` — handshake не отклонялся. */
  handshakeRejection: ApiErrorCode | null;
  /** Признак, что терминальное состояние задачи уже зафиксировано. */
  settled: boolean;
  /** Процесс worker'а завершился, но попытка ещё не разрешена. */
  workerExited: boolean;
  /** Результат публикации отклонён: попытка остаётся в `running`. */
  publicationRejected: boolean;
  /** Публикация результата, выполняемая в фоне. */
  completion: Promise<void> | null;
}

/** Отложенное завершение. */
interface Deferred {
  readonly promise: Promise<void>;
  resolve(): void;
}

/** Создаёт отложенное завершение. */
function createDeferred(): Deferred {
  let resolve: () => void = () => undefined;
  const promise = new Promise<void>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

/** Создаёт Job Manager. */
export function createJobManager(options: JobManagerOptions): JobManager {
  return new JobManagerImpl(options);
}

/** Реализация Job Manager. */
class JobManagerImpl implements JobManager {
  private readonly options: JobManagerOptions;

  private readonly timeouts: JobManagerTimeouts;

  private readonly resourceGuard: ResourceGuardOptions;

  private readonly sessions = new Map<string, ActiveSession>();

  private timer: NodeJS.Timeout | null = null;

  private started = false;

  private heavyRunning = 0;

  constructor(options: JobManagerOptions) {
    this.options = options;
    this.timeouts = { ...DEFAULT_JOB_MANAGER_TIMEOUTS, ...(options.timeouts ?? {}) };
    this.resourceGuard = {
      ...DEFAULT_RESOURCE_GUARD_OPTIONS,
      ...(options.resourceGuard ?? {}),
    };
  }

  get active(): boolean {
    return this.started;
  }

  async start(): Promise<void> {
    if (this.started) {
      return;
    }
    this.started = true;

    await this.runRecovery();

    this.timer = setInterval(() => {
      this.tick();
    }, this.timeouts.schedulerIntervalMs);
    this.timer.unref();

    this.tick();
  }

  /**
   * Выполняет startup-recovery.
   *
   * Публикации в состоянии `publishing` доводятся по сохранённому манифесту,
   * зависшие `running`-задачи разрешаются по retry policy — до того, как
   * планировщик возьмёт новые задачи из очереди.
   */
  private async runRecovery(): Promise<void> {
    const result = await recoverJobs({
      client: this.options.client,
      jobs: this.options.jobs,
      attempts: this.options.attempts,
      logs: this.options.logs,
      layout: this.options.layout,
      storageRoot: this.options.storageRoot,
      clock: this.options.clock,
      audit: this.options.audit,
    });

    this.options.logger?.info(
      {
        event: 'job_manager.recovery',
        published: result.published,
        quarantined: result.quarantined,
        requeued: result.requeued,
        failed: result.failed,
      },
      'восстановление задач завершено',
    );
  }

  async stop(): Promise<void> {
    this.started = false;

    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }

    const sessions = [...this.sessions.values()];
    for (const session of sessions) {
      session.session.terminate();
      if (session.workerExited && session.completion === null) {
        // Процесс worker'а уже завершён: ждать его нечего. Задачу
        // разрешит startup-recovery после следующего запуска backend'а.
        session.settled = true;
        session.terminal.resolve();
        this.releaseSession(session);
      }
    }

    await Promise.all(
      sessions.map((session) => this.waitForSettlement(session, this.timeouts.cancelWindowMs)),
    );

    // Worker, не завершившийся в окно ожидания, больше не управляется
    // планировщиком: его состояние разберёт startup-recovery после следующего
    // запуска backend'а. Без этого позднее событие выхода изменило бы
    // состояние задачи уже после остановки.
    for (const session of sessions) {
      if (session.settled) {
        continue;
      }
      session.settled = true;
      session.terminal.resolve();
      this.releaseSession(session);
    }
  }

  async cancel(jobId: string): Promise<JobResponse> {
    const requested = this.options.service.requestCancel(jobId);
    if (isTerminal(requested.status)) {
      return requested;
    }

    const session = this.sessions.get(jobId);
    if (session === undefined) {
      this.cancelWithoutWorker(jobId);
      return this.options.service.get(jobId);
    }

    session.session.send({
      type: 'cancel',
      protocolVersion: WORKER_PROTOCOL_VERSION,
      jobId: session.jobId,
      attemptId: session.attemptId,
      fencingToken: session.fencingToken,
      reason: 'user_requested',
    });

    const settled = await this.waitForSettlement(session, this.timeouts.cancelWindowMs);
    if (!settled) {
      session.session.terminate();
      this.cancelWithoutWorker(jobId);
      // Сессия закрыта вместе с задачей: позднее событие выхода worker'а не
      // должно трогать состояние уже завершённой задачи.
      this.finishSession(session);
    }

    return this.options.service.get(jobId);
  }

  /**
   * Один тик планировщика: проверка потерянных worker'ов и запуск очереди.
   *
   * Подзадачи изолированы: сбой одной не отменяет остальные. Иначе отказ в
   * `pingWorkers` отменял бы проверку потерянных worker'ов и запуск очереди,
   * а отказ повторялся бы каждый тик.
   */
  private tick(): void {
    this.runSafely('ping_workers', () => this.pingWorkers());
    this.runSafely('reap_lost_workers', () => this.reapLostWorkers());
    this.runSafely('start_queued_jobs', () => this.startQueuedJobs());
  }

  /** Выполняет подзадачу тика, не позволяя её сбою отменить остальные. */
  private runSafely(step: string, action: () => void): void {
    try {
      action();
    } catch (error: unknown) {
      this.logError(
        { event: 'job_manager.tick_step_failed', step },
        'подзадача тика планировщика не выполнена',
      );
      void error;
    }
  }

  /**
   * Запрашивает у worker'ов подтверждение живости.
   *
   * `ping` отправляется не чаще интервала heartbeat: ответ worker'а —
   * полноценный heartbeat, поэтому живой worker не попадает в таймаут
   * (§10.5.4). Частота ограничена двумя отметками: последним heartbeat и
   * последним ping, иначе молчащий worker получал бы ping каждый тик.
   */
  private pingWorkers(): void {
    const now = this.options.clock.now();

    for (const session of [...this.sessions.values()]) {
      if (session.settled || session.workerExited) {
        continue;
      }
      const lastActivity = Math.max(session.lastHeartbeatAt, session.lastPingAt);
      if (now - lastActivity < this.timeouts.heartbeatIntervalMs) {
        continue;
      }

      session.lastPingAt = now;
      session.session.send({
        type: 'ping',
        protocolVersion: WORKER_PROTOCOL_VERSION,
        jobId: session.jobId,
        attemptId: session.attemptId,
        fencingToken: session.fencingToken,
      });
    }
  }

  /** Проверяет сессии без heartbeat и разрешает их по retry policy. */
  private reapLostWorkers(): void {
    const now = this.options.clock.now();

    for (const session of [...this.sessions.values()]) {
      if (session.settled) {
        continue;
      }
      if (now - session.lastHeartbeatAt <= this.timeouts.workerTimeoutMs) {
        continue;
      }

      this.logWarn(
        { event: 'job_manager.heartbeat_timeout', jobId: session.jobId },
        'worker не подтвердил heartbeat вовремя',
      );
      session.session.terminate();
      this.handleWorkerLost(session, 'WORKER_LOST');
    }
  }

  /** Выбирает задачи из очереди и запускает для них worker'ов. */
  private startQueuedJobs(): void {
    const types = this.executableJobTypes();
    if (types.length === 0) {
      return;
    }

    const queued = withTransaction(this.options.client, (tx) =>
      this.options.jobs.listQueuedByTypes(tx, types),
    );

    for (const job of queued) {
      if (this.sessions.has(job.id)) {
        continue;
      }
      if (job.cancelRequestedAt !== null) {
        this.cancelWithoutWorker(job.id);
        continue;
      }
      if (job.attempts >= job.maxAttempts) {
        this.failJob(job.id, null, 'RETRY_LIMIT_EXCEEDED', 'Исчерпан лимит попыток задачи');
        continue;
      }

      const definition = findJobTypeDefinition(job.type);
      const heavy = definition?.heavy ?? false;
      if (heavy && this.heavyRunning >= 1) {
        continue;
      }

      this.startJob(job, heavy);
    }
  }

  /** Типы задач, для которых зарегистрирован исполнитель. */
  private executableJobTypes(): string[] {
    const types = new Set<string>();
    for (const descriptor of this.options.workers.list()) {
      for (const jobType of descriptor.jobTypes) {
        types.add(jobType);
      }
    }
    return [...types];
  }

  /**
   * Проверяет актуальность канонических привязок сцены задачи.
   *
   * Отказ переводит задачу в статус `failed` без попытки запуска worker'а:
   * production render на устаревшей привязке воспроизводим, но неверен.
   */
  private checkCanonicalReferences(job: JobRecord): boolean {
    try {
      this.options.service.assertCanonicalReferencesAreCurrent(job);
      return true;
    } catch (error: unknown) {
      if (error instanceof DomainError && error.code === 'CANONICAL_REFERENCE_INVALID') {
        this.failJob(
          job.id,
          null,
          'CANONICAL_REFERENCE_INVALID',
          error.domainMessage ?? 'Канонические привязки сцены устарели',
        );
        return false;
      }
      this.failJob(
        job.id,
        null,
        'INTERNAL_ERROR',
        'Не удалось проверить канонические привязки сцены',
      );
      return false;
    }
  }

  /**
   * Запускает задачу: выделяет попытку, создаёт temp-каталог и стартует worker.
   */
  private startJob(job: JobRecord, heavy: boolean): void {
    const descriptor = this.options.workers.resolve(job.type);
    if (descriptor === null) {
      this.failJob(job.id, null, 'RENDER_ADAPTER_UNAVAILABLE', 'Для типа задачи нет исполнителя');
      return;
    }

    // Повторная проверка канонических привязок: между постановкой и стартом
    // версия могла быть архивирована, и render не должен стартовать на
    // устаревшей привязке (`docs/ARCHITECTURE.md` §9.4). Проверка идёт до
    // resource guard: задача, которую нельзя выполнить корректно, не должна
    // занимать ресурсы.
    if (!this.checkCanonicalReferences(job)) {
      return;
    }

    if (heavy && !this.checkResourceGuard(job)) {
      return;
    }

    let launch: { readonly command: string; readonly args: readonly string[] };
    try {
      launch = descriptor.launch();
    } catch (error: unknown) {
      void error;
      this.failJob(job.id, null, 'RENDER_ADAPTER_UNAVAILABLE', 'Исполнитель задачи недоступен');
      return;
    }

    const attemptId = (this.options.generateId ?? randomUUID)();
    const attemptNumber = job.attempts + 1;
    const now = this.options.clock.now();

    const attempt = withTransaction(this.options.client, (tx) => {
      const created = this.options.attempts.insert(tx, {
        id: attemptId,
        jobId: job.id,
        attemptNumber,
        workerId: descriptor.key,
        status: 'assigned',
        tempDir: null,
        cancelRequestedAt: null,
        startedAt: null,
        finishedAt: null,
        resultManifestJson: null,
        createdAt: now,
        updatedAt: now,
      });
      this.options.jobs.incrementAttempts(tx, job.id);
      appendJobLog(tx, this.options.logs, {
        jobId: job.id,
        level: 'info',
        message: 'Выделена попытка выполнения',
        data: { attemptId: created.id, attemptNumber, fencingToken: created.seq },
        attemptId: created.id,
        createdAt: now,
      });
      return created;
    });

    const tempPath = this.options.layout.attemptTempPath(job.id, attemptNumber, attempt.id);
    try {
      mkdirSync(tempPath, { recursive: true });
    } catch {
      this.failJob(
        job.id,
        attempt.id,
        'INTERNAL_ERROR',
        'Не удалось создать рабочий каталог попытки',
      );
      return;
    }

    const token = randomBytes(24).toString('hex');
    const deferred = createDeferred();

    const session = createWorkerSession({
      command: launch.command,
      args: launch.args,
      ...(descriptor.env === undefined ? {} : { env: descriptor.env }),
      jobId: job.id,
      jobType: job.type,
      attemptId: attempt.id,
      attemptNumber,
      fencingToken: attempt.seq,
      attemptTempPath: tempPath,
      storageRoot: this.options.storageRoot,
      protocolVersion: WORKER_PROTOCOL_VERSION,
      token,
      onLine: (line) => {
        this.handleLine(line, attempt.id);
      },
      onExit: (result) => {
        this.handleExit(attempt.id, result);
      },
      onFailure: (error: unknown) => {
        this.logError(
          { event: 'job_manager.worker_launch_failed', jobId: job.id, attemptId: attempt.id },
          'не удалось запустить worker-процесс',
        );
        void error;
        const failed = this.findSessionByAttempt(attempt.id);
        if (failed !== null) {
          this.handleWorkerLost(failed, 'WORKER_LOST');
        }
      },
    });

    const active: ActiveSession = {
      jobId: job.id,
      attemptId: attempt.id,
      attemptNumber,
      fencingToken: attempt.seq,
      heavy,
      descriptorKey: descriptor.key,
      token,
      session,
      terminal: deferred,
      lastHeartbeatAt: now,
      lastPingAt: 0,
      handshakeRejection: null,
      settled: false,
      workerExited: false,
      publicationRejected: false,
      completion: null,
    };

    // Сессия регистрируется до старта процесса: иначе сообщение `hello`
    // могло бы прийти раньше регистрации и было бы потеряно.
    this.sessions.set(job.id, active);
    if (heavy) {
      this.heavyRunning += 1;
    }

    session.start();
  }

  /** Проверяет ресурсы перед тяжёлой задачей. */
  private checkResourceGuard(job: JobRecord): boolean {
    const check = checkResources(this.options.storageRoot, this.resourceGuard);

    withTransaction(this.options.client, (tx) => {
      appendJobLog(tx, this.options.logs, {
        jobId: job.id,
        level: check.passed ? 'info' : 'error',
        message: check.passed
          ? 'Проверка ресурсов пройдена'
          : 'Проверка ресурсов не пройдена',
        data: {
          code: check.passed ? 'RESOURCE_GUARD_PASSED' : 'RESOURCE_GUARD_FAILED',
          freeDiskBytes: check.freeDiskBytes,
          freeMemoryBytes: check.freeMemoryBytes,
          requiredDiskBytes: check.requiredDiskBytes,
          requiredMemoryBytes: check.requiredMemoryBytes,
          reasons: [...check.reasons],
        },
        createdAt: this.options.clock.now(),
      });
    });

    if (check.passed) {
      return true;
    }

    this.failJob(
      job.id,
      null,
      'RESOURCE_GUARD_FAILED',
      'Недостаточно ресурсов для запуска тяжёлой задачи',
    );
    return false;
  }

  /** Разбирает строку протокола и передаёт её обработчику. */
  private handleLine(line: string, attemptId: string): void {
    const session = this.findSessionByAttempt(attemptId);
    if (session === null) {
      return;
    }

    try {
      this.dispatchLine(session, line);
    } catch (error: unknown) {
      // Ошибка обработки сообщения не должна останавливать backend: она
      // фиксируется в журнале, worker продолжает работать.
      this.logError(
        {
          event: 'job_manager.message_failed',
          jobId: session.jobId,
          attemptId: session.attemptId,
          err: error,
        },
        'сообщение worker\'а не обработано',
      );
      this.logJobEntrySafely(session, 'error', 'Сообщение worker\'а не обработано', {
        code: 'INTERNAL_ERROR',
      });
    }
  }

  /** Разбирает строку протокола и передаёт её обработчику сообщений. */
  private dispatchLine(session: ActiveSession, line: string): void {
    const parsed = parseWorkerLine(line);

    if (parsed.kind === 'unknown' || parsed.kind === 'invalid') {
      // Нарушение протокола: неизвестный тип сообщения или нарушение схемы.
      this.logRejection(session, 'WORKER_PROTOCOL_MISMATCH', parsed.reason);
      return;
    }

    const message = parsed.message;

    if (message.type === 'hello') {
      this.handleHello(session, message);
      return;
    }

    if (message.protocolVersion !== WORKER_PROTOCOL_VERSION) {
      this.logRejection(session, 'WORKER_PROTOCOL_MISMATCH', message.protocolVersion);
      return;
    }
    const rejection = this.checkIdentity(session, message);
    if (rejection !== null) {
      this.logRejection(session, rejection, `${message.attemptId}:${message.fencingToken}`);
      return;
    }

    switch (message.type) {
      case 'started':
        this.handleStarted(session);
        return;
      case 'heartbeat':
        this.handleHeartbeat(session);
        return;
      case 'progress':
        this.handleProgress(session, message.progress);
        return;
      case 'log':
        this.handleWorkerLog(session, message.level, message.message);
        return;
      case 'completed': {
        const completion = this.handleCompleted(session, message.output);
        session.completion = completion;
        // Отклонённый промис не наблюдается: необработанный reject останавливал
        // бы весь backend в момент публикации.
        void completion.catch((error: unknown) => {
          this.handleCompletionFailure(session, error);
        });
        return;
      }
      case 'failed':
        this.handleWorkerFailed(session, message.errorCode, message.errorMessage);
        return;
      case 'cancelled':
        this.handleWorkerCancelled(session, message.reason);
        return;
      default:
        return;
    }
  }

  /** Обрабатывает handshake worker'а. */
  private handleHello(
    session: ActiveSession,
    message: Extract<WorkerMessage, { type: 'hello' }>,
  ): void {
    if (message.attemptId !== session.attemptId || message.fencingToken !== session.fencingToken) {
      this.rejectHandshake(session, 'STALE_ATTEMPT_REJECTED');
      return;
    }

    if (message.token !== session.token) {
      this.rejectHandshake(session, 'WORKER_PROTOCOL_MISMATCH');
      return;
    }

    if (message.protocolVersion !== WORKER_PROTOCOL_VERSION) {
      this.rejectHandshake(session, 'WORKER_PROTOCOL_MISMATCH');
      return;
    }

    const job = this.readJob(session.jobId);
    if (job === null) {
      // Задача удалена до handshake: worker не должен получать команду на
      // несуществующую задачу.
      this.rejectHandshake(session, 'ATTEMPT_NOT_PUBLISHABLE');
      return;
    }
    if (!isJobType(job.type)) {
      // Тип задачи не входит в реестр протокола: команда `run` была бы
      // подменой типа, которую worker не понимает.
      this.rejectHandshake(session, 'WORKER_PROTOCOL_MISMATCH');
      return;
    }

    const now = this.options.clock.now();
    const tempDir = this.options.layout.attemptTempDir(
      session.jobId,
      session.attemptNumber,
      session.attemptId,
    );

    withTransaction(this.options.client, (tx) => {
      this.options.attempts.markRunning(tx, session.attemptId, {
        workerId: session.descriptorKey,
        tempDir,
        startedAt: now,
        updatedAt: now,
      });
      const markRunningResult = this.options.jobs.markRunning(tx, session.jobId, {
        workerId: session.descriptorKey,
        protocolVersion: WORKER_PROTOCOL_VERSION,
        startedAt: now,
        heartbeatAt: now,
      });
      if (markRunningResult === 0) {
        // Задача отменена или уже не в queued — отклоняем handshake.
        this.rejectHandshake(session, 'ATTEMPT_NOT_PUBLISHABLE');
        return;
      }
      appendJobLog(tx, this.options.logs, {
        jobId: session.jobId,
        level: 'info',
        message: 'Worker подтвердил handshake',
        data: {
          workerId: message.workerId,
          capabilities: [...message.capabilities],
          fencingToken: session.fencingToken,
        },
        attemptId: session.attemptId,
        createdAt: now,
      });
    });

    session.lastHeartbeatAt = now;

    session.session.send({
      type: 'hello-ack',
      protocolVersion: WORKER_PROTOCOL_VERSION,
      jobId: session.jobId,
      attemptId: session.attemptId,
      fencingToken: session.fencingToken,
      accepted: true,
    });

    session.session.send({
      type: 'run',
      protocolVersion: WORKER_PROTOCOL_VERSION,
      jobId: session.jobId,
      jobType: job.type,
      attempt: session.attemptNumber,
      attemptId: session.attemptId,
      fencingToken: session.fencingToken,
      attemptTempDir: tempDir,
      payload: parseJsonObject(job.inputJson),
      env: { MIG_STORAGE_ROOT: this.options.storageRoot },
    });
  }

  /** Отклоняет handshake и завершает процесс worker'а. */
  private rejectHandshake(session: ActiveSession, code: ApiErrorCode): void {
    session.handshakeRejection = code;

    session.session.send({
      type: 'hello-ack',
      protocolVersion: WORKER_PROTOCOL_VERSION,
      jobId: session.jobId,
      attemptId: session.attemptId,
      fencingToken: session.fencingToken,
      accepted: false,
      errorCode: code,
    });

    // Запись в журнал не должна прерывать отклонение: задача могла быть
    // удалена, и её журнал удалён каскадом вместе с ней.
    this.logJobEntrySafely(session, 'error', 'Handshake worker\'а отклонён', { code });

    // Процесс завершается сам с кодом 2; если он не завершился, его
    // принудительно останавливает таймер.
    setTimeout(() => {
      session.session.terminate();
    }, 1_000).unref();
  }

  /**
   * Записывает событие в журнал задачи, не позволяя сбою базы его отменить.
   *
   * Журнал задачи может быть недоступен: задача удалена (её журнал удалён
   * каскадом) или база занята. Отказ worker\'а не должен из-за этого
   * превращаться в исключение наружу.
   */
  private logJobEntrySafely(
    session: ActiveSession,
    level: 'debug' | 'info' | 'warn' | 'error',
    message: string,
    data: Readonly<Record<string, unknown>>,
  ): void {
    try {
      appendStandaloneJobLog(this.options.client, this.options.logs, {
        jobId: session.jobId,
        level,
        message,
        data,
        attemptId: session.attemptId,
        createdAt: this.options.clock.now(),
      });
    } catch {
      // Журнал недоступен: событие не фиксируется, но обработка продолжается.
    }
  }

  /** Проверяет, что сообщение адресовано текущей попытке. */
  private checkIdentity(
    session: ActiveSession,
    message: Exclude<WorkerMessage, { readonly type: 'hello' }>,
  ): ApiErrorCode | null {
    if (message.jobId !== session.jobId) {
      return 'STALE_ATTEMPT_REJECTED';
    }
    if (message.attemptId !== session.attemptId) {
      return 'STALE_ATTEMPT_REJECTED';
    }
    if (message.fencingToken < session.fencingToken) {
      return 'STALE_ATTEMPT_REJECTED';
    }
    if (message.fencingToken > session.fencingToken) {
      return 'ATTEMPT_FENCING_VIOLATION';
    }
    return null;
  }

  /** Записывает отклонённое сообщение в журнал задачи. */
  private logRejection(session: ActiveSession, code: ApiErrorCode, detail: string): void {
    appendStandaloneJobLog(this.options.client, this.options.logs, {
      jobId: session.jobId,
      level: 'warn',
      message: 'Сообщение worker\'а отклонено',
      data: { code, detail },
      attemptId: session.attemptId,
      createdAt: this.options.clock.now(),
    });
  }

  /** Обрабатывает подтверждение начала работы. */
  private handleStarted(session: ActiveSession): void {
    appendStandaloneJobLog(this.options.client, this.options.logs, {
      jobId: session.jobId,
      level: 'info',
      message: 'Worker начал работу',
      data: {},
      attemptId: session.attemptId,
      createdAt: this.options.clock.now(),
    });
  }

  /** Обрабатывает heartbeat worker'а. */
  private handleHeartbeat(session: ActiveSession): void {
    const now = this.options.clock.now();
    session.lastHeartbeatAt = now;

    withTransaction(this.options.client, (tx) => {
      this.options.jobs.setHeartbeat(tx, session.jobId, now);
    });
  }

  /** Обрабатывает сообщение о прогрессе. */
  private handleProgress(session: ActiveSession, progress: number): void {
    withTransaction(this.options.client, (tx) => {
      this.options.jobs.setProgress(tx, session.jobId, progress);
    });
  }

  /** Записывает сообщение worker'а в журнал задачи. */
  private handleWorkerLog(
    session: ActiveSession,
    level: 'debug' | 'info' | 'warn' | 'error',
    message: string,
  ): void {
    appendStandaloneJobLog(this.options.client, this.options.logs, {
      jobId: session.jobId,
      level,
      message: sanitizeWorkerText(message),
      data: {},
      attemptId: session.attemptId,
      createdAt: this.options.clock.now(),
    });
  }

  /** Публикует результат попытки. */
  private async handleCompleted(
    session: ActiveSession,
    output: readonly { readonly path: string; readonly sha256: string; readonly size: number }[],
  ): Promise<void> {
    const outcome = await publishAttemptResult(this.publisherOptions(), {
      jobId: session.jobId,
      attemptId: session.attemptId,
      fencingToken: session.fencingToken,
      output,
    });

    switch (outcome.kind) {
      case 'published':
      case 'cancelled':
      case 'failed':
        this.finishSession(session);
        this.cleanupTempDir(session.attemptId);
        return;
      case 'rejected':
        if (this.isPublicationCaptured(session.attemptId)) {
          // Право публикации захвачено, но результат не принят: файлы могли
          // быть перемещены частично. Манифест сохранён, результат доводит
          // startup-recovery (§6.9.1).
          this.finishCapturedPublication(session);
          return;
        }
        // Публикация отклонена: попытка остаётся в состоянии `running`,
        // состояние задачи не меняется (§6.9.1). Разрешит попытку
        // heartbeat timeout или отмена пользователя.
        session.publicationRejected = true;
        return;
      case 'error':
        // Технический сбой публикации: это исход задачи, а не авария
        // процесса. Публикатор уже записал ошибку в журнал задачи.
        this.handlePublicationFailure(session, toApiErrorCode(outcome.code), outcome.message);
        return;
      default:
        return;
    }
  }

  /**
   * Единая точка обработки отказа публикации.
   *
   * Отказ публикации — исход задачи, а не авария процесса: backend продолжает
   * работать, остальные задачи в очереди не затрагиваются.
   */
  private handleCompletionFailure(session: ActiveSession, error: unknown): void {
    if (session.settled) {
      return;
    }

    this.logError(
      {
        event: 'job_manager.publication_failed',
        jobId: session.jobId,
        attemptId: session.attemptId,
        err: error,
      },
      'публикация результата задачи завершилась ошибкой',
    );

    try {
      this.handlePublicationFailure(
        session,
        'INTERNAL_ERROR',
        'Не удалось опубликовать результат задачи',
      );
    } catch (failure: unknown) {
      this.logError(
        {
          event: 'job_manager.publication_failure_unresolved',
          jobId: session.jobId,
          attemptId: session.attemptId,
          err: failure,
        },
        'не удалось зафиксировать отказ публикации',
      );
    }
  }

  /**
   * Разрешает задачу после технического сбоя публикации.
   *
   * Сбой до захвата права публикации безопасен: ничего не перемещено, поэтому
   * действует общая retry-политика — задача возвращается в очередь, а при
   * исчерпанных попытках переводится в `failed`.
   *
   * Сбой после захвата права публикации оставляет попытку в состоянии
   * `publishing` с durable-манифестом: её доводит startup-recovery (§6.9.1).
   * Такая попытка не переочередивается — иначе recovery потерял бы манифест,
   * а перемещённые файлы остались бы без владельца.
   */
  private handlePublicationFailure(
    session: ActiveSession,
    code: ApiErrorCode,
    message: string,
  ): void {
    if (session.settled) {
      return;
    }

    if (this.isPublicationCaptured(session.attemptId)) {
      this.finishCapturedPublication(session);
      return;
    }

    const job = this.readJobSafely(session.jobId);
    if (job === null) {
      this.finishSession(session);
      return;
    }

    if (job.attempts < job.maxAttempts) {
      this.requeueJob(session, code, message);
      return;
    }

    this.failJob(session.jobId, session.attemptId, 'RETRY_LIMIT_EXCEEDED', message, code);
    this.finishSession(session);
    this.cleanupTempDir(session.attemptId);
  }

  /**
   * Освобождает сессию публикации, оставляя результат на восстановление.
   *
   * Попытка остаётся в состоянии `publishing` с durable-манифестом, задача
   * остаётся в `running`: следующий запуск backend'а доводит публикацию по
   * манифесту (§6.9.1, §10.5.5). Temp-каталог не удаляется — recovery
   * использует его как источник неперемещённых файлов.
   */
  private finishCapturedPublication(session: ActiveSession): void {
    this.logError(
      {
        event: 'job_manager.publication_interrupted',
        jobId: session.jobId,
        attemptId: session.attemptId,
      },
      'публикация прервана, результат разберёт восстановление при следующем запуске',
    );
    this.finishSession(session);
  }

  /**
   * Проверяет, захвачено ли право публикации.
   *
   * Попытка в состоянии `publishing` перешла через захват права публикации:
   * durable-манифест сохранён, а часть файлов могла быть перемещена.
   */
  private isPublicationCaptured(attemptId: string): boolean {
    const attempt = this.readAttemptSafely(attemptId);
    return attempt !== null && attempt.status === 'publishing';
  }

  /** Обрабатывает нормализованную ошибку worker'а. */
  private handleWorkerFailed(
    session: ActiveSession,
    errorCode: string,
    errorMessage: string,
  ): void {
    const safeMessage = sanitizeWorkerText(errorMessage);
    const code = toApiErrorCode(errorCode);

    const job = this.readJob(session.jobId);
    if (job === null) {
      return;
    }

    if (job.attempts < job.maxAttempts) {
      this.requeueJob(session, code, safeMessage);
      return;
    }

    this.failJob(session.jobId, session.attemptId, 'RETRY_LIMIT_EXCEEDED', safeMessage, code);
    this.finishSession(session);
    this.cleanupTempDir(session.attemptId);
  }

  /** Обрабатывает подтверждение отмены worker'ом. */
  private handleWorkerCancelled(session: ActiveSession, reason: string): void {
    const job = this.readJob(session.jobId);
    const attempt = this.readAttempt(session.attemptId);

    if (job === null || attempt === null) {
      this.finishSession(session);
      return;
    }

    applyCancellation(this.publisherOptions(), job, attempt);
    this.cleanupTempDir(session.attemptId);
    this.finishSession(session);
    void reason;
  }

  /**
   * Обрабатывает завершение процесса worker'а.
   *
   * Завершение процесса не означает немедленной потери worker'а: если в этот
   * момент идёт публикация результата, её исход важнее кода выхода.
   */
  private handleExit(attemptId: string, result: { readonly code: number | null }): void {
    const session = this.findSessionByAttempt(attemptId);
    if (session === null) {
      return;
    }

    session.workerExited = true;

    if (session.settled) {
      this.releaseSession(session);
      return;
    }

    if (session.completion !== null) {
      const completion = session.completion;
      void completion.then(
        () => {
          this.resolveExit(session, result);
        },
        (error: unknown) => {
          this.handleCompletionFailure(session, error);
          this.resolveExit(session, result);
        },
      );
      return;
    }

    this.resolveExit(session, result);
  }

  /** Определяет состояние задачи по факту завершения процесса worker'а. */
  private resolveExit(
    session: ActiveSession,
    result: { readonly code: number | null },
  ): void {
    if (session.settled) {
      return;
    }

    if (session.publicationRejected) {
      // Публикация была отклонена: попытка остаётся в `running`, задача
      // разрешается heartbeat timeout'ом или отменой пользователя (§6.9.2).
      return;
    }

    if (session.handshakeRejection !== null) {
      const code = session.handshakeRejection;
      const job = this.readJob(session.jobId);
      if (job !== null && job.attempts < job.maxAttempts) {
        this.requeueJob(session, code, 'Handshake отклонён');
        return;
      }
      this.failJob(session.jobId, session.attemptId, code, 'Handshake отклонён');
      this.finishSession(session);
      this.cleanupTempDir(session.attemptId);
      return;
    }

    this.handleWorkerLost(session, 'WORKER_LOST', result.code);
  }

  /**
   * Разрешает потерю worker'а: повтор или отказ.
   *
   * Задача с запрошенной отменой всегда переходит в `cancelled`: потеря
   * worker'а не должна отменять решение пользователя.
   */
  private handleWorkerLost(
    session: ActiveSession,
    code: ApiErrorCode,
    exitCode: number | null = null,
  ): void {
    if (session.settled) {
      return;
    }

    const job = this.readJob(session.jobId);
    if (job === null) {
      this.finishSession(session);
      return;
    }

    if (job.cancelRequestedAt !== null) {
      this.cancelWithoutWorker(session.jobId, session.attemptId);
      this.finishSession(session);
      this.cleanupTempDir(session.attemptId);
      return;
    }

    if (job.attempts < job.maxAttempts) {
      this.requeueJob(session, code, 'Worker потерян');
      return;
    }

    this.failJob(session.jobId, session.attemptId, code, 'Worker потерян');
    this.finishSession(session);
    this.cleanupTempDir(session.attemptId);
    void exitCode;
  }

  /** Возвращает задачу в очередь для повторной попытки. */
  private requeueJob(session: ActiveSession, code: string, message: string): void {
    const now = this.options.clock.now();

    withTransaction(this.options.client, (tx) => {
      const attempt = this.options.attempts.findById(tx, session.attemptId);
      if (attempt !== null && !isTerminalAttemptStatus(attempt.status)) {
        this.options.attempts.markFinished(tx, attempt.id, {
          status: 'superseded',
          finishedAt: now,
          updatedAt: now,
        });
      }
      this.options.jobs.requeue(tx, session.jobId);
      appendJobLog(tx, this.options.logs, {
        jobId: session.jobId,
        level: 'warn',
        message: 'Попытка не удалась, задача возвращена в очередь',
        data: { code, reason: message, attemptId: session.attemptId },
        attemptId: session.attemptId,
        createdAt: now,
      });
    });

    this.finishSession(session);
    this.cleanupTempDir(session.attemptId);
  }

  /** Переводит задачу в отказ. */
  private failJob(
    jobId: string,
    attemptId: string | null,
    code: ApiErrorCode,
    message: string,
    causeCode?: string,
  ): void {
    const now = this.options.clock.now();

    withTransaction(this.options.client, (tx) => {
      const job = this.options.jobs.findById(tx, jobId);
      if (job === null || isTerminal(job.status)) {
        return;
      }

      this.options.jobs.fail(tx, jobId, {
        errorCode: code,
        errorMessage: message,
        finishedAt: now,
      });

      if (attemptId !== null) {
        const attempt = this.options.attempts.findById(tx, attemptId);
        if (attempt !== null && !isTerminalAttemptStatus(attempt.status)) {
          this.options.attempts.markFinished(tx, attemptId, {
            status: 'failed',
            finishedAt: now,
            updatedAt: now,
          });
        }
      }

      appendJobLog(tx, this.options.logs, {
        jobId,
        level: 'error',
        message,
        data: causeCode === undefined ? { code } : { code, causeCode },
        ...(attemptId === null ? {} : { attemptId }),
        createdAt: now,
      });
    });

    this.settleJob(jobId);
  }

  /**
   * Отменяет задачу без активного worker'а.
   *
   * Отмена уже зафиксирована в БД вызывающим кодом; здесь задача переводится
   * в терминальное состояние, а попытка закрывается. Если попытка в `publishing`,
   * публикация откатывается: задача переходит в `cancelled`, попытка — в
   * `cancelled`, файлы будут зачищены recovery.
   */
  private cancelWithoutWorker(jobId: string, attemptId: string | null = null): void {
    const now = this.options.clock.now();

    withTransaction(this.options.client, (tx) => {
      const job = this.options.jobs.findById(tx, jobId);
      if (job === null || isTerminal(job.status)) {
        return;
      }

      const current = this.options.attempts.findCurrentByJob(tx, jobId);
      if (current !== null && current.status === 'publishing') {
        // Отмена во время публикации: переводим задачу в cancelled,
        // попытку — в cancelled. Файлы, если уже перемещены, будут
        // зачищены при следующем recovery.
        this.options.jobs.markCancelled(tx, jobId, now);
        this.options.attempts.markFinished(tx, current.id, {
          status: 'cancelled',
          finishedAt: now,
          updatedAt: now,
        });
        appendJobLog(tx, this.options.logs, {
          jobId,
          level: 'info',
          message: 'Задача отменена во время публикации, результат не материализован',
          data: { code: 'CANCELLED' },
          attemptId: current.id,
          createdAt: now,
        });
        return;
      }

      this.options.jobs.markCancelled(tx, jobId, now);

      const target = attemptId ?? current?.id ?? null;
      if (target !== null) {
        const attempt = this.options.attempts.findById(tx, target);
        if (attempt !== null && !isTerminalAttemptStatus(attempt.status)) {
          this.options.attempts.markFinished(tx, target, {
            status: 'cancelled',
            finishedAt: now,
            updatedAt: now,
          });
        }
      }

      appendJobLog(tx, this.options.logs, {
        jobId,
        level: 'info',
        message: 'Задача отменена, результат не опубликован',
        data: { code: 'CANCELLED' },
        createdAt: now,
      });
    });

    this.settleJob(jobId);
  }

  /** Опции публикатора для текущего модуля. */
  private publisherOptions(): JobPublisherOptions {
    return {
      client: this.options.client,
      jobs: this.options.jobs,
      attempts: this.options.attempts,
      logs: this.options.logs,
      layout: this.options.layout,
      storageRoot: this.options.storageRoot,
      clock: this.options.clock,
      audit: this.options.audit,
      ...(this.options.materializer === undefined
        ? {}
        : { materializer: this.options.materializer }),
      ...(this.options.logger === undefined ? {} : { logger: this.options.logger }),
    };
  }

  /** Помечает сессию завершённой и освобождает ресурсы. */
  private finishSession(session: ActiveSession): void {
    session.settled = true;
    this.releaseSession(session);
    session.terminal.resolve();
    this.settleJob(session.jobId);
  }

  /** Убирает сессию из реестра активных. */
  private releaseSession(session: ActiveSession): void {
    const current = this.sessions.get(session.jobId);
    if (current !== session) {
      return;
    }
    this.sessions.delete(session.jobId);
    if (session.heavy && this.heavyRunning > 0) {
      this.heavyRunning -= 1;
    }
  }

  /** Разрешает ожидание терминального состояния задачи. */
  private settleJob(jobId: string): void {
    const session = this.sessions.get(jobId);
    if (session !== undefined) {
      session.terminal.resolve();
    }
  }

  /** Ждёт терминального состояния сессии. */
  private async waitForSettlement(session: ActiveSession, timeoutMs: number): Promise<boolean> {
    if (session.settled) {
      return true;
    }

    return new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => {
        resolve(session.settled);
      }, timeoutMs);
      timer.unref();

      void session.terminal.promise.then(() => {
        clearTimeout(timer);
        resolve(true);
      });
    });
  }

  /**
   * Удаляет temp-каталог попытки.
   *
   * На Windows рабочий каталог занят до выхода процесса worker'а, поэтому
   * первая попытка удаления может отказать. В этом случае удаление
   * повторяется с задержкой: каталог освобождается сразу после выхода
   * процесса. Неудача после всех попыток фиксируется в журнале — temp-каталог
   * уберёт temp-cleanup policy при следующем запуске backend'а.
   */
  private cleanupTempDir(attemptId: string): void {
    const attemptRow = this.readAttempt(attemptId);
    if (attemptRow === null || attemptRow.tempDir === null) {
      return;
    }

    const absolute = this.options.layout.attemptTempPath(
      attemptRow.jobId,
      attemptRow.attemptNumber,
      attemptRow.id,
    );
    this.removeTempDirWithRetry(absolute, attemptId, 0);
  }

  /**
   * Удаляет temp-каталог с повтором при занятом рабочем каталоге.
   *
   * Повтор работает только с файловой системой: путь вычислен заранее, поэтому
   * остановка backend'а не оставляет фоновых обращений к базе.
   */
  private removeTempDirWithRetry(absolute: string, attemptId: string, attempt: number): void {
    try {
      removeDirectory(absolute);
      return;
    } catch {
      // Каталог ещё занят процессом worker'а: удаление повторяется с задержкой.
    }

    if (attempt >= TEMP_CLEANUP_MAX_ATTEMPTS) {
      this.logWarn(
        { event: 'job_manager.temp_cleanup_failed', attemptId },
        'temp-каталог попытки не удалён',
      );
      return;
    }

    const timer = setTimeout(() => {
      this.removeTempDirWithRetry(absolute, attemptId, attempt + 1);
    }, TEMP_CLEANUP_RETRY_MS);
    timer.unref();
  }

  /** Читает задачу из БД. */
  private readJob(jobId: string): JobRecord | null {
    return withTransaction(this.options.client, (tx) => this.options.jobs.findById(tx, jobId));
  }

  /** Читает попытку из БД. */
  private readAttempt(attemptId: string): JobAttemptRecord | null {
    return withTransaction(this.options.client, (tx) =>
      this.options.attempts.findById(tx, attemptId),
    );
  }

  /** Читает задачу из БД, не позволяя сбою базы прервать обработку ошибки. */
  private readJobSafely(jobId: string): JobRecord | null {
    try {
      return this.readJob(jobId);
    } catch {
      return null;
    }
  }

  /** Читает попытку из БД, не позволяя сбою базы прервать обработку ошибки. */
  private readAttemptSafely(attemptId: string): JobAttemptRecord | null {
    try {
      return this.readAttempt(attemptId);
    } catch {
      return null;
    }
  }

  /** Ищет сессию по идентификатору попытки. */
  private findSessionByAttempt(attemptId: string): ActiveSession | null {
    for (const session of this.sessions.values()) {
      if (session.attemptId === attemptId) {
        return session;
      }
    }
    return null;
  }

  /** Пишет предупреждение в лог. */
  private logWarn(bindings: Record<string, unknown>, message: string): void {
    this.options.logger?.warn(bindings, message);
  }

  /** Пишет ошибку в лог. */
  private logError(bindings: Record<string, unknown>, message: string): void {
    this.options.logger?.error(bindings, message);
  }
}

/** Терминальный статус попытки. */
function isTerminalAttemptStatus(status: JobAttemptRecord['status']): boolean {
  return (
    status === 'succeeded' ||
    status === 'failed' ||
    status === 'cancelled' ||
    status === 'superseded'
  );
}

/**
 * Приводит код worker'а к коду общего реестра.
 *
 * Worker не может ввести новый код: неизвестное значение заменяется на
 * `INTERNAL_ERROR`, чтобы `jobs.error_code` всегда содержал известный код.
 */
function toApiErrorCode(value: string): ApiErrorCode {
  return (API_ERROR_CODE_VALUES as readonly string[]).includes(value)
    ? (value as ApiErrorCode)
    : 'INTERNAL_ERROR';
}

/**
 * Проверяет, что тип задачи входит в протокол worker'а.
 *
 * `jobs.type` не ограничен CHECK-constraint'ом: новые типы добавляются без
 * изменения базовой таблицы. Но команда `run` worker'а содержит тип из
 * протокола, поэтому значение вне перечня означает расхождение, а не «любой
 * тип по умолчанию».
 */
function isJobType(value: string): value is JobType {
  return (JOB_TYPE_VALUES as readonly string[]).includes(value);
}

/**
 * Очищает текст worker'а от абсолютных путей и stack trace.
 *
 * Backend не доверяет `errorMessage` worker'а: наружу уходит только короткое
 * безопасное сообщение (`docs/ARCHITECTURE.md` §10.5.3).
 */
export function sanitizeWorkerText(value: string): string {
  const withoutStack = value
    .split('\n')
    .filter((line) => !/^\s*at\s+\S+/.test(line))
    .join('\n');

  const withoutPaths = withoutStack
    .replace(/[A-Za-z]:[\\/][^\s"']*/g, '<path>')
    .replace(/(?:\/[\w.-]+){2,}\/?/g, '<path>');

  return withoutPaths.slice(0, 1_000);
}

/** Разбирает JSON-объект. */
function parseJsonObject(value: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(value) as unknown;
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return {};
    }
    return parsed as Record<string, unknown>;
  } catch {
    return {};
  }
}
