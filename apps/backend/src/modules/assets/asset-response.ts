/**
 * Преобразование строки ассета в ответ API.
 *
 * Метаданные и связи сцена читаются отдельно и передаются готовыми: ответ
 * собирается в одном месте, чтобы форма одинакова во всех маршрутах.
 */
import type { AssetResponse } from '@mig-studio/contracts';

import { toIsoTimestamp } from '../../infrastructure/clock.js';
import type { AssetRecord } from './asset-repository.js';
import type { ParsedAssetMetadata } from './asset-metadata.js';

/** Преобразует строку ассета в ответ API. */
export function toAssetResponse(
  record: AssetRecord,
  sceneIds: readonly string[],
  metadata: ParsedAssetMetadata,
): AssetResponse {
  return {
    id: record.id,
    projectId: record.projectId,
    episodeId: record.episodeId,
    name: record.name,
    category: record.category,
    description: record.description,
    storedPath: record.storedPath,
    mimeType: record.mimeType,
    sizeBytes: record.sizeBytes,
    checksumSha256: record.checksumSha256,
    status: record.status,
    isCanonical: record.isCanonical === 1,
    canonicalVersionId: record.canonicalVersionId,
    supersedesAssetId: metadata.revision.supersedesAssetId,
    supersededByAssetId: metadata.revision.supersededByAssetId,
    sceneIds: [...sceneIds],
    metadata: metadata.data,
    createdAt: toIsoTimestamp(record.createdAt),
    updatedAt: toIsoTimestamp(record.updatedAt),
  };
}
