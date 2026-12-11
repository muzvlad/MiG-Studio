/**
 * REST-маршруты домена задач.
 *
 * Группа `/jobs` из `docs/ARCHITECTURE.md` §6.2. Маршрут только разбирает вход
 * и вызывает один use case: доменные правила живут в сервисе модуля, а
 * выполнением задачи управляет Job Manager.
 */
import { extname } from 'node:path';

import { jobCreateRequestSchema } from '@mig-studio/contracts';
import { assertNoFollow } from '@mig-studio/media-core';
import { JOB_STATUS_VALUES, JOB_TYPE_VALUES } from '@mig-studio/shared';

import type { BackendApp } from '../../backend-app.js';
import { parseDomainBody, parseIdParam } from '../../http/domain-input.js';
import { sendFileWithRange } from '../../http/file-response.js';
import { DomainError } from '../domain-error.js';
import type { JobLayout } from './job-layout.js';
import type { JobManager } from './job-manager.js';
import type { JobLogListOptions } from './job-log-repository.js';
import type { JobListFilter } from './job-repository.js';
import type { JobService } from './job-service.js';

/** Зависимости маршрутов домена задач. */
export interface JobRoutesOptions {
  readonly jobs: JobService;
  readonly manager: JobManager;
  /** Раскладка каталогов задач: финальный путь результата вычисляет backend. */
  readonly layout: JobLayout;
}

/** Типы содержимого опубликованных результатов. */
const RESULT_CONTENT_TYPES: Readonly<Record<string, string>> = {
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
};

/** Регистрирует маршруты домена задач. */
export function registerJobRoutes(app: BackendApp, options: JobRoutesOptions): void {
  app.post('/api/v1/jobs', async (request, reply) => {
    const input = parseDomainBody(jobCreateRequestSchema, request.body);
    const result = options.jobs.enqueue(input);
    return reply.status(result.created ? 201 : 200).send(result.job);
  });

  app.get('/api/v1/jobs', async (request) => {
    const filter = parseJobListFilter(request.query);
    return { items: options.jobs.list(filter) };
  });

  app.get('/api/v1/jobs/:jobId', async (request) => {
    const jobId = parseIdParam(request.params, 'jobId');
    return options.jobs.get(jobId);
  });

  app.get('/api/v1/jobs/:jobId/logs', async (request) => {
    const jobId = parseIdParam(request.params, 'jobId');
    const page = options.jobs.listLogs(jobId, parseJobLogQuery(request.query));
    return { items: page.items, hasMore: page.hasMore, nextBefore: page.nextBefore };
  });

  app.get('/api/v1/jobs/:jobId/attempts', async (request) => {
    const jobId = parseIdParam(request.params, 'jobId');
    return { items: options.jobs.listAttempts(jobId) };
  });

  app.post('/api/v1/jobs/:jobId/cancel', async (request) => {
    const jobId = parseIdParam(request.params, 'jobId');
    return options.manager.cancel(jobId);
  });

  app.get('/api/v1/jobs/:jobId/results/:fileName', async (request, reply) => {
    const jobId = parseIdParam(request.params, 'jobId');
    const fileName = parseResultFileName(request.params, 'fileName');
    const job = options.jobs.get(jobId);

    // Файл отдаётся только если backend опубликовал его в результате задачи:
    // произвольный путь по запросу не открывается.
    const expectedPath = options.layout.resultFileRelative(jobId, fileName);
    const published = readPublishedFiles(job.output).find((file) => file.path === expectedPath);
    if (published === undefined) {
      throw new DomainError('NOT_FOUND');
    }

    const absolutePath = options.layout.resultFilePath(jobId, fileName);
    assertNoFollow(absolutePath);

    return sendFileWithRange(request, reply, absolutePath, {
      contentType:
        RESULT_CONTENT_TYPES[extname(fileName).toLowerCase()] ?? 'application/octet-stream',
      cacheControl: 'no-store',
    });
  });
}

/**
 * Разбирает имя файла результата.
 *
 * Имя — это один сегмент пути внутри каталога результата: подкаталоги и
 * обход каталога отклоняются, а не нормализуются.
 */
