/**
 * Сервис сцен.
 *
 * Сцена — независимая единица производства: её связи с персонажами, ассетами и
 * каноническими версиями нормализованы, а удаление сцены не уничтожает сами
 * связанные сущности (ADR-039).
 *
 * Порядок удаления в одной транзакции: обнуление `jobs.scene_id` → удаление
 * сцены (каскад связей) → запись в журнал действий. Проверка блокирующих задач
 * выполняется до открытия транзакции, поэтому блокирующее состояние не меняется
 * частично.
 */
import { randomUUID } from 'node:crypto';

import type {
  SceneCanonicalReferenceCreateRequest,
  SceneCanonicalReferenceResponse,
  SceneCharacterResponse,
  SceneCreateRequest,
  SceneResponse,
  SceneUpdateRequest,
} from '@mig-studio/contracts';
import { withTransaction, type DatabaseClient, type TransactionClient } from '@mig-studio/database';
import {
  CANONICAL_KIND_VALUES,
  type ApprovalStatus,
  type CanonicalKind,
} from '@mig-studio/shared';

import type { Clock } from '../../infrastructure/clock.js';
import { toIsoTimestamp } from '../../infrastructure/clock.js';
import { isSameJson } from '../../infrastructure/json-equality.js';
import { DomainError } from '../domain-error.js';
import type { AuditModule } from '../audit/audit-module.js';
import type { JobDependencyRepository } from '../jobs/job-dependency-repository.js';
import type { CharacterStatusReader } from '../characters/character-repository.js';
import type { CanonicalRepository } from '../characters/canonical-repository.js';
import { COMPOSITION_METADATA_KEY } from '../production/composition-repository.js';
import { requireActiveProject, requireReadableProject } from '../projects/project-access.js';
import type { ProjectStatusReader } from '../projects/project-repository.js';
import type { EpisodeRecord, EpisodeRepository } from './episode-repository.js';
import type { SceneCharacterRepository } from './scene-character-repository.js';
import type {
  SceneCanonicalReferenceRepository,
} from './scene-canonical-reference-repository.js';
import type { SceneRecord, SceneRepository } from './scene-repository.js';

/** Порт удаления содержимого сцены через workflow карантина. */
export interface SceneDeletionPort {
  /**
   * Удаляет сцену.
   *
   * Файлы сцены переносятся в карантин, metadata снимается в отдельной
   * транзакции: содержимое можно вернуть до окончательной очистки (TC-11-08).
   */
  deleteScene(sceneId: string): Promise<void>;
}

/**
 * Узкий порт чтения сценария эпизода.
 *
 * Сцена знает только ревизию сценария и её статус: модуль сценария не читает
 * строки сценария и не знает о его логике (ADR-052).
 */
export interface SceneScriptReader {
  /** Возвращает сценарий по идентификатору или `null`. */
  findScriptById(
    executor: TransactionClient,
    scriptId: string,
  ): {
    readonly id: string;
    readonly projectId: string;
    readonly episodeId: string;
    readonly status: ApprovalStatus;
  } | null;
  /** Возвращает неархивированный сценарий эпизода или `null`. */
  findActiveScriptByEpisode(
    executor: TransactionClient,
    episodeId: string,
  ): { readonly id: string; readonly status: ApprovalStatus } | null;
}

/**
 * Узкий порт чтения локации.
 *
 * Сцена ссылается на место действия: границу проектов проверяет домен, а не
 * только внешний ключ базы.
 */
export interface SceneLocationReader {
  /** Возвращает локацию по идентификатору или `null`. */
  findLocationById(
    executor: TransactionClient,
    locationId: string,
  ): { readonly id: string; readonly projectId: string } | null;
}

/** Зависимости сервиса сцен. */
export interface SceneServiceOptions {
  readonly client: DatabaseClient;
  readonly scenes: SceneRepository;
  readonly sceneCharacters: SceneCharacterRepository;
  readonly sceneCanonicalReferences: SceneCanonicalReferenceRepository;
  readonly episodes: EpisodeRepository;
  readonly characters: CharacterStatusReader;
  readonly canonical: CanonicalRepository;
  readonly jobs: JobDependencyRepository;
  readonly projects: ProjectStatusReader;
  /** Чтение сценария эпизода: привязка сцены к ревизии сценария. */
  readonly scripts: SceneScriptReader;
  /** Чтение локации: привязка сцены к месту действия. */
  readonly locations: SceneLocationReader;
  readonly audit: AuditModule;
  readonly clock: Clock;
  /** Удаление содержимого сцены через workflow карантина. */
  readonly deletion: SceneDeletionPort;
  /** Подменяемый генератор идентификатора для детерминированных тестов. */
  readonly generateId?: () => string;
}

