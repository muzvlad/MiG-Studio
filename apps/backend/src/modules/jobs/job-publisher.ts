/**
 * Двухфазная публикация результата задачи (ADR-043, ADR-047).
 *
 * Фаза A — захват права публикации: проверки выполняются строго в порядке
 * `docs/DATABASE_SCHEMA.md` §6.9.1, код отказа определяется первой неуспешной
 * проверкой. Право публикации даёт условный `UPDATE` попытки в состояние
 * `publishing`; durable-манифест сохраняется до любого перемещения файла.
 *
 * Фаза B — перемещение файлов в вычисленные backend'ом финальные пути и
 * фиксация результата. Пока попытка в состоянии `publishing`, новая попытка
 * для задачи не выделяется: это закрывает окно между проверкой fencing token
 * и перемещением файла.
 */
import { existsSync } from 'node:fs';
import { sep } from 'node:path';

import type { WorkerResultFile } from '@mig-studio/contracts';
import { atomicMove, hashFile, resolveStoragePath } from '@mig-studio/media-core';
import { withTransaction, type DatabaseClient } from '@mig-studio/database';

import type { Clock } from '../../infrastructure/clock.js';
import type { AuditModule } from '../audit/audit-module.js';
import { checkAdaptation, type AdaptationCheckResult } from './adaptation-check.js';
import type { JobAttemptRecord, JobAttemptRepository } from './job-attempt-repository.js';
import type { JobLayout } from './job-layout.js';
import type { JobLogRepository } from './job-log-repository.js';
import type {
  JobMaterializationOutcome,
  JobMaterializer,
} from './job-materializer.js';
import type { JobRecord, JobRepository } from './job-repository.js';
import { appendJobLog, appendStandaloneJobLog } from './job-service.js';

/** Запись durable-манифеста публикации. */
export interface PublicationManifestEntry {
  /** Относительный путь файла внутри temp-каталога попытки. */
  readonly tempPath: string;
  readonly size: number;
  readonly sha256: string;
  /** Вычисленный backend'ом финальный относительный путь внутри storage. */
  readonly finalPath: string;
}

/** Durable-манифест публикации. */
export interface PublicationManifest {
  readonly version: 1;
  readonly jobId: string;
  readonly attemptId: string;
  readonly files: readonly PublicationManifestEntry[];
}

/** Результат публикации. */
export type PublicationOutcome =
  | { readonly kind: 'published'; readonly outputJson: string }
  | { readonly kind: 'rejected'; readonly code: string; readonly reason: string }
  | { readonly kind: 'cancelled' }
  | { readonly kind: 'failed'; readonly code: string; readonly message: string }
  | { readonly kind: 'error'; readonly code: string; readonly message: string };

/** Запрос на публикацию результата. */
export interface PublicationRequest {
  readonly jobId: string;
  readonly attemptId: string;
  readonly fencingToken: number;
  readonly output: readonly WorkerResultFile[];
}

/** Минимальный логгер публикатора. */
export interface JobPublisherLogger {
  error(bindings: Record<string, unknown>, message?: string): void;
}

/** Зависимости публикации. */
export interface JobPublisherOptions {
  readonly client: DatabaseClient;
  readonly jobs: JobRepository;
  readonly attempts: JobAttemptRepository;
  readonly logs: JobLogRepository;
  readonly layout: JobLayout;
  readonly storageRoot: string;
  readonly clock: Clock;
  readonly audit: AuditModule;
  /**
   * Регистрация результата в каталоге материалов.
   *
   * Публикация переносит файл в каталог результата задачи; материализатор
   * переносит его дальше — в каталог материалов студии. Отсутствие
   * материализатора не ломает публикацию: результат остаётся в
   * `storage/renders/<job-id>/`.
   */
  readonly materializer?: JobMaterializer;
  /** Логгер технических сбоев публикации; стек и SQL остаются в серверном логе. */
  readonly logger?: JobPublisherLogger;
}

