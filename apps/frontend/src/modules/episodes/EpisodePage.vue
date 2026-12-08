<script setup lang="ts">
/**
 * Производственная страница эпизода.
 *
 * Здесь сцена редактируется и отправляется в обработку: интерфейс ставит
 * задачу в очередь, следит за её состоянием и показывает опубликованный
 * результат. Это ядро вертикального среза: UI → API → Job Manager → worker →
 * публикация → UI (§8.2).
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { RouterLink } from 'vue-router';
import type { EpisodeResponse, JobResponse, SceneResponse } from '@mig-studio/contracts';

import { useStudioApi } from '../../shared/api/use-api';
import { useResource } from '../../shared/api/use-resource';
import { ApiError, toApiError } from '../../shared/api/errors';
import { useStudioStore } from '../../shared/state/studio';
import StateMessage from '../../shared/ui/StateMessage.vue';
import StatusBadge from '../../shared/ui/StatusBadge.vue';
import SceneEditor from './SceneEditor.vue';

const props = defineProps<{
  /** Идентификатор проекта из маршрута. */
  readonly projectId: string;
  /** Идентификатор эпизода из маршрута. */
  readonly episodeId: string;
}>();

const api = useStudioApi();
const studio = useStudioStore();

interface EpisodeWorkspace {
  readonly episode: EpisodeResponse;
  readonly scenes: SceneResponse[];
}

const workspace = useResource<EpisodeWorkspace>({
  loader: async (signal) => {
    const [episode, scenes] = await Promise.all([
      api.getEpisode(props.episodeId, signal),
      api.listScenes(props.episodeId, signal),
    ]);
    return { episode, scenes };
  },
  isEmpty: (value) => value.scenes.length === 0,
});

const { state: workspaceState, error: workspaceError, data: workspaceData } = workspace;

const selectedSceneId = ref<string | null>(null);
const selectedScene = computed<SceneResponse | null>(() => {
  const scenes = workspaceData.value?.scenes ?? [];
  const id = selectedSceneId.value;
  if (id === null) {
    return scenes[0] ?? null;
  }
  return scenes.find((scene) => scene.id === id) ?? scenes[0] ?? null;
});

const newSceneTitle = ref<string>('');
const creatingScene = ref<boolean>(false);
const createError = ref<ApiError | null>(null);

const job = ref<JobResponse | null>(null);
const jobError = ref<ApiError | null>(null);
const submitting = ref<boolean>(false);
let pollTimer: number | null = null;

const projectName = computed<string>(() => studio.selectedProject?.name ?? 'Проект');

/** Файлы результата задачи: относительные пути и контрольные суммы. */
const resultFiles = computed<readonly { path: string; sha256: string; size: number }[]>(() => {
  const output = job.value?.output;
  if (output === null || output === undefined) {
    return [];
  }
  const files = output['files'];
  return Array.isArray(files) ? (files as readonly { path: string; sha256: string; size: number }[]) : [];
});

async function createScene(): Promise<void> {
  if (newSceneTitle.value.trim() === '') {
    createError.value = new ApiError({
      code: 'VALIDATION_FAILED',
      message: 'Название сцены обязательно.',
      status: 400,
    });
    return;
  }

  creatingScene.value = true;
  createError.value = null;

  try {
    const scene = await api.createScene(props.episodeId, {
      title: newSceneTitle.value.trim(),
    });
    newSceneTitle.value = '';
    await workspace.reload();
    selectedSceneId.value = scene.id;
  } catch (error: unknown) {
    createError.value = toApiError(error);
  } finally {
    creatingScene.value = false;
  }
}

function onSceneSaved(saved: SceneResponse): void {
  const current = workspaceData.value;
  if (current === null) {
    return;
  }
  workspaceData.value = {
    episode: current.episode,
    scenes: current.scenes.map((scene) => (scene.id === saved.id ? saved : scene)),
  };
}

async function submitScene(): Promise<void> {
  const scene = selectedScene.value;
  if (scene === null) {
    return;
  }

  submitting.value = true;
  jobError.value = null;

  try {
    const created = await api.enqueueJob({
      type: 'diagnostic.publish',
      projectId: props.projectId,
      episodeId: props.episodeId,
      sceneId: scene.id,
      payload: { label: `Проверка публикации сцены «${scene.title}»`, subjectId: scene.id },
      idempotencyKey: `scene-${scene.id}-publish`,
      maxAttempts: 2,
    });
    job.value = created;
    startPolling();
  } catch (error: unknown) {
    jobError.value = toApiError(error);
  } finally {
    submitting.value = false;
  }
}

