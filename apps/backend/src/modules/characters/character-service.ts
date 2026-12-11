/**
 * Сервис персонажей.
 *
 * На этом этапе реализован только CRUD персонажей: канонические материалы и их
 * версии появляются на этапе 8 (`docs/IMPLEMENTATION_PLAN.md` §7.6, §7.10).
 */
import { randomUUID } from 'node:crypto';

import type {
  CharacterCreateRequest,
  CharacterResponse,
  CharacterUpdateRequest,
} from '@mig-studio/contracts';
import { withTransaction, type DatabaseClient } from '@mig-studio/database';

import type { Clock } from '../../infrastructure/clock.js';
import { toIsoTimestamp } from '../../infrastructure/clock.js';
import { DomainError } from '../domain-error.js';
import type { AuditModule } from '../audit/audit-module.js';
import { requireActiveProject, requireReadableProject } from '../projects/project-access.js';
import type { ProjectStatusReader } from '../projects/project-repository.js';
import type { CharacterRecord, CharacterRepository } from './character-repository.js';

/** Зависимости сервиса персонажей. */
export interface CharacterServiceOptions {
  readonly client: DatabaseClient;
  readonly characters: CharacterRepository;
  readonly projects: ProjectStatusReader;
  readonly audit: AuditModule;
  readonly clock: Clock;
  /** Подменяемый генератор идентификатора для детерминированных тестов. */
  readonly generateId?: () => string;
}

/** Сервис персонажей. */
export interface CharacterService {
  /** Возвращает персонажей проекта. */
  listByProject(projectId: string): CharacterResponse[];
  /** Возвращает персонажа. */
  get(characterId: string): CharacterResponse;
  /** Создаёт персонажа. */
  create(projectId: string, input: CharacterCreateRequest): CharacterResponse;
  /** Обновляет персонажа. */
  update(characterId: string, input: CharacterUpdateRequest): CharacterResponse;
}

