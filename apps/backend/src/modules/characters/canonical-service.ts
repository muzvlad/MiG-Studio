/**
 * Сервис канонического workflow.
 *
 * Канонический материал — отдельный уровень доверия поверх Asset Manager:
 * версия создаётся из конкретного ассета проекта, получает собственный файл в
 * canonical storage и проходит путь `draft → pending_approval → approved`.
 *
 * Ключевые правила (ADR-029, ADR-041, ADR-024):
 *
 * 1. версия неизменяема: checksum, MIME, размер и путь файла не меняются после
 *    создания, а перед утверждением checksum пересчитывается по файлу на диске;
 * 2. утверждение выполняется в одной транзакции в порядке archive-old → approve-new;
 * 3. `canonical_assets.status` пишет только триггер базы данных;
 * 4. две approved-версии невозможны: partial unique index `uq_canonical_one_approved`;
 * 5. история решений сохраняется в `audit_logs`, а файлы прежних версий остаются
 *    на месте.
 *
 * Файловые проверки выполняются вне транзакции: `withTransaction` принимает
 * синхронную операцию, поэтому хеширование внутри неё означало бы чтение файла
 * уже после commit. Порядок «проверки → запись» сохраняется: проверка файла
 * предшествует открытию транзакции записи, а предусловия повторно проверяются
 * внутри неё.
 */
import { randomUUID } from 'node:crypto';
import { dirname } from 'node:path';

import type {
  CanonicalAssetResponse,
  CanonicalVersionActionResponse,
  CanonicalVersionCreateRequest,
  CanonicalVersionDecisionRequest,
  CanonicalVersionResponse,
} from '@mig-studio/contracts';
import { withTransaction, type DatabaseClient, type TransactionClient } from '@mig-studio/database';
import {
  copyFileExclusive,
  hashFile,
  removeEmptyDirectoryTree,
  removeFile,
  resolveStoragePath,
} from '@mig-studio/media-core';
import type { ApprovalStatus } from '@mig-studio/shared';

import type { Clock } from '../../infrastructure/clock.js';
import type { AuditModule } from '../audit/audit-module.js';
import { DomainError } from '../domain-error.js';
import type { AssetRepository } from '../assets/asset-repository.js';
import type { ProjectStatusReader } from '../projects/project-repository.js';
import { requireActiveProject, requireReadableProject } from '../projects/project-access.js';
import type { CharacterRepository } from './character-repository.js';
import type {
  CanonicalAssetRecord,
  CanonicalRepository,
  CanonicalVersionRecord,
} from './canonical-repository.js';
import { canonicalVersionRelativePath } from './canonical-storage.js';

/** Актор локальной студии: отдельный пользователь в студии не предусмотрен. */
const LOCAL_ACTOR = 'local_user';

/** Имя персонажа, если строка персонажа не найдена: ответ остаётся корректным. */
const DEFAULT_CHARACTER_NAME = 'Персонаж';

/** Зависимости сервиса канонического workflow. */
export interface CanonicalServiceOptions {
  readonly client: DatabaseClient;
  readonly canonical: CanonicalRepository;
  readonly characters: CharacterRepository;
  readonly assets: AssetRepository;
  readonly projects: ProjectStatusReader;
  readonly audit: AuditModule;
  readonly clock: Clock;
  /** Корень storage: канонические файлы лежат внутри него. */
  readonly storageRoot: string;
  /** Подменяемый генератор идентификатора для детерминированных тестов. */
  readonly generateId?: () => string;
}

/** Сервис канонического workflow. */
export interface CanonicalService {
  /** Возвращает канонические материалы проекта с историей версий. */
  listByProject(projectId: string): CanonicalAssetResponse[];
  /** Возвращает канонический материал с историей версий. */
  get(canonicalAssetId: string): CanonicalAssetResponse;
  /** Создаёт версию канонического материала из ассета проекта. */
  createVersion(
    projectId: string,
    characterId: string,
    input: CanonicalVersionCreateRequest,
  ): Promise<CanonicalAssetResponse>;
  /** Отправляет версию на проверку. */
  submit(canonicalAssetId: string, versionId: string): CanonicalVersionActionResponse;
  /** Утверждает версию, вытесняя прежнюю approved-версию. */
  approve(
    canonicalAssetId: string,
    versionId: string,
    input: CanonicalVersionDecisionRequest,
  ): Promise<CanonicalVersionActionResponse>;
  /** Отклоняет версию: проверка отменяется, причина остаётся в истории. */
  reject(
    canonicalAssetId: string,
    versionId: string,
    input: CanonicalVersionDecisionRequest,
  ): CanonicalVersionActionResponse;
  /** Архивирует версию. */
  archive(canonicalAssetId: string, versionId: string): CanonicalVersionActionResponse;
  /** Восстанавливает архивированную версию в статус approved. */
  restore(
    canonicalAssetId: string,
    versionId: string,
  ): Promise<CanonicalVersionActionResponse>;
}