function startPolling(): void {
  stopPolling();
  pollTimer = window.setInterval(() => {
    void refreshJob();
  }, 1500);
}

function stopPolling(): void {
  if (pollTimer !== null) {
    window.clearInterval(pollTimer);
    pollTimer = null;
  }
}

async function refreshJob(): Promise<void> {
  const current = job.value;
  if (current === null) {
    stopPolling();
    return;
  }

  try {
    const updated = await api.getJob(current.id);
    job.value = updated;
    if (updated.status !== 'queued' && updated.status !== 'running') {
      stopPolling();
    }
  } catch (error: unknown) {
    jobError.value = toApiError(error);
    stopPolling();
  }
}

function reload(): void {
  void workspace.reload();
}

onMounted(reload);
watch(() => props.episodeId, reload);
onBeforeUnmount(stopPolling);
</script>

<template>
  <section class="episode">
    <header class="episode__header">
      <p class="episode__context">
        <RouterLink class="episode__link" :to="`/projects/${projectId}/episodes`">
          {{ projectName }} · эпизоды
        </RouterLink>
      </p>
      <h1 class="episode__title">{{ workspaceData?.episode.title ?? 'Производство эпизода' }}</h1>
      <div class="episode__meta">
        <StatusBadge v-if="workspaceData !== null" :value="workspaceData.episode.status" />
        <span class="studio-mono studio-muted">
          № {{ workspaceData?.episode.episodeNumber ?? '—' }} · {{ workspaceData?.episode.targetDurationSeconds ?? 0 }} с
        </span>
      </div>
    </header>

    <div class="studio-strip">
      <div class="studio-strip__step" data-state="done">
        <span class="studio-strip__caption">Проект</span>
        <span class="studio-strip__value">{{ projectName }}</span>
      </div>
      <div class="studio-strip__step" data-state="active">
        <span class="studio-strip__caption">Эпизод</span>
        <span class="studio-strip__value">{{ workspaceData?.episode.title ?? '—' }}</span>
      </div>
      <div class="studio-strip__step" :data-state="selectedScene === null ? 'idle' : 'active'">
        <span class="studio-strip__caption">Сцена</span>
        <span class="studio-strip__value">{{ selectedScene?.title ?? 'не выбрана' }}</span>
      </div>
      <div class="studio-strip__step" :data-state="job === null ? 'idle' : 'active'">
        <span class="studio-strip__caption">Задача</span>
        <span class="studio-strip__value">{{ job?.status ?? 'не поставлена' }}</span>
      </div>
      <div class="studio-strip__step" :data-state="resultFiles.length === 0 ? 'idle' : 'done'">
        <span class="studio-strip__caption">Результат</span>
        <span class="studio-strip__value studio-mono">{{ resultFiles.length }} файл(ов)</span>
      </div>
    </div>

    <div class="studio-panel">
      <div class="studio-panel__header">
        <h2 class="studio-panel__title">Сцены эпизода</h2>
        <button class="studio-button" type="button" @click="reload">Обновить</button>
      </div>

      <div class="studio-panel__body">
        <StateMessage
          v-if="workspaceState === 'loading'"
          state="loading"
          title="Загружаю сцены"
          detail="Читаю производственный план эпизода."
        />
        <StateMessage
          v-else-if="workspaceState === 'offline'"
          state="offline"
          title="Backend недоступен"
          detail="Запустите студию командой npm run dev и повторите попытку."
          :error="workspaceError"
        />
        <StateMessage
          v-else-if="workspaceState === 'error'"
          state="error"
          title="Не удалось загрузить сцены"
          :detail="workspaceError?.message ?? ''"
          :error="workspaceError"
        />

        <form class="episode__scene-form" @submit.prevent="createScene">
          <label class="studio-field">
            <span class="studio-field__label">Новая сцена</span>
            <input
              v-model="newSceneTitle"
              class="studio-field__control"
              type="text"
              maxlength="200"
              placeholder="Название сцены"
              :disabled="creatingScene"
            />
          </label>
          <button class="studio-button" type="submit" :disabled="creatingScene">
            {{ creatingScene ? 'Создаю…' : 'Добавить сцену' }}
          </button>
        </form>

        <p v-if="createError !== null" class="studio-error">
          {{ createError.message }}
          <span class="studio-error__code">{{ createError.code }}</span>
        </p>

        <StateMessage
          v-if="workspaceState === 'ready' && (workspaceData?.scenes.length ?? 0) === 0"
          state="empty"
          title="Сцен пока нет"
          detail="Добавьте первую сцену — её можно будет отправить в обработку."
        />

        <ul v-if="(workspaceData?.scenes.length ?? 0) > 0" class="studio-sheet">
          <li
            v-for="(scene, index) in workspaceData?.scenes ?? []"
            :key="scene.id"
            class="studio-sheet__row"
            :class="{ 'studio-sheet__row--active': scene.id === selectedScene?.id }"
            @click="selectedSceneId = scene.id"
          >
            <span class="studio-sheet__index">{{ String(index + 1).padStart(2, '0') }}</span>
            <div>
              <p class="studio-sheet__title">{{ scene.title }}</p>
              <p class="studio-sheet__meta">
                {{ scene.durationSeconds }} с · {{ scene.readinessStatus }}
              </p>
            </div>
            <StatusBadge :value="scene.readinessStatus" />
          </li>
        </ul>
      </div>
    </div>

    <div v-if="selectedScene !== null" class="studio-panel">
      <div class="studio-panel__header">
        <h2 class="studio-panel__title">Сцена · {{ selectedScene.title }}</h2>
        <button
          class="studio-button studio-button--primary"
          type="button"
          :disabled="submitting"
          @click="submitScene"
        >
          {{ submitting ? 'Ставлю в очередь…' : 'Отправить сцену в обработку' }}
        </button>
      </div>

      <div class="studio-panel__body">
        <SceneEditor :scene="selectedScene" @saved="onSceneSaved" />
      </div>
    </div>

    <div v-if="job !== null || jobError !== null" class="studio-panel">
      <div class="studio-panel__header">
        <h2 class="studio-panel__title">Задача</h2>
        <RouterLink v-if="job !== null" class="studio-button" :to="`/jobs/${job.id}`">
          Открыть задачу
        </RouterLink>
      </div>

      <div class="studio-panel__body">
        <p v-if="jobError !== null" class="studio-error">
          {{ jobError.message }}
          <span class="studio-error__code">{{ jobError.code }}</span>
        </p>

        <template v-if="job !== null">
          <div class="episode__job">
            <StatusBadge :value="job.status" />
            <span class="studio-mono">{{ job.progress }}%</span>
            <span class="studio-mono studio-muted">попыток: {{ job.attempts }}/{{ job.maxAttempts }}</span>
            <span v-if="job.errorCode !== null" class="studio-error__code">{{ job.errorCode }}</span>
          </div>

          <ul v-if="resultFiles.length > 0" class="studio-sheet">
            <li v-for="file in resultFiles" :key="file.path" class="studio-sheet__row">
              <span class="studio-sheet__index">#</span>
              <div>
                <p class="studio-sheet__title">
                  <a class="episode__link" :href="`/${file.path}`" target="_blank" rel="noreferrer">
                    {{ file.path }}
                  </a>
                </p>
                <p class="studio-sheet__meta">SHA-256 {{ file.sha256 }}</p>
              </div>
              <span class="studio-sheet__meta">{{ file.size }} Б</span>
            </li>
          </ul>
        </template>
      </div>
    </div>
  </section>
</template>

<style scoped>
.episode {
  display: flex;
  flex-direction: column;
  gap: var(--space-6);
  max-width: 72rem;
}

.episode__header {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.episode__context {
  margin: 0;
  font-size: 0.8125rem;
  color: var(--color-text-muted);
}

.episode__title {
  margin: 0;
  font-family: var(--font-display);
  font-size: clamp(1.5rem, 3vw, 2rem);
  font-weight: 600;
  letter-spacing: -0.02em;
}

.episode__meta {
  display: flex;
  align-items: center;
  gap: var(--space-3);
}

.episode__scene-form {
  display: flex;
  align-items: flex-end;
  gap: var(--space-3);
}

.episode__scene-form .studio-field {
  flex: 1 1 20rem;
}

.episode__job {
  display: flex;
  align-items: center;
  gap: var(--space-4);
  flex-wrap: wrap;
}

.episode__link {
  color: inherit;
  text-decoration: none;
}

.episode__link:hover {
  color: var(--color-accent);
  text-decoration: underline;
}
</style>
