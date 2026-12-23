/**
 * Регистрация результата генерации видео в каталоге материалов.
 *
 * Публикация (ADR-047) переносит MP4 в `storage/renders/<job-id>/`. Чтобы клип
 * появился в редакторе сцены, материал должен попасть в Asset Manager со всеми
 * правами: карантин, checksum, дубликаты, категория.
 *
 * Материализатор работает после перемещения файла и до фиксации завершения
 * задачи: неудачная регистрация переводит задачу в отказ, а не оставляет
 * «полуготовый» результат (SPEC-012).
 */
import type {
  JobMaterializationOutcome,
  JobMaterializer,
} from '../jobs/job-materializer.js';

/** Импорт файла в каталог материалов. */
export interface VideoAssetImporter {
  importVideo(input: {
    readonly projectId: string;
    /** Абсолютный путь файла внутри storage. */
    readonly filePath: string;
    /** Имя файла внутри каталога ассета. */
    readonly fileName: string;
    /** Отображаемое имя материала. */
    readonly displayName: string;
    readonly description: string;
    readonly metadata: Record<string, unknown>;
  }): Promise<{ readonly id: string; readonly duplicate: boolean }>;
}

/** Снимок генерации видео, разобранный из входа задачи. */
interface VideoSnapshot {
  readonly projectId: string;
  readonly sceneId: string;
  readonly modelName: string;
  readonly modelVersion: string;
  readonly licenseId: string;
  readonly licenseSummary: string;
  readonly commercialUseStatus: string;
  readonly mode: string;
  readonly prompt: string;
  readonly negativePrompt: string;
  readonly width: number;
  readonly height: number;
  readonly length: number;
  readonly fps: number;
  readonly steps: number;
  readonly cfg: number;
  readonly seed: number;
  readonly samplerName: string;
  readonly scheduler: string;
  readonly filePrefix: string;
}

/** Создаёт материализатор результата генерации видео. */
export function createVideoGenerationMaterializer(options: {
  readonly importer: VideoAssetImporter;
  /**
   * Связывает вариант сцены с опубликованным материалом.
   *
   * Связь выполняется вне материализатора: он не открывает транзакции, а
   * порт вариантов не умеет этого делать сам.
   */
  readonly linkVariantToAsset: (jobId: string, assetId: string) => void;
}): JobMaterializer {
  return {
    async materialize(request): Promise<JobMaterializationOutcome> {
      if (request.job.type !== 'generate_video') {
        return { kind: 'skipped' };
      }

      const snapshot = parseSnapshot(request.job.inputJson);
      if (snapshot === null) {
        return {
          kind: 'failed',
          code: 'VIDEO_ASSET_REGISTRATION_FAILED',
          message: 'Снимок генерации видео в задаче повреждён: материал не зарегистрирован',
        };
      }

      const projectId = request.job.projectId;
      if (projectId === null) {
        return {
          kind: 'failed',
          code: 'VIDEO_ASSET_REGISTRATION_FAILED',
          message: 'У задачи генерации видео нет проекта: материал не зарегистрирован',
        };
      }

      const expectedName = `${snapshot.filePrefix}.mp4`;
      const file =
        request.files.find((entry) => entry.relativePath === expectedName) ??
        request.files.find((entry) => entry.relativePath.toLowerCase().endsWith('.mp4'));
      if (file === undefined) {
        return {
          kind: 'failed',
          code: 'VIDEO_ASSET_REGISTRATION_FAILED',
          message: 'Результат генерации не содержит видео: материал не зарегистрирован',
        };
      }

      try {
        const imported = await options.importer.importVideo({
          projectId,
          filePath: file.absolutePath,
          fileName: expectedName,
          displayName: `Видео: ${snapshot.modelName}`,
          description: snapshot.prompt.slice(0, 2_000),
          metadata: {
            videoGeneration: {
              provider: 'comfyui',
              jobId: request.job.id,
              sceneId: snapshot.sceneId,
              modelName: snapshot.modelName,
              modelVersion: snapshot.modelVersion,
              licenseId: snapshot.licenseId,
              licenseSummary: snapshot.licenseSummary,
              commercialUseStatus: snapshot.commercialUseStatus,
              mode: snapshot.mode,
              prompt: snapshot.prompt,
              negativePrompt: snapshot.negativePrompt,
              width: snapshot.width,
              height: snapshot.height,
              length: snapshot.length,
              fps: snapshot.fps,
              steps: snapshot.steps,
              cfg: snapshot.cfg,
              seed: snapshot.seed,
              samplerName: snapshot.samplerName,
              scheduler: snapshot.scheduler,
            },
          },
        });
        // Вариант помнит, какой материал получен: без ссылки клип остался бы
        // в библиотеке, но не в списке вариантов сцены.
        options.linkVariantToAsset(request.job.id, imported.id);
        return { kind: 'materialized', assetId: imported.id };
      } catch {
        return {
          kind: 'failed',
          code: 'VIDEO_ASSET_REGISTRATION_FAILED',
          message: 'Не удалось зарегистрировать результат генерации видео в каталоге материалов',
        };
      }
    },
  };
}

/** Разбирает снимок генерации видео из входа задачи. */
function parseSnapshot(inputJson: string): VideoSnapshot | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(inputJson) as unknown;
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return null;
  }
  const values = parsed as Record<string, unknown>;
  if (values['version'] !== 1) {
    return null;
  }
  return {
    projectId: readString(values, 'projectId'),
    sceneId: readString(values, 'sceneId'),
    modelName: readString(values, 'modelName'),
    modelVersion: readString(values, 'modelVersion'),
    licenseId: readString(values, 'licenseId'),
    licenseSummary: readString(values, 'licenseSummary'),
    commercialUseStatus: readString(values, 'commercialUseStatus'),
    mode: readString(values, 'mode'),
    prompt: readString(values, 'prompt'),
    negativePrompt: readString(values, 'negativePrompt'),
    width: readNumber(values, 'width'),
    height: readNumber(values, 'height'),
    length: readNumber(values, 'length'),
    fps: readNumber(values, 'fps'),
    steps: readNumber(values, 'steps'),
    cfg: readNumber(values, 'cfg'),
    seed: readNumber(values, 'seed'),
    samplerName: readString(values, 'samplerName'),
    scheduler: readString(values, 'scheduler'),
    filePrefix: readString(values, 'filePrefix'),
  };
}

/** Читает строковое поле объекта. */
function readString(values: Record<string, unknown>, key: string): string {
  const value = values[key];
  return typeof value === 'string' ? value : '';
}

/** Читает числовое поле объекта. */
function readNumber(values: Record<string, unknown>, key: string): number {
  const value = values[key];
  return typeof value === 'number' && Number.isFinite(value) ? value : 0;
}
