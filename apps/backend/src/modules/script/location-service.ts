/**
 * Сервис каталога локаций.
 *
 * Локация — переиспользуемое место действия проекта: «комната Геры» из первого
 * эпизода и из второго — одна и та же строка. Фон локации — ассет категории
 * `backgrounds`, поэтому ссылка на него проверяется доменом, а не только
 * внешним ключом базы.
 *
 * Правила (ADR-062):
 *
 * 1. правка доступна только в статусе `draft`: утверждённая локация — часть
 *    основы производства и не меняется молча;
 * 2. имя уникально среди неархивированных локаций проекта;
 * 3. удаления нет: локация архивируется, чтобы история сцен сохраняла место
 *    действия;
 * 4. фон обязан быть ассетом того же проекта и категории `backgrounds`.
 */
import { randomUUID } from 'node:crypto';

import type {
  LocationCreateRequest,
  LocationResponse,
  LocationUpdateRequest,
} from '@mig-studio/contracts';
import { withTransaction, type DatabaseClient, type TransactionClient } from '@mig-studio/database';
import type { AssetCategory, ApprovalStatus } from '@mig-studio/shared';

import type { Clock } from '../../infrastructure/clock.js';
import { toIsoTimestamp } from '../../infrastructure/clock.js';
import type { AuditModule } from '../audit/audit-module.js';
import { DomainError } from '../domain-error.js';
import { requireActiveProject, requireReadableProject } from '../projects/project-access.js';
import type { ProjectStatusReader } from '../projects/project-repository.js';
import type { LocationRecord, LocationRepository } from './location-repository.js';

/** Чтение ассетов для проверки фона локации. */
export interface LocationAssetReader {
  /** Возвращает ассет или `null`. */
  findById(
    executor: TransactionClient,
    assetId: string,
  ): {
    readonly id: string;
    readonly projectId: string;
    readonly category: AssetCategory;
    readonly status: ApprovalStatus;
  } | null;
}

/** Зависимости сервиса локаций. */
export interface LocationServiceOptions {
  readonly client: DatabaseClient;
  readonly locations: LocationRepository;
  readonly assets: LocationAssetReader;
  readonly projects: ProjectStatusReader;
  readonly audit: AuditModule;
  readonly clock: Clock;
  /** Подменяемый генератор идентификатора для детерминированных тестов. */
  readonly generateId?: () => string;
}

/** Сервис каталога локаций. */
export interface LocationService {
  /** Возвращает локации проекта. */
  listLocations(projectId: string): LocationResponse[];
  /** Возвращает локацию. */
  getLocation(projectId: string, locationId: string): LocationResponse;
  /** Создаёт локацию. */
  createLocation(projectId: string, input: LocationCreateRequest): LocationResponse;
  /** Обновляет локацию. */
  updateLocation(
    projectId: string,
    locationId: string,
    input: LocationUpdateRequest,
  ): LocationResponse;
  /** Утверждает локацию. */
  approveLocation(projectId: string, locationId: string): LocationResponse;
  /** Архивирует локацию. */
  archiveLocation(projectId: string, locationId: string): LocationResponse;
}

