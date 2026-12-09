/**
 * Метаданные ассета и ревизии обычных материалов.
 *
 * Отдельной таблицы ревизий обычных ассетов нет: схема зафиксирована одной
 * миграцией, а изменение схемы на этом этапе не выполняется. Связь «этот
 * ассет заменяет предыдущий» хранится в `assets.metadata_json` отдельным
 * блоком `revision`, чтобы не смешиваться с пользовательскими полями.
 */
import { DomainError } from '../domain-error.js';

/** Пользовательские метаданные ассета. */
export type AssetUserMetadata = Record<string, unknown>;

/** Связь ревизий ассета. */
export interface AssetRevisionMetadata {
  /** Ассет, который заменяет этот. */
  readonly supersedesAssetId: string | null;
  /** Ассет, который заменён этим. */
  readonly supersededByAssetId: string | null;
}

/** Разобранное содержимое `assets.metadata_json`. */
export interface ParsedAssetMetadata {
  readonly data: AssetUserMetadata;
  readonly revision: AssetRevisionMetadata;
}

/** Сериализует метаданные ассета для `assets.metadata_json`. */
export function serializeAssetMetadata(
  data: AssetUserMetadata,
  revision: AssetRevisionMetadata,
): string {
  return JSON.stringify({
    data,
    revision: {
      supersedesAssetId: revision.supersedesAssetId,
      supersededByAssetId: revision.supersededByAssetId,
    },
  });
}

/** Разбирает `assets.metadata_json`. */
export function parseAssetMetadata(json: string): ParsedAssetMetadata {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json) as unknown;
  } catch {
    throw new DomainError('INTERNAL_ERROR');
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new DomainError('INTERNAL_ERROR');
  }

  const record = parsed as Record<string, unknown>;
  const data = record['data'];
  const revision = record['revision'];

  return {
    data:
      typeof data === 'object' && data !== null && !Array.isArray(data)
        ? (data as AssetUserMetadata)
        : {},
    revision: {
      supersedesAssetId: readNullableString(revision, 'supersedesAssetId'),
      supersededByAssetId: readNullableString(revision, 'supersededByAssetId'),
    },
  };
}

/** Читает строковое поле объекта или `null`. */
function readNullableString(source: unknown, key: string): string | null {
  if (typeof source !== 'object' || source === null) {
    return null;
  }
  const value = (source as Record<string, unknown>)[key];
  return typeof value === 'string' && value !== '' ? value : null;
}
