/**
 * Обработчик удаления ассета через карантин.
 *
 * Обработчик владеет содержательной частью удаления: определяет корень
 * удаляемого содержимого, снимает и восстанавливает metadata ассета и его
 * связей со сценами. Файлы и журнал операции ведёт модуль карантина
 * (`docs/ARCHITECTURE.md` §6.1, ADR-052).
 *
 * Связи со сценами не разрываются: ассет, используемый сценой, удалить нельзя
 * (`ON DELETE RESTRICT` на `scene_assets.asset_id`, TC-09-03).
 */
import type { TransactionClient } from '@mig-studio/database';

import { DomainError } from '../domain-error.js';
import type {
  DeletionMetadataHandler,
  DeletionTarget,
} from '../deletion/deletion-handler.js';
import { assetRootPath } from '../deletion/deletion-roots.js';
import type { AuditModule } from '../audit/audit-module.js';
import type {
  AssetRecord,
  AssetRepository,
  AssetSceneLinkRepository,
} from './asset-repository.js';

/** Снимок metadata ассета для восстановления. */
interface AssetRestorePayload {
  readonly asset: AssetRecord;
  readonly sceneLinks: readonly {
    readonly projectId: string;
    readonly sceneId: string;
    readonly assetId: string;
    readonly purpose: string | null;
    readonly createdAt: number;
  }[];
}

/** Зависимости обработчика удаления ассета. */
export interface AssetDeletionHandlerOptions {
  readonly assets: AssetRepository;
  readonly sceneLinks: AssetSceneLinkRepository;
  /** Локации, использующие ассет как фон: такой ассет удалить нельзя. */
  readonly locations: LocationBackgroundReader;
  readonly audit: AuditModule;
}

/**
 * Узкий порт чтения локаций.
 *
 * Фон локации — ассет категории `backgrounds`: удаление такого ассета
 * оставило бы локацию без плашки, поэтому фон считается используемым
 * содержимым (ADR-062).
 */
export interface LocationBackgroundReader {
  /** Возвращает идентификаторы локаций, у которых фон — этот ассет. */
  findLocationIdsByBackgroundAsset(
    executor: TransactionClient,
    assetId: string,
  ): string[];
}

/** Создаёт обработчик удаления ассета. */
export function createAssetDeletionHandler(
  options: AssetDeletionHandlerOptions,
): DeletionMetadataHandler {
  return {
    entityType: 'asset',

    resolveTarget(executor: TransactionClient, entityId: string): DeletionTarget {
      const asset = options.assets.findById(executor, entityId);
      if (asset === null) {
        throw new DomainError('NOT_FOUND');
      }

      // Canonical projection обычным workflow не удаляется (ADR-024, ADR-048).
      // Проверка стоит до расчёта пути: файл канонической версии лежит вне
      // корня ассета, и без этой проверки отказ был бы невнятным.
      if (asset.isCanonical === 1 || asset.canonicalVersionId !== null) {
        throw new DomainError('CANONICAL_DELETE_FORBIDDEN');
      }

      return {
        projectId: asset.projectId,
        rootPath: assetRootPath(asset.projectId, asset.id),
        scope: 'file',
        filePath: relativeFilePath(asset),
      };
    },

    preflight(executor: TransactionClient, entityId: string): void {
      const asset = options.assets.findById(executor, entityId);
      if (asset === null) {
        throw new DomainError('NOT_FOUND');
      }

      // Canonical projection обычным workflow не удаляется (ADR-024, ADR-048).
      if (asset.isCanonical === 1 || asset.canonicalVersionId !== null) {
        throw new DomainError('CANONICAL_DELETE_FORBIDDEN');
      }

      // Ассет, связанный со сценой, удалить нельзя: связь объявлена как
      // RESTRICT, и разрыв связи повредил бы производственный объект.
      const links = options.sceneLinks.listByAsset(executor, entityId);
      if (links.length > 0) {
        throw new DomainError('DELETE_TARGET_IN_USE', {
          details: {
            conflictingSceneIds: links.map((link) => link.sceneId).sort(),
          },
        });
      }

      // Фон локации — тоже используемое содержимое: без него локация теряет
      // плашку, а внешний ключ запретил бы удаление молча.
      const locationIds = options.locations.findLocationIdsByBackgroundAsset(executor, entityId);
      if (locationIds.length > 0) {
        throw new DomainError('DELETE_TARGET_IN_USE', {
          details: {
            conflictingLocationIds: [...locationIds].sort(),
          },
        });
      }
    },

    deleteMetadata(executor: TransactionClient, entityId: string): unknown {
      const asset = options.assets.findById(executor, entityId);
      if (asset === null) {
        throw new DomainError('NOT_FOUND');
      }

      const payload: AssetRestorePayload = {
        asset,
        sceneLinks: options.sceneLinks.listByAsset(executor, entityId),
      };

      options.assets.delete(executor, entityId);

      options.audit.record(
        {
          projectId: asset.projectId,
          actor: 'local_user',
          action: 'asset.deleted',
          entityType: 'asset',
          entityId,
          summary: 'Ассет удалён, содержимое перемещено в карантин',
        },
        executor,
      );

      return payload;
    },

    restoreMetadata(executor: TransactionClient, snapshot: unknown): void {
      const payload = parsePayload(snapshot);
      if (payload === null) {
        throw new DomainError('INTERNAL_ERROR');
      }

      options.assets.insert(executor, payload.asset);
      for (const link of payload.sceneLinks) {
        options.sceneLinks.insert(executor, link);
      }
    },

    describe(snapshot: unknown): string {
      const payload = parsePayload(snapshot);
      if (payload === null) {
        return '';
      }
      return payload.asset.name;
    },
  };

  /**
   * Возвращает путь файла ассета относительно корня удаления.
   *
   * Корень ассета — `assets/<project-id>/<asset-id>`; файл лежит внутри него.
   */
  function relativeFilePath(asset: AssetRecord): string {
    const prefix = `${assetRootPath(asset.projectId, asset.id)}/`;
    if (!asset.storedPath.startsWith(prefix)) {
      throw new DomainError('PATH_OUTSIDE_STORAGE_ROOT');
    }
    return asset.storedPath.slice(prefix.length);
  }
}

/** Разбирает снимок metadata ассета. */
function parsePayload(snapshot: unknown): AssetRestorePayload | null {
  if (typeof snapshot !== 'object' || snapshot === null) {
    return null;
  }

  const record = snapshot as { readonly asset?: unknown; readonly sceneLinks?: unknown };
  if (typeof record.asset !== 'object' || record.asset === null) {
    return null;
  }

  const asset = record.asset as AssetRecord;
  if (typeof asset.id !== 'string' || typeof asset.storedPath !== 'string') {
    return null;
  }

  const links = Array.isArray(record.sceneLinks)
    ? (record.sceneLinks as AssetRestorePayload['sceneLinks'])
    : [];

  return { asset, sceneLinks: links };
}
