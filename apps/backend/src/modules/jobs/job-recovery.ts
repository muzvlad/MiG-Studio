/**
 * Startup-recovery задач (ADR-047, §10.5.5).
 *
 * После перезапуска backend'а в базе могут остаться две неразрешённые
 * ситуации:
 *
 * 1. попытка в состоянии `publishing` — backend успел захватить право
 *    публикации, но не успел переместить файлы или зафиксировать результат.
 *    Источник истины — durable-манифест в `job_attempts.result_manifest_json`;
 *    публикация доводится по нему, а результат сверяется по SHA-256;
 * 2. задача в состоянии `running` — worker не пережил рестарт backend'а.
 *    Задача возвращается в очередь (если попытки ещё остались) либо
 *    переводится в `failed` с `WORKER_LOST`.
 *
 * Recovery не запускает worker'ов и не публикует новые результаты: он только
 * доводит до конца уже начатые операции и разрешает зависшие задачи.
 */
import { existsSync } from 'node:fs';
import { basename } from 'node:path';

import { withTransaction, type DatabaseClient } from '@mig-studio/database';
import { atomicMove, hashFile, removeDirectory, resolveStoragePath } from '@mig-studio/media-core';

import type { Clock } from '../../infrastructure/clock.js';
import type { AuditModule } from '../audit/audit-module.js';
import type { JobAttemptRecord, JobAttemptRepository } from './job-attempt-repository.js';
import type { JobLayout } from './job-layout.js';
import type { JobLogRepository } from './job-log-repository.js';
import type { JobRecord, JobRepository } from './job-repository.js';
import { appendJobLog, isTerminal } from './job-service.js';

/** Зависимости startup-recovery. */
export interface JobRecoveryOptions {
  readonly client: DatabaseClient;
  readonly jobs: JobRepository;
  readonly attempts: JobAttemptRepository;
  readonly logs: JobLogRepository;
  readonly layout: JobLayout;
  readonly storageRoot: string;
  readonly clock: Clock;
  readonly audit: AuditModule;
}

/** Итог startup-recovery. */
export interface JobRecoveryResult {
  /** Задачи, завершённые идемпотентно по манифесту. */
  readonly published: number;
  /** Файлы, перенесённые в карантин из-за расхождения checksum. */
  readonly quarantined: number;
  /** Задачи, возвращённые в очередь. */
  readonly requeued: number;
  /** Задачи, переведённые в `failed`. */
  readonly failed: number;
}

/** Запись манифеста публикации. */
interface ManifestFile {
  readonly tempPath: string;
  readonly size: number;
  readonly sha256: string;
  readonly finalPath: string;
}

/** Durable-манифест публикации. */
interface PublicationManifest {
  readonly version: number;
  readonly jobId: string;
  readonly attemptId: string;
  readonly files: readonly ManifestFile[];
}

/**
 * Выполняет startup-recovery.
 *
 * Порядок обработки: сначала доводятся попытки в состоянии `publishing`
 * (они уже начали публикацию), затем разрешаются зависшие `running`-задачи.
 */
export async function recoverJobs(options: JobRecoveryOptions): Promise<JobRecoveryResult> {
  let published = 0;
  let quarantined = 0;
  let requeued = 0;
  let failed = 0;

  const publishing = withTransaction(options.client, (tx) =>
    options.attempts.listByStatus(tx, 'publishing'),
  );

  for (const attempt of publishing) {
    const outcome = await reconcilePublishingAttempt(options, attempt);
    if (outcome.kind === 'published') {
      published += 1;
      continue;
    }
    if (outcome.kind === 'quarantined') {
      quarantined += outcome.files;
      requeued += 1;
      continue;
    }
    requeued += 1;
  }

  const running = withTransaction(options.client, (tx) =>
    options.jobs.list(tx, { status: 'running' }),
  );

  for (const job of running) {
    const attempt = withTransaction(options.client, (tx) =>
      options.attempts.findCurrentByJob(tx, job.id),
    );
    if (attempt !== null && attempt.status === 'publishing') {
      continue;
    }

    const resolved = resolveLostJob(options, job, attempt);
    if (resolved === 'requeued') {
      requeued += 1;
      continue;
    }
    failed += 1;
  }

  return { published, quarantined, requeued, failed };
}