/** Сервис сцен. */
export interface SceneService {
  /** Возвращает сцены эпизода. */
  listByEpisode(episodeId: string): SceneResponse[];
  /** Возвращает сцену. */
  get(sceneId: string): SceneResponse;
  /** Создаёт сцену в эпизоде. */
  create(episodeId: string, input: SceneCreateRequest): SceneResponse;
  /** Обновляет сцену. */
  update(sceneId: string, input: SceneUpdateRequest): SceneResponse;
  /**
   * Удаляет сцену вместе с её связями.
   *
   * Файлы сцены переносятся в карантин, а не стираются: удаление остаётся
   * обратимым до очистки карантина (TC-11-08).
   */
  remove(sceneId: string): Promise<void>;
  /** Связывает персонажа со сценой. */
  linkCharacter(sceneId: string, characterId: string): void;
  /** Возвращает состав персонажей сцены. */
  listCharacters(sceneId: string): SceneCharacterResponse[];
  /** Возвращает привязки сцены к каноническим версиям. */
  listCanonicalReferences(sceneId: string): SceneCanonicalReferenceResponse[];
  /**
   * Привязывает персонажа сцены к точной approved canonical version.
   *
   * Повторный вызов с другой версией — явный rebind: прежняя привязка
   * заменяется, а решение остаётся в журнале действий.
   */
  bindCanonicalVersion(
    sceneId: string,
    input: SceneCanonicalReferenceCreateRequest,
  ): SceneCanonicalReferenceResponse;
  /** Снимает привязку персонажа сцены к канонической версии. */
  unbindCanonicalVersion(sceneId: string, characterId: string, role: string): void;
}