/**
 * Публикует результат попытки.
 *
 * Публикация — доменный исход, а не авария процесса: технический сбой (БД,
 * файловая система, неожиданное исключение) превращается в исход `error`, а не
 * в исключение наружу. Необработанный reject останавливал бы весь backend в
 * момент публикации и терял активных worker'ов.
 *
 * Порядок проверок зафиксирован документацией и не переставляется: отказ
 * определяется первой неуспешной проверкой, поэтому код отказа не зависит от
 * порядка обхода.
 */
export async function publishAttemptResult(
  options: JobPublisherOptions,
  request: PublicationRequest,
): Promise<PublicationOutcome> {
  try {
    return await runPublication(options, request);
  } catch (error: unknown) {
    reportPublicationFailure(options, request, error);
    return {
      kind: 'error',
      code: 'INTERNAL_ERROR',
      message: 'Не удалось опубликовать результат задачи',
    };
  }
}

/** Тело публикации: проверки, захват права и перемещение файлов. */
async function runPublication(
  options: JobPublisherOptions,
  request: PublicationRequest,
): Promise<PublicationOutcome> {
  const state = readPublicationState(options, request);
  if (state.kind !== 'ready') {
    if (state.kind === 'cancelled') {
      applyCancellation(options, state.job, state.attempt);
    } else {
      appendStandaloneJobLog(options.client, options.logs, {
        jobId: request.jobId,
        level: 'warn',
        message: 'Результат отклонён проверками публикации',
        data: { code: state.code, reason: state.reason },
        attemptId: request.attemptId,
        createdAt: options.clock.now(),
      });
    }
    return state;
  }

  const files = await verifyFiles(options, state.attempt, request.output);
  if (files.kind === 'rejected') {
    appendStandaloneJobLog(options.client, options.logs, {
      jobId: request.jobId,
      level: 'warn',
      message: 'Результат отклонён проверками публикации',
      data: { code: files.code, reason: files.reason },
      attemptId: request.attemptId,
      createdAt: options.clock.now(),
    });
    return files;
  }

  const composition = checkComposition(state.job);
  if (composition.kind === 'failed') {
    applySubjectFailure(options, state.job, state.attempt, composition.code, composition.message);
    return composition;
  }

  return captureAndMove(options, state.job, state.attempt, files.entries, composition.check);
}

/**
 * Фиксирует технический сбой публикации.
 *
 * В журнал задачи попадает только безопасное сообщение и код: стек, SQL и
 * абсолютные пути остаются в серверном логе и наружу не выходят. Если и
 * запись в журнал невозможна (база недоступна), сбой всё равно не приводит к
 * исключению: процесс backend'а продолжает работать.
 */
function reportPublicationFailure(
  options: JobPublisherOptions,
  request: PublicationRequest,
  error: unknown,
): void {
  options.logger?.error(
    {
      event: 'job_publication.failed',
      jobId: request.jobId,
      attemptId: request.attemptId,
      err: error,
    },
    'публикация результата задачи завершилась ошибкой',
  );

  try {
    appendStandaloneJobLog(options.client, options.logs, {
      jobId: request.jobId,
      level: 'error',
      message: 'Публикация результата завершилась внутренней ошибкой',
      data: { code: 'INTERNAL_ERROR' },
      attemptId: request.attemptId,
      createdAt: options.clock.now(),
    });
  } catch {
    // База недоступна: запись в журнал невозможна. Исход публикации уже
    // сформирован, процесс backend'а продолжает работу.
  }
}

/**
 * Читает состояние публикации: проверки 1–7 по `docs/DATABASE_SCHEMA.md` §6.9.1.
 */
