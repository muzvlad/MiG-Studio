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
import type {
  CanonicalAssetResponse,
  CharacterResponse,
  EpisodeResponse,
  JobResponse,
  SceneCanonicalReferenceResponse,
  SceneCharacterResponse,
  SceneRenderResponse,
  SceneResponse,
} from '@mig-studio/contracts';

import { useStudioApi } from '../../shared/api/use-api';
import { useResource } from '../../shared/api/use-resource';
import { ApiError, toApiError } from '../../shared/api/errors';
import { useStudioStore } from '../../shared/state/studio';
import StateMessage from '../../shared/ui/StateMessage.vue';
import StatusBadge from '../../shared/ui/StatusBadge.vue';
import ConfirmDialog from '../../shared/ui/ConfirmDialog.vue';
import SceneComposer from './SceneComposer.vue';
import SceneEditor from './SceneEditor.vue';
import VideoGenerationForm from '../video/VideoGenerationForm.vue';
import VideoVariantPanel from '../video/VideoVariantPanel.vue';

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
const planningDuration = ref<boolean>(false);
const planMessage = ref<string>('');
const planError = ref<ApiError | null>(null);

// --- Удаление сцены (Stage 10) ---
const pendingSceneDeletion = ref<SceneResponse | null>(null);
const sceneDeletionBusy = ref<boolean>(false);
const sceneDeletionError = ref<ApiError | null>(null);

async function deleteScene(): Promise<void> {
  const scene = pendingSceneDeletion.value;
  if (scene === null) {
    return;
  }

  sceneDeletionBusy.value = true;
  sceneDeletionError.value = null;

  try {
    await api.deleteScene(scene.id);
    pendingSceneDeletion.value = null;
    if (selectedSceneId.value === scene.id) {
      selectedSceneId.value = null;
    }
    await workspace.reload();
  } catch (error: unknown) {
    sceneDeletionError.value = toApiError(error);
  } finally {
    sceneDeletionBusy.value = false;
  }
}

// --- Канонические привязки сцены (Stage 10) ---
const references = useResource<SceneCanonicalReferenceResponse[]>({
  loader: (signal) => {
    const scene = selectedScene.value;
    if (scene === null) {
      return Promise.resolve([]);
    }
    return api.listSceneCanonicalReferences(scene.id, signal);
  },
  isEmpty: (value) => value.length === 0,
});

const { state: referencesState, error: referencesError, data: referencesData } = references;

const canonicalAssets = useResource<CanonicalAssetResponse[]>({
  loader: (signal) => api.listCanonicalAssets(props.projectId, signal),
  isEmpty: (value) => value.length === 0,
});

const { data: canonicalData } = canonicalAssets;

const linkCharacterId = ref<string>('');
const bindCharacterId = ref<string>('');
const bindVersionId = ref<string>('');
const binding = ref<boolean>(false);
const bindError = ref<ApiError | null>(null);

// Состав персонажей сцены: без связи `scene_characters` привязка невозможна.
const sceneCharacters = useResource<SceneCharacterResponse[]>({
  loader: (signal) => {
    const scene = selectedScene.value;
    if (scene === null) {
      return Promise.resolve([]);
    }
    return api.listSceneCharacters(scene.id, signal);
  },
  isEmpty: (value) => value.length === 0,
});

const { state: sceneCharactersState, data: sceneCharactersData } = sceneCharacters;

const projectCharacters = useResource<CharacterResponse[]>({
  loader: (signal) => api.listCharacters(props.projectId, signal),
  isEmpty: (value) => value.length === 0,
});

const { data: projectCharactersData } = projectCharacters;

/** Персонажи, ещё не связанные со сценой. */
const linkableCharacters = computed<readonly CharacterResponse[]>(() => {
  const linked = new Set((sceneCharactersData.value ?? []).map((item) => item.characterId));
  return (projectCharactersData.value ?? []).filter((character) => !linked.has(character.id));
});

/** Связывает выбранного персонажа со сценой. */
async function linkCharacter(): Promise<void> {
  const scene = selectedScene.value;
  if (scene === null || linkCharacterId.value === '') {
    bindError.value = new ApiError({
      code: 'VALIDATION_FAILED',
      message: 'Выберите персонажа, которого нужно включить в сцену.',
      status: 400,
    });
    return;
  }

  binding.value = true;
  bindError.value = null;

  try {
    await api.linkSceneCharacter(scene.id, linkCharacterId.value);
    linkCharacterId.value = '';
    await sceneCharacters.reload();
  } catch (error: unknown) {
    bindError.value = toApiError(error);
  } finally {
    binding.value = false;
  }
}