/** Создаёт сервис сцен. */
export function createSceneService(options: SceneServiceOptions): SceneService {
  const generateId = options.generateId ?? randomUUID;

  return {
    listByEpisode(episodeId: string): SceneResponse[] {
      return withTransaction(options.client, (tx) => {
        const episode = requireEpisode(options.episodes, tx, episodeId);
        requireReadableProject(options.projects, tx, episode.projectId);
        return options.scenes.listByEpisode(tx, episodeId).map(toSceneResponse);
      });
    },

    get(sceneId: string): SceneResponse {
      return withTransaction(options.client, (tx) => {
        const scene = requireScene(options.scenes, tx, sceneId);
        requireReadableProject(options.projects, tx, scene.projectId);
        return toSceneResponse(scene);
      });
    },

    create(episodeId: string, input: SceneCreateRequest): SceneResponse {
      const now = options.clock.now();
      const sceneId = generateId();

      return withTransaction(options.client, (tx) => {
        const episode = requireEpisode(options.episodes, tx, episodeId);
        requireActiveProject(options.projects, tx, episode.projectId);

        const sortOrder =
          input.sortOrder ?? options.scenes.maxSortOrder(tx, episodeId) + 1;
        assertSortOrderIsFree(options.scenes, tx, episodeId, sortOrder, null);

        // Сценарий покрывает эпизод целиком: новая сцена попадает в активный
        // черновик автоматически. Утверждённая ревизия неизменна, поэтому к ней
        // сцена не привязывается — для неё создаётся новая ревизия.
        const scriptId = resolveScriptId(options, tx, episode, input.scriptId);

        const locationId = resolveLocationId(options, tx, episode.projectId, input.locationId);

        options.scenes.insert(tx, {
          id: sceneId,
          // `project_id` — denormalized scope key сцены (ADR-033): значение
          // копируется из эпизода, чтобы сцена не могла выйти за проект.
          projectId: episode.projectId,
          episodeId,
          sortOrder,
          title: input.title,
          description: input.description ?? '',
          durationSeconds: input.durationSeconds ?? 30,
          scriptText: input.scriptText ?? '',
          readinessStatus: input.readinessStatus ?? 'draft',
          notes: input.notes ?? '',
          metadataJson: JSON.stringify(input.metadata ?? {}),
          scriptId,
          heading: input.heading ?? null,
          locationId,
          shotType: input.shotType ?? null,
          cameraMovement: input.cameraMovement ?? null,
          createdAt: now,
          updatedAt: now,
        });

        options.audit.record(
          {
            projectId: episode.projectId,
            actor: 'local_user',
            action: 'scene.created',
            entityType: 'scene',
            entityId: sceneId,
            summary: 'Сцена создана',
            details: { episodeId, sortOrder },
          },
          tx,
        );

        return {
          id: sceneId,
          projectId: episode.projectId,
          episodeId,
          sortOrder,
          title: input.title,
          description: input.description ?? '',
          durationSeconds: input.durationSeconds ?? 30,
          scriptText: input.scriptText ?? '',
          readinessStatus: input.readinessStatus ?? 'draft',
          notes: input.notes ?? '',
          metadata: input.metadata ?? {},
          scriptId,
          heading: input.heading ?? null,
          locationId,
          shotType: input.shotType ?? null,
          cameraMovement: input.cameraMovement ?? null,
          createdAt: toIsoTimestamp(now),
          updatedAt: toIsoTimestamp(now),
        };
      });
    },

    update(sceneId: string, input: SceneUpdateRequest): SceneResponse {
      const now = options.clock.now();

      return withTransaction(options.client, (tx) => {
        const scene = requireScene(options.scenes, tx, sceneId);
        requireActiveProject(options.projects, tx, scene.projectId);

        if (input.metadata !== undefined) {
          assertMetadataDoesNotTouchComposition(input.metadata);
        }

        if (input.sortOrder !== undefined && input.sortOrder !== scene.sortOrder) {
          assertSortOrderIsFree(options.scenes, tx, scene.episodeId, input.sortOrder, sceneId);
        }

        if (
          input.scriptId !== undefined &&
          input.scriptId !== null &&
          input.scriptId !== scene.scriptId
        ) {
          // Привязка сцены — часть сценария, поэтому утверждённая ревизия
          // остаётся неизменной (ADR-062).
          assertScriptIsEditable(options, tx, scene, input.scriptId);
        }

        const nextLocationId =
          input.locationId === undefined
            ? undefined
            : resolveLocationId(options, tx, scene.projectId, input.locationId);

        // Фактически записанные метаданные вычисляются один раз: в БД уходит
        // это же значение, и в ответе возвращается оно, а не переданный
        // запрос. Так ответ совпадает с сохранённой строкой (ADR-058).
        const nextMetadata =
          input.metadata === undefined
            ? undefined
            : mergeSceneMetadata(scene.metadataJson, input.metadata);

        const current = toSceneResponse(scene);
        const next: SceneResponse = {
          ...current,
          ...(input.sortOrder === undefined ? {} : { sortOrder: input.sortOrder }),
          ...(input.title === undefined ? {} : { title: input.title }),
          ...(input.description === undefined ? {} : { description: input.description }),
          ...(input.durationSeconds === undefined
            ? {}
            : { durationSeconds: input.durationSeconds }),
          ...(input.scriptText === undefined ? {} : { scriptText: input.scriptText }),
          ...(input.readinessStatus === undefined
            ? {}
            : { readinessStatus: input.readinessStatus }),
          ...(input.notes === undefined ? {} : { notes: input.notes }),
          ...(nextMetadata === undefined ? {} : { metadata: nextMetadata }),
          ...(input.scriptId === undefined ? {} : { scriptId: input.scriptId }),
          ...(input.heading === undefined ? {} : { heading: input.heading }),
          ...(nextLocationId === undefined ? {} : { locationId: nextLocationId }),
          ...(input.shotType === undefined ? {} : { shotType: input.shotType }),
          ...(input.cameraMovement === undefined
            ? {}
            : { cameraMovement: input.cameraMovement }),
          updatedAt: toIsoTimestamp(now),
        };

        // В аудит попадают только действительно изменившиеся поля: идемпотентный
        // PATCH не должен выглядеть как изменение.
        const changedFields: string[] = [];
        for (const field of [
          'sortOrder',
          'title',
          'description',
          'durationSeconds',
          'scriptText',
          'readinessStatus',
          'notes',
          'scriptId',
          'heading',
          'locationId',
          'shotType',
          'cameraMovement',
        ] as const) {
          if (next[field] !== current[field]) {
            changedFields.push(field);
          }
        }
        if (nextMetadata !== undefined && !isSameJson(nextMetadata, current.metadata)) {
          changedFields.push('metadata');
        }

        options.scenes.update(tx, sceneId, {
          ...(input.sortOrder === undefined ? {} : { sortOrder: input.sortOrder }),
          ...(input.title === undefined ? {} : { title: input.title }),
          ...(input.description === undefined ? {} : { description: input.description }),
          ...(input.durationSeconds === undefined
            ? {}
            : { durationSeconds: input.durationSeconds }),
          ...(input.scriptText === undefined ? {} : { scriptText: input.scriptText }),
          ...(input.readinessStatus === undefined
            ? {}
            : { readinessStatus: input.readinessStatus }),
          ...(input.notes === undefined ? {} : { notes: input.notes }),
          ...(nextMetadata === undefined ? {} : { metadataJson: JSON.stringify(nextMetadata) }),
          ...(input.scriptId === undefined ? {} : { scriptId: input.scriptId }),
          ...(input.heading === undefined ? {} : { heading: input.heading }),
          ...(nextLocationId === undefined ? {} : { locationId: nextLocationId }),
          ...(input.shotType === undefined ? {} : { shotType: input.shotType }),
          ...(input.cameraMovement === undefined
            ? {}
            : { cameraMovement: input.cameraMovement }),
          updatedAt: now,
        });

        options.audit.record(
          {
            projectId: scene.projectId,
            actor: 'local_user',
            action: 'scene.updated',
            entityType: 'scene',
            entityId: sceneId,
            summary: 'Сцена обновлена',
            details: { fields: changedFields },
          },
          tx,
        );

        return next;
      });
    },

    async remove(sceneId: string): Promise<void> {
      try {
        await options.deletion.deleteScene(sceneId);
      } catch (error: unknown) {
        if (error instanceof DomainError) {
          throw error;
        }
        throw new DomainError('SCENE_DELETE_FAILED', { cause: error });
      }
    },

    linkCharacter(sceneId: string, characterId: string): void {
      withTransaction(options.client, (tx) => {
        const scene = requireScene(options.scenes, tx, sceneId);
        requireActiveProject(options.projects, tx, scene.projectId);

        const character = options.characters.findById(tx, characterId);
        if (character === null) {
          throw new DomainError('NOT_FOUND');
        }

        // Связь не пересекает границу проектов (ADR-033): персонаж другого
        // проекта не может попасть в сцену.
        if (character.projectId !== scene.projectId) {
          throw new DomainError('CROSS_PROJECT_REFERENCE');
        }

        const existing = options.sceneCharacters.find(tx, sceneId, characterId);
        if (existing !== null) {
          return;
        }

        options.sceneCharacters.insert(tx, {
          projectId: scene.projectId,
          sceneId,
          characterId,
          createdAt: options.clock.now(),
        });

        options.audit.record(
          {
            projectId: scene.projectId,
            actor: 'local_user',
            action: 'scene.character_linked',
            entityType: 'scene',
            entityId: sceneId,
            summary: 'Персонаж связан со сценой',
            details: { characterId },
          },
          tx,
        );
      });
    },

    listCharacters(sceneId: string): SceneCharacterResponse[] {
      return withTransaction(options.client, (tx) => {
        const scene = requireScene(options.scenes, tx, sceneId);
        requireReadableProject(options.projects, tx, scene.projectId);

        return options.sceneCharacters.listByScene(tx, sceneId).map((link) => ({
          characterId: link.characterId,
          characterName: options.characters.findById(tx, link.characterId)?.name ?? 'Персонаж',
        }));
      });
    },

    listCanonicalReferences(sceneId: string): SceneCanonicalReferenceResponse[] {
      return withTransaction(options.client, (tx) => {
        const scene = requireScene(options.scenes, tx, sceneId);
        requireReadableProject(options.projects, tx, scene.projectId);

        return options.sceneCanonicalReferences
          .listByScene(tx, sceneId)
          .map((link) => toCanonicalReferenceResponse(options, tx, link));
      });
    },

    bindCanonicalVersion(
      sceneId: string,
      input: SceneCanonicalReferenceCreateRequest,
    ): SceneCanonicalReferenceResponse {
      const now = options.clock.now();

      return withTransaction(options.client, (tx) => {
        const scene = requireScene(options.scenes, tx, sceneId);
        requireActiveProject(options.projects, tx, scene.projectId);

        const character = options.characters.findById(tx, input.characterId);
        if (character === null) {
          throw new DomainError('NOT_FOUND');
        }
        if (character.projectId !== scene.projectId) {
          throw new DomainError('CROSS_PROJECT_REFERENCE');
        }

        // Персонаж должен участвовать в сцене: иначе привязка не имеет смысла
        // и composite FK базы её всё равно отклонил бы.
        if (options.sceneCharacters.find(tx, sceneId, input.characterId) === null) {
          throw new DomainError('CANONICAL_REFERENCE_INVALID', {
            message: 'Персонаж не участвует в сцене: сначала свяжите его со сценой.',
            details: { sceneId, characterId: input.characterId, reason: 'character_not_in_scene' },
          });
        }

        const version = options.canonical.findVersionById(tx, input.versionId);
        if (version === null) {
          throw new DomainError('CANONICAL_VERSION_NOT_FOUND');
        }

        const asset = options.canonical.findAssetById(tx, version.canonicalAssetId);
        if (asset === null) {
          throw new DomainError('CANONICAL_VERSION_NOT_FOUND');
        }
        if (asset.projectId !== scene.projectId) {
          throw new DomainError('CROSS_PROJECT_REFERENCE');
        }
        if (asset.characterId !== input.characterId) {
          throw new DomainError('CANONICAL_REFERENCE_INVALID', {
            message: 'Канонический материал принадлежит другому персонажу.',
            details: {
              sceneId,
              characterId: input.characterId,
              versionId: input.versionId,
              reason: 'character_mismatch',
            },
          });
        }
        if (version.status !== 'approved') {
          throw new DomainError('CANONICAL_REFERENCE_INVALID', {
            message: 'Привязать можно только утверждённую версию канонического материала.',
            details: {
              sceneId,
              versionId: input.versionId,
              status: version.status,
              reason: 'version_not_approved',
            },
          });
        }

        const role = asset.kind;

        // Одна версия не может быть привязана к двум персонажам одной сцены.
        const conflict = options.sceneCanonicalReferences
          .listByScene(tx, sceneId)
          .find((link) => link.versionId === input.versionId && link.characterId !== input.characterId);
        if (conflict !== undefined) {
          throw new DomainError('CANONICAL_REFERENCE_INVALID', {
            message: 'Эта версия уже привязана к другому персонажу сцены.',
            details: {
              sceneId,
              versionId: input.versionId,
              characterId: conflict.characterId,
              reason: 'version_already_bound',
            },
          });
        }

        const existing = options.sceneCanonicalReferences.find(tx, sceneId, input.characterId, role);
        if (existing !== null) {
          if (existing.versionId === input.versionId) {
            return toCanonicalReferenceResponse(options, tx, existing);
          }
          options.sceneCanonicalReferences.delete(tx, sceneId, input.characterId, role);
        }

        options.sceneCanonicalReferences.insert(tx, {
          projectId: scene.projectId,
          sceneId,
          characterId: input.characterId,
          canonicalAssetId: asset.id,
          versionId: input.versionId,
          role,
          createdAt: now,
        });

        options.audit.record(
          {
            projectId: scene.projectId,
            actor: 'local_user',
            action: 'scene.canonical_reference.bound',
            entityType: 'scene',
            entityId: sceneId,
            summary: 'Сцена привязана к утверждённой канонической версии',
            details: {
              characterId: input.characterId,
              canonicalAssetId: asset.id,
              versionId: input.versionId,
              role,
              ...(existing === null ? {} : { replacedVersionId: existing.versionId }),
            },
          },
          tx,
        );

        const created = options.sceneCanonicalReferences.find(tx, sceneId, input.characterId, role);
        if (created === null) {
          throw new DomainError('INTERNAL_ERROR');
        }
        return toCanonicalReferenceResponse(options, tx, created);
      });
    },

    unbindCanonicalVersion(sceneId: string, characterId: string, role: string): void {
      const canonicalRole = parseCanonicalRole(role);

      withTransaction(options.client, (tx) => {
        const scene = requireScene(options.scenes, tx, sceneId);
        requireActiveProject(options.projects, tx, scene.projectId);

        const existing = options.sceneCanonicalReferences.find(tx, sceneId, characterId, canonicalRole);
        if (existing === null) {
          throw new DomainError('NOT_FOUND');
        }

        options.sceneCanonicalReferences.delete(tx, sceneId, characterId, canonicalRole);

        options.audit.record(
          {
            projectId: scene.projectId,
            actor: 'local_user',
            action: 'scene.canonical_reference.unbound',
            entityType: 'scene',
            entityId: sceneId,
            summary: 'Привязка сцены к канонической версии снята',
            details: {
              characterId,
              canonicalAssetId: existing.canonicalAssetId,
              versionId: existing.versionId,
              role: canonicalRole,
            },
          },
          tx,
        );
      });
    },
  };
}

