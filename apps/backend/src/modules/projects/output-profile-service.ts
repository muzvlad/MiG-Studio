/**
 * Сервис профилей выдачи.
 *
 * Профиль выдачи — проектная сущность (ADR-032). Правила, которые она
 * enforcing:
 *
 * - роль жёстко связана с соотношением сторон: `master` — только `16:9`,
 *   `adapted` — только `9:16` (ADR-044);
 * - растр профиля соответствует объявленному соотношению сторон;
 * - растр master-профиля совпадает с рабочим холстом `production_settings`;
 * - в проекте не бывает двух активных профилей одной роли.
 *
 * Ошибка записи профиля откатывает операцию целиком и возвращается как
 * `OUTPUT_PROFILE_WRITE_FAILED`: счётчик ревизии не может увеличиться при
 * незафиксированных значениях.
 */
import { randomUUID } from 'node:crypto';

import type {
  OutputProfileCreateRequest,
  OutputProfileResponse,
  OutputProfileUpdateRequest,
} from '@mig-studio/contracts';
import { reframePolicySchema, subtitleSettingsSchema } from '@mig-studio/contracts';
import { withTransaction, type DatabaseClient, type TransactionClient } from '@mig-studio/database';
import type {
  OutputProfileAspectRatio,
  OutputProfileRole,
} from '@mig-studio/shared';

import type { Clock } from '../../infrastructure/clock.js';
import { toIsoTimestamp } from '../../infrastructure/clock.js';
import { DomainError } from '../domain-error.js';
import type { AuditModule } from '../audit/audit-module.js';
import { requireActiveProject, requireReadableProject } from './project-access.js';
import type { OutputProfileRecord, OutputProfileRepository } from './output-profile-repository.js';
import type { ProductionSettingsRepository } from './production-settings-repository.js';
import type { ProjectStatusReader } from './project-repository.js';

/** Допустимое соотношение сторон для каждой роли (ADR-044). */
const ROLE_ASPECT_RATIO: Readonly<Record<OutputProfileRole, OutputProfileAspectRatio>> = {
  master: '16:9',
  adapted: '9:16',
};

/** Числитель и знаменатель сокращённого соотношения сторон. */
const ASPECT_RATIO_PARTS: Readonly<
  Record<OutputProfileAspectRatio, readonly [number, number]>
> = {
  '16:9': [16, 9],
  '9:16': [9, 16],
};

/** Зависимости сервиса профилей выдачи. */
export interface OutputProfileServiceOptions {
  readonly client: DatabaseClient;
  readonly outputProfiles: OutputProfileRepository;
  readonly productionSettings: ProductionSettingsRepository;
  readonly projects: ProjectStatusReader;
  /** Чтение ссылок эпизодов на роль профиля выдачи. */
  readonly episodeUsage: EpisodeProfileUsageReader;
  readonly audit: AuditModule;
  readonly clock: Clock;
  /** Подменяемый генератор идентификатора для детерминированных тестов. */
  readonly generateId?: () => string;
}

/**
 * Узкий порт чтения ссылок эпизодов на роль профиля выдачи.
 *
 * Эпизод хранит роль, а не идентификатор профиля: активный профиль роли в
 * проекте один, поэтому архивирование профиля ломает все эпизоды этой роли.
 * Порт объявлен в модуле проектов, реализация — в модуле эпизодов.
 */
export interface EpisodeProfileUsageReader {
  /** Возвращает число эпизодов проекта, ссылающихся на роль. */
  countEpisodesByProfileRole(
    executor: TransactionClient,
    projectId: string,
    role: string,
  ): number;
}

/** Сервис профилей выдачи. */
export interface OutputProfileService {
  /** Возвращает профили проекта. */
  list(projectId: string): OutputProfileResponse[];
  /** Возвращает профиль проекта. */
  get(projectId: string, profileId: string): OutputProfileResponse;
  /** Создаёт профиль выдачи. */
  create(projectId: string, input: OutputProfileCreateRequest): OutputProfileResponse;
  /** Изменяет профиль выдачи и увеличивает его ревизию. */
  update(
    projectId: string,
    profileId: string,
    input: OutputProfileUpdateRequest,
  ): OutputProfileResponse;
  /** Архивирует профиль выдачи, освобождая роль. */
  archive(projectId: string, profileId: string): OutputProfileResponse;
}

