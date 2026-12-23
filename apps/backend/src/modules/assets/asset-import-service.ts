/**
 * Потоковый импорт ассетов.
 *
 * Содержимое файла не попадает в память целиком: поток читается частями,
 * пишется во временный файл внутри `storage/temp`, а SHA-256 вычисляется по
 * ходу записи (`docs/ARCHITECTURE.md` §8.2).
 *
 * Порядок импорта:
 *
 * 1. проверка проекта и эпизода;
 * 2. проверка лимитов `max_file_bytes` и `max_batch_bytes`;
 * 3. проверка свободного места;
 * 4. проверка расширения, MIME и magic bytes;
 * 5. нормализация имени файла без потери исходного display name;
 * 6. потоковая запись во временный файл с контролем фактического размера;
 * 7. вычисление SHA-256 по потоку;
 * 8. проверка дубликата в пределах проекта;
 * 9. создание ID ассета и финального каталога;
 * 10. атомарное перемещение temp-файла в `storage/assets/<project-id>/<asset-id>`;
 * 11. транзакция записи metadata и журнала действий;
 * 12. при ошибке temp-файл и созданный файл удаляются.
 */
import { createHash, randomUUID } from 'node:crypto';
import { createWriteStream, mkdirSync, rmSync, existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Readable } from 'node:stream';
import { finished } from 'node:stream/promises';
import { setTimeout as delay } from 'node:timers/promises';

import type {
  AssetImportLimits,
  AssetImportResponse,
  AssetImportResult,
} from '@mig-studio/contracts';
import { withTransaction, type DatabaseClient } from '@mig-studio/database';
import {
  MediaTypeMismatchError,
  UnsupportedMediaTypeError,
  atomicMove,
  detectMediaType,
  freeSpaceBytes,
  isWindowsReservedName,
  mediaTypeByExtension,
  resolveStoragePath,
} from '@mig-studio/media-core';
import type { AssetCategory } from '@mig-studio/shared';

import type { Clock } from '../../infrastructure/clock.js';
import { measureAudioDurationMs } from '../../infrastructure/media-duration.js';
import type { AuditModule } from '../audit/audit-module.js';
import { DomainError } from '../domain-error.js';
import type { ProjectStatusReader } from '../projects/project-repository.js';
import { requireActiveProject } from '../projects/project-access.js';
import { parseAssetMetadata, serializeAssetMetadata } from './asset-metadata.js';
import type { AssetRepository } from './asset-repository.js';
import { toAssetResponse } from './asset-response.js';
import type { ImportLimitsRepository } from './import-limits-repository.js';

/** Каталог временных файлов импорта внутри storage. */
export const IMPORT_TEMP_DIRECTORY = 'temp/assets';

/** Число байт заголовка, достаточное для определения типа файла. */
const HEADER_SIZE = 64;

/** Максимальная длина имени файла внутри каталога ассета. */
const MAX_STORED_NAME_LENGTH = 120;

/** Максимальная длина расширения имени файла внутри каталога ассета. */
const MAX_STORED_EXTENSION_LENGTH = 16;

/** Задержка между попытками удаления временного файла импорта. */
const TEMP_CLEANUP_RETRY_MS = 50;

/** Число попыток удаления временного файла импорта. */
const TEMP_CLEANUP_MAX_ATTEMPTS = 4;

/** Минимальный логгер, нужный модулю импорта. */
export interface AssetImportLogger {
  warn(bindings: Record<string, unknown>, message?: string): void;
}

/** Входящий файл импорта. */
export interface IncomingAssetFile {
  /** Имя файла, заявленное клиентом. */
  readonly filename: string;
  /** Поток содержимого. */
  readonly stream: Readable;
}

/** Параметры пакетного импорта. */
export interface AssetImportRequest {
  /** Категория создаваемых ассетов. */
  readonly category: AssetCategory;
  /** Эпизод, которому принадлежит импортируемый материал. */
  readonly episodeId?: string | null;
  /** Описание, одинаковое для всех файлов пакета. */
  readonly description?: string;
  /**
   * Отображаемое имя материала.
   *
   * По умолчанию имя берётся из имени файла. Службы, которые знают лучшее
   * имя (например, генерация изображений, где имя задаёт пользователь),
   * передают его явно.
   */
  readonly displayName?: string;
  /** Пользовательские метаданные материала. */
  readonly metadata?: Record<string, unknown>;
}

