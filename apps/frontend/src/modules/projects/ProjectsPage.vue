<script setup lang="ts">
/**
 * Проекты студии.
 *
 * Экран — точка входа в производство: здесь создаётся проект, выбирается
 * текущий и открываются разделы проекта. Список и формы работают с реальным
 * API: проект появляется в списке только после успешного ответа сервера.
 */
import { computed, onMounted, ref } from 'vue';
import { RouterLink } from 'vue-router';
import type { ProjectResponse } from '@mig-studio/contracts';

import { useStudioApi } from '../../shared/api/use-api';
import { useResource } from '../../shared/api/use-resource';
import { ApiError, toApiError } from '../../shared/api/errors';
import { useStudioStore } from '../../shared/state/studio';
import StateMessage from '../../shared/ui/StateMessage.vue';
import StatusBadge from '../../shared/ui/StatusBadge.vue';
import ConfirmDialog from '../../shared/ui/ConfirmDialog.vue';

const api = useStudioApi();
const studio = useStudioStore();

const projects = useResource<ProjectResponse[]>({
  loader: (signal) => api.listProjects(signal),
  isEmpty: (value) => value.length === 0,
});

const { state: projectsState, error: projectsError, data: projectsData } = projects;

const name = ref<string>('');
const description = ref<string>('');
const creating = ref<boolean>(false);
const createError = ref<ApiError | null>(null);

const selectedId = computed<string | null>(() => studio.selectedProjectId);

function select(project: ProjectResponse): void {
  studio.selectProject(project.id);
}

async function createProject(): Promise<void> {
  if (name.value.trim() === '') {
    createError.value = new ApiError({
      code: 'VALIDATION_FAILED',
      message: 'Название проекта обязательно.',
      status: 400,
    });
    return;
  }

  creating.value = true;
  createError.value = null;

  try {
    const project = await api.createProject({
      name: name.value.trim(),
      ...(description.value.trim() === '' ? {} : { description: description.value.trim() }),
    });
    name.value = '';
    description.value = '';
    await projects.reload();
    studio.setProjects(projectsData.value ?? []);
    studio.selectProject(project.id);
  } catch (error: unknown) {
    createError.value = toApiError(error);
  } finally {
    creating.value = false;
  }
}

/** Проект, ожидающий подтверждения архивирования. */
const pendingArchive = ref<ProjectResponse | null>(null);
const archiveBusy = ref<boolean>(false);

async function archive(): Promise<void> {
  const project = pendingArchive.value;
  if (project === null) {
    return;
  }

  archiveBusy.value = true;
  try {
    await api.archiveProject(project.id);
    pendingArchive.value = null;
    await projects.reload();
    studio.setProjects(projectsData.value ?? []);
  } catch (error: unknown) {
    projectsError.value = toApiError(error);
  } finally {
    archiveBusy.value = false;
  }
}

async function unarchive(project: ProjectResponse): Promise<void> {
  try {
    await api.unarchiveProject(project.id);
    await projects.reload();
    studio.setProjects(projectsData.value ?? []);
  } catch (error: unknown) {
    projectsError.value = toApiError(error);
  }
}

onMounted(() => {
  void projects.reload();
});
</script>