/** Создаёт сервис профилей выдачи. */
export function createOutputProfileService(
  options: OutputProfileServiceOptions,
): OutputProfileService {
  const generateId = options.generateId ?? randomUUID;

  /**
   * Выполняет изменяющую операцию профиля.
   *
   * Доменные отказы сохраняют свой код, а любой другой сбой (включая отказ
   * записи в БД) возвращается как `OUTPUT_PROFILE_WRITE_FAILED`: операция
   * откатывается целиком.
   */
  const write = <T>(operation: () => T): T => {
    try {
      return operation();
    } catch (error: unknown) {
      if (error instanceof DomainError) {
        throw error;
      }
      throw new DomainError('OUTPUT_PROFILE_WRITE_FAILED', { cause: error });
    }
  };

  return {
    list(projectId: string): OutputProfileResponse[] {
      return withTransaction(options.client, (tx) => {
        requireReadableProject(options.projects, tx, projectId);
        return options.outputProfiles.listByProject(tx, projectId).map(toOutputProfileResponse);
      });
    },

    get(projectId: string, profileId: string): OutputProfileResponse {
      return withTransaction(options.client, (tx) => {
        requireReadableProject(options.projects, tx, projectId);
        return toOutputProfileResponse(requireProfile(options.outputProfiles, tx, projectId, profileId));
      });
    },

    create(projectId: string, input: OutputProfileCreateRequest): OutputProfileResponse {
      const role = input.role;
      const aspectRatio = input.aspectRatio;
      assertRoleAspectRatio(role, aspectRatio);
      assertRasterMatchesAspectRatio(input.width, input.height, aspectRatio);
      const now = options.clock.now();

      return write(() =>
        withTransaction(options.client, (tx) => {
          requireActiveProject(options.projects, tx, projectId);
          assertMasterRaster(
            options.productionSettings,
            tx,
            projectId,
            role,
            input.width,
            input.height,
            aspectRatio,
          );

          const activeByRole = options.outputProfiles.findActiveByRole(tx, projectId, role);
          if (activeByRole !== null) {
            throw new DomainError('OUTPUT_PROFILE_ROLE_CONFLICT');
          }
          assertNameIsFree(options.outputProfiles, tx, projectId, input.name, null);

          const id = generateId();
          options.outputProfiles.insert(tx, {
            id,
            projectId,
            role,
            name: input.name,
            aspectRatio,
            width: input.width,
            height: input.height,
            exportContainer: input.exportContainer,
            codec: input.codec,
            bitrate: input.bitrate,
            subtitleSettingsJson: JSON.stringify(input.subtitleSettings),
            reframePolicyJson: JSON.stringify(input.reframePolicy),
            revision: 1,
            status: 'active',
            createdAt: now,
            updatedAt: now,
          });

          options.audit.record(
            {
              projectId,
              actor: 'local_user',
              action: 'output_profile.created',
              entityType: 'output_profile',
              entityId: id,
              summary: 'Профиль выдачи создан',
              details: { role },
            },
            tx,
          );

          return toOutputProfileResponse({
            id,
            projectId,
            role,
            name: input.name,
            aspectRatio,
            width: input.width,
            height: input.height,
            exportContainer: input.exportContainer,
            codec: input.codec,
            bitrate: input.bitrate,
            subtitleSettingsJson: JSON.stringify(input.subtitleSettings),
            reframePolicyJson: JSON.stringify(input.reframePolicy),
            revision: 1,
            status: 'active',
            createdAt: now,
            updatedAt: now,
          });
        }),
      );
    },

    update(
      projectId: string,
      profileId: string,
      input: OutputProfileUpdateRequest,
    ): OutputProfileResponse {
      const now = options.clock.now();

      return write(() =>
        withTransaction(options.client, (tx) => {
          requireActiveProject(options.projects, tx, projectId);
          const profile = requireProfile(options.outputProfiles, tx, projectId, profileId);

          const role = profile.role as OutputProfileRole;
          const aspectRatio = input.aspectRatio ?? profile.aspectRatio;
          const width = input.width ?? profile.width;
          const height = input.height ?? profile.height;

          assertRoleAspectRatio(role, aspectRatio);
          assertRasterMatchesAspectRatio(width, height, aspectRatio);
          assertMasterRaster(
            options.productionSettings,
            tx,
            projectId,
            role,
            width,
            height,
            aspectRatio,
          );

          if (input.name !== undefined && input.name !== profile.name) {
            assertNameIsFree(options.outputProfiles, tx, projectId, input.name, profileId);
          }

          const revision = profile.revision + 1;

          options.outputProfiles.update(tx, profileId, {
            ...(input.name === undefined ? {} : { name: input.name }),
            ...(input.aspectRatio === undefined ? {} : { aspectRatio }),
            ...(input.width === undefined ? {} : { width }),
            ...(input.height === undefined ? {} : { height }),
            ...(input.exportContainer === undefined
              ? {}
              : { exportContainer: input.exportContainer }),
            ...(input.codec === undefined ? {} : { codec: input.codec }),
            ...(input.bitrate === undefined ? {} : { bitrate: input.bitrate }),
            ...(input.subtitleSettings === undefined
              ? {}
              : { subtitleSettingsJson: JSON.stringify(input.subtitleSettings) }),
            ...(input.reframePolicy === undefined
              ? {}
              : { reframePolicyJson: JSON.stringify(input.reframePolicy) }),
            revision,
            updatedAt: now,
          });

          options.audit.record(
            {
              projectId,
              actor: 'local_user',
              action: 'output_profile.updated',
              entityType: 'output_profile',
              entityId: profileId,
              summary: 'Профиль выдачи обновлён',
              details: { revision },
            },
            tx,
          );

          return toOutputProfileResponse({
            ...profile,
            ...(input.name === undefined ? {} : { name: input.name }),
            ...(input.aspectRatio === undefined ? {} : { aspectRatio }),
            ...(input.width === undefined ? {} : { width }),
            ...(input.height === undefined ? {} : { height }),
            ...(input.exportContainer === undefined
              ? {}
              : { exportContainer: input.exportContainer }),
            ...(input.codec === undefined ? {} : { codec: input.codec }),
            ...(input.bitrate === undefined ? {} : { bitrate: input.bitrate }),
            ...(input.subtitleSettings === undefined
              ? {}
              : { subtitleSettingsJson: JSON.stringify(input.subtitleSettings) }),
            ...(input.reframePolicy === undefined
              ? {}
              : { reframePolicyJson: JSON.stringify(input.reframePolicy) }),
            revision,
            updatedAt: now,
          });
        }),
      );
    },

    archive(projectId: string, profileId: string): OutputProfileResponse {
      const now = options.clock.now();

      return write(() =>
        withTransaction(options.client, (tx) => {
          requireActiveProject(options.projects, tx, projectId);
          const profile = requireProfile(options.outputProfiles, tx, projectId, profileId);
          if (profile.status === 'archived') {
            return toOutputProfileResponse(profile);
          }

          // Архивирование профиля, на который ссылается эпизод, оставляет
          // эпизод без активного профиля своей роли: правка эпизода и
          // постановка задачи перестают работать. Отказ понятнее поломки
          // (ADR-058).
          const usage = options.episodeUsage.countEpisodesByProfileRole(
            tx,
            projectId,
            profile.role,
          );
          if (usage > 0) {
            throw new DomainError('OUTPUT_PROFILE_IN_USE', {
              details: { profileId, role: profile.role, episodeCount: usage },
            });
          }

          options.outputProfiles.archive(tx, profileId, now);

          options.audit.record(
            {
              projectId,
              actor: 'local_user',
              action: 'output_profile.archived',
              entityType: 'output_profile',
              entityId: profileId,
              summary: 'Профиль выдачи архивирован',
              details: { role: profile.role },
            },
            tx,
          );

          return toOutputProfileResponse({ ...profile, status: 'archived', updatedAt: now });
        }),
      );
    },
  };
}

