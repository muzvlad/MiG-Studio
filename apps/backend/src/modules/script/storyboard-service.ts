/**
 * Сервис сценария и раскадровки.
 *
 * Сценарий — текстовый слой эпизода: логлайн, синопсис и строки сценария в
 * его сценах. Раскадровка — производная модель: сервер собирает её из сцен
 * эпизода, строк сценария, локаций и композиций сцен, поэтому отдельного
 * хранилища раскадровки нет.
 *
 * Ключевые правила (ADR-062):
 *
 * 1. сценарий — ревизия: неархивированный сценарий один на эпизод, а новая
 *    ревизия архивирует прежнюю (тот же порядок, что у клипов анимации);
 * 2. правка доступна только черновику: утверждённый сценарий — база
 *    производства и не меняется молча;
 * 3. строки сценария принадлежат сцене, а не документу: реплики, actions и их
 *    порядок живут рядом с кадром, которому они относятся;
 * 4. синхронизация переносит реплики сценария в композицию сцены: после неё
 *    работает конвейер этапов 12 и 15 (голос, разговорный клип, рендер).
 */
import { randomUUID } from 'node:crypto';

import type {
  EpisodeScriptCreateRequest,
  EpisodeScriptResponse,
  EpisodeScriptUpdateRequest,
  ScriptLineCreateRequest,
  ScriptLineOrderRequest,
  ScriptLineResponse,
  ScriptLineUpdateRequest,
  ScriptSyncResponse,
  SceneCompositionResponse,
  SceneCompositionUpdateRequest,
  StoryboardResponse,
} from '@mig-studio/contracts';
import { withTransaction, type DatabaseClient, type TransactionClient } from '@mig-studio/database';
import {
  computeShotOverflowMs,
  computeStoryboardTiming,
  estimateDialogueDurationMs,
  estimateSpeechDurationMs,
} from '@mig-studio/shared';

import type { Clock } from '../../infrastructure/clock.js';
import { toIsoTimestamp } from '../../infrastructure/clock.js';
import type { AuditModule } from '../audit/audit-module.js';
import { DomainError } from '../domain-error.js';
import type { CharacterStatusReader } from '../characters/character-repository.js';
import type { EpisodeRepository } from '../episodes/episode-repository.js';
import type { SceneCharacterRepository } from '../episodes/scene-character-repository.js';
import type { SceneRecord, SceneRepository } from '../episodes/scene-repository.js';
import type { CompositionRepository } from '../production/composition-repository.js';
import { requireActiveProject, requireReadableProject } from '../projects/project-access.js';
import type { ProjectStatusReader } from '../projects/project-repository.js';
import type {
  EpisodeScriptRecord,
  EpisodeScriptRepository,
} from './episode-script-repository.js';
import type { LocationRepository } from './location-repository.js';
import type {
  NewScriptLineRecord,
  ScriptLineRecord,
  ScriptLineRepository,
} from './script-line-repository.js';

/**
 * Постановка сцены: чтение и сохранение композиции.
 *
 * Синхронизация сценария использует тот же путь проверки, что и редактор
 * композиции: иначе реплики из сценария могли бы попасть в сцену мимо
 * доменных правил.
 */
export interface CompositionSyncPort {
  /** Возвращает композицию сцены. */
  readComposition(sceneId: string): SceneCompositionResponse;
  /** Сохраняет композицию сцены. */
  updateComposition(
    sceneId: string,
    input: SceneCompositionUpdateRequest,
  ): SceneCompositionResponse;
}

/** Зависимости сервиса сценария и раскадровки. */
export interface StoryboardServiceOptions {
  readonly client: DatabaseClient;
  readonly scripts: EpisodeScriptRepository;
  readonly lines: ScriptLineRepository;
  readonly locations: LocationRepository;
  readonly scenes: SceneRepository;
  readonly episodes: EpisodeRepository;
  readonly sceneCharacters: SceneCharacterRepository;
  readonly characters: CharacterStatusReader;
  readonly compositions: CompositionRepository;
  /** Постановка сцены: сохранение композиции с проверкой доменных правил. */
  readonly production: CompositionSyncPort;
  readonly projects: ProjectStatusReader;
  readonly audit: AuditModule;
  readonly clock: Clock;
  /** Подменяемый генератор идентификатора для детерминированных тестов. */
  readonly generateId?: () => string;
}