/** Зависимости сервиса импорта. */
export interface AssetImportServiceOptions {
  readonly client: DatabaseClient;
  readonly assets: AssetRepository;
  readonly limits: ImportLimitsRepository;
  readonly projects: ProjectStatusReader;
  readonly audit: AuditModule;
  readonly clock: Clock;
  /** Корень storage. */
  readonly storageRoot: string;
  /** Подменяемый генератор идентификатора для детерминированных тестов. */
  readonly generateId?: () => string;
  /** Подменяемый источник сведений о свободном месте. */
  readonly freeSpaceReader?: (storageRoot: string) => number;
  /**
   * Измеритель длительности аудио.
   *
   * Вызывается один раз при импорте аудиофайла, вне транзакции: измеренная
   * длительность сохраняется в метаданных ассета и больше не измеряется при
   * каждом рендере.
   */
  readonly durationReader?: (absolutePath: string) => Promise<number | null>;
  /** Логгер технических событий импорта. */
  readonly logger?: AssetImportLogger;
  /**
   * Сбрасывает кэш диагностики хранилища.
   *
   * После импорта состав файлов storage меняется: кэш должен быть сброшен,
   * иначе следующая диагностика покажет устаревший результат.
   */
  readonly invalidateStorageDiagnostics?: () => void;
}

/** Сервис потокового импорта ассетов. */
export interface AssetImportService {
  /**
   * Импортирует пакет файлов в проект.
   *
   * Файлы обрабатываются по мере чтения потока: содержимое файла не попадает в
   * память целиком и не накапливается в очереди multipart-разбора.
   */
  importFiles(
    projectId: string,
    files: AsyncIterable<IncomingAssetFile>,
    request: AssetImportRequest,
  ): Promise<AssetImportResponse>;
  /** Возвращает действующие лимиты импорта. */
  readLimits(): AssetImportLimits;
}

