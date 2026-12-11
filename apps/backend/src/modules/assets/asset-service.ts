/**
 * Сервис каталога ассетов.
 *
 * Ассет принадлежит ровно одному проекту и может быть дополнительно связан с
 * эпизодом и сценами. Связь с эпизодом не определяет владение: при удалении
 * эпизода ассет остаётся в библиотеке (`docs/ARCHITECTURE.md` §8.1).
 *
 * Физическое удаление ассета выполняется не здесь, а через workflow карантина:
 * сервис лишь передаёт удаление узкому порту, а содержимое файлов и журнал
 * операции ведут модуль `deletion` (ADR-037, ADR-042).
 */
import type {
  AssetListQuery,
  AssetResponse,
  AssetSceneLinkRequest,
  AssetUpdateRequest,
} from '@mig-studio/contracts';
import { withTransaction, type DatabaseClient, type TransactionClient } from '@mig-studio/database';

import type { Clock } from '../../infrastructure/clock.js';
import type { AuditModule } from '../audit/audit-module.js';
import { DomainError } from '../domain-error.js';
import type { ProjectStatusReader } from '../projects/project-repository.js';
import { requireActiveProject, requireReadableProject } from '../projects/project-access.js';
import { parseAssetMetadata, serializeAssetMetadata } from './asset-metadata.js';
import type {
  AssetRecord,
  AssetRepository,
  AssetSceneLinkRepository,
} from './asset-repository.js';
import { toAssetResponse } from './asset-response.js';

/** Чтение проекта эпизода и сцены: модуль ассетов не знает их структуру. */
export interface AssetScopeReader {
  /** Возвращает проект эпизода или `null`. */
  findEpisodeProjectId(executor: TransactionClient, episodeId: string): string | null;
  /** Возвращает проект сцены или `null`. */
  findSceneProjectId(executor: TransactionClient, sceneId: string): string | null;
}

/** Порт удаления ассета через workflow карантина. */
export interface AssetDeletionPort {
  /** Удаляет ассет: файлы уходят в карантин, metadata снимается. */
  deleteAsset(assetId: string): Promise<void>;
}

/** Зависимости сервиса ассетов. */
export interface AssetServiceOptions {
  readonly client: DatabaseClient;
  readonly assets: AssetRepository;
  readonly sceneLinks: AssetSceneLinkRepository;
  readonly scope: AssetScopeReader;
  readonly projects: ProjectStatusReader;
  readonly audit: AuditModule;
  readonly clock: Clock;
  readonly deletion: AssetDeletionPort;
}

/** Сервис каталога ассетов. */
export interface AssetService {
  /** Возвращает ассеты проекта с учётом фильтров. */
  list(projectId: string, query: AssetListQuery): AssetResponse[];
  /** Возвращает ассет. */
  get(assetId: string): AssetResponse;
  /** Обновляет метаданные ассета. */
  update(assetId: string, input: AssetUpdateRequest): AssetResponse;
  /** Архивирует ассет. */
  archive(assetId: string): AssetResponse;
  /** Связывает ассет со сценой. */
  linkScene(assetId: string, input: AssetSceneLinkRequest): AssetResponse;
  /** Отвязывает ассет от сцены. */
  unlinkScene(assetId: string, sceneId: string): AssetResponse;
  /** Удаляет ассет через workflow карантина. */
  remove(assetId: string): Promise<void>;
}