/** Сервис сценария и раскадровки. */
export interface StoryboardService {
  /** Возвращает сценарий эпизода или `null`. */
  getScript(episodeId: string): EpisodeScriptResponse | null;
  /** Создаёт черновик сценария; прежняя ревизия архивируется. */
  createScript(episodeId: string, input: EpisodeScriptCreateRequest): EpisodeScriptResponse;
  /** Обновляет сценарий. */
  updateScript(episodeId: string, input: EpisodeScriptUpdateRequest): EpisodeScriptResponse;
  /** Отправляет сценарий на проверку. */
  submitScript(episodeId: string): EpisodeScriptResponse;
  /** Утверждает сценарий. */
  approveScript(episodeId: string): EpisodeScriptResponse;
  /** Архивирует сценарий. */
  archiveScript(episodeId: string): EpisodeScriptResponse;
  /** Возвращает строки сценария сцены. */
  listLines(sceneId: string): ScriptLineResponse[];
  /** Создаёт строку сценария. */
  createLine(sceneId: string, input: ScriptLineCreateRequest): ScriptLineResponse;
  /** Обновляет строку сценария. */
  updateLine(
    sceneId: string,
    lineId: string,
    input: ScriptLineUpdateRequest,
  ): ScriptLineResponse;
  /** Удаляет строку сценария. */
  deleteLine(sceneId: string, lineId: string): void;
  /** Переставляет строки сценария сцены. */
  reorderLines(sceneId: string, input: ScriptLineOrderRequest): ScriptLineResponse[];
  /** Собирает раскадровку эпизода. */
  readStoryboard(episodeId: string): StoryboardResponse;
  /** Переносит реплики сценария в композицию сцены. */
  syncToComposition(sceneId: string): ScriptSyncResponse;
}

/**
 * Смещение позиции при перестановке строк.
 *
 * Порядок строк задаётся уникальным индексом, поэтому обменять позиции
 * напрямую нельзя. Сначала строки уходят во временные позиции, затем
 * получают окончательные: коллизий не возникает.
 */
const REORDER_OFFSET = 1_000_000;