/** Версии, доступные для привязки: только утверждённые. */
const bindableVersions = computed<readonly { id: string; label: string }[]>(() =>
  (canonicalData.value ?? []).flatMap((material) =>
    material.versions
      .filter((version) => version.status === 'approved')
      .map((version) => ({
        id: version.id,
        label: `${material.characterName} · ${material.name} · v${version.versionNumber}`,
      })),
  ),
);

/** Привязка, ожидающая подтверждения замены. */
const pendingRebind = ref<SceneCanonicalReferenceResponse | null>(null);
const rebindBusy = ref<boolean>(false);

async function bindVersion(): Promise<void> {
  const scene = selectedScene.value;
  if (scene === null || bindCharacterId.value === '' || bindVersionId.value === '') {
    bindError.value = new ApiError({
      code: 'VALIDATION_FAILED',
      message: 'Выберите персонажа и утверждённую каноническую версию.',
      status: 400,
    });
    return;
  }

  binding.value = true;
  bindError.value = null;

  try {
    await api.bindSceneCanonicalVersion(scene.id, {
      characterId: bindCharacterId.value,
      versionId: bindVersionId.value,
    });
    bindVersionId.value = '';
    await references.reload();
  } catch (error: unknown) {
    bindError.value = toApiError(error);
  } finally {
    binding.value = false;
  }
}

/** Перепривязывает сцену на другую версию после подтверждения. */
async function rebindVersion(): Promise<void> {
  const scene = selectedScene.value;
  const reference = pendingRebind.value;
  if (scene === null || reference === null) {
    return;
  }

  rebindBusy.value = true;
  bindError.value = null;

  try {
    await api.bindSceneCanonicalVersion(scene.id, {
      characterId: reference.characterId,
      versionId: bindVersionId.value,
    });
    pendingRebind.value = null;
    bindVersionId.value = '';
    await references.reload();
  } catch (error: unknown) {
    bindError.value = toApiError(error);
  } finally {
    rebindBusy.value = false;
  }
}

/** Снимает привязку персонажа сцены к канонической версии. */
async function unbindVersion(reference: SceneCanonicalReferenceResponse): Promise<void> {
  const scene = selectedScene.value;
  if (scene === null) {
    return;
  }

  binding.value = true;
  bindError.value = null;

  try {
    await api.unbindSceneCanonicalVersion(scene.id, reference.characterId, reference.role);
    await references.reload();
  } catch (error: unknown) {
    bindError.value = toApiError(error);
  } finally {
    binding.value = false;
  }
}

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

/**
 * Принимает результат постановки сцены.
 *
 * Рендер ставит модуль производства, а не клиент: страница только показывает
 * задачу и следит за её состоянием.
 */
function onSceneRendered(rendered: SceneRenderResponse): void {
  job.value = {
    id: rendered.jobId,
    projectId: props.projectId,
    episodeId: props.episodeId,
    sceneId: rendered.sceneId,
    type: 'render_scene',
    status: 'queued',
    progress: 0,
    input: {},
    output: null,
    errorCode: null,
    errorMessage: null,
    attempts: 0,
    maxAttempts: 1,
    cancelRequestedAt: null,
    workerId: null,
    protocolVersion: null,
    createdAt: new Date().toISOString(),
    startedAt: null,
    finishedAt: null,
    heartbeatAt: null,
  };
  jobError.value = null;
  startPolling();
}

async function distributeDuration(): Promise<void> {
  const episode = workspaceData.value?.episode;
  const scenes = workspaceData.value?.scenes ?? [];
  planMessage.value = '';
  planError.value = null;
  if (episode === undefined || scenes.length === 0) {
    planError.value = new ApiError({ code: 'VALIDATION_FAILED', message: 'Сначала создайте сцены эпизода.', status: 400 });
    return;
  }
  const total = episode.targetDurationSeconds;
  if (!Number.isFinite(total) || total <= 0) {
    planError.value = new ApiError({ code: 'VALIDATION_FAILED', message: 'Задайте длительность эпизода больше 0 секунд.', status: 400 });
    return;
  }
  planningDuration.value = true;
  try {
    const base = Math.floor(total / scenes.length);
    let remainder = total - base * scenes.length;
    for (const scene of scenes) {
      const extra = remainder > 0 ? 1 : 0;
      remainder -= extra;
      await api.updateScene(scene.id, { durationSeconds: base + extra });
    }
    planMessage.value = `Распределено ${total} с на ${scenes.length} сцен(ы).`;
    await workspace.reload();
  } catch (error: unknown) {
    planError.value = toApiError(error);
  } finally {
    planningDuration.value = false;
  }
}