/** Создаёт сервис персонажей. */
export function createCharacterService(options: CharacterServiceOptions): CharacterService {
  const generateId = options.generateId ?? randomUUID;

  return {
    listByProject(projectId: string): CharacterResponse[] {
      return withTransaction(options.client, (tx) => {
        requireReadableProject(options.projects, tx, projectId);
        return options.characters.listByProject(tx, projectId).map(toCharacterResponse);
      });
    },

    get(characterId: string): CharacterResponse {
      return withTransaction(options.client, (tx) => {
        const character = requireCharacter(options.characters, tx, characterId);
        requireReadableProject(options.projects, tx, character.projectId);
        return toCharacterResponse(character);
      });
    },

    create(projectId: string, input: CharacterCreateRequest): CharacterResponse {
      const now = options.clock.now();
      const characterId = generateId();

      return withTransaction(options.client, (tx) => {
        requireActiveProject(options.projects, tx, projectId);

        const sameName = options.characters.findByName(tx, projectId, input.name);
        if (sameName !== null) {
          throw new DomainError('CHARACTER_NAME_CONFLICT');
        }

        options.characters.insert(tx, {
          id: characterId,
          projectId,
          name: input.name,
          description: input.description ?? '',
          age: input.age ?? '',
          height: input.height ?? '',
          appearanceFeatures: input.appearanceFeatures ?? '',
          personalityFeatures: input.personalityFeatures ?? '',
          speechStyle: input.speechStyle ?? '',
          approvalStatus: input.approvalStatus ?? 'draft',
          additionalMetadataJson: JSON.stringify(input.additionalMetadata ?? {}),
          createdAt: now,
          updatedAt: now,
        });

        options.audit.record(
          {
            projectId,
            actor: 'local_user',
            action: 'character.created',
            entityType: 'character',
            entityId: characterId,
            summary: 'Персонаж создан',
          },
          tx,
        );

        return {
          id: characterId,
          projectId,
          name: input.name,
          description: input.description ?? '',
          age: input.age ?? '',
          height: input.height ?? '',
          appearanceFeatures: input.appearanceFeatures ?? '',
          personalityFeatures: input.personalityFeatures ?? '',
          speechStyle: input.speechStyle ?? '',
          approvalStatus: input.approvalStatus ?? 'draft',
          additionalMetadata: input.additionalMetadata ?? {},
          createdAt: toIsoTimestamp(now),
          updatedAt: toIsoTimestamp(now),
        };
      });
    },

    update(characterId: string, input: CharacterUpdateRequest): CharacterResponse {
      const now = options.clock.now();

      return withTransaction(options.client, (tx) => {
        const character = requireCharacter(options.characters, tx, characterId);
        requireActiveProject(options.projects, tx, character.projectId);

        if (input.name !== undefined && input.name !== character.name) {
          const sameName = options.characters.findByName(
            tx,
            character.projectId,
            input.name,
          );
          if (sameName !== null) {
            throw new DomainError('CHARACTER_NAME_CONFLICT');
          }
        }

        const changedFields: string[] = [];
        for (const field of [
          'name',
          'description',
          'age',
          'height',
          'appearanceFeatures',
          'personalityFeatures',
          'speechStyle',
          'approvalStatus',
          'additionalMetadata',
        ] as const) {
          if (input[field] !== undefined) {
            changedFields.push(field);
          }
        }

        options.characters.update(tx, characterId, {
          ...(input.name === undefined ? {} : { name: input.name }),
          ...(input.description === undefined ? {} : { description: input.description }),
          ...(input.age === undefined ? {} : { age: input.age }),
          ...(input.height === undefined ? {} : { height: input.height }),
          ...(input.appearanceFeatures === undefined
            ? {}
            : { appearanceFeatures: input.appearanceFeatures }),
          ...(input.personalityFeatures === undefined
            ? {}
            : { personalityFeatures: input.personalityFeatures }),
          ...(input.speechStyle === undefined ? {} : { speechStyle: input.speechStyle }),
          ...(input.approvalStatus === undefined
            ? {}
            : { approvalStatus: input.approvalStatus }),
          ...(input.additionalMetadata === undefined
            ? {}
            : { additionalMetadataJson: JSON.stringify(input.additionalMetadata) }),
          updatedAt: now,
        });

        options.audit.record(
          {
            projectId: character.projectId,
            actor: 'local_user',
            action: 'character.updated',
            entityType: 'character',
            entityId: characterId,
            summary: 'Персонаж обновлён',
            details: { fields: changedFields },
          },
          tx,
        );

        return {
          ...toCharacterResponse(character),
          ...(input.name === undefined ? {} : { name: input.name }),
          ...(input.description === undefined ? {} : { description: input.description }),
          ...(input.age === undefined ? {} : { age: input.age }),
          ...(input.height === undefined ? {} : { height: input.height }),
          ...(input.appearanceFeatures === undefined
            ? {}
            : { appearanceFeatures: input.appearanceFeatures }),
          ...(input.personalityFeatures === undefined
            ? {}
            : { personalityFeatures: input.personalityFeatures }),
          ...(input.speechStyle === undefined ? {} : { speechStyle: input.speechStyle }),
          ...(input.approvalStatus === undefined
            ? {}
            : { approvalStatus: input.approvalStatus }),
          ...(input.additionalMetadata === undefined
            ? {}
            : { additionalMetadata: input.additionalMetadata }),
          updatedAt: toIsoTimestamp(now),
        };
      });
    },
  };
}

/** Возвращает персонажа или отказывает с `404`. */
function requireCharacter(
  repository: CharacterRepository,
  executor: Parameters<CharacterRepository['findById']>[0],
  characterId: string,
): CharacterRecord {
  const character = repository.findById(executor, characterId);
  if (character === null) {
    throw new DomainError('NOT_FOUND');
  }
  return character;
}

/** Преобразует строку персонажа в ответ API. */
export function toCharacterResponse(character: CharacterRecord): CharacterResponse {
  return {
    id: character.id,
    projectId: character.projectId,
    name: character.name,
    description: character.description,
    age: character.age,
    height: character.height,
    appearanceFeatures: character.appearanceFeatures,
    personalityFeatures: character.personalityFeatures,
    speechStyle: character.speechStyle,
    approvalStatus: character.approvalStatus,
    additionalMetadata: parseJsonObject(character.additionalMetadataJson),
    createdAt: toIsoTimestamp(character.createdAt),
    updatedAt: toIsoTimestamp(character.updatedAt),
  };
}

/** Разбирает JSON-объект дополнительных данных персонажа. */
function parseJsonObject(json: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(json);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new DomainError('INTERNAL_ERROR');
  }
  return parsed as Record<string, unknown>;
}