function readPublicationState(
  options: JobPublisherOptions,
  request: PublicationRequest,
):
  | { readonly kind: 'ready'; readonly job: JobRecord; readonly attempt: JobAttemptRecord }
  | { readonly kind: 'rejected'; readonly code: string; readonly reason: string }
  | { readonly kind: 'cancelled'; readonly job: JobRecord; readonly attempt: JobAttemptRecord } {
  return withTransaction(options.client, (tx) => {
    const job = options.jobs.findById(tx, request.jobId);
    if (job === null) {
      return { kind: 'rejected', code: 'ATTEMPT_NOT_PUBLISHABLE', reason: 'job_not_found' };
    }

    const attempt = options.attempts.findById(tx, request.attemptId);
    if (attempt === null || attempt.jobId !== request.jobId) {
      return { kind: 'rejected', code: 'ATTEMPT_NOT_PUBLISHABLE', reason: 'unknown_attempt' };
    }

    const current = options.attempts.findCurrentByJob(tx, request.jobId);
    if (current === null) {
      return { kind: 'rejected', code: 'ATTEMPT_NOT_PUBLISHABLE', reason: 'no_attempts' };
    }
    if (attempt.seq < current.seq) {
      return { kind: 'rejected', code: 'STALE_ATTEMPT_REJECTED', reason: 'stale_attempt' };
    }

    if (request.fencingToken < current.seq) {
      return { kind: 'rejected', code: 'STALE_ATTEMPT_REJECTED', reason: 'stale_token' };
    }
    if (request.fencingToken > current.seq) {
      return { kind: 'rejected', code: 'ATTEMPT_FENCING_VIOLATION', reason: 'token_ahead' };
    }

    if (job.cancelRequestedAt !== null || attempt.cancelRequestedAt !== null) {
      return { kind: 'cancelled', job, attempt };
    }

    if (attempt.status !== 'running') {
      return { kind: 'rejected', code: 'ATTEMPT_NOT_PUBLISHABLE', reason: 'attempt_not_running' };
    }
    if (attempt.tempDir === null) {
      return { kind: 'rejected', code: 'ATTEMPT_NOT_STARTED', reason: 'temp_dir_missing' };
    }

    if (job.status !== 'running') {
      return { kind: 'rejected', code: 'ATTEMPT_NOT_PUBLISHABLE', reason: 'job_not_running' };
    }

    return { kind: 'ready', job, attempt };
  });
}

/**
 * Проверяет результаты: файлы лежат внутри temp-каталога попытки и их
 * SHA-256 совпадает с указанным в сообщении (проверки 8–9).
 */
async function verifyFiles(
  options: JobPublisherOptions,
  attempt: JobAttemptRecord,
  output: readonly WorkerResultFile[],
): Promise<
  | { readonly kind: 'checked'; readonly entries: readonly VerifiedFile[] }
  | { readonly kind: 'rejected'; readonly code: string; readonly reason: string }
> {
  if (attempt.tempDir === null) {
    return { kind: 'rejected', code: 'ATTEMPT_NOT_STARTED', reason: 'temp_dir_missing' };
  }

  const tempRoot = resolveStoragePath(options.storageRoot, attempt.tempDir);
  const entries: VerifiedFile[] = [];

  for (const file of output) {
    let absolute: string;
    let relative: string;
    try {
      relative = assertRelativeResultPath(file.path);
      absolute = resolveStoragePath(options.storageRoot, `${attempt.tempDir}/${relative}`);
    } catch {
      return {
        kind: 'rejected',
        code: 'ATTEMPT_NOT_PUBLISHABLE',
        reason: 'result_path_invalid',
      };
    }

    const prefix = tempRoot.endsWith(sep) ? tempRoot : `${tempRoot}${sep}`;
    if (!absolute.startsWith(prefix)) {
      return {
        kind: 'rejected',
        code: 'ATTEMPT_NOT_PUBLISHABLE',
        reason: 'result_outside_attempt_dir',
      };
    }
    if (!existsSync(absolute)) {
      return { kind: 'rejected', code: 'ATTEMPT_NOT_PUBLISHABLE', reason: 'result_missing' };
    }

    const checksum = await hashFile(absolute);
    if (checksum !== file.sha256) {
      return { kind: 'rejected', code: 'ATTEMPT_NOT_PUBLISHABLE', reason: 'checksum_mismatch' };
    }

    entries.push({
      relativePath: relative,
      absolutePath: absolute,
      size: file.size,
      sha256: file.sha256,
    });
  }

  return { kind: 'checked', entries };
}

