/**
 * Сервис Project Bible.
 *
 * Bible хранит только творческие разделы (ADR-035): граница домена проверяется
 * Zod-схемой секции до записи, поэтому отклонённый запрос не оставляет частично
 * применённых изменений. Изменение раздела фиксируется в журнале действий.
 */
import type { BibleResponse, BibleUpdateRequest } from '@mig-studio/contracts';
import { withTransaction, type DatabaseClient } from '@mig-studio/database';

import type { Clock } from '../../infrastructure/clock.js';
import { toIsoTimestamp } from '../../infrastructure/clock.js';
import { DomainError } from '../domain-error.js';
import type { AuditModule } from '../audit/audit-module.js';
import type { BibleRepository } from './bible-repository.js';
import { requireActiveProject, requireReadableProject } from './project-access.js';
import type { ProjectStatusReader } from './project-repository.js';

/** Зависимости сервиса Bible. */
export interface BibleServiceOptions {
  readonly client: DatabaseClient;
  readonly bible: BibleRepository;
  readonly projects: ProjectStatusReader;
  readonly audit: AuditModule;
  readonly clock: Clock;
}

/** Сервис Project Bible. */
export interface BibleService {
  /** Возвращает Bible проекта. */
  get(projectId: string): BibleResponse;
  /** Заменяет переданные секции Bible. */
  update(projectId: string, input: BibleUpdateRequest): BibleResponse;
}

/** Создаёт сервис Bible. */
export function createBibleService(options: BibleServiceOptions): BibleService {
  return {
    get(projectId: string): BibleResponse {
      return withTransaction(options.client, (tx) => {
        requireReadableProject(options.projects, tx, projectId);
        const bible = options.bible.findByProject(tx, projectId);
        if (bible === null) {
          throw new DomainError('NOT_FOUND');
        }
        return toBibleResponse(bible);
      });
    },

    update(projectId: string, input: BibleUpdateRequest): BibleResponse {
      const now = options.clock.now();

      return withTransaction(options.client, (tx) => {
        requireActiveProject(options.projects, tx, projectId);
        const bible = options.bible.findByProject(tx, projectId);
        if (bible === null) {
          throw new DomainError('NOT_FOUND');
        }

        const changedSections: string[] = [];
        if (input.visualStyle !== undefined) {
          changedSections.push('visualStyle');
        }
        if (input.scriptRules !== undefined) {
          changedSections.push('scriptRules');
        }
        if (input.metadata !== undefined) {
          changedSections.push('metadata');
        }

        options.bible.updateSections(tx, projectId, {
          ...(input.visualStyle === undefined
            ? {}
            : { visualStyleJson: JSON.stringify(input.visualStyle) }),
          ...(input.scriptRules === undefined
            ? {}
            : { scriptRulesJson: JSON.stringify(input.scriptRules) }),
          ...(input.metadata === undefined ? {} : { metadataJson: JSON.stringify(input.metadata) }),
          updatedAt: now,
        });

        options.audit.record(
          {
            projectId,
            actor: 'local_user',
            action: 'project_bible.updated',
            entityType: 'project',
            entityId: projectId,
            summary: 'Разделы Bible обновлены',
            details: { sections: changedSections },
          },
          tx,
        );

        return {
          projectId,
          visualStyle:
            input.visualStyle === undefined
              ? parseSection(bible.visualStyleJson)
              : input.visualStyle,
          scriptRules:
            input.scriptRules === undefined
              ? parseSection(bible.scriptRulesJson)
              : input.scriptRules,
          metadata:
            input.metadata === undefined ? parseSection(bible.metadataJson) : input.metadata,
          updatedAt: toIsoTimestamp(now),
        };
      });
    },
  };
}

/** Преобразует строку Bible в ответ API. */
export function toBibleResponse(bible: {
  readonly projectId: string;
  readonly visualStyleJson: string;
  readonly scriptRulesJson: string;
  readonly metadataJson: string;
  readonly updatedAt: number;
}): BibleResponse {
  return {
    projectId: bible.projectId,
    visualStyle: parseSection(bible.visualStyleJson),
    scriptRules: parseSection(bible.scriptRulesJson),
    metadata: parseSection(bible.metadataJson),
    updatedAt: toIsoTimestamp(bible.updatedAt),
  };
}

/** Разбирает JSON-секцию Bible. */
function parseSection(json: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(json);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new DomainError('INTERNAL_ERROR');
  }
  return parsed as Record<string, unknown>;
}
