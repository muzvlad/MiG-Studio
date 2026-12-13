/**
 * Регистрация результата генерации изображения в каталоге материалов.
 *
 * Публикация (ADR-047) переносит PNG в `storage/renders/<job-id>/`. Чтобы фон
 * или предмет появился в редакторе сцены, материал должен попасть в Asset
 * Manager со всеми правами: карантин, checksum, дубликаты, категория.
 *
 * Материализатор работает после перемещения файла и до фиксации завершения
 * задачи: неудачная регистрация переводит задачу в отказ, а не оставляет
 * «полуготовый» результат (ADR-065).
 */
import type {
  JobMaterializationOutcome,
  JobMaterializer,
} from '../jobs/job-materializer.js';
import type { AssetCategory } from '@mig-studio/shared';

/** Импорт файла в каталог материалов. */
export interface GenerationAssetImporter {
  importImage(input: {
    readonly projectId: string;
    /** Абсолютный путь файла внутри storage. */
    readonly filePath: string;
    /** Имя файла внутри каталога ассета. */
    readonly fileName: string;
    /** Отображаемое имя материала. */
    readonly displayName: string;
    readonly description: string;
    readonly category: AssetCategory;
    readonly metadata: Record<string, unknown>;
  }): Promise<{ readonly id: string; readonly duplicate: boolean }>;
}

/** Снимок генерации, разобранный из входа задачи. */
interface GenerationSnapshot {
  readonly projectId: string;
  readonly modelFileName: string;
  readonly modelName: string;
  readonly modelVersion: string;
  readonly licenseId: string;
  readonly licenseSummary: string;
  readonly commercialUseStatus: string;
  readonly prompt: string;
  readonly negativePrompt: string;
  readonly width: number;
  readonly height: number;
  readonly steps: number;
  readonly cfg: number;
  readonly seed: number;
  readonly samplerName: string;
  readonly scheduler: string;
  readonly category: AssetCategory;
  readonly assetName: string;
  readonly description: string;
  readonly filePrefix: string;
}

/** Создаёт материализатор результата генерации. */
export function createGenerationMaterializer(options: {
  readonly importer: GenerationAssetImporter;
}): JobMaterializer {
  return {
    async materialize(request): Promise<JobMaterializationOutcome> {
      if (request.job.type !== 'generate_image') {
        return { kind: 'skipped' };
      }

      const snapshot = parseSnapshot(request.job.inputJson);
      if (snapshot === null) {
        return {
          kind: 'failed',
          code: 'GENERATION_FAILED',
          message: 'Снимок генерации в задаче повреждён: материал не зарегистрирован',
        };
      }

      const projectId = request.job.projectId;
      if (projectId === null) {
        return {
          kind: 'failed',
          code: 'GENERATION_ASSET_REGISTRATION_FAILED',
          message: 'У задачи генерации нет проекта: материал не зарегистрирован',
        };
      }

      const expectedName = `${snapshot.filePrefix}.png`;
      const file =
        request.files.find((entry) => entry.relativePath === expectedName) ??
        request.files.find((entry) => entry.relativePath.toLowerCase().endsWith('.png'));
      if (file === undefined) {
        return {
          kind: 'failed',
          code: 'GENERATION_ASSET_REGISTRATION_FAILED',
          message: 'Результат генерации не содержит изображения: материал не зарегистрирован',
        };
      }

      try {
        const imported = await options.importer.importImage({
          projectId,
          filePath: file.absolutePath,
          fileName: expectedName,
          displayName: snapshot.assetName,
          description: snapshot.description,
          category: snapshot.category,
          metadata: {
            generation: {
              provider: 'comfyui',
              jobId: request.job.id,
              modelName: snapshot.modelName,
              modelVersion: snapshot.modelVersion,
              modelFileName: snapshot.modelFileName,
              licenseId: snapshot.licenseId,
              licenseSummary: snapshot.licenseSummary,
              commercialUseStatus: snapshot.commercialUseStatus,
              prompt: snapshot.prompt,
              negativePrompt: snapshot.negativePrompt,
              width: snapshot.width,
              height: snapshot.height,
              steps: snapshot.steps,
              cfg: snapshot.cfg,
              seed: snapshot.seed,
              samplerName: snapshot.samplerName,
              scheduler: snapshot.scheduler,
            },
          },
        });
        return { kind: 'materialized', assetId: imported.id };
      } catch {
        return {
          kind: 'failed',
          code: 'GENERATION_ASSET_REGISTRATION_FAILED',
          message: 'Не удалось зарегистрировать результат генерации в каталоге материалов',
        };
      }
    },
  };
}

/** Разбирает снимок генерации из входа задачи. */
function parseSnapshot(inputJson: string): GenerationSnapshot | null {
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
  const category = values['category'];
  if (category !== 'backgrounds' && category !== 'props') {
    return null;
  }
  return {
    projectId: readString(values, 'projectId'),
    modelFileName: readString(values, 'modelFileName'),
    modelName: readString(values, 'modelName'),
    modelVersion: readString(values, 'modelVersion'),
    licenseId: readString(values, 'licenseId'),
    licenseSummary: readString(values, 'licenseSummary'),
    commercialUseStatus: readString(values, 'commercialUseStatus'),
    prompt: readString(values, 'prompt'),
    negativePrompt: readString(values, 'negativePrompt'),
    width: readNumber(values, 'width'),
    height: readNumber(values, 'height'),
    steps: readNumber(values, 'steps'),
    cfg: readNumber(values, 'cfg'),
    seed: readNumber(values, 'seed'),
    samplerName: readString(values, 'samplerName'),
    scheduler: readString(values, 'scheduler'),
    category,
    assetName: readString(values, 'assetName'),
    description: readString(values, 'description'),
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
