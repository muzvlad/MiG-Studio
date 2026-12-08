/**
 * Глобальное состояние студии.
 *
 * В Pinia живут только данные с несколькими независимыми потребителями:
 * выбранный проект (контекст всех экранов производства), список проектов для
 * переключателя и состояние соединения с backend (`docs/ARCHITECTURE.md` §5.1).
 * Серверные списки эпизодов, сцен и задач остаются во владельцах feature-модулей.
 */
import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import type { HealthResponse, ProjectResponse } from '@mig-studio/contracts';

/** Состояние соединения с backend. */
export type ConnectionState = 'unknown' | 'online' | 'offline';

/** Ключ хранения выбранного проекта в localStorage. */
const SELECTED_PROJECT_KEY = 'mig-studio.selected-project';

export const useStudioStore = defineStore('studio', () => {
  const projects = ref<ProjectResponse[]>([]);
  const selectedProjectId = ref<string | null>(readStoredProjectId());
  const connection = ref<ConnectionState>('unknown');
  const health = ref<HealthResponse | null>(null);

  /** Выбранный проект: раздел производства работает в его контексте. */
  const selectedProject = computed<ProjectResponse | null>(() => {
    const id = selectedProjectId.value;
    if (id === null) {
      return null;
    }
    return projects.value.find((project) => project.id === id) ?? null;
  });

  /** Проекты в активном статусе: архивные доступны для чтения, но не для работы. */
  const activeProjects = computed<ProjectResponse[]>(() =>
    projects.value.filter((project) => project.status === 'active'),
  );

  /** Заголовок текущего контекста студии. */
  const contextLabel = computed<string>(() => selectedProject.value?.name ?? 'Проект не выбран');

  function setProjects(next: ProjectResponse[]): void {
    projects.value = next;
    const id = selectedProjectId.value;
    if (id !== null && !next.some((project) => project.id === id)) {
      selectProject(null);
    }
  }

  function selectProject(projectId: string | null): void {
    selectedProjectId.value = projectId;
    if (projectId === null) {
      removeStoredProjectId();
      return;
    }
    writeStoredProjectId(projectId);
  }

  function setHealth(response: HealthResponse): void {
    health.value = response;
    connection.value = 'online';
  }

  function markOffline(): void {
    connection.value = 'offline';
  }

  function resetConnection(): void {
    connection.value = 'unknown';
  }

  return {
    projects,
    activeProjects,
    selectedProjectId,
    selectedProject,
    connection,
    health,
    contextLabel,
    setProjects,
    selectProject,
    setHealth,
    markOffline,
    resetConnection,
  };
});

/** Читает сохранённый идентификатор проекта. */
function readStoredProjectId(): string | null {
  try {
    const value = window.localStorage.getItem(SELECTED_PROJECT_KEY);
    return value === null || value === '' ? null : value;
  } catch {
    return null;
  }
}

/** Сохраняет идентификатор проекта. */
function writeStoredProjectId(projectId: string): void {
  try {
    window.localStorage.setItem(SELECTED_PROJECT_KEY, projectId);
  } catch {
    // Недоступное хранилище не мешает работе: проект выбирается заново.
  }
}

/** Удаляет сохранённый идентификатор проекта. */
function removeStoredProjectId(): void {
  try {
    window.localStorage.removeItem(SELECTED_PROJECT_KEY);
  } catch {
    // Недоступное хранилище не мешает работе.
  }
}