/** Проверенный файл результата. */
interface VerifiedFile {
  readonly relativePath: string;
  readonly absolutePath: string;
  readonly size: number;
  readonly sha256: string;
}

/**
 * Выполняет предметные проверки результата (проверка 10).
 *
 * Проверка композиции адаптированного профиля выполняется backend'ом до
 * публикации: worker не может объявить адаптацию успешной в обход неё
 * (ADR-044, TC-15-06).
 */
function checkComposition(
  job: JobRecord,
):
  | { readonly kind: 'passed'; readonly check: AdaptationCheckResult }
  | { readonly kind: 'failed'; readonly code: string; readonly message: string } {
  const input = parseJobInput(job.inputJson);
  const snapshot = readSnapshot(input);
  const composition = readComposition(input);

  const check = checkAdaptation({ snapshot, composition });
  if (check.passed) {
    return { kind: 'passed', check };
  }

  return {
    kind: 'failed',
    code: 'ADAPTATION_CHECK_FAILED',
    message: 'Кадр не прошёл проверку композиции адаптированного профиля',
  };
}

/**
 * Захватывает право публикации и перемещает файлы (фазы A и B).
 */
async function captureAndMove(
  options: JobPublisherOptions,
  job: JobRecord,
  attempt: JobAttemptRecord,
  files: readonly VerifiedFile[],
  adaptation: AdaptationCheckResult,
): Promise<PublicationOutcome> {
  const now = options.clock.now();

  const manifest: PublicationManifest = {
    version: 1,
    jobId: job.id,
    attemptId: attempt.id,
    files: files.map((file) => ({
      tempPath: file.relativePath,
      size: file.size,
      sha256: file.sha256,
      finalPath: options.layout.resultFileRelative(job.id, file.relativePath),
    })),
  };

  const captured = withTransaction(options.client, (tx) =>
    options.attempts.capturePublication(tx, attempt.id, {
      resultManifestJson: JSON.stringify(manifest),
      updatedAt: now,
    }),
  );
  if (!captured) {
    appendStandaloneJobLog(options.client, options.logs, {
      jobId: job.id,
      level: 'warn',
      message: 'Право публикации не получено',
      data: { code: 'ATTEMPT_NOT_PUBLISHABLE', reason: 'capture_conflict' },
      attemptId: attempt.id,
      createdAt: now,
    });
    return { kind: 'rejected', code: 'ATTEMPT_NOT_PUBLISHABLE', reason: 'capture_conflict' };
  }

  for (const file of files) {
    const destination = options.layout.resultFilePath(job.id, file.relativePath);
    try {
      atomicMove(file.absolutePath, destination);
    } catch {
      appendStandaloneJobLog(options.client, options.logs, {
        jobId: job.id,
        level: 'error',
        message: 'Перемещение файла результата не выполнено',
        data: { code: 'ATTEMPT_NOT_PUBLISHABLE', reason: 'move_failed', path: file.relativePath },
        attemptId: attempt.id,
        createdAt: options.clock.now(),
      });
      return {
        kind: 'rejected',
        code: 'ATTEMPT_NOT_PUBLISHABLE',
        reason: 'move_failed',
      };
    }
  }

  const publishedFiles = files.map((file) => ({
    absolutePath: options.layout.resultFilePath(job.id, file.relativePath),
    relativePath: file.relativePath,
    sha256: file.sha256,
    size: file.size,
  }));

  const materialized = await materializeResult(options, job, publishedFiles);
  if (materialized.kind === 'failed') {
    applySubjectFailure(options, job, attempt, materialized.code, materialized.message);
    return { kind: 'failed', code: materialized.code, message: materialized.message };
  }

  const outputJson = JSON.stringify({
    ...readOutputSections(job.inputJson),
    adaptationCheck: {
      passed: adaptation.passed,
      policy: adaptation.policy,
      safeArea: adaptation.safeArea,
      violations: adaptation.violations,
    },
    files: files.map((file) => ({
      path: options.layout.resultFileRelative(job.id, file.relativePath),
      sha256: file.sha256,
      size: file.size,
    })),
    ...(materialized.kind === 'materialized'
      ? { materialized: { assetId: materialized.assetId } }
      : {}),
  });

  const txResult = withTransaction(options.client, (tx) => {
    const finishedAt = options.clock.now();
    const completeResult = options.jobs.complete(tx, job.id, { outputJson, finishedAt });
    if (completeResult === 0) {
      // Задача отменена — не публикуем результат, перевод в cancelled уже сделан.
      return { kind: 'cancelled' as const };
    }
    options.attempts.markFinished(tx, attempt.id, {
      status: 'succeeded',
      finishedAt,
      updatedAt: finishedAt,
    });
    appendJobLog(tx, options.logs, {
      jobId: job.id,
      level: 'info',
      message: 'Результат опубликован',
      data: { files: files.length },
      attemptId: attempt.id,
      createdAt: finishedAt,
    });
    options.audit.record(
      {
        ...(job.projectId === null ? {} : { projectId: job.projectId }),
        actor: 'system',
        action: 'job.completed',
        entityType: 'job',
        entityId: job.id,
        summary: 'Задача завершена',
        details: { attemptId: attempt.id },
      },
      tx,
    );
    return { kind: 'published' as const, outputJson };
  });

  return txResult;
}

