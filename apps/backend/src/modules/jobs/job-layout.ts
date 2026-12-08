/**
 * Раскладка каталогов задач: temp-каталог попытки и каталог результата.
 *
 * Граница модуля: backend вычисляет финальный путь результата из `job_id` и
 * типа задачи, worker финальный путь не задаёт и не может задать (ADR-047).
 * Единственный write target worker'а — temp-каталог его попытки:
 * `storage/temp/jobs/<job-id>/attempt-<attempt-number>-<attempt-id>/`.
 */
import { canonicalizeRelativePath, resolveStoragePath, toStorageRelativePath } from '@mig-studio/media-core';

/** Каталог temp внутри storage. */
export const TEMP_DIRECTORY_NAME = 'temp';

/** Каталог результатов внутри storage. */
export const RESULTS_DIRECTORY_NAME = 'renders';

/** Каталог карантина внутри storage. */
export const QUARANTINE_DIRECTORY_NAME = 'quarantine';

/** Раскладка каталогов задач. */
export interface JobLayout {
  /** Относительный путь temp-каталога попытки внутри storage. */
  attemptTempDir(jobId: string, attemptNumber: number, attemptId: string): string;
  /** Абсолютный путь temp-каталога попытки. */
  attemptTempPath(jobId: string, attemptNumber: number, attemptId: string): string;
  /** Относительный путь каталога результатов задачи внутри storage. */
  resultDir(jobId: string): string;
  /** Абсолютный путь каталога результатов задачи. */
  resultPath(jobId: string): string;
  /** Абсолютный путь файла результата по имени файла. */
  resultFilePath(jobId: string, fileName: string): string;
  /** Относительный путь файла результата по имени файла. */
  resultFileRelative(jobId: string, fileName: string): string;
  /** Абсолютный путь файла в карантине при расхождении checksum. */
  quarantineFilePath(jobId: string, attemptId: string, fileName: string): string;
}

/**
 * Создаёт раскладку каталогов задач для storage root.
 *
 * Идентификаторы задач и попыток — UUID, формируемые сервером: путь строится
 * только из них и дополнительно проверяется на выход за пределы storage root.
 */
export function createJobLayout(storageRoot: string): JobLayout {
  const attemptTempDir = (jobId: string, attemptNumber: number, attemptId: string): string =>
    `${TEMP_DIRECTORY_NAME}/jobs/${jobId}/attempt-${attemptNumber}-${attemptId}`;

  const resultDir = (jobId: string): string => `${RESULTS_DIRECTORY_NAME}/${jobId}`;

  return {
    attemptTempDir,
    attemptTempPath(jobId, attemptNumber, attemptId) {
      return resolveStoragePath(storageRoot, attemptTempDir(jobId, attemptNumber, attemptId));
    },
    resultDir,
    resultPath(jobId) {
      return resolveStoragePath(storageRoot, resultDir(jobId));
    },
    resultFilePath(jobId, fileName) {
      return resolveStoragePath(storageRoot, `${resultDir(jobId)}/${assertResultRelativePath(fileName)}`);
    },
    resultFileRelative(jobId, fileName) {
      return toStorageRelativePath(
        storageRoot,
        resolveStoragePath(storageRoot, `${resultDir(jobId)}/${assertResultRelativePath(fileName)}`),
      );
    },
    quarantineFilePath(jobId, attemptId, fileName) {
      return resolveStoragePath(
        storageRoot,
        `${QUARANTINE_DIRECTORY_NAME}/jobs/${jobId}/${attemptId}/${assertResultRelativePath(fileName)}`,
      );
    },
  };
}

/**
 * Проверяет относительный путь файла результата.
 *
 * Разрешены только подкаталоги внутри каталога результата: разделители
 * приводятся к POSIX-виду, `..`, `.`, абсолютные пути, drive letter и UNC
 * запрещены. Иначе worker смог бы выбрать каталог публикации.
 */
export function assertResultRelativePath(value: string): string {
  if (value.length === 0 || value.length > 512) {
    throw new Error('недопустимый путь файла результата');
  }
  return canonicalizeRelativePath(value);
}
