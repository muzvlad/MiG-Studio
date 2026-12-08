/**
 * Раскладка каталогов storage для доменного ядра.
 *
 * Этап 4 выполняет только файловые операции над каталогами: создаёт каталог
 * проекта и каталог эпизода. Файлы ассетов, canonical-версий и рендеров
 * появляются на этапах 7–8, поэтому адаптер ничего о них не знает.
 *
 * Пути строятся только из идентификаторов UUID и дополнительно проверяются на
 * выход за пределы `storage/projects`: даже подменённый идентификатор не может
 * указать на каталог вне storage root.
 */
import { existsSync, mkdirSync, readdirSync, rmdirSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';

/** Каталог проектов внутри storage root (`ARCHITECTURE.md` §4). */
export const PROJECTS_DIRECTORY_NAME = 'projects';

/** Шаблон UUID: идентификаторы домена формируются сервером. */
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Файловый адаптер каталогов проектов и эпизодов. */
export interface StorageLayout {
  /** Создаёт каталог проекта и его корневые подкаталоги. */
  createProjectDirectories(projectId: string): void;
  /** Удаляет каталог проекта, если он пуст. */
  removeProjectDirectory(projectId: string): void;
  /** Создаёт каталог эпизода. */
  createEpisodeDirectory(projectId: string, episodeId: string): void;
  /** Удаляет каталог эпизода, если он пуст. */
  removeEpisodeDirectory(projectId: string, episodeId: string): void;
}

/** Создаёт адаптер раскладки каталогов для указанного storage root. */
export function createStorageLayout(storageRoot: string): StorageLayout {
  const projectsRoot = resolve(join(storageRoot, PROJECTS_DIRECTORY_NAME));

  const projectRoot = (projectId: string): string => {
    assertIdentifier(projectId, 'projectId');
    const path = resolve(join(projectsRoot, projectId));
    assertInsideProjectsRoot(path, projectsRoot);
    return path;
  };

  const episodeRoot = (projectId: string, episodeId: string): string => {
    assertIdentifier(episodeId, 'episodeId');
    const path = resolve(join(projectRoot(projectId), 'episodes', episodeId));
    assertInsideProjectsRoot(path, projectsRoot);
    return path;
  };

  return {
    createProjectDirectories(projectId: string): void {
      const root = projectRoot(projectId);
      mkdirSync(root, { recursive: true });
      mkdirSync(join(root, 'episodes'), { recursive: true });
      mkdirSync(join(root, 'canonical'), { recursive: true });
      mkdirSync(join(root, 'manifests'), { recursive: true });
    },

    removeProjectDirectory(projectId: string): void {
      const root = projectRoot(projectId);
      removeDirectoryIfEmpty(join(root, 'episodes'));
      removeDirectoryIfEmpty(join(root, 'canonical'));
      removeDirectoryIfEmpty(join(root, 'manifests'));
      removeDirectoryIfEmpty(root);
    },

    createEpisodeDirectory(projectId: string, episodeId: string): void {
      mkdirSync(episodeRoot(projectId, episodeId), { recursive: true });
    },

    removeEpisodeDirectory(projectId: string, episodeId: string): void {
      removeDirectoryIfEmpty(episodeRoot(projectId, episodeId));
    },
  };
}

/** Удаляет каталог, только если он существует и пуст. */
function removeDirectoryIfEmpty(path: string): void {
  if (!existsSync(path)) {
    return;
  }
  if (readdirSync(path).length > 0) {
    return;
  }
  rmdirSync(path);
}

/** Проверяет, что идентификатор — UUID. */
function assertIdentifier(value: string, field: string): void {
  if (!UUID_PATTERN.test(value)) {
    throw new Error(`${field} должен быть UUID`);
  }
}

/** Проверяет, что путь остаётся внутри каталога проектов. */
function assertInsideProjectsRoot(path: string, projectsRoot: string): void {
  const prefix = projectsRoot.endsWith(sep) ? projectsRoot : `${projectsRoot}${sep}`;
  if (!path.startsWith(prefix)) {
    throw new Error('путь выходит за пределы каталога проектов');
  }
}