/**
 * Регистрирует результат задачи в каталоге материалов.
 *
 * Регистрация выполняется после перемещения файлов и до фиксации завершения
 * задачи: неудачная регистрация переводит задачу в отказ, а материал не
 * считается созданным. Отсутствие материализатора или тип задачи, который он
 * не обслуживает, — штатная ситуация: публикация продолжается.
 */
async function materializeResult(
  options: JobPublisherOptions,
  job: JobRecord,
  files: readonly {
    readonly absolutePath: string;
    readonly relativePath: string;
    readonly sha256: string;
    readonly size: number;
  }[],
): Promise<JobMaterializationOutcome> {
  const materializer = options.materializer;
  if (materializer === undefined) {
    return { kind: 'skipped' };
  }

  try {
    return await materializer.materialize({
      job: {
        id: job.id,
        type: job.type,
        projectId: job.projectId,
        inputJson: job.inputJson,
      },
      files,
    });
  } catch (error: unknown) {
    options.logger?.error(
      {
        event: 'job_publication.materialize_failed',
        jobId: job.id,
        err: error,
      },
      'регистрация результата задачи завершилась ошибкой',
    );
    return {
      kind: 'failed',
      code: 'GENERATION_ASSET_REGISTRATION_FAILED',
      message: 'Не удалось зарегистрировать результат задачи в каталоге материалов',
    };
  }
}

/**
 * Переводит задачу и попытку в отменённое состояние.
 *
 * Отмена запрашивается до прихода результата: результат отменённой попытки не
 * публикуется, temp-каталог удаляется менеджером (TC-14-07).
 */
export function applyCancellation(
  options: JobPublisherOptions,
  job: JobRecord,
  attempt: JobAttemptRecord,
): void {
  const now = options.clock.now();

  withTransaction(options.client, (tx) => {
    options.jobs.markCancelled(tx, job.id, now);
    options.attempts.markFinished(tx, attempt.id, {
      status: 'cancelled',
      finishedAt: now,
      updatedAt: now,
    });
    appendJobLog(tx, options.logs, {
      jobId: job.id,
      level: 'info',
      message: 'Задача отменена, результат не опубликован',
      data: { code: 'CANCELLED' },
      attemptId: attempt.id,
      createdAt: now,
    });
  });
}

/**
 * Переводит задачу в отказ из-за предметной проверки результата.
 */
export function applySubjectFailure(
  options: JobPublisherOptions,
  job: JobRecord,
  attempt: JobAttemptRecord,
  code: string,
  message: string,
): void {
  const now = options.clock.now();

  withTransaction(options.client, (tx) => {
    options.jobs.fail(tx, job.id, { errorCode: code, errorMessage: message, finishedAt: now });
    options.attempts.markFinished(tx, attempt.id, {
      status: 'failed',
      finishedAt: now,
      updatedAt: now,
    });
    appendJobLog(tx, options.logs, {
      jobId: job.id,
      level: 'error',
      message,
      data: { code },
      attemptId: attempt.id,
      createdAt: now,
    });
  });
}

