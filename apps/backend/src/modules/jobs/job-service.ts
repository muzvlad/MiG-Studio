/**
 * Доменный сервис задач: постановка, чтение, попытки и журнал.
 *
 * Сервис владеет правилами постановки: архивный проект не порождает новых
 * задач (TC-10-05), задача фиксирует snapshot профиля выдачи в той же
 * транзакции, что и сама задача (ADR-032, §6.8), повторная постановка с тем
 * же ключом идемпотентности возвращает существующую задачу.
 *
 * Сервис не управляет выполнением: выделение попыток, запуск worker'а,
 * heartbeat, retry и публикация результата принадлежат Job Manager'у
 * (`job-manager.ts`).
 */
import { randomUUID } from 'node:crypto';

import type {
  JobAttemptResponse,
  JobCreateRequest,
  JobLogResponse,
  JobResponse,
  OutputProfileSnapshot,
} from '@mig-studio/contracts';
import { jobPayloadSchemas } from '@mig-studio/contracts';
import { withTransaction, type DatabaseClient, type TransactionClient } from '@mig-studio/database';
import type { JobLogLevel, JobStatus, OutputProfileRole } from '@mig-studio/shared';

import type { Clock } from '../../infrastructure/clock.js';
import { toIsoTimestamp } from '../../infrastructure/clock.js';
import type { AuditModule } from '../audit/audit-module.js';
import { DomainError } from '../domain-error.js';
import type { WorkerRegistry } from '../integrations/worker-registry.js';
import { requireActiveProject } from '../projects/project-access.js';
import type { ProjectStatusReader } from '../projects/project-repository.js';
import type { JobAttemptRecord, JobAttemptRepository } from './job-attempt-repository.js';
import type { JobLogRecord, JobLogRepository } from './job-log-repository.js';
import type { JobListFilter, JobRecord, JobRepository } from './job-repository.js';
import { findJobTypeDefinition } from './job-types.js';

/**
 * Узкий порт чтения принадлежности эпизода проекту.
 *
 * Задача может ссылаться на эпизод и сцену только своего проекта: граница
 * проверяется доменным слоем, а не составными FK базы (ADR-033).
 */
export interface EpisodeScopeReader {
  /** Возвращает эпизод или `null`. */
  findById(
    executor: TransactionClient,
    episodeId: string,
  ): { readonly projectId: string } | null;
}

/** Узкий порт чтения принадлежности сцены проекту. */
export interface SceneScopeReader {
  /** Возвращает сцену или `null`. */
  findById(executor: TransactionClient, sceneId: string): { readonly projectId: string } | null;
}

/**
 * Профиль выдачи в объёме, необходимом снимку.
 *
 * Порт объявлен в модуле задач, чтобы модуль не зависел от строки таблицы
 * `output_profiles`: используются только те поля, которые попадают в снимок.
 */
export interface JobOutputProfileRecord {
  readonly id: string;
  readonly projectId: string;
  readonly role: string;
  readonly name: string;
  readonly aspectRatio: string;
  readonly width: number;
  readonly height: number;
  readonly exportContainer: string;
  readonly codec: string;
  readonly bitrate: string;
  readonly subtitleSettingsJson: string;
  readonly reframePolicyJson: string;
  readonly revision: number;
  readonly status: string;
}

/** Узкий порт чтения профиля выдачи для снимка. */
export interface JobOutputProfileReader {
  /** Возвращает профиль проекта или `null`. */
  findById(
    executor: TransactionClient,
    projectId: string,
    profileId: string,
  ): JobOutputProfileRecord | null;
  /** Возвращает активный профиль роли или `null`. */
  findActiveByRole(
    executor: TransactionClient,
    projectId: string,
    role: string,
  ): JobOutputProfileRecord | null;
}