/** Создаёт сервис каталога ассетов. */
export function createAssetService(options: AssetServiceOptions): AssetService {
  /** Возвращает ассет или отказывает с `404`. */
  function requireAsset(executor: TransactionClient, assetId: string): AssetRecord {
    const asset = options.assets.findById(executor, assetId);
    if (asset === null) {
      throw new DomainError('NOT_FOUND');
    }
    return asset;
  }

  /**
   * Собирает ответ ассета вместе со связями и ревизиями.
   *
   * Связи со сценами и преемник по ревизии передаются готовыми: страница
   * каталога читается одним запросом на каждый вид связей, а не по запросу на
   * каждый ассет (ADR-057).
   */
  function buildResponse(
    asset: AssetRecord,
    links: ReadonlyMap<string, string>,
    sceneIds: readonly string[],
  ): AssetResponse {
    const metadata = parseAssetMetadata(asset.metadataJson);
    return toAssetResponse(
      asset,
      [...sceneIds].sort(),
      {
        data: metadata.data,
        revision: {
          supersedesAssetId: metadata.revision.supersedesAssetId,
          supersededByAssetId: links.get(asset.id) ?? metadata.revision.supersededByAssetId,
        },
        media: metadata.media,
      },
    );
  }

  /** Возвращает идентификаторы сцен, связанных с ассетом. */
  function readSceneIds(executor: TransactionClient, assetId: string): string[] {
    return options.sceneLinks
      .listByAsset(executor, assetId)
      .map((link) => link.sceneId)
      .sort();
  }

  /** Возвращает преемников по ревизиям для перечисленных ассетов. */
  function readRevisionSuccessors(
    executor: TransactionClient,
    projectId: string,
    assetIds: readonly string[],
  ): Map<string, string> {
    return options.assets.findRevisionSuccessors(executor, projectId, assetIds);
  }

  return {
    list(projectId: string, query: AssetListQuery): AssetResponse[] {
      return withTransaction(options.client, (tx) => {
        requireReadableProject(options.projects, tx, projectId);

        const records = options.assets.listByProject(tx, projectId, {
          ...(query.category === undefined ? {} : { category: query.category }),
          ...(query.status === undefined ? {} : { status: query.status }),
          ...(query.episodeId === undefined ? {} : { episodeId: query.episodeId }),
          ...(query.search === undefined ? {} : { search: query.search }),
          ...(query.limit === undefined ? {} : { limit: query.limit }),
          ...(query.offset === undefined ? {} : { offset: query.offset }),
        });

        if (records.length === 0) {
          return [];
        }

        const assetIds = records.map((record) => record.id);
        const links = readRevisionSuccessors(tx, projectId, assetIds);

        // Связи со сценами читаются одним запросом: страница каталога не
        // превращается в N+1 (ADR-057).
        const sceneIdsByAsset = new Map<string, string[]>();
        for (const link of options.sceneLinks.listByAssets(tx, assetIds)) {
          const sceneIds = sceneIdsByAsset.get(link.assetId);
          if (sceneIds === undefined) {
            sceneIdsByAsset.set(link.assetId, [link.sceneId]);
            continue;
          }
          sceneIds.push(link.sceneId);
        }

        return records.map((asset) =>
          buildResponse(asset, links, sceneIdsByAsset.get(asset.id) ?? []),
        );
      });
    },

    get(assetId: string): AssetResponse {
      return withTransaction(options.client, (tx) => {
        const asset = requireAsset(tx, assetId);
        requireReadableProject(options.projects, tx, asset.projectId);
        const links = readRevisionSuccessors(tx, asset.projectId, [asset.id]);
        return buildResponse(asset, links, readSceneIds(tx, asset.id));
      });
    },

    update(assetId: string, input: AssetUpdateRequest): AssetResponse {
      const now = options.clock.now();

      return withTransaction(options.client, (tx) => {
        const asset = requireAsset(tx, assetId);
        requireActiveProject(options.projects, tx, asset.projectId);

        const current = parseAssetMetadata(asset.metadataJson);

        if (input.episodeId !== undefined && input.episodeId !== null) {
          const episodeProjectId = options.scope.findEpisodeProjectId(tx, input.episodeId);
          if (episodeProjectId === null) {
            throw new DomainError('NOT_FOUND');
          }
          if (episodeProjectId !== asset.projectId) {
            throw new DomainError('CROSS_PROJECT_REFERENCE');
          }
        }

        if (input.supersedesAssetId !== undefined && input.supersedesAssetId !== null) {
          assertRevisionLinkIsValid(
            options.assets,
            tx,
            asset.projectId,
            asset.id,
            input.supersedesAssetId,
          );
        }

        const data = input.metadata === undefined ? current.data : input.metadata;
        const revision = {
          supersedesAssetId:
            input.supersedesAssetId === undefined
              ? current.revision.supersedesAssetId
              : input.supersedesAssetId,
          supersededByAssetId:
            input.supersedesAssetId === undefined
              ? current.revision.supersededByAssetId
              : null,
        };

        const changedFields: string[] = [];
        for (const field of [
          'name',
          'category',
          'description',
          'status',
          'episodeId',
          'metadata',
          'supersedesAssetId',
        ] as const) {
          if (input[field] !== undefined) {
            changedFields.push(field);
          }
        }

        options.assets.update(tx, assetId, {
          ...(input.name === undefined ? {} : { name: input.name }),
          ...(input.category === undefined ? {} : { category: input.category }),
          ...(input.description === undefined ? {} : { description: input.description }),
          ...(input.status === undefined ? {} : { status: input.status }),
          ...(input.episodeId === undefined ? {} : { episodeId: input.episodeId }),
          ...(input.metadata === undefined && input.supersedesAssetId === undefined
            ? {}
            : {
                metadataJson: serializeAssetMetadata(data, revision, {
                  durationMs: current.media.durationMs,
                }),
              }),
          updatedAt: now,
        });

        if (input.supersedesAssetId !== undefined && input.supersedesAssetId !== null) {
          const predecessor = options.assets.findById(tx, input.supersedesAssetId);
          if (predecessor !== null) {
            const predecessorMetadata = parseAssetMetadata(predecessor.metadataJson);
            options.assets.update(tx, predecessor.id, {
              metadataJson: serializeAssetMetadata(
                predecessorMetadata.data,
                {
                  supersedesAssetId: predecessorMetadata.revision.supersedesAssetId,
                  supersededByAssetId: asset.id,
                },
                { durationMs: predecessorMetadata.media.durationMs },
              ),
              updatedAt: now,
            });
          }
        }

        options.audit.record(
          {
            projectId: asset.projectId,
            actor: 'local_user',
            action: 'asset.updated',
            entityType: 'asset',
            entityId: assetId,
            summary: 'Ассет обновлён',
            details: { fields: changedFields },
          },
          tx,
        );

        const updated = requireAsset(tx, assetId);
        const links = readRevisionSuccessors(tx, asset.projectId, [asset.id]);
        return buildResponse(updated, links, readSceneIds(tx, asset.id));
      });
    },

    archive(assetId: string): AssetResponse {
      const now = options.clock.now();

      return withTransaction(options.client, (tx) => {
        const asset = requireAsset(tx, assetId);
        requireActiveProject(options.projects, tx, asset.projectId);

        // Каноническая версия отзывается только своим workflow: обычное
        // архивирование не должно отозвать canonical-статус материала
        // (ADR-024).
        if (asset.isCanonical === 1 || asset.canonicalVersionId !== null) {
          throw new DomainError('CANONICAL_ASSET_ARCHIVE_FORBIDDEN');
        }

        if (asset.status !== 'archived') {
          options.assets.update(tx, assetId, { status: 'archived', updatedAt: now });

          options.audit.record(
            {
              projectId: asset.projectId,
              actor: 'local_user',
              action: 'asset.archived',
              entityType: 'asset',
              entityId: assetId,
              summary: 'Ассет архивирован',
            },
            tx,
          );
        }

        const updated = requireAsset(tx, assetId);
        const links = readRevisionSuccessors(tx, asset.projectId, [asset.id]);
        return buildResponse(updated, links, readSceneIds(tx, asset.id));
      });
    },

    linkScene(assetId: string, input: AssetSceneLinkRequest): AssetResponse {
      const now = options.clock.now();

      return withTransaction(options.client, (tx) => {
        const asset = requireAsset(tx, assetId);
        requireActiveProject(options.projects, tx, asset.projectId);

        const sceneProjectId = options.scope.findSceneProjectId(tx, input.sceneId);
        if (sceneProjectId === null) {
          throw new DomainError('NOT_FOUND');
        }
        if (sceneProjectId !== asset.projectId) {
          throw new DomainError('CROSS_PROJECT_REFERENCE');
        }

        const existing = options.sceneLinks.find(tx, input.sceneId, assetId);
        if (existing === null) {
          options.sceneLinks.insert(tx, {
            projectId: asset.projectId,
            sceneId: input.sceneId,
            assetId,
            purpose: input.purpose ?? null,
            createdAt: now,
          });

          options.audit.record(
            {
              projectId: asset.projectId,
              actor: 'local_user',
              action: 'asset.scene_linked',
              entityType: 'asset',
              entityId: assetId,
              summary: 'Ассет связан со сценой',
              details: { sceneId: input.sceneId },
            },
            tx,
          );
        }

        const updated = requireAsset(tx, assetId);
        const links = readRevisionSuccessors(tx, asset.projectId, [asset.id]);
        return buildResponse(updated, links, readSceneIds(tx, asset.id));
      });
    },

    unlinkScene(assetId: string, sceneId: string): AssetResponse {
      return withTransaction(options.client, (tx) => {
        const asset = requireAsset(tx, assetId);
        requireActiveProject(options.projects, tx, asset.projectId);

        options.sceneLinks.delete(tx, sceneId, assetId);

        options.audit.record(
          {
            projectId: asset.projectId,
            actor: 'local_user',
            action: 'asset.scene_unlinked',
            entityType: 'asset',
            entityId: assetId,
            summary: 'Связь ассета со сценой снята',
            details: { sceneId },
          },
          tx,
        );

        const updated = requireAsset(tx, assetId);
        const links = readRevisionSuccessors(tx, asset.projectId, [asset.id]);
        return buildResponse(updated, links, readSceneIds(tx, asset.id));
      });
    },

    async remove(assetId: string): Promise<void> {
      await options.deletion.deleteAsset(assetId);
    },
  };
}

