/**
 * Сервис производственного профиля персонажа.
 *
 * Профиль отвечает на вопрос «из чего собран персонаж и как он движется»:
 * части тела со ссылками на материалы, кости рига, позы и голос. Это первая
 * сущность, которая превращает плоский рисунок персонажа в собираемого
 * анимационного героя.
 *
 * Ключевые правила (ADR-060):
 *
 * 1. версия профиля неизменяема после отправки на утверждение: правка доступна
 *    только черновику;
 * 2. не более одной утверждённой версии: partial unique index
 *    `uq_character_profile_one_approved` держит это свойство в самой БД;
 * 3. утверждение выполняется в одной транзакции в порядке archive-old →
 *    approve-new;
 * 4. версия, привязанная к сцене, не архивируется: сцена помнит точную
 *    версию, и молчаливый архив оставил бы её без персонажа;
 * 5. документ проверяется доменом: циклы костей, чужие материалы, отсутствие
 *    частей — отказ `CHARACTER_PROFILE_INVALID`.
 */
import { randomUUID } from 'node:crypto';

import type {
  CharacterProductionProfileResponse,
  CharacterProfileDocument,
  CharacterProfileVersionActionResponse,
  CharacterProfileVersionCreateRequest,
  CharacterProfileVersionResponse,
  SceneCharacterProfileReferenceCreateRequest,
  SceneCharacterProfileReferenceResponse,
} from '@mig-studio/contracts';
import { characterProfileDocumentSchema } from '@mig-studio/contracts';
import { withTransaction, type DatabaseClient, type TransactionClient } from '@mig-studio/database';
import { createEmptyCharacterProfileDocument } from '@mig-studio/shared';

import type { Clock } from '../../infrastructure/clock.js';
import { toIsoTimestamp } from '../../infrastructure/clock.js';
import { DomainError } from '../domain-error.js';
import type { AuditModule } from '../audit/audit-module.js';
import type { AssetRepository } from '../assets/asset-repository.js';
import type { VoiceModelRepository } from '../integrations/voice-model-repository.js';
import { requireActiveProject, requireReadableProject } from '../projects/project-access.js';
import type { ProjectStatusReader } from '../projects/project-repository.js';
import type { CharacterStatusReader } from './character-repository.js';
import {
  validateCharacterProfileDocument,
  type CharacterProfileDocumentScope,
} from './character-production-document.js';
import type {
  CharacterProductionProfileRecord,
  CharacterProductionProfileVersionRecord,
  CharacterProductionRepository,
  SceneCharacterProfileReferenceRecord,
} from './character-production-repository.js';

/** Актор локальной студии: отдельный пользователь в студии не предусмотрен. */
const LOCAL_ACTOR = 'local_user';

/** Имя персонажа, если строка персонажа не найдена: ответ остаётся корректным. */
const DEFAULT_CHARACTER_NAME = 'Персонаж';

/** Узкий порт чтения сцены: сервису профиля достаточно проекта сцены. */
export interface CharacterProductionSceneReader {
  /** Возвращает сцену или `null`. */
  findById(
    executor: TransactionClient,
    sceneId: string,
  ): { readonly id: string; readonly projectId: string } | null;
}

/** Узкий порт чтения состава персонажей сцены. */
export interface CharacterProductionSceneCharacterReader {
  /** Возвращает связь сцены с персонажем или `null`. */
  find(
    executor: TransactionClient,
    sceneId: string,
    characterId: string,
  ): { readonly projectId: string; readonly sceneId: string; readonly characterId: string } | null;
}

/** Зависимости сервиса производственного профиля. */
export interface CharacterProductionServiceOptions {
  readonly client: DatabaseClient;
  readonly profiles: CharacterProductionRepository;
  readonly characters: CharacterStatusReader;
  readonly assets: AssetRepository;
  readonly voices: VoiceModelRepository;
  readonly scenes: CharacterProductionSceneReader;
  readonly sceneCharacters: CharacterProductionSceneCharacterReader;
  readonly projects: ProjectStatusReader;
  readonly audit: AuditModule;
  readonly clock: Clock;
  /** Подменяемый генератор идентификатора для детерминированных тестов. */
  readonly generateId?: () => string;
}

