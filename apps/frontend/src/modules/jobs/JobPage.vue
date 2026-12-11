<script setup lang="ts">
/**
 * Карточка задачи.
 *
 * Экран показывает всё, что известно о задаче: состояние, прогресс, попытки
 * (включая fencing token), журнал и опубликованные файлы. Отмену можно
 * запросить только для активной задачи — это ограничение отражает домен.
 *
 * Состояние задачи опрашивается часто, журнал — реже: журнал растёт
 * построчно и читается постранично (ADR-059).
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { RouterLink } from 'vue-router';
import type { JobAttemptResponse, JobResponse } from '@mig-studio/contracts';

import { useStudioApi } from '../../shared/api/use-api';
import { useResource } from '../../shared/api/use-resource';
import { ApiError, toApiError } from '../../shared/api/errors';
import StateMessage from '../../shared/ui/StateMessage.vue';
import StatusBadge from '../../shared/ui/StatusBadge.vue';
import { useJobLogs } from './use-job-logs';

const props = defineProps<{
  /** Идентификатор задачи из маршрута. */
  readonly jobId: string;
}>();

const api = useStudioApi();

/** Интервал опроса состояния задачи, миллисекунды. */
const JOB_POLL_INTERVAL_MS = 1500;
/** Интервал опроса журнала задачи, миллисекунды. */
const LOG_POLL_INTERVAL_MS = 5000;

interface JobDetails {
  readonly job: JobResponse;
  readonly attempts: JobAttemptResponse[];
}

const details = useResource<JobDetails>({
  loader: async (signal) => {
    const [job, attempts] = await Promise.all([
      api.getJob(props.jobId, signal),
      api.listJobAttempts(props.jobId, signal),
    ]);
    return { job, attempts };
  },
});

const jobLogs = useJobLogs(() => props.jobId);

const { state: detailsState, error: detailsError, data: detailsData } = details;

const cancelError = ref<ApiError | null>(null);
const cancelling = ref<boolean>(false);
let pollTimer: number | null = null;
let logPollTimer: number | null = null;

const job = computed<JobResponse | null>(() => detailsData.value?.job ?? null);
const attempts = computed<readonly JobAttemptResponse[]>(() => detailsData.value?.attempts ?? []);

const isActive = computed<boolean>(
  () => job.value !== null && (job.value.status === 'queued' || job.value.status === 'running'),
);

const resultFiles = computed<readonly { path: string; sha256: string; size: number }[]>(() => {
  const output = job.value?.output;
  if (output === null || output === undefined) {
    return [];
  }
  const files = output['files'];
  return Array.isArray(files) ? (files as readonly { path: string; sha256: string; size: number }[]) : [];
});

function stopPolling(): void {
  if (pollTimer !== null) {
    window.clearInterval(pollTimer);
    pollTimer = null;
  }
  if (logPollTimer !== null) {
    window.clearInterval(logPollTimer);
    logPollTimer = null;
  }
}

function startPolling(): void {
  stopPolling();
  pollTimer = window.setInterval(() => {
    void details.reload();
  }, JOB_POLL_INTERVAL_MS);
  logPollTimer = window.setInterval(() => {
    void jobLogs.refresh();
  }, LOG_POLL_INTERVAL_MS);
}

async function cancel(): Promise<void> {
  cancelling.value = true;
  cancelError.value = null;

  try {
    await api.cancelJob(props.jobId);
    await details.reload();
  } catch (error: unknown) {
    cancelError.value = toApiError(error);
  } finally {
    cancelling.value = false;
  }
}

/**
 * Перечитывает карточку задачи и журнал.
 *
 * Журнал активной задачи читается последней страницей, а завершённой — целиком,
 * постранично: после завершения журнал уже не растёт.
 */
async function reload(): Promise<void> {
  await details.reload();
  if (isActive.value) {
    void jobLogs.refresh();
  } else {
    void jobLogs.loadAll();
  }
}

watch(isActive, (active) => {
  if (active) {
    startPolling();
  } else {
    stopPolling();
    void jobLogs.loadAll();
  }
});

onMounted(() => {
  void reload();
});
watch(() => props.jobId, reload);
onBeforeUnmount(stopPolling);
</script>

