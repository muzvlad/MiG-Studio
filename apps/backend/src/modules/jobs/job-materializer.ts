/**
 * Порт регистрации результата задачи в каталоге материалов.
 *
 * Публикация (ADR-047) переносит файл результата в `storage/renders/<job-id>/`
 * и фиксирует задачу как выполненную. Для некоторых типов задач этого мало:
 * результат должен ещё появиться в каталоге материалов, чтобы его увидел
 * редактор сцены.
 *
 * Порт узкий: материализатор получает опубликованные файлы и возвращает
 * идентификатор созданного материала. Он не меняет механику публикации и не
 * отвечает за пути результата — это делает backend.
 */

/** Файл результата, подготовленный к регистрации. */
export interface JobMaterializationFile {
  /** Абсолютный путь опубликованного файла внутри storage. */
  readonly absolutePath: string;
  /** Относительный путь файла внутри каталога результата задачи. */
  readonly relativePath: string;
  /** SHA-256 файла. */
  readonly sha256: string;
  /** Размер файла, байты. */
  readonly size: number;
}

/** Запрос на регистрацию результата задачи. */
export interface JobMaterializationRequest {
  readonly job: {
    readonly id: string;
    readonly type: string;
    readonly projectId: string | null;
    readonly inputJson: string;
  };
  readonly files: readonly JobMaterializationFile[];
}

/** Исход регистрации результата задачи. */
export type JobMaterializationOutcome =
  | { readonly kind: 'materialized'; readonly assetId: string | null }
  | { readonly kind: 'skipped' }
  | { readonly kind: 'failed'; readonly code: string; readonly message: string };

/** Порт регистрации результата задачи в каталоге материалов. */
export interface JobMaterializer {
  /**
   * Регистрирует результат задачи в каталоге материалов.
   *
   * Материализатор, который не умеет работать с типом задачи, возвращает
   * `skipped`: публикация продолжается штатно.
   */
  materialize(request: JobMaterializationRequest): Promise<JobMaterializationOutcome>;
}

/**
 * Собирает материализатор из нескольких.
 *
 * Материализаторы перебираются по порядку, и первый, который не ответил
 * `skipped`, определяет исход. Это позволяет регистрировать результаты разных
 * типов задач, не раздувая материализатор каждого типа знанием о чужих.
 */
export function createCompositeMaterializer(
  materializers: readonly JobMaterializer[],
): JobMaterializer {
  return {
    async materialize(request: JobMaterializationRequest): Promise<JobMaterializationOutcome> {
      for (const materializer of materializers) {
        const outcome = await materializer.materialize(request);
        if (outcome.kind !== 'skipped') {
          return outcome;
        }
      }
      return { kind: 'skipped' };
    },
  };
}
