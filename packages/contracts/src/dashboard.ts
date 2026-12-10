/**
 * Контракт dashboard (§5.4 `docs/ARCHITECTURE.md`).
 *
 * Обзор собирается на сервере: клиент не сходит по пяти ресурсам и не склеивает
 * их на клиенте. Ответ содержит только безопасные данные — относительные
 * ссылки, имена и статусы; абсолютных путей и stack trace в нём нет.
 */
import { z } from 'zod';

import { AUDIT_ENTITY_TYPE_VALUES, JOB_STATUS_VALUES } from '@mig-studio/shared';

import { integrationStatusSchema } from './integrations.js';
import { projectResponseSchema } from './projects.js';

/** Последнее изменение производства в журнале действий. */
export const dashboardChangeSchema = z.object({
  id: z.string().min(1),
  action: z.string().min(1),
  entityType: z.enum(AUDIT_ENTITY_TYPE_VALUES),
  entityId: z.string().min(1).nullable(),
  summary: z.string().min(1),
  createdAt: z.string().min(1),
});

/** Последнее изменение производства в журнале действий. */
export type DashboardChange = z.infer<typeof dashboardChangeSchema>;

/** Задача в сводке dashboard. */
export const dashboardJobSchema = z.object({
  id: z.string().min(1),
  type: z.string().min(1),
  status: z.enum(JOB_STATUS_VALUES),
  errorCode: z.string().min(1).nullable(),
  createdAt: z.string().min(1),
  finishedAt: z.string().min(1).nullable(),
});

/** Задача в сводке dashboard. */
export type DashboardJob = z.infer<typeof dashboardJobSchema>;

/** Ответ `GET /api/v1/dashboard`. */
export const dashboardResponseSchema = z.object({
  /** Текущий проект; `null`, если проект не выбран. */
  project: projectResponseSchema.nullable(),
  /** Количество эпизодов проекта. */
  episodeCount: z.number().int().nonnegative(),
  /** Последние изменения производства. */
  recentChanges: z.array(dashboardChangeSchema),
  /** Последние задачи проекта. */
  jobs: z.array(dashboardJobSchema),
  /** Статусы инструментов студии. */
  toolStatus: z.array(integrationStatusSchema),
});

/** Ответ `GET /api/v1/dashboard`. */
export type DashboardResponse = z.infer<typeof dashboardResponseSchema>;
