/**
 * Сервис библиотеки анимационных клипов.
 *
 * Библиотека отвечает на вопрос «какими движениями располагает студия»: клип
 * — переиспользуемое движение, адресуемое по семантическим ролям костей.
 * Поэтому один клип работает и в Мироне, и в Гере.
 *
 * Ключевые правила (ADR-061):
 *
 * 1. клип неизменяем после отправки на проверку: правка доступна только
 *    черновику;
 * 2. не более одного утверждённого клипа на имя: partial unique index
 *    `uq_animation_clip_one_approved` держит это свойство в самой БД;
 * 3. утверждение выполняется в одной транзакции в порядке archive-old →
 *    approve-new;
 * 4. архивированный клип остаётся пригодным: сцены, собранные до
 *    архивирования, продолжают рендериться.
 */
import { randomUUID } from 'node:crypto';

import type {
  AnimationClipActionResponse,
  AnimationClipCreateRequest,
  AnimationClipDocument,
  AnimationClipResponse,
  AnimationClipUpdateRequest,
} from '@mig-studio/contracts';
import { animationClipDocumentSchema } from '@mig-studio/contracts';
import { withTransaction, type DatabaseClient, type TransactionClient } from '@mig-studio/database';

import type { Clock } from '../../infrastructure/clock.js';
import { toIsoTimestamp } from '../../infrastructure/clock.js';
import { DomainError } from '../domain-error.js';
import type { AuditModule } from '../audit/audit-module.js';
import { requireActiveProject, requireReadableProject } from '../projects/project-access.js';
import type { ProjectStatusReader } from '../projects/project-repository.js';
import { validateAnimationClipDocument } from './animation-clip-document.js';
import type { AnimationClipRecord, AnimationClipRepository } from './animation-clip-repository.js';

/** Актор локальной студии: отдельный пользователь в студии не предусмотрен. */
const LOCAL_ACTOR = 'local_user';

/** Зависимости сервиса библиотеки клипов. */
export interface AnimationClipServiceOptions {
  readonly client: DatabaseClient;
  readonly clips: AnimationClipRepository;
  readonly projects: ProjectStatusReader;
  readonly audit: AuditModule;
  readonly clock: Clock;
  /** Подменяемый генератор идентификатора для детерминированных тестов. */
  readonly generateId?: () => string;
}

/** Сервис библиотеки анимационных клипов. */
export interface AnimationClipService {
  /** Возвращает клипы проекта. */
  listClips(projectId: string): AnimationClipResponse[];
  /** Возвращает клип по идентификатору. */
  getClip(projectId: string, clipId: string): AnimationClipResponse;
  /** Создаёт черновик клипа. */
  createClip(projectId: string, input: AnimationClipCreateRequest): AnimationClipResponse;
  /** Сохраняет документ черновика. */
  updateClip(
    projectId: string,
    clipId: string,
    input: AnimationClipUpdateRequest,
  ): AnimationClipResponse;
  /** Отправляет черновик на проверку. */
  submitClip(projectId: string, clipId: string): AnimationClipActionResponse;
  /** Утверждает клип, вытесняя прежний утверждённый клип с тем же именем. */
  approveClip(projectId: string, clipId: string): AnimationClipActionResponse;
  /** Архивирует клип. */
  archiveClip(projectId: string, clipId: string): AnimationClipActionResponse;
}