/** Создаёт сервис импорта ассетов. */
export function createAssetImportService(
  options: AssetImportServiceOptions,
): AssetImportService {
  const generateId = options.generateId ?? randomUUID;
  const freeSpaceReader = options.freeSpaceReader ?? freeSpaceBytes;
  const durationReader =
    options.durationReader ??
    (async (absolutePath: string) => {
      const durationMs = await measureAudioDurationMs(absolutePath, null);
      return durationMs > 0 ? durationMs : null;
    });

  /** Каталог временных файлов импорта. */
  const tempDirectory = resolve(options.storageRoot, IMPORT_TEMP_DIRECTORY);

  return {
    readLimits(): AssetImportLimits {
      return withTransaction(options.client, (tx) => options.limits.read(tx));
    },

    async importFiles(
      projectId: string,
      files: AsyncIterable<IncomingAssetFile>,
      request: AssetImportRequest,
    ): Promise<AssetImportResponse> {
      const limits = withTransaction(options.client, (tx) => options.limits.read(tx));

      withTransaction(options.client, (tx) => {
        requireActiveProject(options.projects, tx, projectId);
      });

      const freeAtStart = freeSpaceReader(options.storageRoot);
      if (freeAtStart <= 0) {
        throw new DomainError('ASSET_IMPORT_FAILED', {
          message: 'В хранилище не осталось свободного места для импорта.',
          details: { freeBytes: freeAtStart },
        });
      }

      const items: AssetImportResult[] = [];
      let batchBytes = 0;

      for await (const file of files) {
        const imported = await importSingleFile(
          projectId,
          file,
          request,
          limits,
          freeAtStart,
          batchBytes,
        );
        batchBytes += imported.sizeBytes;
        items.push(imported.result);
      }

      if (items.length === 0) {
        throw new DomainError('DOMAIN_VALIDATION_FAILED', {
          message: 'В запросе импорта нет ни одного файла.',
        });
      }

      // Состав storage изменился: кэш диагностики сбрасывается.
      options.invalidateStorageDiagnostics?.();

      return { items, totalBytes: batchBytes };
    },
  };

  /** Импортирует один файл пакета. */
  async function importSingleFile(
    projectId: string,
    file: IncomingAssetFile,
    request: AssetImportRequest,
    limits: AssetImportLimits,
    freeAtStart: number,
    batchBytesBefore: number,
  ): Promise<{ readonly result: AssetImportResult; readonly sizeBytes: number }> {
    const displayName = normalizeDisplayName(request.displayName ?? file.filename);
    const storedName = normalizeStoredFileName(file.filename);

    if (mediaTypeByExtension(storedName) === undefined) {
      destroyStream(file.stream);
      throw new DomainError('ASSET_TYPE_NOT_ALLOWED', {
        message: 'Тип файла не входит в allowlist студии.',
        details: { fileName: displayName },
      });
    }

    mkdirSync(tempDirectory, { recursive: true });
    const tempPath = join(tempDirectory, `${generateId()}.part`);

    let written: WrittenFile;
    try {
      written = await writeToTempFile(file.stream, tempPath, limits, freeAtStart, batchBytesBefore);
    } catch (error: unknown) {
      await removeTempFile(tempPath);
      throw error;
    }

    try {
      let descriptor: ReturnType<typeof detectMediaType>;
      try {
        descriptor = detectMediaType(storedName, written.header);
      } catch (error: unknown) {
        if (error instanceof UnsupportedMediaTypeError) {
          throw new DomainError('ASSET_TYPE_NOT_ALLOWED', {
            message: 'Тип файла не входит в allowlist студии.',
            details: { fileName: displayName },
          });
        }
        if (error instanceof MediaTypeMismatchError) {
          throw new DomainError('ASSET_TYPE_MISMATCH', {
            message: 'Содержимое файла не соответствует его расширению.',
            details: { fileName: displayName, extension: storedName.split('.').pop() ?? '' },
          });
        }
        throw error;
      }

      const duplicate = withTransaction(options.client, (tx) =>
        options.assets.findByChecksum(tx, projectId, written.checksum),
      );

      if (duplicate !== null) {
        // Verify the file actually exists in storage for the duplicate.
        // If the file is missing (e.g., was deleted or never saved), proceed with import.
        const duplicatePath = resolveStoragePath(options.storageRoot, duplicate.storedPath);
        if (existsSync(duplicatePath)) {
          return {
            result: {
              asset: toAssetResponse(
                duplicate,
                [],
                parseAssetMetadata(duplicate.metadataJson),
              ),
              duplicate: true,
            },
            sizeBytes: duplicate.sizeBytes,
          };
        }
        // File missing for duplicate - remove stale record and proceed with import.
        withTransaction(options.client, (tx) => {
          options.assets.delete(tx, duplicate.id);
        });
        // Also remove the orphaned asset directory if it exists.
        const orphanDir = resolveStoragePath(options.storageRoot, `assets/${projectId}/${duplicate.id}`);
        if (existsSync(orphanDir)) {
          rmSync(orphanDir, { recursive: true, force: true });
        }
      }

      // Длительность аудио измеряется один раз, вне транзакции: внешний
      // процесс не должен выполняться при открытой базе. Результат
      // сохраняется в метаданных ассета и переиспользуется при рендере.
      const durationMs =
        request.category === 'audio' && descriptor.mimeType.startsWith('audio/')
          ? await durationReader(tempPath)
          : null;

      const assetId = generateId();
      const assetRoot = `assets/${projectId}/${assetId}`;
      const storedPath = `${assetRoot}/${storedName}`;
      const now = options.clock.now();

      const assetDirectory = resolveStoragePath(options.storageRoot, assetRoot);
      mkdirSync(assetDirectory, { recursive: true });

      const finalPath = resolveStoragePath(options.storageRoot, storedPath);
      try {
        atomicMove(tempPath, finalPath);
      } catch (error: unknown) {
        rmSync(assetDirectory, { recursive: true, force: true });
        throw new DomainError('ASSET_IMPORT_FAILED', {
          message: 'Не удалось сохранить импортированный файл.',
          details: { fileName: displayName },
          cause: error,
        });
      }

      try {
        withTransaction(options.client, (tx) => {
          options.assets.insert(tx, {
            id: assetId,
            projectId,
            episodeId: request.episodeId ?? null,
            canonicalVersionId: null,
            name: displayName,
            category: request.category,
            description: request.description ?? '',
            storedPath,
            mimeType: descriptor.mimeType,
            sizeBytes: written.sizeBytes,
            checksumSha256: written.checksum,
            status: 'draft',
            isCanonical: 0,
            metadataJson: serializeAssetMetadata(
              request.metadata ?? {},
              { supersedesAssetId: null, supersededByAssetId: null },
              { durationMs },
            ),
            createdAt: now,
            updatedAt: now,
          });

          options.audit.record(
            {
              projectId,
              actor: 'local_user',
              action: 'asset.imported',
              entityType: 'asset',
              entityId: assetId,
              summary: 'Ассет импортирован',
              details: {
                fileName: displayName,
                mimeType: descriptor.mimeType,
                sizeBytes: written.sizeBytes,
                checksumSha256: written.checksum,
              },
            },
            tx,
          );
        });
      } catch (error: unknown) {
        rmSync(finalPath, { force: true });
        rmSync(assetDirectory, { recursive: true, force: true });
        throw new DomainError('ASSET_IMPORT_FAILED', {
          message: 'Не удалось записать метаданные импортированного файла.',
          details: { fileName: displayName },
          cause: error,
        });
      }

      const record = withTransaction(options.client, (tx) => options.assets.findById(tx, assetId));
      if (record === null) {
        throw new DomainError('INTERNAL_ERROR');
      }

      return {
        result: {
          asset: toAssetResponse(record, [], parseAssetMetadata(record.metadataJson)),
          duplicate: false,
        },
        sizeBytes: record.sizeBytes,
      };
    } finally {
      await removeTempFile(tempPath);
    }
  }

  /**
   * Удаляет временный файл импорта.
   *
   * Ошибка очистки не маскирует исходную ошибку импорта: файл мог быть ещё не
   * освобождён антивирусом, и пользователь должен увидеть причину отказа, а не
   * сообщение об очистке (`docs/reports/CODE_REVIEW_2026-12-10.md` §3.5).
   */
  async function removeTempFile(path: string): Promise<void> {
    for (let attempt = 1; attempt <= TEMP_CLEANUP_MAX_ATTEMPTS; attempt += 1) {
      try {
        rmSync(path, { force: true });
        return;
      } catch (error: unknown) {
        if (attempt === TEMP_CLEANUP_MAX_ATTEMPTS) {
          options.logger?.warn(
            {
              event: 'asset_import.temp_cleanup_failed',
              fileName: path.split(/[\\/]/u).at(-1) ?? '',
              attempts: attempt,
              errorName: error instanceof Error ? error.name : 'unknown',
            },
            'временный файл импорта не удалён',
          );
          return;
        }
        await delay(TEMP_CLEANUP_RETRY_MS);
      }
    }
  }

  /** Пишет поток во временный файл, считая размер и SHA-256. */
  async function writeToTempFile(
    stream: Readable,
    tempPath: string,
    limits: AssetImportLimits,
    freeAtStart: number,
    batchBytesBefore: number,
  ): Promise<WrittenFile> {
    const hash = createHash('sha256');
    const output = createWriteStream(tempPath);
    const headerChunks: Buffer[] = [];
    let headerLength = 0;
    let sizeBytes = 0;

    try {
      for await (const chunk of stream) {
        const buffer = chunk as Buffer;

        if (headerLength < HEADER_SIZE) {
          headerChunks.push(buffer);
          headerLength += buffer.length;
        }

        hash.update(buffer);
        sizeBytes += buffer.length;

        if (sizeBytes > limits.maxFileBytes) {
          destroyStream(stream);
          throw new DomainError('ASSET_IMPORT_LIMIT_EXCEEDED', {
            message: 'Файл превышает допустимый размер.',
            details: {
              actualBytes: sizeBytes,
              maxFileBytes: limits.maxFileBytes,
            },
          });
        }

        if (batchBytesBefore + sizeBytes > limits.maxBatchBytes) {
          destroyStream(stream);
          throw new DomainError('ASSET_IMPORT_LIMIT_EXCEEDED', {
            message: 'Пакет импорта превышает допустимый суммарный размер.',
            details: {
              actualBytes: batchBytesBefore + sizeBytes,
              maxBatchBytes: limits.maxBatchBytes,
            },
          });
        }

        if (sizeBytes > freeAtStart) {
          destroyStream(stream);
          throw new DomainError('ASSET_IMPORT_FAILED', {
            message: 'В хранилище не осталось свободного места для импорта.',
            details: { actualBytes: sizeBytes, freeBytes: freeAtStart },
          });
        }

        if (!output.write(buffer)) {
          await new Promise<void>((resolvePromise) => {
            output.once('drain', resolvePromise);
          });
        }
      }

      const closed = finished(output);
      output.end();
      await closed;
    } catch (error: unknown) {
      output.destroy();
      // Файл мог быть ещё не освобождён операционной системой: дожидаемся
      // закрытия потока, иначе очистка на Windows падает с `EPERM`/`EBUSY`.
      await finished(output).catch(() => undefined);
      if (error instanceof DomainError) {
        throw error;
      }
      throw new DomainError('ASSET_IMPORT_FAILED', {
        message: 'Не удалось прочитать импортируемый файл.',
        cause: error,
      });
    }

    return {
      sizeBytes,
      checksum: hash.digest('hex'),
      header: Buffer.concat(headerChunks).subarray(0, HEADER_SIZE),
    };
  }
}