<template>
  <section class="job">
    <header class="job__header">
      <p class="job__context">
        <RouterLink class="job__link" to="/jobs">Очередь задач</RouterLink>
      </p>
      <h1 class="job__title">{{ job?.type ?? 'Задача' }}</h1>
      <div class="job__meta">
        <StatusBadge v-if="job !== null" :value="job.status" />
        <span class="studio-mono studio-muted">{{ jobId }}</span>
      </div>
    </header>

    <div class="studio-panel">
      <div class="studio-panel__header">
        <h2 class="studio-panel__title">Состояние</h2>
        <div class="job__actions">
          <button class="studio-button" type="button" @click="reload">Обновить</button>
          <button
            class="studio-button studio-button--danger"
            type="button"
            :disabled="!isActive || cancelling"
            @click="cancel"
          >
            {{ cancelling ? 'Отменяю…' : 'Отменить задачу' }}
          </button>
        </div>
      </div>

      <div class="studio-panel__body">
        <StateMessage
          v-if="detailsState === 'loading'"
          state="loading"
          title="Загружаю задачу"
          detail="Читаю состояние, попытки и журнал задачи."
        />
        <StateMessage
          v-else-if="detailsState === 'offline'"
          state="offline"
          title="Backend недоступен"
          detail="Запустите студию командой npm run dev и повторите попытку."
          :error="detailsError"
        />
        <StateMessage
          v-else-if="detailsState === 'error'"
          state="error"
          title="Не удалось загрузить задачу"
          :detail="detailsError?.message ?? ''"
          :error="detailsError"
        />

        <template v-else-if="job !== null">
          <div class="studio-strip">
            <div class="studio-strip__step" data-state="active">
              <span class="studio-strip__caption">Прогресс</span>
              <span class="studio-strip__value studio-mono">{{ job.progress }}%</span>
            </div>
            <div class="studio-strip__step">
              <span class="studio-strip__caption">Попытки</span>
              <span class="studio-strip__value studio-mono">{{ job.attempts }}/{{ job.maxAttempts }}</span>
            </div>
            <div class="studio-strip__step">
              <span class="studio-strip__caption">Worker</span>
              <span class="studio-strip__value studio-mono">{{ job.workerId ?? '—' }}</span>
            </div>
            <div class="studio-strip__step" :data-state="resultFiles.length === 0 ? 'idle' : 'done'">
              <span class="studio-strip__caption">Результат</span>
              <span class="studio-strip__value studio-mono">{{ resultFiles.length }} файл(ов)</span>
            </div>
          </div>

          <p v-if="cancelError !== null" class="studio-error">
            {{ cancelError.message }}
            <span class="studio-error__code">{{ cancelError.code }}</span>
          </p>

          <p v-if="job.errorCode !== null" class="studio-error">
            {{ job.errorMessage ?? 'Задача завершилась с ошибкой.' }}
            <span class="studio-error__code">{{ job.errorCode }}</span>
          </p>

          <dl class="job__facts">
            <div class="job__fact">
              <dt>Проект</dt>
              <dd class="studio-mono">{{ job.projectId ?? '—' }}</dd>
            </div>
            <div class="job__fact">
              <dt>Эпизод</dt>
              <dd class="studio-mono">{{ job.episodeId ?? '—' }}</dd>
            </div>
            <div class="job__fact">
              <dt>Сцена</dt>
              <dd class="studio-mono">{{ job.sceneId ?? '—' }}</dd>
            </div>
            <div class="job__fact">
              <dt>Создана</dt>
              <dd class="studio-mono">{{ job.createdAt }}</dd>
            </div>
            <div class="job__fact">
              <dt>Завершена</dt>
              <dd class="studio-mono">{{ job.finishedAt ?? '—' }}</dd>
            </div>
            <div class="job__fact">
              <dt>Протокол</dt>
              <dd class="studio-mono">{{ job.protocolVersion ?? '—' }}</dd>
            </div>
          </dl>
        </template>
      </div>
    </div>

    <div v-if="resultFiles.length > 0" class="studio-panel">
      <div class="studio-panel__header">
        <h2 class="studio-panel__title">Опубликованные файлы</h2>
      </div>
      <div class="studio-panel__body">
        <ul class="studio-sheet">
          <li v-for="file in resultFiles" :key="file.path" class="studio-sheet__row">
            <span class="studio-sheet__index">#</span>
            <div>
              <p class="studio-sheet__title">
                <a class="job__link" :href="`/${file.path}`" target="_blank" rel="noreferrer">
                  {{ file.path }}
                </a>
              </p>
              <p class="studio-sheet__meta">SHA-256 {{ file.sha256 }}</p>
            </div>
            <span class="studio-sheet__meta">{{ file.size }} Б</span>
          </li>
        </ul>
      </div>
    </div>

    <div class="studio-panel">
      <div class="studio-panel__header">
        <h2 class="studio-panel__title">Попытки</h2>
      </div>
      <div class="studio-panel__body">
        <StateMessage
          v-if="attempts.length === 0"
          state="empty"
          title="Попыток ещё не было"
          detail="Попытка появляется, когда worker получает задачу."
        />
        <ul v-else class="studio-sheet">
          <li v-for="attempt in attempts" :key="attempt.attemptId" class="studio-sheet__row">
            <span class="studio-sheet__index">#{{ attempt.attemptNumber }}</span>
            <div>
              <p class="studio-sheet__title">{{ attempt.workerId ?? 'worker не назначен' }}</p>
              <p class="studio-sheet__meta">
                seq {{ attempt.seq }} · {{ attempt.startedAt ?? 'не начата' }}
              </p>
            </div>
            <StatusBadge :value="attempt.status" />
          </li>
        </ul>
      </div>
    </div>

    <div class="studio-panel">
      <div class="studio-panel__header">
        <h2 class="studio-panel__title">Журнал</h2>
        <button
          v-if="jobLogs.hasMore.value"
          class="studio-button"
          type="button"
          :disabled="jobLogs.loading.value"
          @click="jobLogs.loadMore"
        >
          Показать ещё
        </button>
      </div>
      <div class="studio-panel__body">
        <StateMessage
          v-if="jobLogs.logs.value.length === 0 && jobLogs.loading.value"
          state="loading"
          title="Читаю журнал"
          detail="Загружаю последние записи журнала задачи."
        />
        <StateMessage
          v-else-if="jobLogs.logs.value.length === 0"
          state="empty"
          title="Журнал пуст"
          detail="Записи появляются по мере работы worker'а."
        />
        <ul v-else class="studio-sheet">
          <li v-for="entry in jobLogs.logs.value" :key="entry.id" class="studio-sheet__row">
            <span class="studio-sheet__index">{{ entry.id }}</span>
            <div>
              <p class="studio-sheet__title">{{ entry.message }}</p>
              <p class="studio-sheet__meta">{{ entry.level }} · {{ entry.createdAt }}</p>
            </div>
            <span class="studio-sheet__meta">{{ entry.attemptId ?? '—' }}</span>
          </li>
        </ul>

        <p v-if="jobLogs.error.value !== null" class="studio-error">
          {{ jobLogs.error.value.message }}
          <span class="studio-error__code">{{ jobLogs.error.value.code }}</span>
        </p>
      </div>
    </div>
  </section>
</template>

<style scoped>
.job {
  display: flex;
  flex-direction: column;
  gap: var(--space-6);
  max-width: 72rem;
}

.job__header {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.job__context {
  margin: 0;
  font-size: 0.8125rem;
  color: var(--color-text-muted);
}

.job__title {
  margin: 0;
  font-family: var(--font-display);
  font-size: clamp(1.5rem, 3vw, 2rem);
  font-weight: 600;
  letter-spacing: -0.02em;
}

.job__meta {
  display: flex;
  align-items: center;
  gap: var(--space-3);
}

.job__actions {
  display: flex;
  gap: var(--space-2);
}

.job__facts {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(13rem, 1fr));
  gap: var(--space-4);
  margin: 0;
}

.job__fact {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
}

.job__fact dt {
  font-size: 0.75rem;
  color: var(--color-text-muted);
}

.job__fact dd {
  margin: 0;
  font-size: 0.8125rem;
  overflow-wrap: anywhere;
}

.job__link {
  color: inherit;
  text-decoration: none;
}

.job__link:hover {
  color: var(--color-accent);
  text-decoration: underline;
}
</style>