/**
 * Проверяет корректность связи ревизий.
 *
 * Предшественник должен принадлежать тому же проекту, ещё не быть заменённым и
 * не образовывать цикл: иначе цепочка ревизий становится недостоверной.
 */
function assertRevisionLinkIsValid(
  repository: AssetRepository,
  executor: TransactionClient,
  projectId: string,
  assetId: string,
  predecessorId: string,
): void {
  const predecessor = repository.findById(executor, predecessorId);
  if (predecessor === null) {
    throw new DomainError('NOT_FOUND');
  }
  if (predecessor.projectId !== projectId) {
    throw new DomainError('CROSS_PROJECT_REFERENCE');
  }
  if (predecessorId === assetId) {
    throw new DomainError('ASSET_VERSION_CONFLICT');
  }

  const links = repository.findRevisionSuccessors(executor, projectId, [predecessorId]);
  const successor = links.get(predecessorId);
  if (successor !== undefined && successor !== assetId) {
    throw new DomainError('ASSET_VERSION_CONFLICT');
  }

  // Цикл: предшественник не должен быть потомком самого ассета.
  const visited = new Set<string>();
  let current: string | undefined = predecessorId;
  while (current !== undefined) {
    if (current === assetId) {
      throw new DomainError('ASSET_VERSION_CONFLICT');
    }
    if (visited.has(current)) {
      break;
    }
    visited.add(current);

    const record: AssetRecord | null = repository.findById(executor, current);
    if (record === null) {
      break;
    }
    current = parseAssetMetadata(record.metadataJson).revision.supersedesAssetId ?? undefined;
  }
}