/** Создаёт сервис сценария и раскадровки. */
export function createStoryboardService(options: StoryboardServiceOptions): StoryboardService {
  const generateId = options.generateId ?? randomUUID;

  /** Возвращает сцену или отказывает. */
  function requireScene(executor: TransactionClient, sceneId: string): SceneRecord {
    const scene = options.scenes.findById(executor, sceneId);
    if (scene === null) {
      throw new DomainError('NOT_FOUND');
    }
    return scene;
  }

  /** Возвращает сценарий эпизода или отказывает. */
  function requireScript(executor: TransactionClient, episodeId: string): EpisodeScriptRecord {
    const script = options.scripts.findActiveByEpisode(executor, episodeId);
    if (script === null) {
      throw new DomainError('EPISODE_SCRIPT_NOT_FOUND');
    }
    return script;
  }

  /**
   * Проверяет, что сцена можно править.
   *
   * Сцена без сценария правится всегда: она ещё не входит ни в одну ревизию.
   */
  function assertSceneIsEditable(executor: TransactionClient, scene: SceneRecord): void {
    if (scene.scriptId === null) {
      return;
    }
    const script = options.scripts.findById(executor, scene.scriptId);
    if (script === null) {
      return;
    }
    if (script.status !== 'draft') {
      throw new DomainError('EPISODE_SCRIPT_IMMUTABLE', {
        message: 'Сценарий утверждён или отправлен на проверку: создайте новую ревизию.',
        details: { sceneId: scene.id, scriptId: script.id, status: script.status },
      });
    }
  }

  /** Проверяет правила строки сценария. */
  function assertLineIsValid(
    executor: TransactionClient,
    scene: SceneRecord,
    kind: 'action' | 'dialogue',
    characterId: string | null,
  ): void {
    if (kind === 'action') {
      if (characterId !== null) {
        throw new DomainError('SCRIPT_LINE_INVALID', {
          message: 'Описание действия не принадлежит персонажу.',
          details: { sceneId: scene.id, reason: 'action_with_character' },
        });
      }
      return;
    }

    if (characterId === null) {
      throw new DomainError('SCRIPT_LINE_INVALID', {
        message: 'У реплики должен быть персонаж.',
        details: { sceneId: scene.id, reason: 'dialogue_without_character' },
      });
    }

    const character = options.characters.findById(executor, characterId);
    if (character === null) {
      throw new DomainError('SCRIPT_LINE_INVALID', {
        message: 'Персонаж реплики не найден.',
        details: { sceneId: scene.id, characterId, reason: 'character_not_found' },
      });
    }
    if (character.projectId !== scene.projectId) {
      throw new DomainError('CROSS_PROJECT_REFERENCE');
    }
  }

  /** Переписывает порядок строк сцены по списку идентификаторов. */
  function writeLineOrder(
    executor: TransactionClient,
    sceneId: string,
    orderedIds: readonly string[],
    updatedAt: number,
  ): void {
    const current = options.lines.listByScene(executor, sceneId);
    for (const line of current) {
      options.lines.updateSortOrder(executor, line.id, line.sortOrder + REORDER_OFFSET, updatedAt);
    }
    orderedIds.forEach((lineId, index) => {
      options.lines.updateSortOrder(executor, lineId, index, updatedAt);
    });
  }

  /** Освобождает позицию в сцене: строки с неё и дальше сдвигаются на один. */
  function shiftLinesFrom(
    executor: TransactionClient,
    sceneId: string,
    fromPosition: number,
    updatedAt: number,
  ): void {
    const tail = options.lines
      .listByScene(executor, sceneId)
      .filter((line) => line.sortOrder >= fromPosition);
    for (const line of tail) {
      options.lines.updateSortOrder(executor, line.id, line.sortOrder + REORDER_OFFSET, updatedAt);
    }
    for (const line of tail) {
      options.lines.updateSortOrder(executor, line.id, line.sortOrder + 1, updatedAt);
    }
  }

  /** Строит ответ строки сценария. */
  function toLineResponse(executor: TransactionClient, line: ScriptLineRecord): ScriptLineResponse {
    const character =
      line.characterId === null ? null : options.characters.findById(executor, line.characterId);
    return {
      id: line.id,
      projectId: line.projectId,
      sceneId: line.sceneId,
      sortOrder: line.sortOrder,
      kind: line.kind,
      characterId: line.characterId,
      characterName: character?.name ?? null,
      text: line.text,
      createdAt: toIsoTimestamp(line.createdAt),
      updatedAt: toIsoTimestamp(line.updatedAt),
    };
  }

  /** Строит ответ сценария. */
  function toScriptResponse(
    executor: TransactionClient,
    script: EpisodeScriptRecord,
  ): EpisodeScriptResponse {
    const scenes = options.scenes
      .listByEpisode(executor, script.episodeId)
      .filter((scene) => scene.scriptId === script.id);
    return {
      id: script.id,
      projectId: script.projectId,
      episodeId: script.episodeId,
      title: script.title,
      logline: script.logline,
      synopsis: script.synopsis,
      status: script.status,
      sceneCount: scenes.length,
      createdAt: toIsoTimestamp(script.createdAt),
      updatedAt: toIsoTimestamp(script.updatedAt),
      submittedAt: script.submittedAt === null ? null : toIsoTimestamp(script.submittedAt),
      approvedAt: script.approvedAt === null ? null : toIsoTimestamp(script.approvedAt),
      archivedAt: script.archivedAt === null ? null : toIsoTimestamp(script.archivedAt),
    };
  }

  return {
    getScript(episodeId: string): EpisodeScriptResponse | null {
      return withTransaction(options.client, (tx) => {
        const episode = options.episodes.findById(tx, episodeId);
        if (episode === null) {
          throw new DomainError('NOT_FOUND');
        }
        requireReadableProject(options.projects, tx, episode.projectId);
        const script = options.scripts.findActiveByEpisode(tx, episodeId);
        return script === null ? null : toScriptResponse(tx, script);
      });
    },

    createScript(
      episodeId: string,
      input: EpisodeScriptCreateRequest,
    ): EpisodeScriptResponse {
      const now = options.clock.now();
      const scriptId = generateId();

      return withTransaction(options.client, (tx) => {
        const episode = options.episodes.findById(tx, episodeId);
        if (episode === null) {
          throw new DomainError('NOT_FOUND');
        }
        requireActiveProject(options.projects, tx, episode.projectId);

        // Ревизия сценария одна на эпизод: прежняя архивируется, новая
        // занимает её место. Порядок тот же, что у клипов анимации.
        const previous = options.scripts.findActiveByEpisode(tx, episodeId);
        if (previous !== null) {
          options.scripts.updateStatus(tx, previous.id, previous.status, 'archived', {
            archivedAt: now,
            updatedAt: now,
          });
          options.audit.record(
            {
              projectId: episode.projectId,
              actor: 'local_user',
              action: 'episode_script.archived',
              entityType: 'episode_script',
              entityId: previous.id,
              summary: 'Прежняя ревизия сценария архивирована',
              details: { episodeId, title: previous.title },
            },
            tx,
          );
        }

        options.scripts.insert(tx, {
          id: scriptId,
          projectId: episode.projectId,
          episodeId,
          title: input.title,
          logline: input.logline ?? '',
          synopsis: input.synopsis ?? '',
          status: 'draft',
          createdAt: now,
          updatedAt: now,
          submittedAt: null,
          approvedAt: null,
          archivedAt: null,
        });

        // Сценарий покрывает эпизод целиком: сцены эпизода переходят в
        // новую ревизию, иначе они остались бы в архивной.
        const sceneIds = options.scenes
          .listByEpisode(tx, episodeId)
          .map((scene) => scene.id);
        options.scenes.attachScript(tx, scriptId, sceneIds, now);

        options.audit.record(
          {
            projectId: episode.projectId,
            actor: 'local_user',
            action: 'episode_script.created',
            entityType: 'episode_script',
            entityId: scriptId,
            summary: 'Сценарий создан',
            details: { episodeId, title: input.title, sceneCount: sceneIds.length },
          },
          tx,
        );

        const created = options.scripts.findById(tx, scriptId);
        if (created === null) {
          throw new DomainError('INTERNAL_ERROR');
        }
        return toScriptResponse(tx, created);
      });
    },

    updateScript(
      episodeId: string,
      input: EpisodeScriptUpdateRequest,
    ): EpisodeScriptResponse {
      const now = options.clock.now();

      return withTransaction(options.client, (tx) => {
        const script = requireScript(tx, episodeId);
        requireActiveProject(options.projects, tx, script.projectId);

        if (script.status !== 'draft') {
          throw new DomainError('EPISODE_SCRIPT_IMMUTABLE', {
            message: 'Изменить можно только черновик сценария.',
            details: { scriptId: script.id, status: script.status },
          });
        }

        options.scripts.update(tx, script.id, {
          ...(input.title === undefined ? {} : { title: input.title }),
          ...(input.logline === undefined ? {} : { logline: input.logline }),
          ...(input.synopsis === undefined ? {} : { synopsis: input.synopsis }),
          updatedAt: now,
        });

        options.audit.record(
          {
            projectId: script.projectId,
            actor: 'local_user',
            action: 'episode_script.updated',
            entityType: 'episode_script',
            entityId: script.id,
            summary: 'Сценарий обновлён',
            details: { fields: Object.keys(input) },
          },
          tx,
        );

        const updated = options.scripts.findById(tx, script.id);
        if (updated === null) {
          throw new DomainError('INTERNAL_ERROR');
        }
        return toScriptResponse(tx, updated);
      });
    },

    submitScript(episodeId: string): EpisodeScriptResponse {
      const now = options.clock.now();

      return withTransaction(options.client, (tx) => {
        const script = requireScript(tx, episodeId);
        requireActiveProject(options.projects, tx, script.projectId);

        if (script.status !== 'draft') {
          throw new DomainError('EPISODE_SCRIPT_NOT_APPROVABLE', {
            message: 'Отправить на проверку можно только черновик сценария.',
            details: { scriptId: script.id, status: script.status, reason: 'not_draft' },
          });
        }

        // Сценарий без текста нельзя утверждать: пустой сценарий не является
        // производственным документом.
        const scenes = options.scenes
          .listByEpisode(tx, episodeId)
          .filter((scene) => scene.scriptId === script.id);
        const lineCount = scenes.reduce(
          (total, scene) => total + options.lines.listByScene(tx, scene.id).length,
          0,
        );
        if (scenes.length === 0 || lineCount === 0) {
          throw new DomainError('EPISODE_SCRIPT_NOT_APPROVABLE', {
            message: 'В сценарии нет ни одной строки: добавьте реплики или действия.',
            details: { scriptId: script.id, sceneCount: scenes.length, lineCount },
          });
        }

        const changed = options.scripts.updateStatus(
          tx,
          script.id,
          'draft',
          'pending_approval',
          { submittedAt: now, updatedAt: now },
        );
        if (!changed) {
          throw new DomainError('EPISODE_SCRIPT_NOT_APPROVABLE', {
            details: { scriptId: script.id, reason: 'status_changed' },
          });
        }

        options.audit.record(
          {
            projectId: script.projectId,
            actor: 'local_user',
            action: 'episode_script.submitted',
            entityType: 'episode_script',
            entityId: script.id,
            summary: 'Сценарий отправлен на проверку',
          },
          tx,
        );

        const updated = options.scripts.findById(tx, script.id);
        if (updated === null) {
          throw new DomainError('INTERNAL_ERROR');
        }
        return toScriptResponse(tx, updated);
      });
    },

    approveScript(episodeId: string): EpisodeScriptResponse {
      const now = options.clock.now();

      return withTransaction(options.client, (tx) => {
        const script = requireScript(tx, episodeId);
        requireActiveProject(options.projects, tx, script.projectId);

        if (script.status !== 'pending_approval') {
          throw new DomainError('EPISODE_SCRIPT_NOT_APPROVABLE', {
            message: 'Утвердить можно только сценарий, отправленный на проверку.',
            details: { scriptId: script.id, status: script.status, reason: 'not_submitted' },
          });
        }

        const changed = options.scripts.updateStatus(
          tx,
          script.id,
          'pending_approval',
          'approved',
          { approvedAt: now, updatedAt: now },
        );
        if (!changed) {
          throw new DomainError('EPISODE_SCRIPT_NOT_APPROVABLE', {
            details: { scriptId: script.id, reason: 'status_changed' },
          });
        }

        options.audit.record(
          {
            projectId: script.projectId,
            actor: 'local_user',
            action: 'episode_script.approved',
            entityType: 'episode_script',
            entityId: script.id,
            summary: 'Сценарий утверждён',
          },
          tx,
        );

        const updated = options.scripts.findById(tx, script.id);
        if (updated === null) {
          throw new DomainError('INTERNAL_ERROR');
        }
        return toScriptResponse(tx, updated);
      });
    },

    archiveScript(episodeId: string): EpisodeScriptResponse {
      const now = options.clock.now();

      return withTransaction(options.client, (tx) => {
        const script = requireScript(tx, episodeId);
        requireActiveProject(options.projects, tx, script.projectId);

        options.scripts.updateStatus(tx, script.id, script.status, 'archived', {
          archivedAt: now,
          updatedAt: now,
        });

        options.audit.record(
          {
            projectId: script.projectId,
            actor: 'local_user',
            action: 'episode_script.archived',
            entityType: 'episode_script',
            entityId: script.id,
            summary: 'Сценарий архивирован',
          },
          tx,
        );

        const updated = options.scripts.findById(tx, script.id);
        if (updated === null) {
          throw new DomainError('INTERNAL_ERROR');
        }
        return toScriptResponse(tx, updated);
      });
    },

    listLines(sceneId: string): ScriptLineResponse[] {
      return withTransaction(options.client, (tx) => {
        const scene = requireScene(tx, sceneId);
        requireReadableProject(options.projects, tx, scene.projectId);
        return options.lines.listByScene(tx, sceneId).map((line) => toLineResponse(tx, line));
      });
    },

    createLine(sceneId: string, input: ScriptLineCreateRequest): ScriptLineResponse {
      const now = options.clock.now();
      const lineId = generateId();

      return withTransaction(options.client, (tx) => {
        const scene = requireScene(tx, sceneId);
        requireActiveProject(options.projects, tx, scene.projectId);
        assertSceneIsEditable(tx, scene);
        assertLineIsValid(tx, scene, input.kind, input.characterId ?? null);

        const current = options.lines.listByScene(tx, sceneId);
        const position = input.sortOrder ?? current.length;
        if (position < 0 || position > current.length) {
          throw new DomainError('SCRIPT_LINE_INVALID', {
            message: 'Позиция строки вне диапазона сцены.',
            details: { sceneId, sortOrder: position, lineCount: current.length },
          });
        }

        // Вставка в середину сдвигает хвост: позиции переписываются целиком,
        // иначе уникальный индекс отклонил бы изменение.
        if (position < current.length) {
          shiftLinesFrom(tx, sceneId, position, now);
        }

        const record: NewScriptLineRecord = {
          id: lineId,
          projectId: scene.projectId,
          sceneId,
          sortOrder: position,
          kind: input.kind,
          characterId: input.kind === 'dialogue' ? (input.characterId ?? null) : null,
          text: input.text,
          createdAt: now,
          updatedAt: now,
        };

        options.lines.insert(tx, record);

        options.audit.record(
          {
            projectId: scene.projectId,
            actor: 'local_user',
            action: 'script_line.created',
            entityType: 'scene',
            entityId: sceneId,
            summary: 'Строка сценария создана',
            details: { lineId, kind: input.kind, sortOrder: position },
          },
          tx,
        );

        const created = options.lines.findById(tx, lineId);
        if (created === null) {
          throw new DomainError('INTERNAL_ERROR');
        }
        return toLineResponse(tx, created);
      });
    },

    updateLine(
      sceneId: string,
      lineId: string,
      input: ScriptLineUpdateRequest,
    ): ScriptLineResponse {
      const now = options.clock.now();

      return withTransaction(options.client, (tx) => {
        const scene = requireScene(tx, sceneId);
        requireActiveProject(options.projects, tx, scene.projectId);
        assertSceneIsEditable(tx, scene);

        const line = options.lines.findById(tx, lineId);
        if (line === null || line.sceneId !== sceneId) {
          throw new DomainError('NOT_FOUND');
        }

        const kind = input.kind ?? line.kind;
        const characterId =
          input.characterId === undefined ? line.characterId : input.characterId;
        assertLineIsValid(tx, scene, kind, kind === 'dialogue' ? characterId : null);

        options.lines.update(tx, lineId, {
          kind,
          characterId: kind === 'dialogue' ? characterId : null,
          ...(input.text === undefined ? {} : { text: input.text }),
          updatedAt: now,
        });

        options.audit.record(
          {
            projectId: scene.projectId,
            actor: 'local_user',
            action: 'script_line.updated',
            entityType: 'scene',
            entityId: sceneId,
            summary: 'Строка сценария обновлена',
            details: { lineId, fields: Object.keys(input) },
          },
          tx,
        );

        const updated = options.lines.findById(tx, lineId);
        if (updated === null) {
          throw new DomainError('INTERNAL_ERROR');
        }
        return toLineResponse(tx, updated);
      });
    },

    deleteLine(sceneId: string, lineId: string): void {
      const now = options.clock.now();

      withTransaction(options.client, (tx) => {
        const scene = requireScene(tx, sceneId);
        requireActiveProject(options.projects, tx, scene.projectId);
        assertSceneIsEditable(tx, scene);

        const line = options.lines.findById(tx, lineId);
        if (line === null || line.sceneId !== sceneId) {
          throw new DomainError('NOT_FOUND');
        }

        options.lines.delete(tx, lineId);

        // Порядок остаётся непрерывным: после удаления позиции сдвигаются.
        const remaining = options.lines.listByScene(tx, sceneId);
        writeLineOrder(
          tx,
          sceneId,
          remaining.map((item) => item.id),
          now,
        );

        options.audit.record(
          {
            projectId: scene.projectId,
            actor: 'local_user',
            action: 'script_line.deleted',
            entityType: 'scene',
            entityId: sceneId,
            summary: 'Строка сценария удалена',
            details: { lineId },
          },
          tx,
        );
      });
    },

    reorderLines(sceneId: string, input: ScriptLineOrderRequest): ScriptLineResponse[] {
      const now = options.clock.now();

      return withTransaction(options.client, (tx) => {
        const scene = requireScene(tx, sceneId);
        requireActiveProject(options.projects, tx, scene.projectId);
        assertSceneIsEditable(tx, scene);

        const current = options.lines.listByScene(tx, sceneId);
        const currentIds = current.map((line) => line.id);
        const requested = [...input.lineIds];
        const sameSet =
          requested.length === currentIds.length &&
          new Set(requested).size === currentIds.length &&
          currentIds.every((id) => requested.includes(id));
        if (!sameSet) {
          throw new DomainError('SCRIPT_LINE_INVALID', {
            message: 'Новый порядок должен содержать все строки сцены ровно по одному разу.',
            details: { sceneId, lineCount: currentIds.length, requestedCount: requested.length },
          });
        }

        writeLineOrder(tx, sceneId, requested, now);

        options.audit.record(
          {
            projectId: scene.projectId,
            actor: 'local_user',
            action: 'script_line.reordered',
            entityType: 'scene',
            entityId: sceneId,
            summary: 'Порядок строк сценария изменён',
            details: { lineCount: requested.length },
          },
          tx,
        );

        return options.lines.listByScene(tx, sceneId).map((line) => toLineResponse(tx, line));
      });
    },

    readStoryboard(episodeId: string): StoryboardResponse {
      return withTransaction(options.client, (tx) => {
        const episode = options.episodes.findById(tx, episodeId);
        if (episode === null) {
          throw new DomainError('NOT_FOUND');
        }
        requireReadableProject(options.projects, tx, episode.projectId);

        const script = options.scripts.findActiveByEpisode(tx, episodeId);
        const scenes = [...options.scenes.listByEpisode(tx, episodeId)].sort(
          (left, right) => left.sortOrder - right.sortOrder,
        );

        const shots = scenes.map((scene) => {
          const location =
            scene.locationId === null ? null : options.locations.findById(tx, scene.locationId);
          const characters = options.sceneCharacters
            .listByScene(tx, scene.id)
            .map((link) => {
              const character = options.characters.findById(tx, link.characterId);
              return {
                characterId: link.characterId,
                name: character?.name ?? 'Персонаж',
              };
            })
            .sort((left, right) => left.name.localeCompare(right.name, 'ru'));
          const lines = options.lines.listByScene(tx, scene.id).map((line) => {
            const character =
              line.characterId === null ? null : options.characters.findById(tx, line.characterId);
            return {
              id: line.id,
              kind: line.kind,
              characterId: line.characterId,
              characterName: character?.name ?? null,
              text: line.text,
              estimatedDurationMs: estimateSpeechDurationMs({
                kind: line.kind,
                text: line.text,
              }),
            };
          });
          const composition = options.compositions.read(tx, scene.id);
          const background =
            composition?.layers.find((layer) => layer.kind === 'background') ?? null;

          return {
            sceneId: scene.id,
            number: 0,
            title: scene.title,
            heading: scene.heading,
            description: scene.description,
            shotType: scene.shotType,
            cameraMovement: scene.cameraMovement,
            durationMs: scene.durationSeconds * 1000,
            startMs: 0,
            locationId: scene.locationId,
            locationName: location?.name ?? null,
            backgroundAssetId: background?.assetId ?? null,
            characters,
            lines,
            estimatedDialogueMs: estimateDialogueDurationMs(lines),
            overflowMs: 0,
          };
        });

        const timing = computeStoryboardTiming(shots);
        const numbered = shots.map((shot, index) => ({
          ...shot,
          number: index + 1,
          startMs: timing[index]?.startMs ?? 0,
          overflowMs: computeShotOverflowMs(shot.durationMs, shot.estimatedDialogueMs),
        }));

        return {
          projectId: episode.projectId,
          episodeId,
          script: script === null ? null : toScriptResponse(tx, script),
          shots: numbered,
          totalDurationMs: numbered.reduce((total, shot) => total + shot.durationMs, 0),
          targetDurationMs: episode.targetDurationSeconds * 1000,
        };
      });
    },

    syncToComposition(sceneId: string): ScriptSyncResponse {
      const prepared = withTransaction(options.client, (tx) => {
        const scene = requireScene(tx, sceneId);
        requireActiveProject(options.projects, tx, scene.projectId);
        assertSceneIsEditable(tx, scene);

        const lines = options.lines.listByScene(tx, sceneId);
        const dialogueLines = lines.filter((line) => line.kind === 'dialogue');

        // Персонаж, который говорит в сцене, участвует в сцене: связь
        // создаётся, чтобы постановка и реплики не расходились.
        let linkedCharacterCount = 0;
        for (const line of dialogueLines) {
          if (line.characterId === null) {
            continue;
          }
          if (options.sceneCharacters.find(tx, sceneId, line.characterId) !== null) {
            continue;
          }
          options.sceneCharacters.insert(tx, {
            projectId: scene.projectId,
            sceneId,
            characterId: line.characterId,
            createdAt: options.clock.now(),
          });
          linkedCharacterCount += 1;
        }

        return { scene, lines, dialogueLines, linkedCharacterCount };
      });

      const composition = options.production.readComposition(sceneId);
      const scriptLineIds = new Set(prepared.lines.map((line) => line.id));
      const existingById = new Map(composition.dialogue.map((line) => [line.id, line]));

      // Реплики сценария идут первыми: сценарий — источник правды о тексте.
      // Ручные реплики композиции сохраняются, чтобы правка постановки не
      // пропала молча.
      const manualLines = composition.dialogue.filter((line) => !scriptLineIds.has(line.id));
      let cursor = 0;
      const dialogue = [
        ...prepared.dialogueLines.map((line) => {
          const existing = existingById.get(line.id);
          const durationMs = existing?.durationMs ?? null;
          const startMs = cursor;
          cursor += durationMs ?? estimateSpeechDurationMs({ kind: line.kind, text: line.text });
          return {
            id: line.id,
            characterId: line.characterId,
            text: line.text,
            voiceModelId: existing?.voiceModelId ?? null,
            audioAssetId: existing?.audioAssetId ?? null,
            startMs,
            durationMs,
          };
        }),
        ...manualLines.map((line) => {
          const startMs = cursor;
          cursor += line.durationMs ?? estimateSpeechDurationMs({ kind: 'dialogue', text: line.text });
          return { ...line, startMs };
        }),
      ];

      const updated = options.production.updateComposition(sceneId, {
        layers: composition.layers,
        dialogue,
      });

      withTransaction(options.client, (tx) => {
        options.audit.record(
          {
            projectId: prepared.scene.projectId,
            actor: 'local_user',
            action: 'scene.script_synced',
            entityType: 'scene',
            entityId: sceneId,
            summary: 'Реплики сценария перенесены в постановку сцены',
            details: {
              syncedLineCount: prepared.dialogueLines.length,
              linkedCharacterCount: prepared.linkedCharacterCount,
            },
          },
          tx,
        );
      });

      return {
        sceneId,
        syncedLineCount: prepared.dialogueLines.length,
        linkedCharacterCount: prepared.linkedCharacterCount,
        composition: {
          version: 1,
          layers: updated.layers,
          dialogue: updated.dialogue,
        },
      };
    },
  };
}