function parseResultFileName(params: unknown, name: string): string {
  if (typeof params !== 'object' || params === null) {
    throw new DomainError('NOT_FOUND');
  }
  const value = (params as Record<string, unknown>)[name];
  if (typeof value !== 'string' || value === '' || value.length > 200) {
    throw new DomainError('NOT_FOUND');
  }
  if (value.includes('/') || value.includes('\\') || value === '.' || value === '..') {
    throw new DomainError('NOT_FOUND');
  }
  return value;
}

/** Читает список опубликованных файлов из результата задачи. */
function readPublishedFiles(output: Record<string, unknown> | null): readonly {
  readonly path: string;
  readonly size: number;
}[] {
  if (output === null) {
    return [];
  }
  const files = output['files'];
  if (!Array.isArray(files)) {
    return [];
  }
  return files.filter(
    (item): item is { readonly path: string; readonly size: number } =>
      typeof item === 'object' &&
      item !== null &&
      typeof (item as Record<string, unknown>)['path'] === 'string' &&
      typeof (item as Record<string, unknown>)['size'] === 'number',
  );
}

/** Разбирает фильтр списка задач из query-параметров. */
function parseJobListFilter(query: unknown): JobListFilter {
  if (typeof query !== 'object' || query === null) {
    return {};
  }

  const values = query as Record<string, unknown>;
  const filter: {
    projectId?: string;
    status?: (typeof JOB_STATUS_VALUES)[number];
    type?: (typeof JOB_TYPE_VALUES)[number];
    limit?: number;
  } = {};

  const projectId = values['projectId'];
  if (typeof projectId === 'string' && projectId !== '') {
    filter.projectId = projectId;
  }

  const status = values['status'];
  if (typeof status === 'string' && status !== '') {
    if (!(JOB_STATUS_VALUES as readonly string[]).includes(status)) {
      throw new DomainError('DOMAIN_VALIDATION_FAILED', {
        details: { issues: [{ path: 'status', message: 'Неизвестный статус задачи.' }] },
      });
    }
    filter.status = status as (typeof JOB_STATUS_VALUES)[number];
  }

  const type = values['type'];
  if (typeof type === 'string' && type !== '') {
    if (!(JOB_TYPE_VALUES as readonly string[]).includes(type)) {
      throw new DomainError('DOMAIN_VALIDATION_FAILED', {
        details: { issues: [{ path: 'type', message: 'Неизвестный тип задачи.' }] },
      });
    }
    filter.type = type as (typeof JOB_TYPE_VALUES)[number];
  }

  const limit = values['limit'];
  if (typeof limit === 'string' && limit !== '') {
    const parsed = Number(limit);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 500) {
      throw new DomainError('DOMAIN_VALIDATION_FAILED', {
        details: { issues: [{ path: 'limit', message: 'Предел должен быть целым от 1 до 500.' }] },
      });
    }
    filter.limit = parsed;
  }

  return filter;
}

/**
 * Разбирает параметры страницы журнала задачи из query-строки.
 *
 * `limit` ограничивает число записей в ответе, `before` — курсор истории:
 * читаются записи старше указанного идентификатора.
 */
function parseJobLogQuery(query: unknown): JobLogListOptions {
  const options: { limit?: number; before?: number } = {};
  if (typeof query !== 'object' || query === null) {
    return options;
  }

  const values = query as Record<string, unknown>;

  const limit = values['limit'];
  if (typeof limit === 'string' && limit !== '') {
    const parsed = Number(limit);
    if (!Number.isInteger(parsed) || parsed < 1 || parsed > 500) {
      throw new DomainError('DOMAIN_VALIDATION_FAILED', {
        details: { issues: [{ path: 'limit', message: 'Предел должен быть целым от 1 до 500.' }] },
      });
    }
    options.limit = parsed;
  }

  const before = values['before'];
  if (typeof before === 'string' && before !== '') {
    const parsed = Number(before);
    if (!Number.isInteger(parsed) || parsed < 1) {
      throw new DomainError('DOMAIN_VALIDATION_FAILED', {
        details: { issues: [{ path: 'before', message: 'Курсор журнала должен быть положительным целым.' }] },
      });
    }
    options.before = parsed;
  }

  return options;
}