/** Создаёт сервис каталога локаций. */
export function createLocationService(options: LocationServiceOptions): LocationService {
  const generateId = options.generateId ?? randomUUID;

  /** Проверяет, что фон локации — ассет фонов того же проекта. */
  function assertBackgroundIsValid(
    executor: TransactionClient,
    projectId: string,
    assetId: string | null,
  ): void {
    if (assetId === null) {
      return;
    }
    const asset = options.assets.findById(executor, assetId);
    if (asset === null) {
      throw new DomainError('LOCATION_INVALID', {
        message: 'Фон локации не найден в каталоге материалов.',
        details: { backgroundAssetId: assetId, reason: 'asset_not_found' },
      });
    }
    if (asset.projectId !== projectId) {
      throw new DomainError('CROSS_PROJECT_REFERENCE');
    }
    if (asset.category !== 'backgrounds') {
      throw new DomainError('LOCATION_INVALID', {
        message: 'Фон локации должен быть материалом категории «фоны».',
        details: { backgroundAssetId: assetId, category: asset.category, reason: 'category_mismatch' },
      });
    }
    if (asset.status === 'archived') {
      throw new DomainError('LOCATION_INVALID', {
        message: 'Фон локации архивирован: выберите другой материал.',
        details: { backgroundAssetId: assetId, reason: 'asset_archived' },
      });
    }
  }

  /** Проверяет, что имя локации свободно. */
  function assertNameIsFree(
    executor: TransactionClient,
    projectId: string,
    name: string,
    ignoredLocationId: string | null,
  ): void {
    const existing = options.locations.findByName(executor, projectId, name);
    if (existing !== null && existing.id !== ignoredLocationId) {
      throw new DomainError('LOCATION_INVALID', {
        message: 'Локация с таким названием уже есть в проекте.',
        details: { name, reason: 'name_conflict' },
      });
    }
  }

  /** Возвращает локацию проекта или отказывает. */
  function requireLocation(
    executor: TransactionClient,
    projectId: string,
    locationId: string,
  ): LocationRecord {
    const location = options.locations.findById(executor, locationId);
    if (location === null || location.projectId !== projectId) {
      throw new DomainError('LOCATION_NOT_FOUND');
    }
    return location;
  }

  return {
    listLocations(projectId: string): LocationResponse[] {
      return withTransaction(options.client, (tx) => {
        requireReadableProject(options.projects, tx, projectId);
        return options.locations.listByProject(tx, projectId).map(toLocationResponse);
      });
    },

    getLocation(projectId: string, locationId: string): LocationResponse {
      return withTransaction(options.client, (tx) => {
        requireReadableProject(options.projects, tx, projectId);
        return toLocationResponse(requireLocation(tx, projectId, locationId));
      });
    },

    createLocation(projectId: string, input: LocationCreateRequest): LocationResponse {
      const now = options.clock.now();
      const locationId = generateId();

      return withTransaction(options.client, (tx) => {
        requireActiveProject(options.projects, tx, projectId);
        assertNameIsFree(tx, projectId, input.name, null);
        assertBackgroundIsValid(tx, projectId, input.backgroundAssetId ?? null);

        options.locations.insert(tx, {
          id: locationId,
          projectId,
          name: input.name,
          description: input.description ?? '',
          backgroundAssetId: input.backgroundAssetId ?? null,
          status: 'draft',
          createdAt: now,
          updatedAt: now,
        });

        options.audit.record(
          {
            projectId,
            actor: 'local_user',
            action: 'location.created',
            entityType: 'location',
            entityId: locationId,
            summary: 'Локация создана',
            details: { name: input.name },
          },
          tx,
        );

        const created = options.locations.findById(tx, locationId);
        if (created === null) {
          throw new DomainError('INTERNAL_ERROR');
        }
        return toLocationResponse(created);
      });
    },

    updateLocation(
      projectId: string,
      locationId: string,
      input: LocationUpdateRequest,
    ): LocationResponse {
      const now = options.clock.now();

      return withTransaction(options.client, (tx) => {
        requireActiveProject(options.projects, tx, projectId);
        const location = requireLocation(tx, projectId, locationId);

        if (location.status !== 'draft') {
          throw new DomainError('LOCATION_INVALID', {
            message: 'Изменить можно только черновик локации.',
            details: { locationId, status: location.status, reason: 'not_draft' },
          });
        }

        if (input.name !== undefined) {
          assertNameIsFree(tx, projectId, input.name, locationId);
        }
        if (input.backgroundAssetId !== undefined) {
          assertBackgroundIsValid(tx, projectId, input.backgroundAssetId);
        }

        options.locations.update(tx, locationId, {
          ...(input.name === undefined ? {} : { name: input.name }),
          ...(input.description === undefined ? {} : { description: input.description }),
          ...(input.backgroundAssetId === undefined
            ? {}
            : { backgroundAssetId: input.backgroundAssetId }),
          updatedAt: now,
        });

        options.audit.record(
          {
            projectId,
            actor: 'local_user',
            action: 'location.updated',
            entityType: 'location',
            entityId: locationId,
            summary: 'Локация обновлена',
            details: { fields: Object.keys(input) },
          },
          tx,
        );

        const updated = options.locations.findById(tx, locationId);
        if (updated === null) {
          throw new DomainError('INTERNAL_ERROR');
        }
        return toLocationResponse(updated);
      });
    },

    approveLocation(projectId: string, locationId: string): LocationResponse {
      const now = options.clock.now();

      return withTransaction(options.client, (tx) => {
        requireActiveProject(options.projects, tx, projectId);
        const location = requireLocation(tx, projectId, locationId);

        if (location.status !== 'draft') {
          throw new DomainError('LOCATION_INVALID', {
            message: 'Утвердить можно только черновик локации.',
            details: { locationId, status: location.status, reason: 'not_draft' },
          });
        }

        const changed = options.locations.updateStatus(tx, locationId, 'draft', 'approved', now);
        if (!changed) {
          throw new DomainError('LOCATION_INVALID', {
            details: { locationId, reason: 'status_changed' },
          });
        }

        options.audit.record(
          {
            projectId,
            actor: 'local_user',
            action: 'location.approved',
            entityType: 'location',
            entityId: locationId,
            summary: 'Локация утверждена',
          },
          tx,
        );

        const updated = options.locations.findById(tx, locationId);
        if (updated === null) {
          throw new DomainError('INTERNAL_ERROR');
        }
        return toLocationResponse(updated);
      });
    },

    archiveLocation(projectId: string, locationId: string): LocationResponse {
      const now = options.clock.now();

      return withTransaction(options.client, (tx) => {
        requireActiveProject(options.projects, tx, projectId);
        const location = requireLocation(tx, projectId, locationId);

        if (location.status === 'archived') {
          return toLocationResponse(location);
        }

        options.locations.updateStatus(tx, locationId, location.status, 'archived', now);

        options.audit.record(
          {
            projectId,
            actor: 'local_user',
            action: 'location.archived',
            entityType: 'location',
            entityId: locationId,
            summary: 'Локация архивирована',
          },
          tx,
        );

        const updated = options.locations.findById(tx, locationId);
        if (updated === null) {
          throw new DomainError('INTERNAL_ERROR');
        }
        return toLocationResponse(updated);
      });
    },
  };
}

/** Преобразует строку локации в ответ API. */
export function toLocationResponse(location: LocationRecord): LocationResponse {
  return {
    id: location.id,
    projectId: location.projectId,
    name: location.name,
    description: location.description,
    backgroundAssetId: location.backgroundAssetId,
    status: location.status,
    createdAt: toIsoTimestamp(location.createdAt),
    updatedAt: toIsoTimestamp(location.updatedAt),
  };
}
