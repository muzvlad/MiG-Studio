<script setup lang="ts">
/**
 * Обзор студии.
 *
 * Экран показывает состояние текущего производства: проект, количество
 * эпизодов, последние задачи и результат последней завершённой задачи. Все
 * данные читаются из API — экран не содержит демонстрационных значений.
 */
import { computed, onMounted, watch } from 'vue';
import { RouterLink } from 'vue-router';
import type { EpisodeResponse, JobResponse } from '@mig-studio/contracts';

import { useStudioApi } from '../../shared/api/use-api';
import { useResource } from '../../shared/api/use-resource';
import { useStudioStore } from '../../shared/state/studio';
import StateMessage from '../../shared/ui/StateMessage.vue';
import StatusBadge from '../../shared/ui/StatusBadge.vue';

const api = useStudioApi();
const studio = useStudioStore();

interface Overview {
  readonly episodes: EpisodeResponse[];
  readonly jobs: JobResponse[];
}

const projectId = computed<string | null>(() => studio.selectedProjectId);

const overview = useResource<Overview>({
  loader: async (signal) => {
    const id = projectId.value;
    if (id === null) {
      return { episodes: [], jobs: [] };
    }
    const [episodes, jobs] = await Promise.all([
      api.listEpisodes(id, signal),
      api.listJobs({ projectId: id, limit: 5 }, signal),
    ]);
    return { episodes, jobs };
  },
  isEmpty: (value) => value.episodes.length === 0 && value.jobs.length === 0,
});

const { state: overviewState, error: overviewError, data: overviewData } = overview;

const lastCompletedJob = computed<JobResponse | null>(() => {
  const jobs = overviewData.value?.jobs ?? [];
  return jobs.find((job) => job.status === 'completed') ?? null;
});

const resultFiles = computed<readonly { path: string; sha256: string; size: number }[]>(() => {
  const output = lastCompletedJob.value?.output;
  if (output === null || output === undefined) {
    return [];
  }
  const files = output['files'];
  return Array.isArray(files) ? (files as readonly { path: string; sha256: string; size: number }[]) : [];
});

function reload(): void {
  void overview.reload();
}

onMounted(reload);
watch(projectId, reload);
</script>

<template>
  <section class="overview">
    <header class="overview__header">
      <h1 class="overview__title">Обзор производства</h1>
      <p class="overview__lead">
        Состояние выбранного проекта: эпизоды, задачи и результаты. Данные читаются из
        backend, недоступность сервера отображается отдельным состоянием.
      </p>
    </header>

    <div v-if="projectId === null" class="studio-panel">
      <div class="studio-panel__body">
        <StateMessage
          state="empty"
          title="Проект не выбран"
          detail="Выберите проект в шапке студии или создайте первый проект, чтобы открыть производство."
        >
          <RouterLink class="studio-button studio-button--primary" to="/projects">К проектам</RouterLink>
        </StateMessage>
      </div>
    </div>

    <template v-else>
      <div class="studio-strip">
        <div class="studio-strip__step" data-state="active">
          <span class="studio-strip__caption">Проект</span>
          <span class="studio-strip__value">{{ studio.contextLabel }}</span>
        </div>
        <div class="studio-strip__step" data-state="done">
          <span class="studio-strip__caption">Эпизоды</span>
          <span class="studio-strip__value studio-mono">{{ overviewData?.episodes.length ?? 0 }}</span>
        </div>
        <div class="studio-strip__step">
          <span class="studio-strip__caption">Задачи</span>
          <span class="studio-strip__value studio-mono">{{ overviewData?.jobs.length ?? 0 }}</span>
        </div>
        <div class="studio-strip__step">
          <span class="studio-strip__caption">Результат</span>
          <span class="studio-strip__value studio-mono">
            {{ resultFiles.length === 0 ? '—' : resultFiles.length }}
          </span>
        </div>
      </div>

      <div class="studio-panel">
        <div class="studio-panel__header">
          <h2 class="studio-panel__title">Последние задачи</h2>
          <RouterLink class="studio-button" to="/jobs">Все задачи</RouterLink>
        </div>

        <div class="studio-panel__body">
          <StateMessage
            v-if="overviewState === 'loading'"
            state="loading"
            title="Загружаю задачи"
            detail="Читаю состояние производства из backend."
          />
          <StateMessage
            v-else-if="overviewState === 'offline'"
            state="offline"
            title="Backend недоступен"
            detail="Запустите студию командой npm run dev и повторите попытку."
            :error="overviewError"
          />
          <StateMessage
            v-else-if="overviewState === 'error'"
            state="error"
            title="Не удалось загрузить задачи"
            :detail="overviewError?.message ?? ''"
            :error="overviewError"
          />
          <StateMessage
            v-else-if="overviewState === 'empty'"
            state="empty"
            title="Задач пока нет"
            detail="Отправьте сцену в обработку на странице эпизода — задача появится здесь."
          />
          <ul v-else class="studio-sheet">
            <li v-for="(job, index) in overviewData?.jobs ?? []" :key="job.id" class="studio-sheet__row">
              <span class="studio-sheet__index">{{ String(index + 1).padStart(2, '0') }}</span>
              <div>
                <p class="studio-sheet__title">
                  <RouterLink class="overview__link" :to="`/jobs/${job.id}`">{{ job.type }}</RouterLink>
                </p>
                <p class="studio-sheet__meta">{{ job.errorCode ?? job.workerId ?? 'ожидает worker' }}</p>
              </div>
              <StatusBadge :value="job.status" />
            </li>
          </ul>
        </div>
      </div>

      <div v-if="lastCompletedJob !== null" class="studio-panel">
        <div class="studio-panel__header">
          <h2 class="studio-panel__title">Результат последней задачи</h2>
          <RouterLink class="studio-button" :to="`/jobs/${lastCompletedJob.id}`">Открыть задачу</RouterLink>
        </div>
        <div class="studio-panel__body">
          <ul class="studio-sheet">
            <li v-for="file in resultFiles" :key="file.path" class="studio-sheet__row">
              <span class="studio-sheet__index">#</span>
              <div>
                <p class="studio-sheet__title">
                  <a class="overview__link" :href="`/${file.path}`" target="_blank" rel="noreferrer">
                    {{ file.path }}
                  </a>
                </p>
                <p class="studio-sheet__meta">{{ file.size }} Б · SHA-256 {{ file.sha256.slice(0, 16) }}…</p>
              </div>
              <span class="studio-sheet__meta">{{ file.sha256.slice(0, 8) }}</span>
            </li>
          </ul>
        </div>
      </div>
    </template>
  </section>
</template>

<style scoped>
.overview {
  display: flex;
  flex-direction: column;
  gap: var(--space-6);
  max-width: 72rem;
}

.overview__header {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.overview__title {
  margin: 0;
  font-family: var(--font-display);
  font-size: clamp(1.5rem, 3vw, 2rem);
  font-weight: 600;
  letter-spacing: -0.02em;
}

.overview__lead {
  margin: 0;
  max-width: 52rem;
  color: var(--color-text-muted);
}

.overview__link {
  color: inherit;
  text-decoration: none;
}

.overview__link:hover {
  color: var(--color-accent);
  text-decoration: underline;
}
</style>
