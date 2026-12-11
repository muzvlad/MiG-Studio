/**
 * Диагностика файлов без владельца.
 *
 * Файл в storage, не описанный ни одной строкой metadata, — orphan: никто не
 * знает, что это и можно ли его удалять. Такие файлы появляются после аварии
 * между перемещением файла и коммитом транзакции, при ручном копировании в
 * storage или при удалении metadata в обход workflow.
 *
 * Диагностика сравнивает содержимое storage с метаданными и сообщает о
 * найденных orphan-файлах. Файлы старше порога переносятся в карантин через
 * обычную операцию удаления: байты не уничтожаются, операция остаётся в
 * журнале, файл можно вернуть (`docs/TEST_SPECIFICATION.md` TC-09-10).
 *
 * Проверяются только корни, которые модуль карантина имеет право трогать:
 * каталоги ассетов, сцен и эпизодов. Каталог результатов задач, temp и
 * каталоги проекта `canonical` и `manifests` в проверку не входят: у них нет
 * корня в allowlist удаления.
 */
import { type Dirent } from 'node:fs';
import { readdir as readdirAsync } from 'node:fs/promises';

import type { OrphanFile } from '@mig-studio/contracts';
import { listStorageFilesAsync, resolveStoragePath } from '@mig-studio/media-core';
import { withTransaction, type DatabaseClient, type TransactionClient } from '@mig-studio/database';

import type { Clock } from '../../infrastructure/clock.js';
import { toIsoTimestamp } from '../../infrastructure/clock.js';
import {
  ASSETS_DIRECTORY_NAME,
  EPISODES_DIRECTORY_NAME,
  PROJECTS_DIRECTORY_NAME,
  SCENES_DIRECTORY_NAME,
} from './deletion-roots.js';

/** Порог возраста orphan-файла для переноса в карантин: 24 часа. */
export const ORPHAN_MAX_AGE_HOURS = 24;

/** Срок жизни кэша диагностики: повторное открытие страницы не обходит диск. */
export const STORAGE_DIAGNOSTICS_CACHE_TTL_MS = 30_000;

/** Шаблон UUID: идентификаторы домена формируются сервером. */
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Найденный файл без владельца. */
export interface OrphanStorageFile {
  /** Относительный путь файла внутри storage root. */
  readonly relativePath: string;
  /** Размер файла в байтах. */
  readonly sizeBytes: number;
  /** Время последнего изменения файла в миллисекундах epoch. */
  readonly modifiedAt: number;
}

/** Порт чтения владельцев файлов storage. */
export interface StorageOwnerReader {
  /** Возвращает пути файлов, принадлежащих ассетам. */
  listAssetStoredPaths(executor: TransactionClient): string[];
  /** Возвращает идентификаторы существующих сцен. */
  listSceneIds(executor: TransactionClient): string[];
  /** Возвращает идентификаторы существующих эпизодов. */
  listEpisodeIds(executor: TransactionClient): string[];
}

/** Зависимости диагностики хранилища. */
export interface StorageDiagnosticsOptions {
  readonly client: DatabaseClient;
  readonly owners: StorageOwnerReader;
  readonly clock: Clock;
  /** Корень storage. */
  readonly storageRoot: string;
  /** Порог возраста файла для переноса в карантин, в часах. */
  readonly orphanMaxAgeHours?: number;
  /** Срок жизни кэша отчёта, в миллисекундах. */
  readonly cacheTtlMs?: number;
}

/** Результат проверки хранилища. */
export interface StorageDiagnosticsReport {
  /** Файлы без владельца. */
  readonly orphans: readonly OrphanFile[];
  /** Порог возраста файла для переноса в карантин, в часах. */
  readonly orphanMaxAgeHours: number;
  /** Время проверки хранилища в миллисекундах epoch. */
  readonly checkedAt: number;
}

/** Служба диагностики файлового хранилища. */
export interface StorageDiagnosticsService {
  /** Проверяет storage и возвращает найденные orphan-файлы. */
  scan(): Promise<StorageDiagnosticsReport>;
  /** Сбрасывает кэш: следующая проверка пересчитывает состав storage. */
  invalidate(): void;
}

/** Создаёт службу диагностики хранилища. */
export function createStorageDiagnosticsService(
  options: StorageDiagnosticsOptions,
): StorageDiagnosticsService {
  const orphanMaxAgeHours = options.orphanMaxAgeHours ?? ORPHAN_MAX_AGE_HOURS;
  const cacheTtlMs = options.cacheTtlMs ?? STORAGE_DIAGNOSTICS_CACHE_TTL_MS;

  let cached: { readonly report: StorageDiagnosticsReport; readonly expiresAt: number } | null = null;

  return {
    async scan(): Promise<StorageDiagnosticsReport> {
      const now = options.clock.now();
      if (cached !== null && cached.expiresAt > now) {
        return cached.report;
      }

      const report = await scanStorage(options, orphanMaxAgeHours, now);
      cached = { report, expiresAt: now + cacheTtlMs };
      return report;
    },

    invalidate(): void {
      cached = null;
    },
  };
}