/** Создаёт сервис библиотеки анимационных клипов. */
export function createAnimationClipService(
  options: AnimationClipServiceOptions,
): AnimationClipService {
  const generateId = options.generateId ?? randomUUID;

  /** Возвращает клип проекта или отказывает. */
  function requireClip(
    executor: TransactionClient,
    projectId: string,
    clipId: string,
  ): AnimationClipRecord {
    const clip = options.clips.findClipById(executor, clipId);
    if (clip === null) {
      throw new DomainError('ANIMATION_CLIP_NOT_FOUND', {
        message: 'Анимационный клип не найден.',
        details: { clipId },
      });
    }
    if (clip.projectId !== projectId) {
      throw new DomainError('ANIMATION_CLIP_NOT_FOUND', {
        message: 'Анимационный клип не найден.',
        details: { clipId },
      });
    }
    return clip;
  }

  /** Разбирает сохранённый документ клипа. */
  function parseDocument(documentJson: string): AnimationClipDocument {
    let parsed: unknown;
    try {
      parsed = JSON.parse(documentJson) as unknown;
    } catch (error: unknown) {
      throw new DomainError('INTERNAL_ERROR', { cause: error });
    }

    const result = animationClipDocumentSchema.safeParse(parsed);
    if (!result.success) {
      // Документ записан сервером по той же схеме: расхождение означает
      // повреждение хранилища, а не ошибку клиента.
      throw new DomainError('INTERNAL_ERROR');
    }
    return result.data;
  }

  /** Проверяет документ клипа по доменным правилам. */
  function assertDocumentIsValid(document: AnimationClipDocument): void {
    const issues = validateAnimationClipDocument(document);
    if (issues.length > 0) {
      throw new DomainError('ANIMATION_CLIP_INVALID', {
        message: 'Документ анимационного клипа нарушает доменные правила.',
        details: { issues },
      });
    }
  }

  /** Преобразует строку клипа в ответ API. */
  function toResponse(clip: AnimationClipRecord): AnimationClipResponse {
    return {
      id: clip.id,
      projectId: clip.projectId,
      name: clip.name,
      category: clip.category,
      status: clip.status,
      document: parseDocument(clip.documentJson),
      durationMs: clip.durationMs,
      loop: clip.loop === 1,
      createdBy: clip.createdBy,
      createdAt: toIsoTimestamp(clip.createdAt),
      submittedAt: clip.submittedAt === null ? null : toIsoTimestamp(clip.submittedAt),
      approvedAt: clip.approvedAt === null ? null : toIsoTimestamp(clip.approvedAt),
      archivedAt: clip.archivedAt === null ? null : toIsoTimestamp(clip.archivedAt),
    };
  }

  return {
    listClips(projectId: string): AnimationClipResponse[] {
      return withTransaction(options.client, (tx) => {
        requireReadableProject(options.projects, tx, projectId);
        return options.clips.listClipsByProject(tx, projectId).map(toResponse);
      });
    },

    getClip(projectId: string, clipId: string): AnimationClipResponse {
      return withTransaction(options.client, (tx) => {
        requireReadableProject(options.projects, tx, projectId);
        return toResponse(requireClip(tx, projectId, clipId));
      });
    },

    createClip(projectId: string, input: AnimationClipCreateRequest): AnimationClipResponse {
      const now = options.clock.now();

      return withTransaction(options.client, (tx) => {
        requireActiveProject(options.projects, tx, projectId);
        assertDocumentIsValid(input.document);

        const clipId = generateId();
        try {
          options.clips.insertClip(tx, {
            id: clipId,
            projectId,
            name: input.name,
            category: input.category,
            status: 'draft',
            documentJson: JSON.stringify(input.document),
            durationMs: input.document.durationMs,
            loop: input.document.loop ? 1 : 0,
            createdBy: LOCAL_ACTOR,
            createdAt: now,
            updatedAt: now,
            submittedAt: null,
            approvedAt: null,
            archivedAt: null,
          });
        } catch (error: unknown) {
          if (isUniqueConstraintError(error)) {
            throw new DomainError('ANIMATION_CLIP_INVALID', {
              message: 'Клип с таким именем уже есть в работе.',
              details: { name: input.name, reason: 'name_conflict' },
              cause: error,
            });
          }
          throw error;
        }

        options.audit.record(
          {
            projectId,
            actor: LOCAL_ACTOR,
            action: 'animation_clip.created',
            entityType: 'animation_clip',
            entityId: clipId,
            summary: 'Создан анимационный клип',
            details: {
              name: input.name,
              category: input.category,
              durationMs: input.document.durationMs,
              tracks: input.document.tracks.length,
            },
          },
          tx,
        );

        return toResponse(requireClip(tx, projectId, clipId));
      });
    },

    updateClip(
      projectId: string,
      clipId: string,
      input: AnimationClipUpdateRequest,
    ): AnimationClipResponse {
      const now = options.clock.now();

      return withTransaction(options.client, (tx) => {
        requireActiveProject(options.projects, tx, projectId);
        const clip = requireClip(tx, projectId, clipId);

        if (clip.status !== 'draft') {
          throw new DomainError('ANIMATION_CLIP_IMMUTABLE', {
            message: 'Изменить можно только черновик анимационного клипа.',
            details: { clipId, status: clip.status },
          });
        }

        assertDocumentIsValid(input.document);

        const changed = options.clips.updateClipDocument(
          tx,
          clipId,
          JSON.stringify(input.document),
          input.document.durationMs,
          input.document.loop,
          now,
        );
        if (!changed) {
          throw new DomainError('ANIMATION_CLIP_IMMUTABLE', {
            message: 'Состояние клипа изменилось параллельной операцией.',
            details: { clipId },
          });
        }

        options.audit.record(
          {
            projectId,
            actor: LOCAL_ACTOR,
            action: 'animation_clip.updated',
            entityType: 'animation_clip',
            entityId: clipId,
            summary: 'Документ анимационного клипа изменён',
            details: {
              name: clip.name,
              durationMs: input.document.durationMs,
              tracks: input.document.tracks.length,
            },
          },
          tx,
        );

        return toResponse(requireClip(tx, projectId, clipId));
      });
    },

    submitClip(projectId: string, clipId: string): AnimationClipActionResponse {
      const now = options.clock.now();

      return withTransaction(options.client, (tx) => {
        requireActiveProject(options.projects, tx, projectId);
        const clip = requireClip(tx, projectId, clipId);

        if (clip.status !== 'draft') {
          throw new DomainError('ANIMATION_CLIP_NOT_APPROVABLE', {
            message: 'Отправить на проверку можно только черновик.',
            details: { clipId, status: clip.status },
          });
        }

        assertDocumentIsValid(parseDocument(clip.documentJson));

        const changed = options.clips.updateClipStatus(
          tx,
          clipId,
          'draft',
          'pending_approval',
          { submittedAt: now },
        );
        if (!changed) {
          throw new DomainError('ANIMATION_CLIP_NOT_APPROVABLE', {
            message: 'Состояние клипа изменилось параллельной операцией.',
            details: { clipId },
          });
        }

        options.audit.record(
          {
            projectId,
            actor: LOCAL_ACTOR,
            action: 'animation_clip.submitted',
            entityType: 'animation_clip',
            entityId: clipId,
            summary: 'Анимационный клип отправлен на проверку',
            details: { name: clip.name, category: clip.category },
          },
          tx,
        );

        return { clipId, status: 'pending_approval', archivedClipId: null };
      });
    },

    approveClip(projectId: string, clipId: string): AnimationClipActionResponse {
      const now = options.clock.now();

      return withTransaction(options.client, (tx) => {
        requireActiveProject(options.projects, tx, projectId);
        const clip = requireClip(tx, projectId, clipId);

        if (clip.status === 'approved' || clip.status === 'archived') {
          throw new DomainError('ANIMATION_CLIP_NOT_APPROVABLE', {
            message: 'Утвердить можно только клип, отправленный на проверку.',
            details: { clipId, status: clip.status },
          });
        }

        assertDocumentIsValid(parseDocument(clip.documentJson));

        const previousApproved = options.clips.findApprovedClipByName(
          tx,
          projectId,
          clip.name,
        );

        // Порядок archive-old → approve-new обязателен: SQLite проверяет
        // partial unique index после каждого UPDATE.
        if (previousApproved !== null) {
          const archived = options.clips.updateClipStatus(
            tx,
            previousApproved.id,
            'approved',
            'archived',
            { archivedAt: now },
          );
          if (!archived) {
            throw new DomainError('ANIMATION_CLIP_NOT_APPROVABLE', {
              message: 'Состояние утверждённого клипа изменилось параллельной операцией.',
              details: { clipId: previousApproved.id },
            });
          }

          options.audit.record(
            {
              projectId,
              actor: LOCAL_ACTOR,
              action: 'animation_clip.archived',
              entityType: 'animation_clip',
              entityId: previousApproved.id,
              summary: 'Прежний анимационный клип архивирован',
              details: { name: clip.name, supersededByClipId: clipId },
            },
            tx,
          );
        }

        // Черновик перед утверждением проходит отправку на проверку.
        if (clip.status === 'draft') {
          const submitted = options.clips.updateClipStatus(
            tx,
            clipId,
            'draft',
            'pending_approval',
            { submittedAt: now },
          );
          if (!submitted) {
            throw new DomainError('ANIMATION_CLIP_NOT_APPROVABLE', {
              message: 'Состояние клипа изменилось параллельной операцией.',
              details: { clipId },
            });
          }
        }

        let approved = false;
        try {
          approved = options.clips.updateClipStatus(
            tx,
            clipId,
            'pending_approval',
            'approved',
            { approvedAt: now },
          );
        } catch (error: unknown) {
          if (isUniqueConstraintError(error)) {
            throw new DomainError('ANIMATION_CLIP_NOT_APPROVABLE', {
              message: 'Параллельное утверждение уже заняло единственный утверждённый клип.',
              details: { clipId },
              cause: error,
            });
          }
          throw error;
        }

        if (!approved) {
          throw new DomainError('ANIMATION_CLIP_NOT_APPROVABLE', {
            message: 'Состояние клипа изменилось параллельной операцией.',
            details: { clipId },
          });
        }

        options.audit.record(
          {
            projectId,
            actor: LOCAL_ACTOR,
            action: 'animation_clip.approved',
            entityType: 'animation_clip',
            entityId: clipId,
            summary: 'Анимационный клип утверждён',
            details: {
              name: clip.name,
              category: clip.category,
              ...(previousApproved === null ? {} : { archivedClipId: previousApproved.id }),
            },
          },
          tx,
        );

        return {
          clipId,
          status: 'approved',
          archivedClipId: previousApproved?.id ?? null,
        };
      });
    },

    archiveClip(projectId: string, clipId: string): AnimationClipActionResponse {
      const now = options.clock.now();

      return withTransaction(options.client, (tx) => {
        requireActiveProject(options.projects, tx, projectId);
        const clip = requireClip(tx, projectId, clipId);

        if (clip.status === 'archived') {
          throw new DomainError('ANIMATION_CLIP_NOT_APPROVABLE', {
            message: 'Клип уже архивирован.',
            details: { clipId, status: clip.status },
          });
        }

        const changed = options.clips.updateClipStatus(
          tx,
          clipId,
          clip.status,
          'archived',
          { archivedAt: now },
        );
        if (!changed) {
          throw new DomainError('ANIMATION_CLIP_NOT_APPROVABLE', {
            message: 'Состояние клипа изменилось параллельной операцией.',
            details: { clipId },
          });
        }

        options.audit.record(
          {
            projectId,
            actor: LOCAL_ACTOR,
            action: 'animation_clip.archived',
            entityType: 'animation_clip',
            entityId: clipId,
            summary: 'Анимационный клип архивирован',
            details: { name: clip.name, category: clip.category },
          },
          tx,
        );

        return { clipId, status: 'archived', archivedClipId: null };
      });
    },
  };
}

/** Определяет нарушение уникального индекса SQLite. */
function isUniqueConstraintError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }
  return error.message.includes('UNIQUE constraint failed');
}