/**
 * Проверяет связь роли и соотношения сторон (ADR-044).
 *
 * Роль определяет единственное допустимое соотношение сторон, поэтому значение
 * вне allowlist'а отклоняется тем же кодом, что и несовпадение с ролью.
 */
function assertRoleAspectRatio(
  role: OutputProfileRole,
  aspectRatio: string,
): asserts aspectRatio is OutputProfileAspectRatio {
  if (aspectRatio !== ROLE_ASPECT_RATIO[role]) {
    throw new DomainError('OUTPUT_PROFILE_ASPECT_MISMATCH');
  }
}

/**
 * Проверяет, что растр соответствует объявленному соотношению сторон.
 *
 * Профиль хранит и соотношение сторон, и растр; расхождение между ними делает
 * профиль неисполнимым: адаптация кадрирует по одному, а выдаёт по другому.
 */
function assertRasterMatchesAspectRatio(
  width: number,
  height: number,
  aspectRatio: OutputProfileAspectRatio,
): void {
  const [numerator, denominator] = ASPECT_RATIO_PARTS[aspectRatio];
  const divisor = greatestCommonDivisor(width, height);
  if (width / divisor !== numerator || height / divisor !== denominator) {
    throw new DomainError('OUTPUT_PROFILE_ASPECT_MISMATCH');
  }
}

