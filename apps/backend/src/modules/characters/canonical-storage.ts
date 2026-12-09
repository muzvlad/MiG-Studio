/**
 * Раскладка канонического хранилища.
 *
 * Файлы канонических версий живут в отдельном дереве
 * `projects/<project-id>/canonical/<canonical-asset-id>/<version-id>/<file-name>`
 * (`docs/ARCHITECTURE.md` §5, `docs/DATABASE_SCHEMA.md` §4.5).
 *
 * Канонический каталог не входит в allowlist удаляемых корней: обычный
 * workflow удаления не может переместить утверждённый файл в карантин
 * (ADR-024, ADR-037).
 */
import { basename } from 'node:path';

import { canonicalizeRelativePath } from '@mig-studio/media-core';

/** Имя каталога канонических материалов внутри каталога проекта. */
export const CANONICAL_DIRECTORY_NAME = 'canonical';

/**
 * Собирает относительный путь файла канонической версии.
 *
 * Имя файла берётся из последнего сегмента исходного пути: клиент путь не
 * задаёт, а в каталоге версии файл лежит под собственным именем.
 */
export function canonicalVersionRelativePath(
  projectId: string,
  canonicalAssetId: string,
  versionId: string,
  originalFilename: string,
): string {
  const fileName = safeFileName(originalFilename);
  return canonicalizeRelativePath(
    `projects/${projectId}/${CANONICAL_DIRECTORY_NAME}/${canonicalAssetId}/${versionId}/${fileName}`,
  );
}

/**
 * Приводит имя файла к безопасному виду внутри каталога версии.
 *
 * Каталоги отбрасываются, небезопасные символы заменяются: имя не может
 * выйти за пределы каталога версии и не может быть путём (ADR-048).
 */
export function safeFileName(fileName: string): string {
  const base = basename(fileName.replaceAll('\\', '/'));
  const normalized = base
    .replace(/[^A-Za-z0-9._-]/gu, '_')
    .replace(/\.+/gu, '.')
    .replace(/^[.]+/u, '')
    .slice(0, 120);

  return normalized === '' ? 'file' : normalized;
}
