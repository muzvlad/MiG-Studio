/**
 * Allowlist корней удаляемого содержимого.
 *
 * Физическое удаление возможно только для явно перечисленных корней
 * (`docs/DATABASE_SCHEMA.md` §4.20.2). Проверка выполняется на preflight до
 * построения манифеста: список ограничивает операцию на уровне preflight, а не
 * по факту уже начавшегося удаления.
 *
 * Canonical storage в список не входит: канонические файлы удаляются только
 * отдельным подтверждаемым privileged workflow (ADR-024, ADR-048).
 */
import type { DeletionEntityType } from '@mig-studio/shared';

import { DomainError } from '../domain-error.js';

/** Каталог ассетов внутри storage. */
export const ASSETS_DIRECTORY_NAME = 'assets';

/** Каталог проектов внутри storage. */
export const PROJECTS_DIRECTORY_NAME = 'projects';

/** Каталог карантина внутри storage. */
export const QUARANTINE_DIRECTORY_NAME = 'quarantine';

/** Каталог сцен проекта внутри storage. */
export const SCENES_DIRECTORY_NAME = 'scenes';

/** Каталог эпизодов проекта внутри storage. */
export const EPISODES_DIRECTORY_NAME = 'episodes';

/** Каталог канонических материалов проекта внутри storage. */
export const CANONICAL_DIRECTORY_NAME = 'canonical';

/** Шаблон UUID: идентификаторы домена формируются сервером. */
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Относительный путь корня удаляемого содержимого. */
export type DeletionRootPath = string;

/** Возвращает корень каталога ассета. */
export function assetRootPath(projectId: string, assetId: string): DeletionRootPath {
  return `${ASSETS_DIRECTORY_NAME}/${projectId}/${assetId}`;
}

/** Возвращает корень каталога сцены. */
export function sceneRootPath(projectId: string, sceneId: string): DeletionRootPath {
  return `${PROJECTS_DIRECTORY_NAME}/${projectId}/${SCENES_DIRECTORY_NAME}/${sceneId}`;
}

/** Возвращает корень каталога эпизода. */
export function episodeRootPath(projectId: string, episodeId: string): DeletionRootPath {
  return `${PROJECTS_DIRECTORY_NAME}/${projectId}/${EPISODES_DIRECTORY_NAME}/${episodeId}`;
}

/** Возвращает относительный путь каталога карантина операции. */
export function quarantineRootPath(operationId: string): DeletionRootPath {
  return `${QUARANTINE_DIRECTORY_NAME}/${operationId}`;
}

/**
 * Проверяет, что корень удаления входит в allowlist.
 *
 * @throws DomainError `CANONICAL_DELETE_FORBIDDEN` или `DELETE_ROOT_NOT_ALLOWED`
 */
export function assertDeletableRoot(rootPath: string): void {
  const segments = rootPath.split('/');

  if (
    segments.length >= 3 &&
    segments[0] === PROJECTS_DIRECTORY_NAME &&
    segments[2] === CANONICAL_DIRECTORY_NAME
  ) {
    throw new DomainError('CANONICAL_DELETE_FORBIDDEN');
  }

  if (isAssetRoot(segments) || isSceneRoot(segments) || isEpisodeRoot(segments)) {
    return;
  }

  throw new DomainError('DELETE_ROOT_NOT_ALLOWED');
}

/** Корень и предполагаемый владелец файла без владельца. */
export interface OrphanTarget {
  /** Проект, в каталоге которого лежит файл. */
  readonly projectId: string;
  /** Корень карантина: каталог ассета, сцены или эпизода. */
  readonly rootPath: DeletionRootPath;
  /** Путь файла относительно корня. */
  readonly relativePath: string;
  /** Тип сущности, чей корнем является каталог файла. */
  readonly entityType: DeletionEntityType;
  /** Идентификатор сущности из пути каталога. */
  readonly entityId: string;
}

/**
 * Определяет корень и предполагаемого владельца файла без владельца.
 *
 * Возвращает `null`, если путь не принадлежит ни одному корню из allowlist:
 * карантин такие файлы не трогает (`docs/DATABASE_SCHEMA.md` §4.20.2).
 */
export function resolveOrphanTarget(relativePath: string): OrphanTarget | null {
  const segments = relativePath.split('/');

  if (segments.length >= 4 && segments[0] === ASSETS_DIRECTORY_NAME) {
    const [, projectId, assetId, ...rest] = segments;
    if (!isUuid(projectId ?? '') || !isUuid(assetId ?? '')) {
      return null;
    }
    return {
      projectId: projectId as string,
      rootPath: assetRootPath(projectId as string, assetId as string),
      relativePath: rest.join('/'),
      entityType: 'asset',
      entityId: assetId as string,
    };
  }

  if (segments.length >= 5 && segments[0] === PROJECTS_DIRECTORY_NAME) {
    const [, projectId, kind, entityId, ...rest] = segments;
    if (!isUuid(projectId ?? '') || !isUuid(entityId ?? '')) {
      return null;
    }
    if (kind === SCENES_DIRECTORY_NAME) {
      return {
        projectId: projectId as string,
        rootPath: sceneRootPath(projectId as string, entityId as string),
        relativePath: rest.join('/'),
        entityType: 'scene',
        entityId: entityId as string,
      };
    }
    if (kind === EPISODES_DIRECTORY_NAME) {
      return {
        projectId: projectId as string,
        rootPath: episodeRootPath(projectId as string, entityId as string),
        relativePath: rest.join('/'),
        entityType: 'episode',
        entityId: entityId as string,
      };
    }
  }

  return null;
}

/** Проверяет, что путь имеет форму `assets/<project-id>/<asset-id>`. */
function isAssetRoot(segments: readonly string[]): boolean {
  const [first, second, third, ...rest] = segments;
  return (
    rest.length === 0 &&
    first === ASSETS_DIRECTORY_NAME &&
    second !== undefined &&
    third !== undefined &&
    isUuid(second) &&
    isUuid(third)
  );
}

/** Проверяет, что путь имеет форму `projects/<project-id>/scenes/<scene-id>`. */
function isSceneRoot(segments: readonly string[]): boolean {
  const [first, second, third, fourth, ...rest] = segments;
  return (
    rest.length === 0 &&
    first === PROJECTS_DIRECTORY_NAME &&
    second !== undefined &&
    third === SCENES_DIRECTORY_NAME &&
    fourth !== undefined &&
    isUuid(second) &&
    isUuid(fourth)
  );
}

/** Проверяет, что путь имеет форму `projects/<project-id>/episodes/<episode-id>`. */
function isEpisodeRoot(segments: readonly string[]): boolean {
  const [first, second, third, fourth, ...rest] = segments;
  return (
    rest.length === 0 &&
    first === PROJECTS_DIRECTORY_NAME &&
    second !== undefined &&
    third === EPISODES_DIRECTORY_NAME &&
    fourth !== undefined &&
    isUuid(second) &&
    isUuid(fourth)
  );
}

/** Проверяет, что значение — UUID. */
function isUuid(value: string): boolean {
  return UUID_PATTERN.test(value);
}