/** Зависимости доменного сервиса задач. */
export interface JobServiceOptions {
  readonly client: DatabaseClient;
  readonly jobs: JobRepository;
  readonly attempts: JobAttemptRepository;
  readonly logs: JobLogRepository;
  readonly projects: ProjectStatusReader;
  readonly outputProfiles: JobOutputProfileReader;
  readonly episodes: EpisodeScopeReader;
  readonly scenes: SceneScopeReader;
  readonly workers: WorkerRegistry;
  readonly audit: AuditModule;
  readonly clock: Clock;
  /** Подменяемый генератор идентификатора для детерминированных тестов. */
  readonly generateId?: () => string;
}

/** Результат постановки задачи. */
export interface JobEnqueueResult {
  readonly job: JobResponse;
  /** `false`, если вернута существующая задача по ключу идемпотентности. */
  readonly created: boolean;
}

/** Доменный сервис задач. */
export interface JobService {
  /** Ставит задачу в очередь. */
  enqueue(input: JobCreateRequest): JobEnqueueResult;
  /** Возвращает задачу. */
  get(jobId: string): JobResponse;
  /** Возвращает задачи по фильтру. */
  list(filter: JobListFilter): JobResponse[];
  /** Возвращает попытки задачи. */
  listAttempts(jobId: string): JobAttemptResponse[];
  /** Возвращает записи журнала задачи. */
  listLogs(jobId: string): JobLogResponse[];
  /**
   * Фиксирует запрос отмены в БД.
   *
   * Фиксация происходит до отправки `cancel` worker'у: отмена зафиксирована в
   * базе раньше, чем worker о ней узнает (`docs/ARCHITECTURE.md` §10.5.4).
   */
  requestCancel(jobId: string): JobResponse;
}