/** Проверяет, что роль привязки входит в allowlist видов канонических материалов. */
function parseCanonicalRole(role: string): CanonicalKind {
  const match = CANONICAL_KIND_VALUES.find((value) => value === role);
  if (match === undefined) {
    throw new DomainError('DOMAIN_VALIDATION_FAILED', {
      details: {
        issues: [{ path: 'role', message: 'Неизвестный вид канонического материала.' }],
      },
    });
  }
  return match;
}

/** Преобразует строку привязки в ответ API. */
function toCanonicalReferenceResponse(
  options: SceneServiceOptions,
  executor: TransactionClient,
  link: {
    readonly projectId: string;
    readonly sceneId: string;
    readonly characterId: string;
    readonly canonicalAssetId: string;
    readonly versionId: string;
    readonly role: CanonicalKind;
    readonly createdAt: number;
  },
): SceneCanonicalReferenceResponse {
  const character = options.characters.findById(executor, link.characterId);
  const asset = options.canonical.findAssetById(executor, link.canonicalAssetId);
  const version = options.canonical.findVersionById(executor, link.versionId);
  if (version === null) {
    // Ссылка на версию защищена foreign key: отсутствие строки означает
    // повреждение хранилища, а не ошибку клиента.
    throw new DomainError('INTERNAL_ERROR');
  }

  return {
    projectId: link.projectId,
    sceneId: link.sceneId,
    characterId: link.characterId,
    characterName: character?.name ?? 'Персонаж',
    canonicalAssetId: link.canonicalAssetId,
    canonicalName: asset?.name ?? 'Канонический материал',
    versionId: link.versionId,
    versionNumber: version.versionNumber,
    role: link.role,
    status: version.status,
    createdAt: toIsoTimestamp(link.createdAt),
  };
}