/** Результат потоковой записи временного файла. */
interface WrittenFile {
  readonly sizeBytes: number;
  readonly checksum: string;
  readonly header: Buffer;
}

/** Нормализует отображаемое имя файла. */
export function normalizeDisplayName(fileName: string): string {
  const base = baseName(fileName);
  const trimmed = base.trim();
  if (trimmed === '') {
    return 'Файл';
  }
  return trimmed.length > 200 ? trimmed.slice(0, 200) : trimmed;
}

/**
 * Нормализует имя файла внутри каталога ассета.
 *
 * Директории отбрасываются, небезопасные символы заменяются, длина
 * ограничивается целиком: и основа имени, и расширение. Имя используется как
 * имя файла в storage и не может выйти за пределы каталога ассета.
 *
 * Windows резервирует `CON`, `NUL` и подобные имена с любым расширением, поэтому
 * `con.png` получает безопасный префикс `_con.png`: файл пользователя полезен,
 * импорт не отклоняется (`docs/reports/CODE_REVIEW_2026-12-10.md` §3.5).
 */
export function normalizeStoredFileName(fileName: string): string {
  const base = baseName(fileName);
  const rawExtension = extensionOf(base);
  const stem = rawExtension === '' ? base : base.slice(0, base.length - rawExtension.length - 1);

  const extension = rawExtension.slice(0, MAX_STORED_EXTENSION_LENGTH);
  const extensionSuffix = extension === '' ? '' : `.${extension}`;
  // Один символ резервируется под безопасный префикс зарезервированного имени.
  const stemLimit = Math.max(1, MAX_STORED_NAME_LENGTH - extensionSuffix.length - 1);

  const safeStem = stem
    .replace(/[^A-Za-z0-9._-]/gu, '_')
    .replace(/\.+/gu, '.')
    .replace(/^[.]+/u, '')
    .slice(0, stemLimit)
    .replace(/[. ]+$/u, '');

  const safe = safeStem === '' ? 'file' : safeStem;
  const prefixed = isWindowsReservedName(safe) ? `_${safe}` : safe;
  return `${prefixed}${extensionSuffix}`;
}

/** Возвращает имя файла без каталогов. */
function baseName(fileName: string): string {
  const normalized = fileName.replaceAll('\\', '/');
  const separator = normalized.lastIndexOf('/');
  return separator === -1 ? normalized : normalized.slice(separator + 1);
}

/** Возвращает расширение файла в нижнем регистре. */
function extensionOf(fileName: string): string {
  const separator = fileName.lastIndexOf('.');
  if (separator <= 0 || separator === fileName.length - 1) {
    return '';
  }
  return fileName.slice(separator + 1).toLowerCase();
}

/** Закрывает поток, не дожидаясь его конца. */
function destroyStream(stream: Readable): void {
  if (!stream.destroyed) {
    stream.destroy();
  }
}