function reload(): void {
  void workspace.reload();
  void references.reload();
  void sceneCharacters.reload();
  void canonicalAssets.reload();
  void projectCharacters.reload();
}

onMounted(reload);
watch(() => props.episodeId, reload);
watch(() => selectedScene.value?.id, () => {
  void references.reload();
  void sceneCharacters.reload();
});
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
        <div class="episode__row-actions">
          <RouterLink
            class="studio-button"
            :to="`/projects/${projectId}/episodes/${episodeId}/storyboard`"
          >
            Раскадровка
          </RouterLink>
          <RouterLink
            class="studio-button"
            :to="`/projects/${projectId}/episodes/${episodeId}/assembly`"
          >
            Сборка эпизода
          </RouterLink>
          <button class="studio-button" type="button" :disabled="planningDuration" @click="distributeDuration">
            {{ planningDuration ? 'Считаю…' : 'Распределить хронометраж' }}
          </button>
          <button class="studio-button" type="button" @click="reload">Обновить</button>
        </div>
      </div>


      <div class="studio-panel__body">
        <p v-if="planMessage !== ''" class="studio-muted">{{ planMessage }}</p>
        <p v-if="planError !== null" class="studio-error">
          {{ planError.message }}
          <span class="studio-error__code">{{ planError.code }}</span>
        </p>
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
            <div class="episode__row-actions">
              <StatusBadge :value="scene.readinessStatus" />
              <button
                class="studio-button studio-button--danger"
                type="button"
                @click="pendingSceneDeletion = scene"
              >
                Удалить
              </button>
            </div>
          </li>
        </ul>

        <ConfirmDialog
          v-if="pendingSceneDeletion !== null"
          title="Удалить сцену?"
          :description="`Сцена «${pendingSceneDeletion.title}» будет удалена вместе со своими каноническими привязками. Файлы сцены переносятся в карантин, а не стираются.`"
          confirm-label="Удалить сцену"
          danger
          :busy="sceneDeletionBusy"
          @confirm="deleteScene"
          @cancel="pendingSceneDeletion = null"
        />

        <p v-if="sceneDeletionError !== null" class="studio-error">
          {{ sceneDeletionError.message }}
          <span class="studio-error__code">{{ sceneDeletionError.code }}</span>
        </p>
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

    <div v-if="selectedScene !== null" class="studio-panel">
      <div class="studio-panel__header">
        <h2 class="studio-panel__title">Канонические версии сцены</h2>
        <button class="studio-button" type="button" @click="references.reload()">Обновить</button>
      </div>


      <div class="studio-panel__body">
        <p class="episode__lead">
          Сцена фиксирует snapshot точной утверждённой версии. Если версия позже архивируется
          или вытесняется, production render по сцене блокируется до явной перепривязки.
        </p>

        <StateMessage
          v-if="referencesState === 'loading'"
          state="loading"
          title="Загружаю привязки"
          detail="Читаю канонические версии, закреплённые за сценой."
        />
        <StateMessage
          v-else-if="referencesState === 'offline'"
          state="offline"
          title="Backend недоступен"
          detail="Не удалось загрузить канонические привязки сцены."
          :error="referencesError"
        />
        <StateMessage
          v-else-if="referencesState === 'error'"
          state="error"
          title="Не удалось загрузить привязки"
          :detail="referencesError?.message ?? ''"
          :error="referencesError"
        />
        <StateMessage
          v-else-if="referencesState === 'empty'"
          state="empty"
          title="Сцена не привязана к каноническим версиям"
          detail="Привяжите утверждённую версию, чтобы render использовал воспроизводимый состав материалов."
        />

        <ul v-if="(referencesData?.length ?? 0) > 0" class="studio-sheet">
          <li
            v-for="reference in referencesData ?? []"
            :key="`${reference.characterId}:${reference.role}`"
            class="studio-sheet__row"
          >
            <span class="studio-sheet__index">{{ reference.role === 'model_sheet' ? 'M' : 'C' }}</span>
            <div>
              <p class="studio-sheet__title">
                {{ reference.characterName }} · {{ reference.canonicalName }}
              </p>
              <p class="studio-sheet__meta">
                v{{ reference.versionNumber }} · {{ reference.role }} · {{ reference.status }}
              </p>
            </div>
            <div class="episode__row-actions">
              <button
                class="studio-button"
                type="button"
                :disabled="binding"
                @click="pendingRebind = reference"
              >
                Перепривязать
              </button>
              <button
                class="studio-button studio-button--danger"
                type="button"
                :disabled="binding"
                @click="unbindVersion(reference)"
              >
                Снять
              </button>
            </div>
          </li>
        </ul>

        <h3 class="episode__subtitle">Персонажи сцены</h3>
        <StateMessage
          v-if="sceneCharactersState === 'empty'"
          state="empty"
          title="В сцене нет персонажей"
          detail="Включите персонажа в сцену — только после этого можно закрепить каноническую версию."
        />
        <ul v-else-if="sceneCharactersData !== null" class="studio-sheet">
          <li
            v-for="character in sceneCharactersData"
            :key="character.characterId"
            class="studio-sheet__row"
          >
            <span class="studio-sheet__index">C</span>
            <div>
              <p class="studio-sheet__title">{{ character.characterName }}</p>
            </div>
            <span class="studio-sheet__meta">в сцене</span>
          </li>
        </ul>

        <form class="episode__reference-form" @submit.prevent="linkCharacter">
          <label class="studio-field">
            <span class="studio-field__label">Включить персонажа в сцену</span>
            <select v-model="linkCharacterId" class="studio-field__control" :disabled="binding">
              <option value="">Выберите персонажа</option>
              <option v-for="character in linkableCharacters" :key="character.id" :value="character.id">
                {{ character.name }}
              </option>
            </select>
          </label>
          <button class="studio-button" type="submit" :disabled="binding || linkableCharacters.length === 0">
            {{ binding ? 'Связываю…' : 'Включить в сцену' }}
          </button>
        </form>

        <h3 class="episode__subtitle">Привязка версии</h3>
        <form class="episode__reference-form" @submit.prevent="bindVersion">
          <label class="studio-field">
            <span class="studio-field__label">Утверждённая версия</span>
            <select v-model="bindVersionId" class="studio-field__control" :disabled="binding">
              <option value="">Выберите утверждённую версию</option>
              <option v-for="version in bindableVersions" :key="version.id" :value="version.id">
                {{ version.label }}
              </option>
            </select>
          </label>
          <label class="studio-field">
            <span class="studio-field__label">Персонаж сцены</span>
            <select v-model="bindCharacterId" class="studio-field__control" :disabled="binding">
              <option value="">Выберите персонажа</option>
              <option
                v-for="character in sceneCharactersData ?? []"
                :key="character.characterId"
                :value="character.characterId"
              >
                {{ character.characterName }}
              </option>
            </select>
            <span class="studio-field__hint">
              Персонаж должен участвовать в сцене: привязка фиксирует его версию.
            </span>
          </label>
          <button class="studio-button studio-button--primary" type="submit" :disabled="binding">
            {{ binding ? 'Привязываю…' : 'Привязать версию' }}
          </button>
        </form>

        <ConfirmDialog
          v-if="pendingRebind !== null"
          title="Заменить каноническую версию сцены?"
          :description="`Привязка персонажа «${pendingRebind.characterName}» укажет на другую утверждённую версию. Прежняя версия останется в истории и на диске, но сцена будет использовать новую.`"
          confirm-label="Заменить версию"
          :busy="rebindBusy"
          @confirm="rebindVersion"
          @cancel="pendingRebind = null"
        />

        <p v-if="bindError !== null" class="studio-error">
          {{ bindError.message }}
          <span class="studio-error__code">{{ bindError.code }}</span>
        </p>
      </div>
    </div>

    <div v-if="selectedScene !== null" class="studio-panel">
      <div class="studio-panel__header">
        <h2 class="studio-panel__title">Постановка сцены</h2>
        <span class="studio-panel__note">
          Слои, реплики, локальный голос и рендер 1920×1080
        </span>
      </div>


      <div class="studio-panel__body">
        <SceneComposer
          :project-id="projectId"
          :scene-id="selectedScene.id"
          :duration-seconds="selectedScene.durationSeconds"
          :scene-characters="sceneCharactersData ?? []"
          @rendered="onSceneRendered"
        />
      </div>
    </div>

    <VideoGenerationForm
      v-if="selectedScene !== null"
      :project-id="projectId"
      :scene-id="selectedScene.id"
      title="Генерация видео сцены"
    />

    <VideoVariantPanel
      v-if="selectedScene !== null"
      :project-id="projectId"
      :scene-id="selectedScene.id"
    />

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

.episode__row-actions {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}

.episode__lead {
  margin: 0;
  font-size: 0.8125rem;
  color: var(--color-text-muted);
  max-width: 52rem;
}

.episode__reference-form {
  display: flex;
  align-items: flex-end;
  flex-wrap: wrap;
  gap: var(--space-3);
}

.episode__reference-form .studio-field {
  flex: 1 1 18rem;
}

.episode__subtitle {
  margin: 0;
  font-family: var(--font-display);
  font-size: 1rem;
  font-weight: 600;
}
</style>