/**
 * Запрещает клиенту трогать зарезервированный ключ композиции.
 *
 * Композиция сцены принадлежит доменному модулю `production`: общий `PATCH`
 * сцены не может её перезаписать.
 */
function assertMetadataDoesNotTouchComposition(metadata: Record<string, unknown>): void {
  if (COMPOSITION_METADATA_KEY in metadata) {
    throw new DomainError('DOMAIN_VALIDATION_FAILED', {
      message: 'Ключ композиции сцены зарезервирован модулем производства.',
      details: {
        issues: [
          {
            path: `metadata.${COMPOSITION_METADATA_KEY}`,
            message: 'Композиция сцены изменяется через /scenes/:id/composition.',
          },
        ],
      },
    });
  }
}

/**
 * Сливает пользовательские метаданные сцены с сохранением композиции.
 *
 * Пользовательские метаданные заменяются целиком (поведение не меняется), но
 * зарезервированный ключ `composition` переживает обновление: иначе обычная
 * правка заметок стирала бы постановку сцены.
 */
function mergeSceneMetadata(
  currentJson: string,
  incoming: Record<string, unknown>,
): Record<string, unknown> {
  const current = parseJsonObject(currentJson);
  const composition = current[COMPOSITION_METADATA_KEY];
  const merged: Record<string, unknown> = { ...incoming };
  if (composition !== undefined) {
    merged[COMPOSITION_METADATA_KEY] = composition;
  }
  return merged;
}