<template>
  <section class="projects">
    <header class="projects__header">
      <h1 class="projects__title">Проекты</h1>
      <p class="projects__lead">
        Проект задаёт контекст производства: его Bible, персонажи, эпизоды и задачи. Создание
        проекта выполняется одной транзакцией на сервере.
      </p>
    </header>

    <div class="studio-panel">
      <div class="studio-panel__header">
        <h2 class="studio-panel__title">Новый проект</h2>
      </div>
      <form class="studio-panel__body projects__form" @submit.prevent="createProject">
        <label class="studio-field">
          <span class="studio-field__label">Название</span>
          <input
            v-model="name"
            class="studio-field__control"
            type="text"
            maxlength="200"
            placeholder="Например: «Короли луны»"
            :disabled="creating"
          />
        </label>

        <label class="studio-field">
          <span class="studio-field__label">Описание</span>
          <textarea
            v-model="description"
            class="studio-field__control"
            rows="2"
            maxlength="10000"
            placeholder="Короткое описание замысла"
            :disabled="creating"
          ></textarea>
        </label>

        <div class="projects__form-actions">
          <button class="studio-button studio-button--primary" type="submit" :disabled="creating">
            {{ creating ? 'Создаю…' : 'Создать проект' }}
          </button>
        </div>

        <p v-if="createError !== null" class="studio-error">
          {{ createError.message }}
          <span class="studio-error__code">{{ createError.code }}</span>
        </p>
      </form>
    </div>

    <div class="studio-panel">
      <div class="studio-panel__header">
        <h2 class="studio-panel__title">Проекты студии</h2>
        <button class="studio-button" type="button" @click="projects.reload()">Обновить</button>
      </div>

      <div class="studio-panel__body">
        <StateMessage
          v-if="projectsState === 'loading'"
          state="loading"
          title="Загружаю проекты"
          detail="Читаю список проектов из backend."
        />
        <StateMessage
          v-else-if="projectsState === 'offline'"
          state="offline"
          title="Backend недоступен"
          detail="Запустите студию командой npm run dev и повторите попытку."
          :error="projectsError"
        />
        <StateMessage
          v-else-if="projectsState === 'error'"
          state="error"
          title="Не удалось загрузить проекты"
          :detail="projectsError?.message ?? ''"
          :error="projectsError"
        />
        <StateMessage
          v-else-if="projectsState === 'empty'"
          state="empty"
          title="Проектов пока нет"
          detail="Создайте первый проект — это начнёт производство."
        />
        <ul v-else class="studio-sheet">
          <li
            v-for="(project, index) in projectsData ?? []"
            :key="project.id"
            class="studio-sheet__row"
            :class="{ 'studio-sheet__row--active': project.id === selectedId }"
          >
            <span class="studio-sheet__index">{{ String(index + 1).padStart(2, '0') }}</span>
            <div>
              <p class="studio-sheet__title">
                <RouterLink class="projects__link" :to="`/projects/${project.id}/episodes`">
                  {{ project.name }}
                </RouterLink>
              </p>
              <p class="studio-sheet__meta">
                {{ project.description === '' ? 'без описания' : project.description }}
              </p>
            </div>
            <div class="projects__row-actions">
              <StatusBadge :value="project.status" />
              <button
                class="studio-button"
                type="button"
                @click="select(project)"
                :disabled="project.id === selectedId"
              >
                {{ project.id === selectedId ? 'Выбран' : 'Выбрать' }}
              </button>
              <button
                v-if="project.status === 'active'"
                class="studio-button studio-button--danger"
                type="button"
                @click="pendingArchive = project"
              >
                В архив
              </button>
              <button v-else class="studio-button" type="button" @click="unarchive(project)">
                Вернуть
              </button>
            </div>
          </li>
        </ul>

        <ConfirmDialog
          v-if="pendingArchive !== null"
          title="Архивировать проект?"
          :description="`Проект «${pendingArchive.name}» станет доступен только для чтения: новые эпизоды, сцены и задачи создавать будет нельзя. Физическое удаление проекта не предусмотрено — архив можно вернуть в строй.`"
          confirm-label="Архивировать"
          danger
          :busy="archiveBusy"
          @confirm="archive"
          @cancel="pendingArchive = null"
        />
      </div>
    </div>
  </section>
</template>

<style scoped>
.projects {
  display: flex;
  flex-direction: column;
  gap: var(--space-6);
  max-width: 72rem;
}

.projects__header {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.projects__title {
  margin: 0;
  font-family: var(--font-display);
  font-size: clamp(1.5rem, 3vw, 2rem);
  font-weight: 600;
  letter-spacing: -0.02em;
}

.projects__lead {
  margin: 0;
  max-width: 52rem;
  color: var(--color-text-muted);
}

.projects__form {
  max-width: 34rem;
}

.projects__form-actions {
  display: flex;
  gap: var(--space-3);
}

.projects__link {
  color: inherit;
  text-decoration: none;
}

.projects__link:hover {
  color: var(--color-accent);
  text-decoration: underline;
}

.projects__row-actions {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}
</style>