/** Создаёт доменный сервис задач. */
export function createJobService(options: JobServiceOptions): JobService {
  const generateId = options.generateId ?? randomUUID;

  return {
    enqueue(input: JobCreateRequest): JobEnqueueResult {
      const now = options.clock.now();

      return withTransaction(options.client, (tx) => {
        const definition = findJobTypeDefinition(input.type);
        if (definition === null) {
          throw new DomainError('DOMAIN_VALIDATION_FAILED', {
            details: { issues: [{ path: 'type', message: 'Неизвестный тип задачи.' }] },
          });
        }

        if (options.workers.resolve(input.type) === null) {
          throw new DomainError('RENDER_ADAPTER_UNAVAILABLE', {
            details: { jobType: input.type },
          });
        }

        if (input.idempotencyKey !== undefined) {
          const existing = options.jobs.findByIdempotencyKey(
            tx,
            input.type,
            input.idempotencyKey,
          );
          if (existing !== null) {
            return { job: toJobResponse(existing), created: false };
          }
        }

        const scope = resolveScope(tx, options, input);
        const snapshot = resolveProfileSnapshot(
          tx,
          options,
          input,
          definition.profileRole,
          scope.projectId,
        );
        const payload = parsePayload(input);

        const jobId = generateId();
        const inputJson = JSON.stringify(
          snapshot === null
            ? payload
            : {
                ...payload,
                outputProfileId: snapshot.id,
                outputProfileRevision: snapshot.revision,
                outputProfileSnapshot: snapshot,
              },
        );

        options.jobs.insert(tx, {
          id: jobId,
          projectId: scope.projectId,
          episodeId: scope.episodeId,
          sceneId: scope.sceneId,
          type: input.type,
          status: 'queued',
          progress: 0,
          inputJson,
          outputJson: null,
          errorCode: null,
          errorMessage: null,
          attempts: 0,
          maxAttempts: input.maxAttempts,
          cancelRequestedAt: null,
          workerId: null,
          protocolVersion: null,
          idempotencyKey: input.idempotencyKey ?? null,
          createdAt: now,
          startedAt: null,
          finishedAt: null,
          heartbeatAt: null,
        });

        appendJobLog(tx, options.logs, {
          jobId,
          level: 'info',
          message: 'Задача поставлена в очередь',
          data: { type: input.type },
          createdAt: now,
        });

        options.audit.record(
          {
            ...(scope.projectId === null ? {} : { projectId: scope.projectId }),
            actor: 'local_user',
            action: 'job.created',
            entityType: 'job',
            entityId: jobId,
            summary: 'Задача поставлена в очередь',
            details: { type: input.type },
          },
          tx,
        );

        const created = options.jobs.findById(tx, jobId);
        if (created === null) {
          throw new Error('задача не сохранена');
        }
        return { job: toJobResponse(created), created: true };
      });
    },

    get(jobId: string): JobResponse {
      return withTransaction(options.client, (tx) =>
        toJobResponse(requireJob(options.jobs, tx, jobId)),
      );
    },

    list(filter: JobListFilter): JobResponse[] {
      return withTransaction(options.client, (tx) => options.jobs.list(tx, filter).map(toJobResponse));
    },

    listAttempts(jobId: string): JobAttemptResponse[] {
      return withTransaction(options.client, (tx) => {
        requireJob(options.jobs, tx, jobId);
        return options.attempts.listByJob(tx, jobId).map(toJobAttemptResponse);
      });
    },

    listLogs(jobId: string): JobLogResponse[] {
      return withTransaction(options.client, (tx) => {
        requireJob(options.jobs, tx, jobId);
        return options.logs.listByJob(tx, jobId).map(toJobLogResponse);
      });
    },

    requestCancel(jobId: string): JobResponse {
      const now = options.clock.now();

      return withTransaction(options.client, (tx) => {
        const job = requireJob(options.jobs, tx, jobId);

        if (isTerminal(job.status)) {
          return toJobResponse(job);
        }

        if (job.cancelRequestedAt === null) {
          options.jobs.requestCancel(tx, jobId, now);
          const current = options.attempts.findCurrentByJob(tx, jobId);
          if (current !== null && current.cancelRequestedAt === null) {
            options.attempts.requestCancel(tx, current.id, now, now);
          }
        }

        appendJobLog(tx, options.logs, {
          jobId,
          level: 'info',
          message: 'Запрошена отмена задачи',
          data: {},
          createdAt: now,
        });

        options.audit.record(
          {
            ...(job.projectId === null ? {} : { projectId: job.projectId }),
            actor: 'local_user',
            action: 'job.cancelled',
            entityType: 'job',
            entityId: jobId,
            summary: 'Отмена задачи запрошена',
            details: { reason: 'user_requested' },
          },
          tx,
        );

        const updated = options.jobs.findById(tx, jobId);
        if (updated === null) {
          throw new Error('задача не сохранена');
        }
        return toJobResponse(updated);
      });
    },
  };
}

/** Граница задачи: проект, эпизод и сцена. */
interface JobScope {
  readonly projectId: string | null;
  readonly episodeId: string | null;
  readonly sceneId: string | null;
}

/**
 * Проверяет принадлежность эпизода и сцены проекту задачи.
 *
 * Ссылка на чужой проект отклоняется `409 CROSS_PROJECT_REFERENCE`; если
 * проект не указан, он выводится из эпизода или сцены — задача не может
 * ссылаться на сущность без проекта (CHECK-ограничения `jobs`).
 */
function resolveScope(
  tx: TransactionClient,
  options: JobServiceOptions,
  input: JobCreateRequest,
): JobScope {
  let projectId = input.projectId ?? null;
  let episodeId = input.episodeId ?? null;
  let sceneId = input.sceneId ?? null;

  if (episodeId !== null) {
    const episode = options.episodes.findById(tx, episodeId);
    if (episode === null) {
      throw new DomainError('NOT_FOUND');
    }
    if (projectId !== null && projectId !== episode.projectId) {
      throw new DomainError('CROSS_PROJECT_REFERENCE');
    }
    projectId = episode.projectId;
  }

  if (sceneId !== null) {
    const scene = options.scenes.findById(tx, sceneId);
    if (scene === null) {
      throw new DomainError('NOT_FOUND');
    }
    if (projectId !== null && projectId !== scene.projectId) {
      throw new DomainError('CROSS_PROJECT_REFERENCE');
    }
    projectId = scene.projectId;
  }

  if (projectId !== null) {
    requireActiveProject(options.projects, tx, projectId);
  }

  return { projectId, episodeId, sceneId };
}