/** Проверяет, что порядковый номер свободен в эпизоде. */
function assertSortOrderIsFree(
  repository: SceneRepository,
  executor: Parameters<SceneRepository['listByEpisode']>[0],
  episodeId: string,
  sortOrder: number,
  ignoredSceneId: string | null,
): void {
  const conflict = repository
    .listByEpisode(executor, episodeId)
    .find((scene) => scene.sortOrder === sortOrder && scene.id !== ignoredSceneId);

  if (conflict !== undefined) {
    throw new DomainError('SCENE_ORDER_CONFLICT');
  }
}

/**
 * Определяет сценарий сцены.
 *
 * Явно переданный сценарий проверяется и принимается только в статусе
 * `draft`: утверждённая ревизия неизменна. Не переданный сценарий
 * определяется активным черновиком эпизода — сценарий покрывает эпизод
 * целиком, поэтому новая сцена попадает в него сама.
 */
function resolveScriptId(
  options: SceneServiceOptions,
  executor: TransactionClient,
  episode: { readonly projectId: string; readonly id: string },
  requested: string | null | undefined,
): string | null {
  if (requested === undefined) {
    const active = options.scripts.findActiveScriptByEpisode(executor, episode.id);
    return active !== null && active.status === 'draft' ? active.id : null;
  }
  if (requested === null) {
    return null;
  }
  assertScriptIsEditable(options, executor, episode, requested);
  return requested;
}

