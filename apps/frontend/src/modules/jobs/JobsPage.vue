<script setup lang="ts">
/**
 * Список задач.
 *
 * Экран — очередь производства: видно, что поставлено, что выполняется и что
 * завершилось. Фильтр по статусу и типу работает через параметры API, поэтому
 * список всегда соответствует состоянию сервера.
 */
import { computed, onMounted, ref, watch } from 'vue';
import { RouterLink } from 'vue-router';
import { JOB_STATUS_VALUES } from '@mig-studio/shared';
import type { JobResponse } from '@mig-studio/contracts';

import { useStudioApi } from '../../shared/api/use-api';
import { useResource } from '../../shared/api/use-resource';
import { useStudioStore } from '../../shared/state/studio';
import StateMessage from '../../shared/ui/StateMessage.vue';
import StatusBadge from '../../shared/ui/StatusBadge.vue';
import { statusLabel } from '../../shared/ui/status-labels';

const api = useStudioApi();
const studio = useStudioStore();

const statusFilter = ref<string>('');
const typeFilter = ref<string>('');
const selectedProjectOnly = ref<boolean>(true);

const jobs = useResource<JobResponse[]>({
  loader: (signal) =>
    api.listJobs(
      {
        ...(statusFilter.value === '' ? {} : { status: statusFilter.value }),
        ...(typeFilter.value === '' ? {} : { type: typeFilter.value }),
        ...(selectedProjectOnly.value && studio.selectedProjectId !== null
          ? { projectId: studio.selectedProjectId }
          : {}),
        limit: 50,
      },
      signal,
    ),
  isEmpty: (value) => value.length === 0,
});

const { state: jobsState, error: jobsError, data: jobsData } = jobs;

const jobTypes = computed<readonly string[]>(() => {
  const types = new Set<string>();
  for (const job of jobsData.value ?? []) {
    types.add(job.type);
  }
  return [...types].sort();
});

function reload(): void {
  void jobs.reload();
}

onMounted(reload);
watch([statusFilter, typeFilter, selectedProjectOnly], reload);
watch(() => studio.selectedProjectId, reload);
</script>

<template>
  <section class="jobs">
    <header class="jobs__header">
      <h1 class="jobs__title">Задачи</h1>
      <p class="jobs__lead">
        Очередь производства: постановка, выполнение, попытки и публикация результата. Задача
        появится здесь сразу после постановки — из UI или через API.
      </p>
    </header>

    <div class="studio-panel">
      <div class="studio-panel__header">
        <h2 class="studio-panel__title">Фильтр</h2>
        <button class="studio-button" type="button" @click="reload">Обновить</button>
      </div>

      <div class="studio-panel__body jobs__filters">
        <label class="studio-field">
          <span class="studio-field__label">Статус</span>
          <select v-model="statusFilter" class="studio-field__control">
            <option value="">Любой статус</option>
            <option v-for="value in JOB_STATUS_VALUES" :key="value" :value="value">
              {{ statusLabel(value) }}
            </option>
          </select>
        </label>

        <label class="studio-field">
          <span class="studio-field__label">Тип</span>
          <select v-model="typeFilter" class="studio-field__control">
            <option value="">Любой тип</option>
            <option v-for="value in jobTypes" :key="value" :value="value">{{ value }}</option>
          </select>
        </label>

        <label class="studio-field jobs__scope">
          <span class="studio-field__label">Охват</span>
          <label class="jobs__checkbox">
            <input v-model="selectedProjectOnly" type="checkbox" />
            <span>Только выбранный проект</span>
          </label>
        </label>
      </div>
    </div>

    <div class="studio-panel">
      <div class="studio-panel__header">
        <h2 class="studio-panel__title">Очередь</h2>
      </div>

      <div class="studio-panel__body">
        <StateMessage
          v-if="jobsState === 'loading'"
          state="loading"
          title="Загружаю задачи"
          detail="Читаю состояние очереди из backend."
        />
        <StateMessage
          v-else-if="jobsState === 'offline'"
          state="offline"
          title="Backend недоступен"
          detail="Запустите студию командой npm run dev и повторите попытку."
          :error="jobsError"
        />
        <StateMessage
          v-else-if="jobsState === 'error'"
          state="error"
          title="Не удалось загрузить задачи"
          :detail="jobsError?.message ?? ''"
          :error="jobsError"
        />
        <StateMessage
          v-else-if="jobsState === 'empty'"
          state="empty"
          title="Задач нет"
          detail="В выбранном фильтре задач не найдено. Поставьте сцену в обработку на странице эпизода."
        />
        <ul v-else class="studio-sheet">
          <li v-for="(job, index) in jobsData ?? []" :key="job.id" class="studio-sheet__row">
            <span class="studio-sheet__index">{{ String(index + 1).padStart(2, '0') }}</span>
            <div>
              <p class="studio-sheet__title">
                <RouterLink class="jobs__link" :to="`/jobs/${job.id}`">{{ job.type }}</RouterLink>
              </p>
              <p class="studio-sheet__meta">
                {{ job.progress }}% · попыток {{ job.attempts }}/{{ job.maxAttempts }}
                <template v-if="job.errorCode !== null"> · {{ job.errorCode }}</template>
              </p>
            </div>
            <StatusBadge :value="job.status" />
          </li>
        </ul>
      </div>
    </div>
  </section>
</template>

<style scoped>
.jobs {
  display: flex;
  flex-direction: column;
  gap: var(--space-6);
  max-width: 72rem;
}

.jobs__header {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.jobs__title {
  margin: 0;
  font-family: var(--font-display);
  font-size: clamp(1.5rem, 3vw, 2rem);
  font-weight: 600;
  letter-spacing: -0.02em;
}

.jobs__lead {
  margin: 0;
  max-width: 52rem;
  color: var(--color-text-muted);
}

.jobs__filters {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr));
  gap: var(--space-4);
  align-items: end;
}

.jobs__checkbox {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  min-height: 2.25rem;
  font-size: 0.875rem;
}

.jobs__link {
  color: inherit;
  text-decoration: none;
}

.jobs__link:hover {
  color: var(--color-accent);
  text-decoration: underline;
}
</style>