/** Наибольший общий делитель двух положительных чисел. */
function greatestCommonDivisor(first: number, second: number): number {
  let left = first;
  let right = second;
  while (right !== 0) {
    const remainder = left % right;
    left = right;
    right = remainder;
  }
  return left;
}

/**
 * Проверяет, что растр master-профиля совпадает с рабочим холстом.
 *
 * Для роли `adapted` сверяется только соотношение сторон: её растр — производная
 * величина от master-кадра, а не часть настроек производства.
 */
function assertMasterRaster(
  repository: ProductionSettingsRepository,
  executor: Parameters<ProductionSettingsRepository['findByProject']>[0],
  projectId: string,
  role: OutputProfileRole,
  width: number,
  height: number,
  aspectRatio: OutputProfileAspectRatio,
): void {
  if (role !== 'master') {
    return;
  }

  const settings = repository.findByProject(executor, projectId);
  if (settings === null) {
    throw new DomainError('NOT_FOUND');
  }

  if (
    width !== settings.masterWidth ||
    height !== settings.masterHeight ||
    aspectRatio !== settings.masterAspectRatio
  ) {
    throw new DomainError('OUTPUT_PROFILE_MASTER_MISMATCH');
  }
}

/** Проверяет, что имя активного профиля не занято. */
function assertNameIsFree(
  repository: OutputProfileRepository,
  executor: Parameters<OutputProfileRepository['listByProject']>[0],
  projectId: string,
  name: string,
  ignoredProfileId: string | null,
): void {
  const conflict = repository
    .listByProject(executor, projectId)
    .find(
      (profile) =>
        profile.status === 'active' &&
        profile.name === name &&
        profile.id !== ignoredProfileId,
    );

  if (conflict !== undefined) {
    throw new DomainError('OUTPUT_PROFILE_NAME_CONFLICT');
  }
}

/** Возвращает профиль проекта или отказывает с `404`. */
function requireProfile(
  repository: OutputProfileRepository,
  executor: Parameters<OutputProfileRepository['findById']>[0],
  projectId: string,
  profileId: string,
): OutputProfileRecord {
  const profile = repository.findById(executor, projectId, profileId);
  if (profile === null) {
    throw new DomainError('NOT_FOUND');
  }
  return profile;
}

/** Преобразует строку профиля в ответ API. */
export function toOutputProfileResponse(profile: {
  readonly id: string;
  readonly projectId: string;
  readonly role: string;
  readonly name: string;
  readonly aspectRatio: string;
  readonly width: number;
  readonly height: number;
  readonly exportContainer: string;
  readonly codec: string;
  readonly bitrate: string;
  readonly subtitleSettingsJson: string;
  readonly reframePolicyJson: string;
  readonly revision: number;
  readonly status: string;
  readonly createdAt: number;
  readonly updatedAt: number;
}): OutputProfileResponse {
  return {
    id: profile.id,
    projectId: profile.projectId,
    role: profile.role as OutputProfileResponse['role'],
    name: profile.name,
    aspectRatio: profile.aspectRatio as OutputProfileResponse['aspectRatio'],
    width: profile.width,
    height: profile.height,
    exportContainer: profile.exportContainer as OutputProfileResponse['exportContainer'],
    codec: profile.codec as OutputProfileResponse['codec'],
    bitrate: profile.bitrate,
    subtitleSettings: parseJson(profile.subtitleSettingsJson, subtitleSettingsSchema),
    reframePolicy: parseJson(profile.reframePolicyJson, reframePolicySchema),
    revision: profile.revision,
    status: profile.status as OutputProfileResponse['status'],
    createdAt: toIsoTimestamp(profile.createdAt),
    updatedAt: toIsoTimestamp(profile.updatedAt),
  };
}

/**
 * Разбирает JSON-часть профиля по схеме контракта.
 *
 * Данные записаны самим сервисом по схеме контракта, поэтому несоответствие
 * означает повреждение хранилища: это внутренняя ошибка, а не отказ клиента.
 */
function parseJson<T>(json: string, schema: { parse(value: unknown): T }): T {
  try {
    return schema.parse(JSON.parse(json));
  } catch (error: unknown) {
    throw new DomainError('INTERNAL_ERROR', { cause: error });
  }
}