/**
 * Проверяет, что сцена привязывается к изменяемой ревизии сценария.
 *
 * Сценарий другого эпизода или проекта для сцены не существует, поэтому
 * отказ выглядит как «не найден», а утверждённая ревизия неизменна.
 */
function assertScriptIsEditable(
  options: SceneServiceOptions,
  executor: TransactionClient,
  episode: { readonly projectId: string; readonly id: string },
  scriptId: string,
): void {
  const script = options.scripts.findScriptById(executor, scriptId);
  if (script === null || script.episodeId !== episode.id) {
    throw new DomainError('EPISODE_SCRIPT_NOT_FOUND');
  }
  if (script.projectId !== episode.projectId) {
    throw new DomainError('CROSS_PROJECT_REFERENCE');
  }
  if (script.status !== 'draft') {
    throw new DomainError('EPISODE_SCRIPT_IMMUTABLE', {
      message: 'Сценарий утверждён или отправлен на проверку: создайте новую ревизию.',
      details: { scriptId, status: script.status },
    });
  }
}

/**
 * Проверяет локацию кадра.
 *
 * Локация — элемент каталога проекта: ссылка на локацию другого проекта
 * запрещена, а отсутствующая локация означает ошибку запроса.
 */
function resolveLocationId(
  options: SceneServiceOptions,
  executor: TransactionClient,
  projectId: string,
  requested: string | null | undefined,
): string | null {
  if (requested === undefined || requested === null) {
    return null;
  }
  const location = options.locations.findLocationById(executor, requested);
  if (location === null) {
    throw new DomainError('LOCATION_NOT_FOUND');
  }
  if (location.projectId !== projectId) {
    throw new DomainError('CROSS_PROJECT_REFERENCE');
  }
  return location.id;
}

/** Возвращает сцену или отказывает с `404`. */
function requireScene(
  repository: SceneRepository,
  executor: Parameters<SceneRepository['findById']>[0],
  sceneId: string,
): SceneRecord {
  const scene = repository.findById(executor, sceneId);
  if (scene === null) {
    throw new DomainError('NOT_FOUND');
  }
  return scene;
}

/** Возвращает эпизод или отказывает с `404`. */
function requireEpisode(
  repository: EpisodeRepository,
  executor: Parameters<EpisodeRepository['findById']>[0],
  episodeId: string,
): EpisodeRecord {
  const episode = repository.findById(executor, episodeId);
  if (episode === null) {
    throw new DomainError('NOT_FOUND');
  }
  return episode;
}

/** Преобразует строку сцены в ответ API. */
export function toSceneResponse(scene: SceneRecord): SceneResponse {
  return {
    id: scene.id,
    projectId: scene.projectId,
    episodeId: scene.episodeId,
    sortOrder: scene.sortOrder,
    title: scene.title,
    description: scene.description,
    durationSeconds: scene.durationSeconds,
    scriptText: scene.scriptText,
    readinessStatus: scene.readinessStatus,
    notes: scene.notes,
    metadata: parseJsonObject(scene.metadataJson),
    scriptId: scene.scriptId,
    heading: scene.heading,
    locationId: scene.locationId,
    shotType: scene.shotType,
    cameraMovement: scene.cameraMovement,
    createdAt: toIsoTimestamp(scene.createdAt),
    updatedAt: toIsoTimestamp(scene.updatedAt),
  };
}

/** Разбирает JSON-объект сцены. */
function parseJsonObject(json: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(json);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new DomainError('INTERNAL_ERROR');
  }
  return parsed as Record<string, unknown>;
}
