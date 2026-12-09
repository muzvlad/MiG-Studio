/**
 * Контракты диагностики хранилища.
 *
 * Диагностика отвечает на вопрос «что лежит в storage без владельца»: файлы,
 * которые не описаны ни одной строкой metadata. Такой файл — orphan: он не
 * принадлежит ассету, сцене или эпизоду, поэтому его судьбу решает оператор
 * (`docs/TEST_SPECIFICATION.md` TC-09-10).
 *
 * Контракт не содержит абсолютных путей: наружу отдаётся путь файла внутри
 * storage root.
 */
import { z } from 'zod';

/** Файл в storage, не описанный ни одной строкой metadata. */
export const orphanFileSchema = z.object({
  /** Относительный путь файла внутри storage root. */
  relativePath: z.string().min(1),
  /** Размер файла в байтах. */
  sizeBytes: z.number().int().nonnegative(),
  /** Время последнего изменения файла в формате ISO 8601. */
  modifiedAt: z.string().min(1),
  /** Возраст файла в часах. */
  ageHours: z.number().nonnegative(),
  /** `true` — файл старше порога и перенесён в карантин. */
  quarantined: z.boolean(),
});

/** Файл в storage, не описанный ни одной строкой metadata. */
export type OrphanFile = z.infer<typeof orphanFileSchema>;

/** Ответ на `GET /diagnostics/storage`: состояние файлового хранилища. */
export const storageDiagnosticsResponseSchema = z.object({
  /** Файлы без владельца, найденные при последней проверке. */
  orphans: z.array(orphanFileSchema),
  /** Порог возраста, после которого файл переносится в карантин, в часах. */
  orphanMaxAgeHours: z.number().positive(),
  /** Время последней проверки хранилища в формате ISO 8601. */
  checkedAt: z.string().min(1),
});

/** Ответ на `GET /diagnostics/storage`: состояние файлового хранилища. */
export type StorageDiagnosticsResponse = z.infer<typeof storageDiagnosticsResponseSchema>;