/** Проверяет относительный путь файла результата. */
function assertRelativeResultPath(value: string): string {
  if (value.length === 0 || value.length > 512) {
    throw new Error('недопустимый путь файла результата');
  }
  if (value.includes('\0') || value.startsWith('/') || /^[a-zA-Z]:/.test(value)) {
    throw new Error('недопустимый путь файла результата');
  }
  const segments = value.replaceAll('\\', '/').split('/').filter((segment) => segment !== '');
  if (segments.length === 0) {
    throw new Error('недопустимый путь файла результата');
  }
  for (const segment of segments) {
    if (segment === '.' || segment === '..') {
      throw new Error('недопустимый путь файла результата');
    }
  }
  return segments.join('/');
}

/** Разбирает `jobs.input_json`. */
function parseJobInput(inputJson: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(inputJson) as unknown;
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return {};
    }
    return parsed as Record<string, unknown>;
  } catch {
    return {};
  }
}

/** Читает снимок профиля выдачи из входа задачи. */
function readSnapshot(input: Record<string, unknown>): {
  readonly role: string;
  readonly reframePolicy: Record<string, unknown>;
} | null {
  const snapshot = input['outputProfileSnapshot'];
  if (typeof snapshot !== 'object' || snapshot === null || Array.isArray(snapshot)) {
    return null;
  }
  const values = snapshot as Record<string, unknown>;
  const role = values['role'];
  const reframePolicy = values['reframePolicy'];
  return {
    role: typeof role === 'string' ? role : '',
    reframePolicy:
      typeof reframePolicy === 'object' && reframePolicy !== null && !Array.isArray(reframePolicy)
        ? (reframePolicy as Record<string, unknown>)
        : {},
  };
}

/** Читает описание композиции из входа задачи. */
function readComposition(input: Record<string, unknown>): {
  readonly keyObjects: readonly {
    readonly id: string;
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
  }[];
} | undefined {
  const composition = input['composition'];
  if (typeof composition !== 'object' || composition === null || Array.isArray(composition)) {
    return undefined;
  }
  const keyObjects = (composition as Record<string, unknown>)['keyObjects'];
  if (!Array.isArray(keyObjects)) {
    return undefined;
  }
  const objects = keyObjects.filter(
    (item): item is {
      readonly id: string;
      readonly left: number;
      readonly top: number;
      readonly width: number;
      readonly height: number;
    } =>
      typeof item === 'object' &&
      item !== null &&
      typeof (item as Record<string, unknown>)['id'] === 'string' &&
      typeof (item as Record<string, unknown>)['left'] === 'number' &&
      typeof (item as Record<string, unknown>)['top'] === 'number' &&
      typeof (item as Record<string, unknown>)['width'] === 'number' &&
      typeof (item as Record<string, unknown>)['height'] === 'number',
  );
  return { keyObjects: objects };
}

/**
 * Собирает разделы результата, которые сохраняются в `jobs.output_json`.
 *
 * В результат попадают snapshot профиля, применённая политика перекадрирования
 * и результат проверки композиции: адаптация должна быть воспроизводима
 * (TC-15-07).
 */
function readOutputSections(inputJson: string): Record<string, unknown> {
  const input = parseJobInput(inputJson);
  const snapshot = input['outputProfileSnapshot'];
  const sections: Record<string, unknown> = {};

  if (typeof snapshot === 'object' && snapshot !== null && !Array.isArray(snapshot)) {
    sections['outputProfileSnapshot'] = snapshot;
    const reframePolicy = (snapshot as Record<string, unknown>)['reframePolicy'];
    if (
      typeof reframePolicy === 'object' &&
      reframePolicy !== null &&
      !Array.isArray(reframePolicy)
    ) {
      sections['reframe'] = reframePolicy;
    }
  }

  return sections;
}