/**
 * Доводит публикацию по сохранённому манифесту.
 *
 * Файлы сверяются по SHA-256: совпадение означает, что результат уже
 * опубликован и job завершается идемпотентно; расхождение означает, что
 * файл повреждён: он переносится в карантин, а задача переочередивается.
 */
async function reconcilePublishingAttempt(
  options: JobRecoveryOptions,
  attempt: JobAttemptRecord,
): Promise<{ readonly kind: 'published' } | { readonly kind: 'quarantined'; readonly files: number } | { readonly kind: 'requeued' }> {
  const manifest = parseManifest(attempt.resultManifestJson);
  if (manifest === null) {
    resolveAttemptAsFailed(options, attempt, 'Манифест публикации не разбирается');
    return { kind: 'requeued' };
  }

  const job = withTransaction(options.client, (tx) => options.jobs.findById(tx, attempt.jobId));
  if (job === null) {
    return { kind: 'requeued' };
  }

  let quarantinedFiles = 0;

  for (const file of manifest.files) {
    const finalAbsolute = resolveStoragePath(options.storageRoot, file.finalPath);
    const tempAbsolute =
      attempt.tempDir === null
        ? null
        : resolveStoragePath(options.storageRoot, `${attempt.tempDir}/${file.tempPath}`);

    if (existsSync(finalAbsolute)) {
      const checksum = await hashFile(finalAbsolute);
      if (checksum === file.sha256) {
        continue;
      }

      quarantineFile(options, attempt, file.finalPath);
      quarantinedFiles += 1;
      continue;
    }

    if (tempAbsolute !== null && existsSync(tempAbsolute)) {
      const checksum = await hashFile(tempAbsolute);
      if (checksum === file.sha256) {
        try {
          atomicMove(tempAbsolute, finalAbsolute);
          continue;
        } catch {
          // Перемещение не удалось: результат считается непригодным.
        }
      }
    }

    quarantinedFiles += 1;
  }

  if (quarantinedFiles > 0) {
    resolveAttemptAsFailed(options, attempt, 'Расхождение checksum при восстановлении публикации');
    return { kind: 'quarantined', files: quarantinedFiles };
  }

  completePublishedJob(options, job, attempt, manifest);
  return { kind: 'published' };
}

/** Завершает задачу идемпотентно по восстановленному манифесту. */
function completePublishedJob(
  options: JobRecoveryOptions,
  job: JobRecord,
  attempt: JobAttemptRecord,
  manifest: PublicationManifest,
): void {
  const now = options.clock.now();

  const outputJson = JSON.stringify({
    files: manifest.files.map((file) => ({
      path: file.finalPath,
      sha256: file.sha256,
      size: file.size,
    })),
  });

  withTransaction(options.client, (tx) => {
    if (!isTerminal(job.status)) {
      const completeResult = options.jobs.complete(tx, job.id, { outputJson, finishedAt: now });
      if (completeResult === 0) {
        // Задача отменена — не помечаем попытку как успешную.
        return;
      }
    }
    options.attempts.markFinished(tx, attempt.id, {
      status: 'succeeded',
      finishedAt: now,
      updatedAt: now,
    });
    appendJobLog(tx, options.logs, {
      jobId: job.id,
      level: 'info',
      message: 'Публикация восстановлена по сохранённому манифесту',
      data: { files: manifest.files.length },
      attemptId: attempt.id,
      createdAt: now,
    });
  });
}

/** Переносит повреждённый файл в карантин. */
function quarantineFile(
  options: JobRecoveryOptions,
  attempt: JobAttemptRecord,
  finalPath: string,
): void {
  const fileName = basename(finalPath);
  const source = resolveStoragePath(options.storageRoot, finalPath);
  const destination = options.layout.quarantineFilePath(attempt.jobId, attempt.id, fileName);

  try {
    atomicMove(source, destination);
  } catch {
    // Файл не удалось перенести: он остаётся на месте, но результат всё
    // равно не принимается — задача будет переочередирована.
  }
}