/** Сервис производственного профиля персонажа. */
export interface CharacterProductionService {
  /** Возвращает профиль персонажа с историей версий. */
  getProfile(characterId: string): CharacterProductionProfileResponse;
  /** Создаёт черновик версии профиля; профиль создаётся при первом обращении. */
  createVersion(
    characterId: string,
    input: CharacterProfileVersionCreateRequest,
  ): CharacterProductionProfileResponse;
  /** Возвращает версию профиля с её документом. */
  getVersion(characterId: string, versionId: string): CharacterProfileVersionResponse;
  /** Сохраняет документ черновика. */
  updateVersion(
    characterId: string,
    versionId: string,
    document: CharacterProfileDocument,
  ): CharacterProfileVersionResponse;
  /** Отправляет черновик на проверку. */
  submitVersion(characterId: string, versionId: string): CharacterProfileVersionActionResponse;
  /** Утверждает версию, вытесняя прежнюю утверждённую. */
  approveVersion(characterId: string, versionId: string): CharacterProfileVersionActionResponse;
  /** Архивирует версию. */
  archiveVersion(characterId: string, versionId: string): CharacterProfileVersionActionResponse;
  /** Возвращает привязки персонажей сцены к версиям профиля. */
  listSceneReferences(sceneId: string): SceneCharacterProfileReferenceResponse[];
  /** Привязывает персонажа сцены к утверждённой версии профиля. */
  bindSceneVersion(
    sceneId: string,
    characterId: string,
    input: SceneCharacterProfileReferenceCreateRequest,
  ): SceneCharacterProfileReferenceResponse;
  /** Снимает привязку персонажа сцены к версии профиля. */
  unbindSceneVersion(sceneId: string, characterId: string): void;
}

/** Персонаж вместе с его производственным профилем. */
interface ProfileContext {
  /** Персонаж проекта. */
  readonly character: {
    readonly id: string;
    readonly projectId: string;
    readonly name: string;
  };
  /** Профиль персонажа. */
  readonly profile: CharacterProductionProfileRecord;
}