/** Создаёт сервис канонического workflow. */
export function createCanonicalService(options: CanonicalServiceOptions): CanonicalService {
  const generateId = options.generateId ?? randomUUID;

  /** Возвращает канонический материал или отказывает с `404`. */
  function requireCanonicalAsset(
    executor: TransactionClient,
    canonicalAssetId: string,
  ): CanonicalAssetRecord {
    const asset = options.canonical.findAssetById(executor, canonicalAssetId);
    if (asset === null) {
      throw new DomainError('CANONICAL_ASSET_NOT_FOUND');
    }
    return asset;
  }

  /** Возвращает версию канонического материала или отказывает с `404`. */
  function requireVersion(
    executor: TransactionClient,
    canonicalAssetId: string,
    versionId: string,
  ): CanonicalVersionRecord {
    const version = options.canonical.findVersionById(executor, versionId);
    if (version === null || version.canonicalAssetId !== canonicalAssetId) {
      throw new DomainError('CANONICAL_VERSION_NOT_FOUND');
    }
    return version;
  }

  /**
   * Данные для ответа по списку канонических материалов.
   *
   * Связанные данные читаются пачками: имена персонажей, версии материалов и
   * projection-строки. Число запросов не зависит от размера библиотеки.
   */
  interface CanonicalAssetsData {
    readonly characterNames: ReadonlyMap<string, string>;
    readonly versionsByAsset: ReadonlyMap<string, readonly CanonicalVersionRecord[]>;
    readonly assetIdsByVersion: ReadonlyMap<string, string>;
  }

  /** Читает связанные данные канонических материалов пачками. */
  function readAssetsData(
    executor: TransactionClient,
    assets: readonly CanonicalAssetRecord[],
  ): CanonicalAssetsData {
    const characterIds = [...new Set(assets.map((asset) => asset.characterId))];
    const characterNames = options.characters.findNamesByIds(executor, characterIds);

    const versionsByAsset = options.canonical.listVersionsByAssets(
      executor,
      assets.map((asset) => asset.id),
    );

    const versionIds = [...versionsByAsset.values()].flatMap((versions) =>
      versions.map((version) => version.id),
    );
    const assetIdsByVersion = options.assets.findIdsByCanonicalVersions(executor, versionIds);

    return { characterNames, versionsByAsset, assetIdsByVersion };
  }

  /** Собирает ответ канонического материала вместе с историей версий. */
  function buildResponse(
    asset: CanonicalAssetRecord,
    characterName: string,
    versions: readonly CanonicalVersionRecord[],
    assetIdsByVersion: ReadonlyMap<string, string>,
  ): CanonicalAssetResponse {
    const approvedVersionId = versions.find((version) => version.status === 'approved')?.id ?? null;

    return {
      id: asset.id,
      projectId: asset.projectId,
      characterId: asset.characterId,
      characterName,
      kind: asset.kind,
      name: asset.name,
      description: asset.description,
      status: asset.status,
      approvedVersionId,
      versions: versions.map((version) => toVersionResponse(version, assetIdsByVersion)),
      createdAt: toIso(asset.createdAt),
      updatedAt: toIso(asset.updatedAt),
    };
  }

  /** Преобразует строку версии в ответ API. */
  function toVersionResponse(
    version: CanonicalVersionRecord,
    assetIdsByVersion: ReadonlyMap<string, string>,
  ): CanonicalVersionResponse {
    const assetId = assetIdsByVersion.get(version.id);
    return {
      id: version.id,
      canonicalAssetId: version.canonicalAssetId,
      versionNumber: version.versionNumber,
      originalFilename: version.originalFilename,
      storedPath: version.storedPath,
      mimeType: version.mimeType,
      sizeBytes: version.sizeBytes,
      checksumSha256: version.checksumSha256,
      status: version.status,
      replacementReason: version.replacementReason,
      createdBy: version.createdBy,
      assetId: assetId ?? version.id,
      createdAt: toIso(version.createdAt),
      submittedAt: version.submittedAt === null ? null : toIso(version.submittedAt),
      approvedAt: version.approvedAt === null ? null : toIso(version.approvedAt),
      archivedAt: version.archivedAt === null ? null : toIso(version.archivedAt),
    };
  }

  /** Синхронизирует статус projection-строки каталога со статусом версии. */
  function syncProjectionStatus(
    executor: TransactionClient,
    version: CanonicalVersionRecord,
    status: ApprovalStatus,
    now: number,
  ): void {
    const assetId = options.assets.findIdByCanonicalVersion(executor, version.id);
    if (assetId === null) {
      return;
    }
    options.assets.update(executor, assetId, { status, updatedAt: now });
  }

  /** Проверяет файл версии: файл существует и его checksum совпадает. */
  async function assertVersionFileIsIntact(version: CanonicalVersionRecord): Promise<void> {
    const absolutePath = resolveStoragePath(options.storageRoot, version.storedPath);
    let checksum: string;
    try {
      checksum = await hashFile(absolutePath);
    } catch (error: unknown) {
      throw new DomainError('CANONICAL_FILE_MISSING', {
        message: 'Файл канонической версии отсутствует по ожидаемому пути.',
        details: { versionId: version.id },
        cause: error,
      });
    }

    if (checksum !== version.checksumSha256) {
      throw new DomainError('CANONICAL_CHECKSUM_MISMATCH', {
        message: 'Контрольная сумма файла канонической версии не совпадает с зафиксированной.',
        details: { versionId: version.id },
      });
    }
  }

  /**
   * Проверяет файл ассета-источника.
   *
   * Каноническая версия привязывается к конкретному содержимому ассета, поэтому
   * файл источника сверяется с checksum ассета в момент создания версии.
   */
  async function assertSourceFileIsIntact(
    assetId: string,
    storedPath: string,
    checksum: string,
  ): Promise<void> {
    const absolutePath = resolveStoragePath(options.storageRoot, storedPath);
    let actual: string;
    try {
      actual = await hashFile(absolutePath);
    } catch (error: unknown) {
      throw new DomainError('CANONICAL_FILE_MISSING', {
        message: 'Файл материала-источника отсутствует по ожидаемому пути.',
        details: { assetId },
        cause: error,
      });
    }

    if (actual !== checksum) {
      throw new DomainError('CANONICAL_CHECKSUM_MISMATCH', {
        message: 'Контрольная сумма файла материала не совпадает с зафиксированной в каталоге.',
        details: { assetId },
      });
    }
  }

  return {
    listByProject(projectId: string): CanonicalAssetResponse[] {
      return withTransaction(options.client, (tx) => {
        requireReadableProject(options.projects, tx, projectId);

        const assets = options.canonical.listAssetsByProject(tx, projectId);
        const data = readAssetsData(tx, assets);

        return assets.map((asset) =>
          buildResponse(
            asset,
            data.characterNames.get(asset.characterId) ?? DEFAULT_CHARACTER_NAME,
            data.versionsByAsset.get(asset.id) ?? [],
            data.assetIdsByVersion,
          ),
        );
      });
    },

    get(canonicalAssetId: string): CanonicalAssetResponse {
      return withTransaction(options.client, (tx) => {
        const asset = requireCanonicalAsset(tx, canonicalAssetId);
        requireReadableProject(options.projects, tx, asset.projectId);
        const data = readAssetsData(tx, [asset]);

        return buildResponse(
          asset,
          data.characterNames.get(asset.characterId) ?? DEFAULT_CHARACTER_NAME,
          data.versionsByAsset.get(asset.id) ?? [],
          data.assetIdsByVersion,
        );
      });
    },

    async createVersion(
      projectId: string,
      characterId: string,
      input: CanonicalVersionCreateRequest,
    ): Promise<CanonicalAssetResponse> {
      const now = options.clock.now();

      // Чтение исходного состояния: идентификаторы сущности и версии нужны до
      // копирования файла, потому что путь файла версии зависит от них.
      const prepared = withTransaction(options.client, (tx) => {
        requireActiveProject(options.projects, tx, projectId);
        const character = requireCharacterInProject(tx, projectId, characterId);
        const sourceAsset = requireSourceAsset(tx, projectId, input.assetId);

        const existing = options.canonical.findAssetByCharacterAndKind(
          tx,
          projectId,
          characterId,
          input.kind,
        );

        if (existing !== null) {
          const approved = options.canonical.findApprovedVersion(tx, existing.id);
          if (approved !== null && input.confirmReplacement !== true) {
            throw new DomainError('CANONICAL_REPLACEMENT_NOT_CONFIRMED', {
              message:
                'Утверждённый материал уже существует: замена требует явного подтверждения.',
              details: { canonicalAssetId: existing.id, approvedVersionId: approved.id },
            });
          }
        }

        return {
          characterName: character.name,
          sourceAsset,
          canonicalAssetId: existing?.id ?? generateId(),
          versionId: generateId(),
          versionNumber:
            existing === null ? 1 : options.canonical.nextVersionNumber(tx, existing.id),
        };
      });

      const storedPath = canonicalVersionRelativePath(
        projectId,
        prepared.canonicalAssetId,
        prepared.versionId,
        prepared.sourceAsset.name,
      );

      // Файл копируется до фиксации metadata: исходный ассет остаётся рабочим,
      // а копия проверяется по checksum. При откате транзакции копия удаляется.
      await assertSourceFileIsIntact(
        prepared.sourceAsset.id,
        prepared.sourceAsset.storedPath,
        prepared.sourceAsset.checksumSha256,
      );

      const sourceAbsolute = resolveStoragePath(options.storageRoot, prepared.sourceAsset.storedPath);
      const targetAbsolute = resolveStoragePath(options.storageRoot, storedPath);
      copyFileExclusive(sourceAbsolute, targetAbsolute);

      const copiedChecksum = await hashFile(targetAbsolute);
      if (copiedChecksum !== prepared.sourceAsset.checksumSha256) {
        removeFile(targetAbsolute);
        throw new DomainError('CANONICAL_CHECKSUM_MISMATCH', {
          message: 'Содержимое файла канонической версии не совпадает с исходным материалом.',
          details: { assetId: prepared.sourceAsset.id },
        });
      }

      try {
        withTransaction(options.client, (tx) => {
          requireActiveProject(options.projects, tx, projectId);
          requireCharacterInProject(tx, projectId, characterId);

          // Повторная проверка источника внутри транзакции: параллельный запрос
          // мог уже перевести ассет в projection-строку.
          const sourceAsset = requireSourceAsset(tx, projectId, input.assetId);

          const existing = options.canonical.findAssetByCharacterAndKind(
            tx,
            projectId,
            characterId,
            input.kind,
          );

          let canonicalAssetId = prepared.canonicalAssetId;
          if (existing === null) {
            options.canonical.insertAsset(tx, {
              id: canonicalAssetId,
              projectId,
              characterId,
              kind: input.kind,
              name: input.name ?? sourceAsset.name,
              description: '',
              status: 'draft',
              createdAt: now,
              updatedAt: now,
            });
          } else if (existing.id !== prepared.canonicalAssetId) {
            // Материал этого вида создан параллельным запросом: файл уже скопирован
            // в каталог другой сущности, поэтому операция отклоняется и копия
            // удаляется.
            throw new DomainError('CANONICAL_ENTITY_CONFLICT', {
              message: 'Канонический материал этого вида уже создан.',
              details: { canonicalAssetId: existing.id },
            });
          } else {
            options.canonical.updateAsset(tx, existing.id, {
              ...(input.name === undefined ? {} : { name: input.name }),
              updatedAt: now,
            });
          }

          options.canonical.insertVersion(tx, {
            id: prepared.versionId,
            canonicalAssetId,
            versionNumber: prepared.versionNumber,
            originalFilename: sourceAsset.name,
            storedPath,
            mimeType: sourceAsset.mimeType,
            sizeBytes: sourceAsset.sizeBytes,
            checksumSha256: sourceAsset.checksumSha256,
            status: 'draft',
            replacementReason: input.replacementReason ?? null,
            createdBy: LOCAL_ACTOR,
            createdAt: now,
            submittedAt: null,
            approvedAt: null,
            archivedAt: null,
          });

          options.assets.promoteToCanonical(tx, sourceAsset.id, {
            canonicalVersionId: prepared.versionId,
            storedPath,
            status: 'draft',
            updatedAt: now,
          });

          options.audit.record(
            {
              projectId,
              actor: LOCAL_ACTOR,
              action: 'canonical.version.created',
              entityType: 'canonical_asset_version',
              entityId: prepared.versionId,
              summary: 'Создана версия канонического материала',
              details: {
                canonicalAssetId,
                characterId,
                kind: input.kind,
                assetId: sourceAsset.id,
                versionNumber: prepared.versionNumber,
                checksumSha256: sourceAsset.checksumSha256,
                ...(input.replacementReason === undefined
                  ? {}
                  : { replacementReason: input.replacementReason }),
              },
            },
            tx,
          );
        });
      } catch (error: unknown) {
        // Транзакция откатилась: копия файла не имеет владельца и удаляется.
        removeFile(targetAbsolute);
        removeEmptyDirectoryTree(dirname(targetAbsolute));
        if (isUniqueConstraintError(error)) {
          throw new DomainError('CANONICAL_ENTITY_CONFLICT', {
            message: 'Канонический материал этого вида уже создан.',
            details: { projectId, characterId, kind: input.kind },
            cause: error,
          });
        }
        throw error;
      }

      // Исходный файл ассета больше не нужен: версия владеет содержимым.
      // Если удаление не удалось, файл остаётся сиротой в `assets/**` и
      // находится диагностикой хранилища.
      try {
        removeFile(sourceAbsolute);
        removeEmptyDirectoryTree(dirname(sourceAbsolute));
      } catch {
        // Файл-сирота виден диагностике; каноническая версия от этого не страдает.
      }

      return withTransaction(options.client, (tx) => {
        const asset = requireCanonicalAsset(tx, prepared.canonicalAssetId);
        const data = readAssetsData(tx, [asset]);

        return buildResponse(
          asset,
          prepared.characterName,
          data.versionsByAsset.get(asset.id) ?? [],
          data.assetIdsByVersion,
        );
      });
    },

    submit(canonicalAssetId: string, versionId: string): CanonicalVersionActionResponse {
      const now = options.clock.now();

      return withTransaction(options.client, (tx) => {
        const asset = requireCanonicalAsset(tx, canonicalAssetId);
        requireActiveProject(options.projects, tx, asset.projectId);
        const version = requireVersion(tx, canonicalAssetId, versionId);

        if (version.status !== 'draft') {
          throw new DomainError('CANONICAL_VERSION_NOT_SUBMITTABLE', {
            message: 'Отправить на проверку можно только черновик.',
            details: { versionId, status: version.status },
          });
        }

        const changed = options.canonical.updateVersionStatus(
          tx,
          versionId,
          'draft',
          'pending_approval',
          { submittedAt: now },
        );
        if (!changed) {
          throw new DomainError('CANONICAL_APPROVAL_CONFLICT', {
            message: 'Состояние версии изменилось параллельной операцией.',
            details: { versionId },
          });
        }

        syncProjectionStatus(tx, version, 'pending_approval', now);

        options.audit.record(
          {
            projectId: asset.projectId,
            actor: LOCAL_ACTOR,
            action: 'canonical.version.submitted',
            entityType: 'canonical_asset_version',
            entityId: versionId,
            summary: 'Версия канонического материала отправлена на проверку',
            details: { canonicalAssetId, versionNumber: version.versionNumber },
          },
          tx,
        );

        return {
          canonicalAssetId,
          versionId,
          status: 'pending_approval',
          archivedVersionId: null,
        };
      });
    },

    async approve(
      canonicalAssetId: string,
      versionId: string,
      input: CanonicalVersionDecisionRequest,
    ): Promise<CanonicalVersionActionResponse> {
      const now = options.clock.now();

      // Проверки до записи: допустимость статуса, принадлежность версии
      // сущности и целостность файла. Предусловия повторяются внутри
      // транзакции записи.
      const prepared = withTransaction(options.client, (tx) => {
        const asset = requireCanonicalAsset(tx, canonicalAssetId);
        requireActiveProject(options.projects, tx, asset.projectId);
        const version = requireVersion(tx, canonicalAssetId, versionId);

        if (version.status === 'approved') {
          throw new DomainError('CANONICAL_VERSION_ALREADY_APPROVED', {
            message: 'Версия уже утверждена.',
            details: { versionId },
          });
        }
        if (version.status === 'archived') {
          throw new DomainError('CANONICAL_VERSION_NOT_APPROVABLE', {
            message: 'Архивированную версию нельзя утвердить напрямую.',
            details: { versionId, status: version.status },
          });
        }

        const previousApproved = options.canonical.findApprovedVersion(tx, canonicalAssetId);

        // Замена ранее утверждённого материала требует причины: без неё нельзя
        // понять, почему прежнее решение отменено (ADR-041, TC-12-06).
        const replacementReason = input.reason ?? version.replacementReason ?? undefined;
        if (previousApproved !== null) {
          if (replacementReason === undefined || replacementReason.trim() === '') {
            throw new DomainError('CANONICAL_REPLACEMENT_REASON_REQUIRED', {
              message: 'Утверждение замены требует причины.',
              details: { versionId, approvedVersionId: previousApproved.id },
            });
          }
        }

        return { asset, version, previousApproved, replacementReason };
      });

      // Файл версии проверяется до любых изменений состояния: утвердить можно
      // только версию, чьё содержимое подтверждено checksum.
      await assertVersionFileIsIntact(prepared.version);

      return withTransaction(options.client, (tx) => {
        const asset = requireCanonicalAsset(tx, canonicalAssetId);
        requireActiveProject(options.projects, tx, asset.projectId);
        const version = requireVersion(tx, canonicalAssetId, versionId);

        if (version.status === 'approved') {
          throw new DomainError('CANONICAL_VERSION_ALREADY_APPROVED', {
            message: 'Версия уже утверждена.',
            details: { versionId },
          });
        }
        if (version.status === 'archived') {
          throw new DomainError('CANONICAL_VERSION_NOT_APPROVABLE', {
            message: 'Архивированную версию нельзя утвердить напрямую.',
            details: { versionId, status: version.status },
          });
        }

        const previousApproved = options.canonical.findApprovedVersion(tx, canonicalAssetId);

        if (previousApproved !== null) {
          const replacementReason =
            prepared.replacementReason ?? input.reason ?? version.replacementReason ?? undefined;
          if (replacementReason === undefined || replacementReason.trim() === '') {
            throw new DomainError('CANONICAL_REPLACEMENT_REASON_REQUIRED', {
              message: 'Утверждение замены требует причины.',
              details: { versionId, approvedVersionId: previousApproved.id },
            });
          }
          options.canonical.updateVersionReplacementReason(tx, versionId, replacementReason);
        }

        // Порядок archive-old → approve-new обязателен: SQLite проверяет
        // partial unique index после каждого UPDATE (ADR-029).
        if (previousApproved !== null) {
          const archived = options.canonical.updateVersionStatus(
            tx,
            previousApproved.id,
            'approved',
            'archived',
            { archivedAt: now },
          );
          if (!archived) {
            throw new DomainError('CANONICAL_APPROVAL_CONFLICT', {
              message: 'Состояние утверждённой версии изменилось параллельной операцией.',
              details: { versionId: previousApproved.id },
            });
          }

          syncProjectionStatus(tx, previousApproved, 'archived', now);

          options.audit.record(
            {
              projectId: asset.projectId,
              actor: LOCAL_ACTOR,
              action: 'canonical.version.archived',
              entityType: 'canonical_asset_version',
              entityId: previousApproved.id,
              summary: 'Прежняя версия канонического материала архивирована',
              details: {
                canonicalAssetId,
                versionNumber: previousApproved.versionNumber,
                supersededByVersionId: versionId,
              },
            },
            tx,
          );
        }

        // Черновик перед утверждением проходит отправку на проверку: переход
        // `draft → approved` запрещён таблицей переходов.
        if (version.status === 'draft') {
          const submitted = options.canonical.updateVersionStatus(
            tx,
            versionId,
            'draft',
            'pending_approval',
            { submittedAt: now },
          );
          if (!submitted) {
            throw new DomainError('CANONICAL_APPROVAL_CONFLICT', {
              message: 'Состояние версии изменилось параллельной операцией.',
              details: { versionId },
            });
          }
        }

        let approved = false;
        try {
          approved = options.canonical.updateVersionStatus(
            tx,
            versionId,
            'pending_approval',
            'approved',
            { approvedAt: now },
          );
        } catch (error: unknown) {
          if (isUniqueConstraintError(error)) {
            throw new DomainError('CANONICAL_APPROVAL_CONFLICT', {
              message: 'Параллельное утверждение уже заняло единственную активную версию.',
              details: { versionId },
              cause: error,
            });
          }
          throw error;
        }

        if (!approved) {
          throw new DomainError('CANONICAL_APPROVAL_CONFLICT', {
            message: 'Состояние версии изменилось параллельной операцией.',
            details: { versionId },
          });
        }

        syncProjectionStatus(tx, version, 'approved', now);

        options.audit.record(
          {
            projectId: asset.projectId,
            actor: LOCAL_ACTOR,
            action: 'canonical.version.approved',
            entityType: 'canonical_asset_version',
            entityId: versionId,
            summary: 'Версия канонического материала утверждена',
            details: {
              canonicalAssetId,
              versionNumber: version.versionNumber,
              checksumSha256: version.checksumSha256,
              ...(previousApproved === null ? {} : { archivedVersionId: previousApproved.id }),
            },
          },
          tx,
        );

        options.audit.record(
          {
            projectId: asset.projectId,
            actor: LOCAL_ACTOR,
            action: 'canonical_asset.status_changed',
            entityType: 'canonical_asset',
            entityId: canonicalAssetId,
            summary: 'Статус канонического материала обновлён',
            details: { status: 'approved', versionId },
          },
          tx,
        );

        return {
          canonicalAssetId,
          versionId,
          status: 'approved',
          archivedVersionId: previousApproved?.id ?? null,
        };
      });
    },

    reject(
      canonicalAssetId: string,
      versionId: string,
      input: CanonicalVersionDecisionRequest,
    ): CanonicalVersionActionResponse {
      const now = options.clock.now();

      return withTransaction(options.client, (tx) => {
        const asset = requireCanonicalAsset(tx, canonicalAssetId);
        requireActiveProject(options.projects, tx, asset.projectId);
        const version = requireVersion(tx, canonicalAssetId, versionId);

        if (version.status !== 'pending_approval') {
          throw new DomainError('CANONICAL_VERSION_NOT_APPROVABLE', {
            message: 'Отклонить можно только версию, отправленную на проверку.',
            details: { versionId, status: version.status },
          });
        }

        const changed = options.canonical.updateVersionStatus(
          tx,
          versionId,
          'pending_approval',
          'archived',
          { archivedAt: now },
        );
        if (!changed) {
          throw new DomainError('CANONICAL_APPROVAL_CONFLICT', {
            message: 'Состояние версии изменилось параллельной операцией.',
            details: { versionId },
          });
        }

        syncProjectionStatus(tx, version, 'archived', now);

        options.audit.record(
          {
            projectId: asset.projectId,
            actor: LOCAL_ACTOR,
            action: 'canonical.version.rejected',
            entityType: 'canonical_asset_version',
            entityId: versionId,
            summary: 'Версия канонического материала отклонена',
            details: {
              canonicalAssetId,
              versionNumber: version.versionNumber,
              ...(input.reason === undefined ? {} : { reason: input.reason }),
            },
          },
          tx,
        );

        return {
          canonicalAssetId,
          versionId,
          status: 'archived',
          archivedVersionId: null,
        };
      });
    },

    archive(canonicalAssetId: string, versionId: string): CanonicalVersionActionResponse {
      const now = options.clock.now();

      return withTransaction(options.client, (tx) => {
        const asset = requireCanonicalAsset(tx, canonicalAssetId);
        requireActiveProject(options.projects, tx, asset.projectId);
        const version = requireVersion(tx, canonicalAssetId, versionId);

        if (version.status === 'archived') {
          throw new DomainError('CANONICAL_VERSION_NOT_ARCHIVABLE', {
            message: 'Версия уже архивирована.',
            details: { versionId },
          });
        }

        const changed = options.canonical.updateVersionStatus(
          tx,
          versionId,
          version.status,
          'archived',
          { archivedAt: now },
        );
        if (!changed) {
          throw new DomainError('CANONICAL_APPROVAL_CONFLICT', {
            message: 'Состояние версии изменилось параллельной операцией.',
            details: { versionId },
          });
        }

        syncProjectionStatus(tx, version, 'archived', now);

        options.audit.record(
          {
            projectId: asset.projectId,
            actor: LOCAL_ACTOR,
            action: 'canonical.version.archived',
            entityType: 'canonical_asset_version',
            entityId: versionId,
            summary: 'Версия канонического материала архивирована',
            details: { canonicalAssetId, versionNumber: version.versionNumber },
          },
          tx,
        );

        return {
          canonicalAssetId,
          versionId,
          status: 'archived',
          archivedVersionId: null,
        };
      });
    },

    async restore(
      canonicalAssetId: string,
      versionId: string,
    ): Promise<CanonicalVersionActionResponse> {
      const now = options.clock.now();

      const prepared = withTransaction(options.client, (tx) => {
        const asset = requireCanonicalAsset(tx, canonicalAssetId);
        requireActiveProject(options.projects, tx, asset.projectId);
        const version = requireVersion(tx, canonicalAssetId, versionId);

        if (version.status !== 'archived') {
          throw new DomainError('CANONICAL_VERSION_NOT_RESTORABLE', {
            message: 'Восстановить можно только архивированную версию.',
            details: { versionId, status: version.status },
          });
        }

        const approved = options.canonical.findApprovedVersion(tx, canonicalAssetId);
        if (approved !== null) {
          throw new DomainError('CANONICAL_VERSION_SUPERSEDED', {
            message: 'Версия вытеснена: активна другая утверждённая версия.',
            details: { versionId, approvedVersionId: approved.id },
          });
        }

        return { asset, version };
      });

      await assertVersionFileIsIntact(prepared.version);

      return withTransaction(options.client, (tx) => {
        const asset = requireCanonicalAsset(tx, canonicalAssetId);
        requireActiveProject(options.projects, tx, asset.projectId);
        const version = requireVersion(tx, canonicalAssetId, versionId);

        if (version.status !== 'archived') {
          throw new DomainError('CANONICAL_VERSION_NOT_RESTORABLE', {
            message: 'Восстановить можно только архивированную версию.',
            details: { versionId, status: version.status },
          });
        }

        const approved = options.canonical.findApprovedVersion(tx, canonicalAssetId);
        if (approved !== null) {
          throw new DomainError('CANONICAL_VERSION_SUPERSEDED', {
            message: 'Версия вытеснена: активна другая утверждённая версия.',
            details: { versionId, approvedVersionId: approved.id },
          });
        }

        const changed = options.canonical.updateVersionStatus(
          tx,
          versionId,
          'archived',
          'approved',
          { approvedAt: now, archivedAt: null },
        );
        if (!changed) {
          throw new DomainError('CANONICAL_APPROVAL_CONFLICT', {
            message: 'Состояние версии изменилось параллельной операцией.',
            details: { versionId },
          });
        }

        syncProjectionStatus(tx, version, 'approved', now);

        options.audit.record(
          {
            projectId: asset.projectId,
            actor: LOCAL_ACTOR,
            action: 'canonical.version.restored',
            entityType: 'canonical_asset_version',
            entityId: versionId,
            summary: 'Восстановлена ранее утверждённая версия канонического материала',
            details: { canonicalAssetId, versionNumber: version.versionNumber },
          },
          tx,
        );

        options.audit.record(
          {
            projectId: asset.projectId,
            actor: LOCAL_ACTOR,
            action: 'canonical_asset.status_changed',
            entityType: 'canonical_asset',
            entityId: canonicalAssetId,
            summary: 'Статус канонического материала обновлён',
            details: { status: 'approved', versionId },
          },
          tx,
        );

        return {
          canonicalAssetId,
          versionId,
          status: 'approved',
          archivedVersionId: null,
        };
      });
    },
  };

  /** Возвращает персонажа проекта или отказывает. */
  function requireCharacterInProject(
    executor: TransactionClient,
    projectId: string,
    characterId: string,
  ): { readonly name: string } {
    const character = options.characters.findById(executor, characterId);
    if (character === null) {
      throw new DomainError('NOT_FOUND');
    }
    if (character.projectId !== projectId) {
      throw new DomainError('CROSS_PROJECT_REFERENCE');
    }
    return character;
  }

  /** Возвращает ассет-источник версии или отказывает. */
  function requireSourceAsset(
    executor: TransactionClient,
    projectId: string,
    assetId: string,
  ): {
    readonly id: string;
    readonly projectId: string;
    readonly name: string;
    readonly storedPath: string;
    readonly mimeType: string;
    readonly sizeBytes: number;
    readonly checksumSha256: string;
    readonly status: ApprovalStatus;
    readonly isCanonical: number;
    readonly canonicalVersionId: string | null;
  } {
    const asset = options.assets.findById(executor, assetId);
    if (asset === null) {
      throw new DomainError('NOT_FOUND');
    }
    if (asset.projectId !== projectId) {
      throw new DomainError('CROSS_PROJECT_REFERENCE');
    }
    if (asset.isCanonical === 1 || asset.canonicalVersionId !== null) {
      throw new DomainError('CANONICAL_SOURCE_ASSET_INVALID', {
        message: 'Материал уже является канонической версией.',
        details: { assetId },
      });
    }
    if (asset.status === 'archived') {
      throw new DomainError('CANONICAL_SOURCE_ASSET_INVALID', {
        message: 'Архивированный материал нельзя отправить на утверждение.',
        details: { assetId },
      });
    }
    return asset;
  }
}

/** Преобразует метку времени в ISO-8601. */
function toIso(timestamp: number): string {
  return new Date(timestamp).toISOString();
}

/** Определяет нарушение уникального индекса SQLite. */
function isUniqueConstraintError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }
  return error.message.includes('UNIQUE constraint failed');
}