/**
 * Определяет snapshot профиля выдачи для задачи.
 *
 * Профиль выбирается по идентификатору или по роли; отсутствие активного
 * профиля требуемой роли блокирует постановку (TC-04-08). Snapshot сохраняется
 * вместе с задачей, поэтому изменение профиля позже не влияет на job
 * (TC-04-05…TC-04-07).
 */
function resolveProfileSnapshot(
  tx: TransactionClient,
  options: JobServiceOptions,
  input: JobCreateRequest,
  defaultRole: OutputProfileRole | null,
  projectId: string | null,
): OutputProfileSnapshot | null {
  if (input.outputProfileId !== undefined) {
    if (projectId === null) {
      throw new DomainError('DOMAIN_VALIDATION_FAILED', {
        details: {
          issues: [{ path: 'outputProfileId', message: 'Профиль выдачи требует проекта.' }],
        },
      });
    }

    const profile = options.outputProfiles.findById(tx, projectId, input.outputProfileId);
    if (profile === null) {
      throw new DomainError('NOT_FOUND');
    }
    if (profile.status !== 'active') {
      throw new DomainError('OUTPUT_PROFILE_ROLE_MISSING', {
        details: { profileId: profile.id, role: profile.role },
      });
    }
    return toProfileSnapshot(profile);
  }

  const role = input.outputProfileRole ?? defaultRole;
  if (role === null) {
    return null;
  }
  if (projectId === null) {
    throw new DomainError('DOMAIN_VALIDATION_FAILED', {
      details: {
        issues: [{ path: 'projectId', message: 'Выбор профиля выдачи требует проекта.' }],
      },
    });
  }

  const profile = options.outputProfiles.findActiveByRole(tx, projectId, role);
  if (profile === null) {
    throw new DomainError('OUTPUT_PROFILE_ROLE_MISSING', { details: { role } });
  }
  return toProfileSnapshot(profile);
}

/** Проверяет полезную нагрузку по схеме типа задачи. */
function parsePayload(input: JobCreateRequest): Record<string, unknown> {
  const schema = jobPayloadSchemas[input.type];
  const result = schema.safeParse(input.payload);
  if (!result.success) {
    throw new DomainError('DOMAIN_VALIDATION_FAILED', {
      details: {
        issues: result.error.issues.map((issue) => ({
          path: ['payload', ...issue.path.map((segment) => String(segment))].join('.'),
          message: issue.message,
        })),
      },
    });
  }
  return result.data as Record<string, unknown>;
}

/** Преобразует профиль выдачи в снимок для `jobs.input_json`. */
function toProfileSnapshot(profile: JobOutputProfileRecord): OutputProfileSnapshot {
  return {
    id: profile.id,
    projectId: profile.projectId,
    role: profile.role as OutputProfileRole,
    name: profile.name,
    aspectRatio: profile.aspectRatio,
    width: profile.width,
    height: profile.height,
    exportContainer: profile.exportContainer,
    codec: profile.codec,
    bitrate: profile.bitrate,
    subtitleSettings: parseJsonObject(profile.subtitleSettingsJson),
    reframePolicy: parseJsonObject(profile.reframePolicyJson),
    revision: profile.revision,
  };
}

/** Разбирает JSON-объект из строки колонки. */
function parseJsonObject(value: string): Record<string, unknown> {
  const parsed = JSON.parse(value) as unknown;
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return {};
  }
  return parsed as Record<string, unknown>;
}

/** Возвращает задачу или отказывает с `404`. */
export function requireJob(
  repository: JobRepository,
  executor: TransactionClient,
  jobId: string,
): JobRecord {
  const job = repository.findById(executor, jobId);
  if (job === null) {
    throw new DomainError('NOT_FOUND');
  }
  return job;
}