/** Создаёт сервис производственного профиля. */
export function createCharacterProductionService(
  options: CharacterProductionServiceOptions,
): CharacterProductionService {
  const generateId = options.generateId ?? randomUUID;

  /** Возвращает персонажа проекта или отказывает. */
  function requireCharacter(
    executor: TransactionClient,
    characterId: string,
  ): { readonly id: string; readonly projectId: string; readonly name: string } {
    const character = options.characters.findById(executor, characterId);
    if (character === null) {
      throw new DomainError('NOT_FOUND');
    }
    return character;
  }

  /** Возвращает профиль персонажа или отказывает. */
  function requireProfile(
    executor: TransactionClient,
    characterId: string,
  ): ProfileContext {
    const character = requireCharacter(executor, characterId);
    requireReadableProject(options.projects, executor, character.projectId);

    const profile = options.profiles.findProfileByCharacter(
      executor,
      character.projectId,
      character.id,
    );
    if (profile === null) {
      throw new DomainError('CHARACTER_PROFILE_NOT_FOUND', {
        message: 'У персонажа нет производственного профиля.',
        details: { characterId },
      });
    }

    return { character, profile };
  }

  /** Возвращает версию профиля или отказывает. */
  function requireVersion(
    executor: TransactionClient,
    profile: CharacterProductionProfileRecord,
    versionId: string,
  ): CharacterProductionProfileVersionRecord {
    const version = options.profiles.findVersionById(executor, versionId);
    if (version === null || version.profileId !== profile.id) {
      throw new DomainError('CHARACTER_PROFILE_NOT_FOUND', {
        message: 'Версия производственного профиля не найдена.',
        details: { versionId },
      });
    }
    return version;
  }

  /** Разбирает сохранённый документ версии. */
  function parseDocument(documentJson: string): CharacterProfileDocument {
    let parsed: unknown;
    try {
      parsed = JSON.parse(documentJson) as unknown;
    } catch (error: unknown) {
      throw new DomainError('INTERNAL_ERROR', { cause: error });
    }

    const result = characterProfileDocumentSchema.safeParse(parsed);
    if (!result.success) {
      // Документ записан сервером по той же схеме: расхождение означает
      // повреждение хранилища, а не ошибку клиента.
      throw new DomainError('INTERNAL_ERROR');
    }
    return result.data;
  }

  /** Собирает данные для проверки документа профиля. */
  function buildDocumentScope(
    executor: TransactionClient,
    projectId: string,
    document: CharacterProfileDocument,
  ): CharacterProfileDocumentScope {
    const assetIds = [...new Set(document.parts.map((part) => part.assetId))];
    const assets = new Map(
      options.assets.findByIds(executor, assetIds).map((asset) => [
        asset.id,
        {
          id: asset.id,
          projectId: asset.projectId,
          mimeType: asset.mimeType,
          status: asset.status,
        },
      ]),
    );

    const voices = new Map(
      options.voices.list(executor, { projectId, includeGlobal: true }).map((voice) => [
        voice.id,
        { id: voice.id, projectId: voice.projectId, status: voice.status },
      ]),
    );

    return { projectId, assets, voices };
  }

  /** Проверяет документ профиля по доменным правилам. */
  function assertDocumentIsValid(
    executor: TransactionClient,
    projectId: string,
    document: CharacterProfileDocument,
  ): void {
    validateCharacterProfileDocument(document, buildDocumentScope(executor, projectId, document));
  }

  /** Преобразует строку версии в ответ API. */
  function toVersionResponse(
    version: CharacterProductionProfileVersionRecord,
  ): CharacterProfileVersionResponse {
    return {
      id: version.id,
      profileId: version.profileId,
      versionNumber: version.versionNumber,
      status: version.status,
      document: parseDocument(version.documentJson),
      createdBy: version.createdBy,
      createdAt: toIsoTimestamp(version.createdAt),
      submittedAt: version.submittedAt === null ? null : toIsoTimestamp(version.submittedAt),
      approvedAt: version.approvedAt === null ? null : toIsoTimestamp(version.approvedAt),
      archivedAt: version.archivedAt === null ? null : toIsoTimestamp(version.archivedAt),
    };
  }

  /** Собирает ответ профиля вместе с историей версий. */
  function buildProfileResponse(
    executor: TransactionClient,
    profile: CharacterProductionProfileRecord,
    characterName: string,
  ): CharacterProductionProfileResponse {
    const versions = options.profiles.listVersionsByProfile(executor, profile.id);

    return {
      id: profile.id,
      projectId: profile.projectId,
      characterId: profile.characterId,
      characterName,
      approvedVersionId: versions.find((version) => version.status === 'approved')?.id ?? null,
      versions: versions.map(toVersionResponse),
      createdAt: toIsoTimestamp(profile.createdAt),
      updatedAt: toIsoTimestamp(profile.updatedAt),
    };
  }

  return {
    getProfile(characterId: string): CharacterProductionProfileResponse {
      return withTransaction(options.client, (tx) => {
        const { character, profile } = requireProfile(tx, characterId);
        return buildProfileResponse(tx, profile, character.name);
      });
    },

    createVersion(
      characterId: string,
      input: CharacterProfileVersionCreateRequest,
    ): CharacterProductionProfileResponse {
      const now = options.clock.now();

      return withTransaction(options.client, (tx) => {
        const character = requireCharacter(tx, characterId);
        requireActiveProject(options.projects, tx, character.projectId);

        let profile = options.profiles.findProfileByCharacter(
          tx,
          character.projectId,
          character.id,
        );

        if (profile === null) {
          profile = {
            id: generateId(),
            projectId: character.projectId,
            characterId: character.id,
            createdAt: now,
            updatedAt: now,
          };
          options.profiles.insertProfile(tx, profile);
        }

        // Новый черновик продолжает предыдущую работу: без утверждённой версии
        // документ пустой, иначе — копия утверждённого.
        const approved = options.profiles.findApprovedVersion(tx, profile.id);
        const copyApproved = input.copyApproved !== false;
        const document =
          copyApproved && approved !== null
            ? parseDocument(approved.documentJson)
            : createEmptyCharacterProfileDocument();

        const versionId = generateId();
        options.profiles.insertVersion(tx, {
          id: versionId,
          profileId: profile.id,
          versionNumber: options.profiles.nextVersionNumber(tx, profile.id),
          documentJson: JSON.stringify(document),
          status: 'draft',
          createdBy: LOCAL_ACTOR,
          createdAt: now,
          submittedAt: null,
          approvedAt: null,
          archivedAt: null,
        });

        options.profiles.touchProfile(tx, profile.id, now);

        options.audit.record(
          {
            projectId: profile.projectId,
            actor: LOCAL_ACTOR,
            action: 'character_profile.version.created',
            entityType: 'character',
            entityId: versionId,
            summary: 'Создана версия производственного профиля персонажа',
            details: {
              profileId: profile.id,
              characterId: character.id,
              copiedFromApproved: copyApproved && approved !== null,
            },
          },
          tx,
        );

        const current = options.profiles.findProfileById(tx, profile.id);
        if (current === null) {
          throw new DomainError('INTERNAL_ERROR');
        }
        return buildProfileResponse(tx, current, character.name);
      });
    },

    getVersion(characterId: string, versionId: string): CharacterProfileVersionResponse {
      return withTransaction(options.client, (tx) => {
        const { profile } = requireProfile(tx, characterId);
        return toVersionResponse(requireVersion(tx, profile, versionId));
      });
    },

    updateVersion(
      characterId: string,
      versionId: string,
      document: CharacterProfileDocument,
    ): CharacterProfileVersionResponse {
      const now = options.clock.now();

      return withTransaction(options.client, (tx) => {
        const { profile } = requireProfile(tx, characterId);
        const version = requireVersion(tx, profile, versionId);

        if (version.status !== 'draft') {
          throw new DomainError('CHARACTER_PROFILE_VERSION_IMMUTABLE', {
            message: 'Изменить можно только черновик версии профиля.',
            details: { versionId, status: version.status },
          });
        }

        assertDocumentIsValid(tx, profile.projectId, document);

        const changed = options.profiles.updateVersionDocument(
          tx,
          versionId,
          JSON.stringify(document),
        );
        if (!changed) {
          throw new DomainError('CHARACTER_PROFILE_VERSION_IMMUTABLE', {
            message: 'Состояние версии изменилось параллельной операцией.',
            details: { versionId },
          });
        }

        options.profiles.touchProfile(tx, profile.id, now);

        options.audit.record(
          {
            projectId: profile.projectId,
            actor: LOCAL_ACTOR,
            action: 'character_profile.version.updated',
            entityType: 'character',
            entityId: versionId,
            summary: 'Документ производственного профиля изменён',
            details: {
              profileId: profile.id,
              parts: document.parts.length,
              bones: document.bones.length,
              poses: document.poses.length,
            },
          },
          tx,
        );

        return toVersionResponse(requireVersion(tx, profile, versionId));
      });
    },

    submitVersion(
      characterId: string,
      versionId: string,
    ): CharacterProfileVersionActionResponse {
      const now = options.clock.now();

      return withTransaction(options.client, (tx) => {
        const { profile } = requireProfile(tx, characterId);
        const version = requireVersion(tx, profile, versionId);

        if (version.status !== 'draft') {
          throw new DomainError('CHARACTER_PROFILE_NOT_APPROVABLE', {
            message: 'Отправить на проверку можно только черновик.',
            details: { versionId, status: version.status },
          });
        }

        assertDocumentIsValid(tx, profile.projectId, parseDocument(version.documentJson));

        const changed = options.profiles.updateVersionStatus(
          tx,
          versionId,
          'draft',
          'pending_approval',
          { submittedAt: now },
        );
        if (!changed) {
          throw new DomainError('CHARACTER_PROFILE_NOT_APPROVABLE', {
            message: 'Состояние версии изменилось параллельной операцией.',
            details: { versionId },
          });
        }

        options.audit.record(
          {
            projectId: profile.projectId,
            actor: LOCAL_ACTOR,
            action: 'character_profile.version.submitted',
            entityType: 'character',
            entityId: versionId,
            summary: 'Версия производственного профиля отправлена на проверку',
            details: { profileId: profile.id, versionNumber: version.versionNumber },
          },
          tx,
        );

        return {
          profileId: profile.id,
          versionId,
          status: 'pending_approval',
          archivedVersionId: null,
        };
      });
    },

    approveVersion(
      characterId: string,
      versionId: string,
    ): CharacterProfileVersionActionResponse {
      const now = options.clock.now();

      return withTransaction(options.client, (tx) => {
        const { profile } = requireProfile(tx, characterId);
        const version = requireVersion(tx, profile, versionId);

        if (version.status === 'approved' || version.status === 'archived') {
          throw new DomainError('CHARACTER_PROFILE_NOT_APPROVABLE', {
            message: 'Утвердить можно только версию, отправленную на проверку.',
            details: { versionId, status: version.status },
          });
        }

        const document = parseDocument(version.documentJson);
        assertDocumentIsValid(tx, profile.projectId, document);

        // Профиль без частей не производственный: утверждать его нельзя.
        if (document.parts.length === 0) {
          throw new DomainError('CHARACTER_PROFILE_INVALID', {
            message: 'Утвердить профиль без частей нельзя: добавьте части персонажа.',
            details: {
              issues: [{ path: 'parts', message: 'Профиль не содержит ни одной части.' }],
            },
          });
        }

        const previousApproved = options.profiles.findApprovedVersion(tx, profile.id);

        // Прежняя утверждённая версия используется сценой: архивировать её нельзя,
        // иначе сцена останется без персонажа. Сначала переведите сцену.
        if (previousApproved !== null) {
          const usage = options.profiles.countReferencesByVersion(tx, previousApproved.id);
          if (usage > 0) {
            throw new DomainError('CHARACTER_PROFILE_IN_USE', {
              message:
                'Утверждённая версия используется в сцене: сначала переведите сцену на другую версию или снимите привязку.',
              details: { versionId: previousApproved.id, sceneReferences: usage },
            });
          }
        }

        // Порядок archive-old → approve-new обязателен: SQLite проверяет
        // partial unique index после каждого UPDATE.
        if (previousApproved !== null) {
          const archived = options.profiles.updateVersionStatus(
            tx,
            previousApproved.id,
            'approved',
            'archived',
            { archivedAt: now },
          );
          if (!archived) {
            throw new DomainError('CHARACTER_PROFILE_NOT_APPROVABLE', {
              message: 'Состояние утверждённой версии изменилось параллельной операцией.',
              details: { versionId: previousApproved.id },
            });
          }

          options.audit.record(
            {
              projectId: profile.projectId,
              actor: LOCAL_ACTOR,
              action: 'character_profile.version.archived',
              entityType: 'character',
              entityId: previousApproved.id,
              summary: 'Прежняя версия производственного профиля архивирована',
              details: {
                profileId: profile.id,
                versionNumber: previousApproved.versionNumber,
                supersededByVersionId: versionId,
              },
            },
            tx,
          );
        }

        // Черновик перед утверждением проходит отправку на проверку.
        if (version.status === 'draft') {
          const submitted = options.profiles.updateVersionStatus(
            tx,
            versionId,
            'draft',
            'pending_approval',
            { submittedAt: now },
          );
          if (!submitted) {
            throw new DomainError('CHARACTER_PROFILE_NOT_APPROVABLE', {
              message: 'Состояние версии изменилось параллельной операцией.',
              details: { versionId },
            });
          }
        }

        let approved = false;
        try {
          approved = options.profiles.updateVersionStatus(
            tx,
            versionId,
            'pending_approval',
            'approved',
            { approvedAt: now },
          );
        } catch (error: unknown) {
          if (isUniqueConstraintError(error)) {
            throw new DomainError('CHARACTER_PROFILE_NOT_APPROVABLE', {
              message: 'Параллельное утверждение уже заняло единственную активную версию.',
              details: { versionId },
              cause: error,
            });
          }
          throw error;
        }

        if (!approved) {
          throw new DomainError('CHARACTER_PROFILE_NOT_APPROVABLE', {
            message: 'Состояние версии изменилось параллельной операцией.',
            details: { versionId },
          });
        }

        options.profiles.touchProfile(tx, profile.id, now);

        options.audit.record(
          {
            projectId: profile.projectId,
            actor: LOCAL_ACTOR,
            action: 'character_profile.version.approved',
            entityType: 'character',
            entityId: versionId,
            summary: 'Версия производственного профиля утверждена',
            details: {
              profileId: profile.id,
              versionNumber: version.versionNumber,
              parts: document.parts.length,
              ...(previousApproved === null ? {} : { archivedVersionId: previousApproved.id }),
            },
          },
          tx,
        );

        return {
          profileId: profile.id,
          versionId,
          status: 'approved',
          archivedVersionId: previousApproved?.id ?? null,
        };
      });
    },

    archiveVersion(
      characterId: string,
      versionId: string,
    ): CharacterProfileVersionActionResponse {
      const now = options.clock.now();

      return withTransaction(options.client, (tx) => {
        const { profile } = requireProfile(tx, characterId);
        const version = requireVersion(tx, profile, versionId);

        if (version.status === 'archived') {
          throw new DomainError('CHARACTER_PROFILE_NOT_APPROVABLE', {
            message: 'Версия уже архивирована.',
            details: { versionId, status: version.status },
          });
        }

        const usage = options.profiles.countReferencesByVersion(tx, versionId);
        if (usage > 0) {
          throw new DomainError('CHARACTER_PROFILE_IN_USE', {
            message: 'Версия привязана к сцене: снимите привязку, затем архивируйте версию.',
            details: { versionId, sceneReferences: usage },
          });
        }

        const changed = options.profiles.updateVersionStatus(
          tx,
          versionId,
          version.status,
          'archived',
          { archivedAt: now },
        );
        if (!changed) {
          throw new DomainError('CHARACTER_PROFILE_NOT_APPROVABLE', {
            message: 'Состояние версии изменилось параллельной операцией.',
            details: { versionId },
          });
        }

        options.profiles.touchProfile(tx, profile.id, now);

        options.audit.record(
          {
            projectId: profile.projectId,
            actor: LOCAL_ACTOR,
            action: 'character_profile.version.archived',
            entityType: 'character',
            entityId: versionId,
            summary: 'Версия производственного профиля архивирована',
            details: { profileId: profile.id, versionNumber: version.versionNumber },
          },
          tx,
        );

        return {
          profileId: profile.id,
          versionId,
          status: 'archived',
          archivedVersionId: null,
        };
      });
    },

    listSceneReferences(sceneId: string): SceneCharacterProfileReferenceResponse[] {
      return withTransaction(options.client, (tx) => {
        const scene = requireScene(tx, sceneId);
        requireReadableProject(options.projects, tx, scene.projectId);

        return options.profiles
          .listReferencesByScene(tx, sceneId)
          .map((reference) => toSceneReferenceResponse(tx, reference));
      });
    },

    bindSceneVersion(
      sceneId: string,
      characterId: string,
      input: SceneCharacterProfileReferenceCreateRequest,
    ): SceneCharacterProfileReferenceResponse {
      const now = options.clock.now();

      return withTransaction(options.client, (tx) => {
        const scene = requireScene(tx, sceneId);
        requireActiveProject(options.projects, tx, scene.projectId);

        // Персонаж должен участвовать в сцене: иначе привязка не имеет смысла
        // и composite FK базы её всё равно отклонил бы.
        if (options.sceneCharacters.find(tx, sceneId, characterId) === null) {
          throw new DomainError('CHARACTER_PROFILE_INVALID', {
            message: 'Персонаж не участвует в сцене: сначала свяжите его со сценой.',
            details: { sceneId, characterId, reason: 'character_not_in_scene' },
          });
        }

        const version = options.profiles.findVersionById(tx, input.versionId);
        if (version === null) {
          throw new DomainError('CHARACTER_PROFILE_NOT_FOUND', {
            message: 'Версия производственного профиля не найдена.',
            details: { versionId: input.versionId },
          });
        }

        const profile = options.profiles.findProfileById(tx, version.profileId);
        if (profile === null) {
          throw new DomainError('CHARACTER_PROFILE_NOT_FOUND', {
            message: 'Производственный профиль не найден.',
            details: { versionId: input.versionId },
          });
        }

        if (profile.projectId !== scene.projectId) {
          throw new DomainError('CROSS_PROJECT_REFERENCE');
        }
        if (profile.characterId !== characterId) {
          throw new DomainError('CHARACTER_PROFILE_INVALID', {
            message: 'Профиль принадлежит другому персонажу.',
            details: {
              sceneId,
              characterId,
              versionId: input.versionId,
              reason: 'character_mismatch',
            },
          });
        }
        if (version.status !== 'approved') {
          throw new DomainError('CHARACTER_PROFILE_INVALID', {
            message: 'Привязать можно только утверждённую версию профиля.',
            details: {
              sceneId,
              versionId: input.versionId,
              status: version.status,
              reason: 'version_not_approved',
            },
          });
        }

        // Одна версия не может быть привязана к двум персонажам одной сцены.
        const conflict = options.profiles
          .listReferencesByScene(tx, sceneId)
          .find(
            (reference) =>
              reference.versionId === input.versionId && reference.characterId !== characterId,
          );
        if (conflict !== undefined) {
          throw new DomainError('CHARACTER_PROFILE_INVALID', {
            message: 'Эта версия уже привязана к другому персонажу сцены.',
            details: {
              sceneId,
              versionId: input.versionId,
              characterId: conflict.characterId,
              reason: 'version_already_bound',
            },
          });
        }

        const existing = options.profiles.findReference(tx, sceneId, characterId);
        if (existing !== null) {
          if (existing.versionId === input.versionId) {
            return toSceneReferenceResponse(tx, existing);
          }
          options.profiles.deleteReference(tx, sceneId, characterId);
        }

        options.profiles.insertReference(tx, {
          projectId: scene.projectId,
          sceneId,
          characterId,
          profileId: profile.id,
          versionId: input.versionId,
          createdAt: now,
        });

        options.audit.record(
          {
            projectId: scene.projectId,
            actor: LOCAL_ACTOR,
            action: 'scene.character_profile_reference.bound',
            entityType: 'scene',
            entityId: sceneId,
            summary: 'Сцена привязана к утверждённой версии производственного профиля',
            details: {
              characterId,
              profileId: profile.id,
              versionId: input.versionId,
              ...(existing === null ? {} : { replacedVersionId: existing.versionId }),
            },
          },
          tx,
        );

        const created = options.profiles.findReference(tx, sceneId, characterId);
        if (created === null) {
          throw new DomainError('INTERNAL_ERROR');
        }
        return toSceneReferenceResponse(tx, created);
      });
    },

    unbindSceneVersion(sceneId: string, characterId: string): void {
      withTransaction(options.client, (tx) => {
        const scene = requireScene(tx, sceneId);
        requireActiveProject(options.projects, tx, scene.projectId);

        const existing = options.profiles.findReference(tx, sceneId, characterId);
        if (existing === null) {
          throw new DomainError('NOT_FOUND');
        }

        options.profiles.deleteReference(tx, sceneId, characterId);

        options.audit.record(
          {
            projectId: scene.projectId,
            actor: LOCAL_ACTOR,
            action: 'scene.character_profile_reference.unbound',
            entityType: 'scene',
            entityId: sceneId,
            summary: 'Привязка сцены к версии производственного профиля снята',
            details: {
              characterId,
              profileId: existing.profileId,
              versionId: existing.versionId,
            },
          },
          tx,
        );
      });
    },
  };

  /** Возвращает сцену или отказывает с `404`. */
  function requireScene(
    executor: TransactionClient,
    sceneId: string,
  ): { readonly id: string; readonly projectId: string } {
    const scene = options.scenes.findById(executor, sceneId);
    if (scene === null) {
      throw new DomainError('NOT_FOUND');
    }
    return scene;
  }

  /** Преобразует строку привязки в ответ API. */
  function toSceneReferenceResponse(
    executor: TransactionClient,
    reference: SceneCharacterProfileReferenceRecord,
  ): SceneCharacterProfileReferenceResponse {
    const version = options.profiles.findVersionById(executor, reference.versionId);
    if (version === null) {
      // Ссылка на версию защищена foreign key: отсутствие строки означает
      // повреждение хранилища, а не ошибку клиента.
      throw new DomainError('INTERNAL_ERROR');
    }

    return {
      projectId: reference.projectId,
      sceneId: reference.sceneId,
      characterId: reference.characterId,
      characterName:
        options.characters.findById(executor, reference.characterId)?.name ??
        DEFAULT_CHARACTER_NAME,
      profileId: reference.profileId,
      versionId: reference.versionId,
      versionNumber: version.versionNumber,
      status: version.status,
      createdAt: toIsoTimestamp(reference.createdAt),
    };
  }
}

/** Определяет нарушение уникального индекса SQLite. */
function isUniqueConstraintError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }
  return error.message.includes('UNIQUE constraint failed');
}