/** Помечает попытку неуспешной и разрешает задачу по retry policy. */
function resolveAttemptAsFailed(
  options: JobRecoveryOptions,
  attempt: JobAttemptRecord,
  reason: string,
): void {
  const now = options.clock.now();

  withTransaction(options.client, (tx) => {
    const job = options.jobs.findById(tx, attempt.jobId);
    if (job === null) {
      return;
    }

    options.attempts.markFinished(tx, attempt.id, {
      status: 'failed',
      finishedAt: now,
      updatedAt: now,
    });

    appendJobLog(tx, options.logs, {
      jobId: job.id,
      level: 'error',
      message: 'Публикация не восстановлена',
      data: { code: 'ATTEMPT_NOT_PUBLISHABLE', reason },
      attemptId: attempt.id,
      createdAt: now,
    });

    options.audit.record(
      {
        ...(job.projectId === null ? {} : { projectId: job.projectId }),
        actor: 'system',
        action: 'job.quarantined',
        entityType: 'job',
        entityId: job.id,
        summary: 'Результат задачи перенесён в карантин',
        details: { attemptId: attempt.id, reason },
      },
      tx,
    );

    if (job.attempts < job.maxAttempts) {
      options.jobs.requeue(tx, job.id);
      return;
    }

    options.jobs.fail(tx, job.id, {
      errorCode: 'ATTEMPT_NOT_PUBLISHABLE',
      errorMessage: reason,
      finishedAt: now,
    });
  });

  cleanupAttemptTempDir(options, attempt);
}

/**
 * Удаляет temp-каталог завершённой попытки.
 *
 * Каталог удаляется при завершении, отмене или признании попытки
 * устаревшей: следующая попытка не переиспользует незавершённые файлы
 * (§10.5.6).
 */
function cleanupAttemptTempDir(
  options: JobRecoveryOptions,
  attempt: JobAttemptRecord,
): void {
  if (attempt.tempDir === null) {
    return;
  }

  try {
    removeDirectory(resolveStoragePath(options.storageRoot, attempt.tempDir));
  } catch {
    // Недоступный temp-каталог не ломает восстановление: файлы убираются
    // по temp-cleanup policy при следующем запуске.
  }
}

/** Разрешает задачу, worker которой не пережил рестарт backend'а. */
function resolveLostJob(
  options: JobRecoveryOptions,
  job: JobRecord,
  attempt: JobAttemptRecord | null,
): 'requeued' | 'failed' {
  const now = options.clock.now();

  withTransaction(options.client, (tx) => {
    if (attempt !== null && !isTerminalAttemptStatus(attempt.status)) {
      options.attempts.markFinished(tx, attempt.id, {
        status: 'superseded',
        finishedAt: now,
        updatedAt: now,
      });
    }

    appendJobLog(tx, options.logs, {
      jobId: job.id,
      level: 'warn',
      message: 'Worker не пережил перезапуск backend',
      data: { code: 'WORKER_LOST' },
      ...(attempt === null ? {} : { attemptId: attempt.id }),
      createdAt: now,
    });

    if (job.attempts < job.maxAttempts) {
      options.jobs.requeue(tx, job.id);
      return;
    }

    options.jobs.fail(tx, job.id, {
      errorCode: 'WORKER_LOST',
      errorMessage: 'Worker не пережил перезапуск backend',
      finishedAt: now,
    });
  });

  if (attempt !== null) {
    cleanupAttemptTempDir(options, attempt);
  }

  return job.attempts < job.maxAttempts ? 'requeued' : 'failed';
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

/** Разбирает durable-манифест публикации. */
function parseManifest(value: string | null): PublicationManifest | null {
  if (value === null) {
    return null;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(value) as unknown;
  } catch {
    return null;
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return null;
  }

  const record = parsed as Record<string, unknown>;
  const files = record['files'];
  if (!Array.isArray(files)) {
    return null;
  }

  const entries: ManifestFile[] = [];
  for (const item of files) {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) {
      return null;
    }
    const file = item as Record<string, unknown>;
    const tempPath = file['tempPath'];
    const finalPath = file['finalPath'];
    const sha256 = file['sha256'];
    const size = file['size'];
    if (
      typeof tempPath !== 'string' ||
      typeof finalPath !== 'string' ||
      typeof sha256 !== 'string' ||
      typeof size !== 'number'
    ) {
      return null;
    }
    entries.push({ tempPath, finalPath, sha256, size });
  }

  return {
    version: typeof record['version'] === 'number' ? record['version'] : 1,
    jobId: typeof record['jobId'] === 'string' ? record['jobId'] : '',
    attemptId: typeof record['attemptId'] === 'string' ? record['attemptId'] : '',
    files: entries,
  };
}