/** Терминальный статус задачи. */
export function isTerminal(status: JobStatus): boolean {
  return status === 'completed' || status === 'failed' || status === 'cancelled';
}

/** Преобразует строку задачи в ответ API. */
export function toJobResponse(job: JobRecord): JobResponse {
  return {
    id: job.id,
    projectId: job.projectId,
    episodeId: job.episodeId,
    sceneId: job.sceneId,
    type: job.type as JobResponse['type'],
    status: job.status,
    progress: job.progress,
    input: parseJsonObject(job.inputJson),
    output: job.outputJson === null ? null : parseJsonObject(job.outputJson),
    errorCode: job.errorCode,
    errorMessage: job.errorMessage,
    attempts: job.attempts,
    maxAttempts: job.maxAttempts,
    cancelRequestedAt: job.cancelRequestedAt === null ? null : toIsoTimestamp(job.cancelRequestedAt),
    workerId: job.workerId,
    protocolVersion: job.protocolVersion,
    createdAt: toIsoTimestamp(job.createdAt),
    startedAt: job.startedAt === null ? null : toIsoTimestamp(job.startedAt),
    finishedAt: job.finishedAt === null ? null : toIsoTimestamp(job.finishedAt),
    heartbeatAt: job.heartbeatAt === null ? null : toIsoTimestamp(job.heartbeatAt),
  };
}

/** Преобразует строку попытки в ответ API. */
export function toJobAttemptResponse(attempt: JobAttemptRecord): JobAttemptResponse {
  return {
    attemptId: attempt.id,
    seq: attempt.seq,
    attemptNumber: attempt.attemptNumber,
    workerId: attempt.workerId,
    status: attempt.status,
    tempDir: attempt.tempDir,
    cancelRequestedAt:
      attempt.cancelRequestedAt === null ? null : toIsoTimestamp(attempt.cancelRequestedAt),
    startedAt: attempt.startedAt === null ? null : toIsoTimestamp(attempt.startedAt),
    finishedAt: attempt.finishedAt === null ? null : toIsoTimestamp(attempt.finishedAt),
    createdAt: toIsoTimestamp(attempt.createdAt),
    updatedAt: toIsoTimestamp(attempt.updatedAt),
  };
}

/** Преобразует строку журнала в ответ API. */
export function toJobLogResponse(log: JobLogRecord): JobLogResponse {
  return {
    id: log.id,
    level: log.level,
    message: log.message,
    data: log.dataJson === null ? null : parseJsonObject(log.dataJson),
    attemptId: log.attemptId,
    createdAt: toIsoTimestamp(log.createdAt),
  };
}

/** Запись в журнал задачи. */
export interface JobLogEntry {
  readonly jobId: string;
  readonly level: JobLogLevel;
  readonly message: string;
  readonly data: Readonly<Record<string, unknown>>;
  readonly attemptId?: string;
  readonly createdAt: number;
}

/**
 * Добавляет запись в журнал задачи.
 *
 * Запись выполняется в транзакции вызывающего кода: журнал и состояние задачи
 * фиксируются или откатываются вместе.
 */
export function appendJobLog(
  executor: TransactionClient,
  logs: JobLogRepository,
  entry: JobLogEntry,
): void {
  logs.append(executor, {
    jobId: entry.jobId,
    level: entry.level,
    message: entry.message,
    dataJson: JSON.stringify(entry.data),
    attemptId: entry.attemptId ?? null,
    createdAt: entry.createdAt,
  });
}

/**
 * Добавляет запись в журнал задачи вне составной операции.
 *
 * Используется для системных событий (отклонение сообщения, потеря worker'а):
 * запись сама по себе не меняет состояние задачи и не должна откатывать
 * операцию, которая её вызвала.
 */
export function appendStandaloneJobLog(
  client: DatabaseClient,
  logs: JobLogRepository,
  entry: JobLogEntry,
): void {
  withTransaction(client, (tx) => appendJobLog(tx, logs, entry));
}