/** Проверяет storage и собирает отчёт об orphan-файлах. */
async function scanStorage(
  options: StorageDiagnosticsOptions,
  orphanMaxAgeHours: number,
  now: number,
): Promise<StorageDiagnosticsReport> {
  const owners = withTransaction(options.client, (tx) => ({
    assetPaths: new Set(options.owners.listAssetStoredPaths(tx)),
    sceneIds: new Set(options.owners.listSceneIds(tx)),
    episodeIds: new Set(options.owners.listEpisodeIds(tx)),
  }));

  const orphans: OrphanFile[] = [];

  for (const file of await collectOrphanFiles(options.storageRoot, owners)) {
    const ageHours = Math.max(0, (now - file.modifiedAt) / (60 * 60 * 1000));
    orphans.push({
      relativePath: file.relativePath,
      sizeBytes: file.sizeBytes,
      modifiedAt: toIsoTimestamp(file.modifiedAt),
      ageHours: Math.round(ageHours * 100) / 100,
      // Факт переноса в карантин фиксирует операция удаления: пока её нет,
      // файл остаётся на месте.
      quarantined: false,
    });
  }

  orphans.sort((left, right) => (left.relativePath < right.relativePath ? -1 : 1));

  return { orphans, orphanMaxAgeHours, checkedAt: now };
}

/**
 * Перечисляет файлы storage, у которых нет владельца.
 *
 * Владелец файла ассета — строка `assets` с совпадающим `stored_path`.
 * Владелец файла сцены или эпизода — сама строка `scenes` или `episodes`:
 * каталог целиком принадлежит сущности, отдельные файлы в нём не описаны.
 *
 * Проверяются только каталоги ассетов, сцен и эпизодов. Каталоги проекта
 * `canonical` и `manifests`, а также каталог результатов задач и temp
 * в проверку не входят: у них нет корня в allowlist удаления, и их файлы
 * принадлежат другому workflow, а не сценам и эпизодам.
 *
 * Обход асинхронный: проверка не блокирует обработку других запросов
 * (ADR-057).
 */
export async function collectOrphanFiles(
  storageRoot: string,
  owners: {
    readonly assetPaths: ReadonlySet<string>;
    readonly sceneIds: ReadonlySet<string>;
    readonly episodeIds: ReadonlySet<string>;
  },
): Promise<OrphanStorageFile[]> {
  const orphans: OrphanStorageFile[] = [];

  for (const file of await listStorageFilesAsync(storageRoot, ASSETS_DIRECTORY_NAME)) {
    const relativePath = `${ASSETS_DIRECTORY_NAME}/${file.relativePath}`;
    if (owners.assetPaths.has(relativePath)) {
      continue;
    }
    orphans.push({
      relativePath,
      sizeBytes: file.sizeBytes,
      modifiedAt: file.modifiedAt,
    });
  }

  for (const projectId of await listProjectDirectories(storageRoot)) {
    for (const [kind, entityIds] of [
      [SCENES_DIRECTORY_NAME, owners.sceneIds],
      [EPISODES_DIRECTORY_NAME, owners.episodeIds],
    ] as const) {
      const root = `${PROJECTS_DIRECTORY_NAME}/${projectId}/${kind}`;

      for (const file of await listStorageFilesAsync(storageRoot, root)) {
        // Путь внутри каталога вида: `<entity-id>/<файл…>`. Файл без каталога
        // сущности не имеет владельца по построению.
        const [entityId, ...rest] = file.relativePath.split('/');
        if (entityId !== undefined && rest.length > 0 && entityIds.has(entityId)) {
          continue;
        }
        orphans.push({
          relativePath: `${root}/${file.relativePath}`,
          sizeBytes: file.sizeBytes,
          modifiedAt: file.modifiedAt,
        });
      }
    }
  }

  return orphans;
}

/**
 * Возвращает идентификаторы каталогов проектов, существующих в storage.
 *
 * Имя каталога должно быть UUID: иначе это не каталог проекта, а посторонний
 * файл, и его содержимое не имеет отношения к доменным сущностям.
 */
export async function listProjectDirectories(storageRoot: string): Promise<string[]> {
  const projectsRoot = resolveStoragePath(storageRoot, PROJECTS_DIRECTORY_NAME);

  let entries: Dirent[];
  try {
    entries = await readdirAsync(projectsRoot, { withFileTypes: true });
  } catch {
    return [];
  }

  return entries
    .filter((entry) => entry.isDirectory() && !entry.isSymbolicLink())
    .map((entry) => entry.name)
    .filter((name) => UUID_PATTERN.test(name));
}
