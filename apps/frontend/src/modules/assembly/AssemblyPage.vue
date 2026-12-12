<script setup lang="ts">
/**
 * Монтаж эпизода.
 *
 * Страница показывает монтажный лист: кадры эпизода с их хронометражом,
 * переходами между ними и аудиодорожками. Таймлайн — производная модель:
 * сервер собирает его из сцен, переходов и дорожек, поэтому отдельного
 * хранилища монтажа нет.
 *
 * Сборка эпизода идёт из уже отрендеренных сцен: сначала кнопка «Отрендерить
 * сцены», затем «Собрать эпизод».
 */
import { computed, onMounted, ref, watch } from 'vue';
import { RouterLink } from 'vue-router';
import type {
  AssetResponse,
  EpisodeAssemblyResponse,
  EpisodePreflightResponse,
  EpisodeRenderBatchResponse,
  EpisodeTimelineResponse,
  TimelineAudioTrack,
  TimelineTransition,
} from '@mig-studio/contracts';

import { useStudioApi } from '../../shared/api/use-api';
import { useResource } from '../../shared/api/use-resource';
import { ApiError, toApiError } from '../../shared/api/errors';
import { useStudioStore } from '../../shared/state/studio';
import StateMessage from '../../shared/ui/StateMessage.vue';
import StatusBadge from '../../shared/ui/StatusBadge.vue';

const props = defineProps<{
  /** Идентификатор проекта из маршрута. */
  readonly projectId: string;
  /** Идентификатор эпизода из маршрута. */
  readonly episodeId: string;
}>();

const api = useStudioApi();
const studio = useStudioStore();

const projectName = computed<string>(() => studio.selectedProject?.name ?? 'Проект');

/** Монтажный лист эпизода. */
const timeline = useResource<EpisodeTimelineResponse>({
  loader: (signal) => api.getEpisodeTimeline(props.episodeId, signal),
  isEmpty: (value) => value.shots.length === 0,
});

const { state: timelineState, error: timelineError, data: timelineData } = timeline;

/**
 * Контроль качества эпизода.
 *
 * Проверка — производная величина: сервер ничего не сохраняет, поэтому
 * страница читает её заново после каждого действия и показывает список
 * находок целиком, а не первую попавшуюся.
 */
const preflight = useResource<EpisodePreflightResponse>({
  loader: (signal) => api.getEpisodePreflight(props.episodeId, signal),
  isEmpty: () => false,
});

const { state: preflightState, error: preflightError, data: preflightData } = preflight;

/** Аудиоматериалы проекта: из них набираются дорожки эпизода. */
const assets = useResource<AssetResponse[]>({
  loader: (signal) => api.listAssets(props.projectId, { limit: 500 }, signal),
  isEmpty: (value) => value.length === 0,
});

const { data: assetsData } = assets;

/** Аудиоматериалы, пригодные для дорожки. */
const audioAssets = computed<AssetResponse[]>(() =>
  (assetsData.value ?? []).filter(
    (asset) =>
      asset.mimeType.startsWith('audio/') &&
      (asset.category === 'audio' ||
        asset.category === 'music' ||
        asset.category === 'sound_effects') &&
      asset.status !== 'archived',
  ),
);

const actionError = ref<ApiError | null>(null);
const actionNotice = ref<string>('');
const busy = ref<boolean>(false);
const lastAssembly = ref<EpisodeAssemblyResponse | null>(null);
const lastRender = ref<EpisodeRenderBatchResponse | null>(null);

/** Состояние готовности кадров к сборке. */
const rendersState = computed<string>(() => {
  if (timelineData.value === null) {
    return '—';
  }
  return timelineData.value.rendersReady ? 'отрендерены' : 'нужен рендер';
});

/** Разрешение master-профиля выдачи. */
const masterResolution = computed<string>(() => {
  const profile = timelineData.value?.masterProfile;
  return profile === null || profile === undefined
    ? 'нет профиля'
    : `${profile.width}×${profile.height}`;
});

/** Разрешение вертикального профиля выдачи. */
const adaptedResolution = computed<string>(() => {
  const profile = timelineData.value?.adaptedProfile;
  return profile === null || profile === undefined
    ? 'нет профиля'
    : `${profile.width}×${profile.height}`;
});

/** Состояние проверки safe area. */
const safeAreaState = computed<string>(() => {
  const check = timelineData.value?.adaptationCheck;
  if (check === null || check === undefined) {
    return 'не проверяется';
  }
  return check.passed ? 'в порядке' : 'нарушения';
});

/** Итог контроля качества: готов эпизод или нет. */
const qualityState = computed<string>(() => {
  const report = preflightData.value;
  if (report === null) {
    return 'не проверялось';
  }
  if (!report.passed) {
    return 'есть ошибки';
  }
  return report.readyToAssemble ? 'готов к сборке' : 'нужен рендер';
});

/** Состояние кадра сцены по данным контроля качества. */
function shotState(sceneId: string): { label: string; state: 'ok' | 'warning' | 'idle' } {
  const report = preflightData.value;
  const scene = report?.scenes.find((item) => item.sceneId === sceneId) ?? null;
  if (scene === null) {
    return { label: 'не отрендерено', state: 'idle' };
  }
  if (scene.current) {
    return { label: 'готово', state: 'ok' };
  }
  if (scene.staleJobId !== null) {
    return { label: 'устарел', state: 'warning' };
  }
  return { label: 'не отрендерено', state: 'idle' };
}

/** Типы переходов, доступные в монтаже. */
const transitionTypes: readonly { value: TimelineTransition['type']; label: string }[] = [
  { value: 'dissolve', label: 'Наплыв' },
  { value: 'fade_to_black', label: 'Затемнение' },
  { value: 'wipe_left', label: 'Шторка слева' },
  { value: 'wipe_right', label: 'Шторка справа' },
];

/** Форма перехода: выбранный кадр, тип и длительность. */
const transitionSceneId = ref<string>('');
const transitionType = ref<TimelineTransition['type']>('dissolve');
const transitionDurationMs = ref<number>(500);

/** Форма новой аудиодорожки. */
const trackName = ref<string>('');
const trackKind = ref<'music' | 'sound_effects'>('music');
const trackAssetId = ref<string>('');
const trackStartMs = ref<number>(0);
const trackVolume = ref<number>(0.5);

/**
 * Выполняет изменяющую операцию и обновляет монтажный лист.
 *
 * Ошибка домена показывается рядом с действием: страница не теряет введённые
 * данные и позволяет повторить попытку.
 */
async function runAction(notice: string, action: () => Promise<void>): Promise<void> {
  busy.value = true;
  actionError.value = null;
  actionNotice.value = '';

  try {
    await action();
    actionNotice.value = notice;
  } catch (error: unknown) {
    actionError.value = toApiError(error);
  } finally {
    busy.value = false;
  }
}

/** Сохраняет переход между кадрами. */
async function saveTransition(): Promise<void> {
  const sceneId = transitionSceneId.value;
  if (sceneId === '') {
    actionError.value = new ApiError({
      code: 'VALIDATION_FAILED',
      message: 'Выберите кадр, после которого идёт переход.',
      status: 400,
    });
    return;
  }

  await runAction('Переход сохранён.', async () => {
    await api.saveEpisodeTransition(props.episodeId, sceneId, {
      type: transitionType.value,
      durationMs: transitionDurationMs.value,
    });
    await timeline.reload();
  });
}

/** Убирает переход между кадрами. */
async function removeTransition(sceneId: string): Promise<void> {
  await runAction('Переход убран.', async () => {
    await api.deleteEpisodeTransition(props.episodeId, sceneId);
    await timeline.reload();
  });
}

/** Добавляет аудиодорожку эпизода. */
async function addTrack(): Promise<void> {
  const name = trackName.value.trim();
  if (name === '') {
    actionError.value = new ApiError({
      code: 'VALIDATION_FAILED',
      message: 'Название дорожки обязательно.',
      status: 400,
    });
    return;
  }
  if (trackAssetId.value === '') {
    actionError.value = new ApiError({
      code: 'VALIDATION_FAILED',
      message: 'Выберите аудиоматериал дорожки.',
      status: 400,
    });
    return;
  }

  await runAction('Аудиодорожка добавлена.', async () => {
    await api.createEpisodeAudioTrack(props.episodeId, {
      name,
      kind: trackKind.value,
      assetId: trackAssetId.value,
      startMs: trackStartMs.value,
      volume: trackVolume.value,
      muted: false,
    });
    trackName.value = '';
    await timeline.reload();
  });
}

/** Переключает заглушку дорожки. */
async function toggleMute(track: TimelineAudioTrack): Promise<void> {
  await runAction('Дорожка обновлена.', async () => {
    await api.updateEpisodeAudioTrack(props.episodeId, track.id, { muted: !track.muted });
    await timeline.reload();
  });
}

/** Удаляет дорожку эпизода. */
async function removeTrack(track: TimelineAudioTrack): Promise<void> {
  await runAction('Дорожка удалена.', async () => {
    await api.deleteEpisodeAudioTrack(props.episodeId, track.id);
    await timeline.reload();
  });
}

/** Ставит рендер всех сцен эпизода в очередь. */
async function renderScenes(): Promise<void> {
  await runAction('Рендер сцен поставлен в очередь.', async () => {
    lastRender.value = await api.renderEpisodeScenes(props.episodeId);
    await Promise.all([timeline.reload(), preflight.reload()]);
  });
}

/** Проверяет готовность эпизода к рендеру и сборке. */
async function checkQuality(): Promise<void> {
  await runAction('Проверка готовности выполнена.', async () => {
    await preflight.reload();
  });
}

/** Ставит сборку эпизода в очередь. */
async function assemble(): Promise<void> {
  await runAction('Сборка эпизода поставлена в очередь.', async () => {
    lastAssembly.value = await api.assembleEpisode(props.episodeId, {
      includeAdapted: true,
      includePreview: true,
    });
  });
}

/** Форматирует длительность в миллисекундах как секунды с сотыми. */
function formatDuration(durationMs: number): string {
  return `${(durationMs / 1000).toFixed(2)} с`;
}

/** Загружает монтажный лист, отчёт о готовности и материалы проекта. */
function reload(): void {
  void timeline.reload();
  void preflight.reload();
  void assets.reload();
}

onMounted(reload);
watch(() => props.episodeId, reload);
</script>

<template>
  <section class="assembly">
    <header class="assembly__header">
      <p class="assembly__context">
        <RouterLink class="assembly__link" :to="`/projects/${projectId}/episodes/${episodeId}`">
          {{ projectName }} · производство эпизода
        </RouterLink>
      </p>
      <h1 class="assembly__title">Монтаж эпизода</h1>
      <div class="assembly__meta">
        <span class="studio-mono studio-muted">
          кадров: {{ timelineData?.shots.length ?? 0 }} · хронометраж:
          {{ formatDuration(timelineData?.totalDurationMs ?? 0) }} · цель:
          {{ formatDuration(timelineData?.targetDurationMs ?? 0) }}
        </span>
      </div>
    </header>

    <div class="studio-strip">
      <div class="studio-strip__step" :data-state="timelineData?.rendersReady === true ? 'done' : 'idle'">
        <span class="studio-strip__caption">Кадры</span>
        <span class="studio-strip__value">{{ rendersState }}</span>
      </div>
      <div class="studio-strip__step" data-state="idle">
        <span class="studio-strip__caption">Master</span>
        <span class="studio-strip__value studio-mono">{{ masterResolution }}</span>
      </div>
      <div class="studio-strip__step" data-state="idle">
        <span class="studio-strip__caption">Вертикальный</span>
        <span class="studio-strip__value studio-mono">{{ adaptedResolution }}</span>
      </div>
      <div
        class="studio-strip__step"
        :data-state="timelineData?.adaptationCheck?.passed === false ? 'active' : 'done'"
      >
        <span class="studio-strip__caption">Safe area</span>
        <span class="studio-strip__value">{{ safeAreaState }}</span>
      </div>
    </div>

    <div class="studio-panel">
      <div class="studio-panel__header">
        <h2 class="studio-panel__title">Контроль качества</h2>
        <div class="assembly__actions">
          <span class="studio-mono studio-muted">
            ошибок: {{ preflightData?.errorCount ?? 0 }} · предупреждений:
            {{ preflightData?.warningCount ?? 0 }}
          </span>
          <button class="studio-button" type="button" :disabled="busy" @click="checkQuality">
            Проверить готовность
          </button>
        </div>
      </div>

      <div class="studio-panel__body">
        <StateMessage
          v-if="preflightState === 'loading'"
          state="loading"
          title="Проверяю готовность эпизода"
          detail="Смотрю материалы, голоса, профили и актуальность кадров."
        />
        <StateMessage
          v-else-if="preflightState === 'offline'"
          state="offline"
          title="Backend недоступен"
          detail="Запустите студию командой npm run dev и повторите попытку."
          :error="preflightError"
        />
        <StateMessage
          v-else-if="preflightState === 'error'"
          state="error"
          title="Не удалось проверить готовность"
          :detail="preflightError?.message ?? ''"
          :error="preflightError"
        />
        <template v-else-if="preflightData !== null">
          <p class="assembly__quality">
            <span class="assembly__state" :data-state="preflightData.readyToAssemble ? 'ok' : (preflightData.passed ? 'warning' : 'idle')">
              {{ qualityState }}
            </span>
            <span class="studio-mono studio-muted">
              сцен: {{ preflightData.scenes.length }} · готово к сборке:
              {{ preflightData.readyToAssemble ? 'да' : 'нет' }}
            </span>
          </p>

          <StateMessage
            v-if="preflightData.findings.length === 0"
            state="empty"
            title="Находок нет"
            detail="Эпизод проходит контроль качества без замечаний."
          />

          <ul v-else class="studio-sheet">
            <li
              v-for="(finding, index) in preflightData.findings"
              :key="`${finding.code}:${finding.sceneId ?? 'episode'}:${finding.subject ?? index}`"
              class="studio-sheet__row"
              :data-severity="finding.severity"
            >
              <span class="studio-sheet__index">{{ finding.severity === 'error' ? '!' : '?' }}</span>
              <div>
                <p class="studio-sheet__title">{{ finding.message }}</p>
                <p class="studio-sheet__meta">
                  <span class="studio-mono">{{ finding.code }}</span>
                  <span v-if="finding.sceneId !== null"> · сцена {{ finding.sceneId }}</span>
                  <span v-if="finding.subject !== null"> · объект {{ finding.subject }}</span>
                </p>
              </div>
            </li>
          </ul>
        </template>
      </div>
    </div>

    <div class="studio-panel">
      <div class="studio-panel__header">
        <h2 class="studio-panel__title">Монтажный лист</h2>
        <div class="assembly__actions">
          <button class="studio-button" type="button" @click="reload">Обновить</button>
          <button
            class="studio-button"
            type="button"
            :disabled="busy"
            @click="renderScenes"
          >
            Отрендерить сцены
          </button>
          <button
            class="studio-button studio-button--primary"
            type="button"
            :disabled="busy"
            @click="assemble"
          >
            Собрать эпизод
          </button>
        </div>
      </div>

      <div class="studio-panel__body">
        <StateMessage
          v-if="timelineState === 'loading'"
          state="loading"
          title="Загружаю монтажный лист"
          detail="Читаю сцены эпизода, переходы и аудиодорожки."
        />
        <StateMessage
          v-else-if="timelineState === 'offline'"
          state="offline"
          title="Backend недоступен"
          detail="Запустите студию командой npm run dev и повторите попытку."
          :error="timelineError"
        />
        <StateMessage
          v-else-if="timelineState === 'error'"
          state="error"
          title="Не удалось загрузить монтажный лист"
          :detail="timelineError?.message ?? ''"
          :error="timelineError"
        />
        <StateMessage
          v-else-if="(timelineData?.shots.length ?? 0) === 0"
          state="empty"
          title="Кадров пока нет"
          detail="Создайте сцены в производственной странице эпизода — они попадут в монтаж."
        />

        <ul v-if="(timelineData?.shots.length ?? 0) > 0" class="studio-sheet">
          <li v-for="shot in timelineData?.shots ?? []" :key="shot.sceneId" class="studio-sheet__row">
            <span class="studio-sheet__index">{{ String(shot.number).padStart(2, '0') }}</span>
            <div>
              <p class="studio-sheet__title">
                {{ shot.heading === null ? shot.title : shot.heading }}
              </p>
              <p class="studio-sheet__meta">
                {{ formatDuration(shot.startMs) }} → {{ formatDuration(shot.startMs + shot.durationMs) }}
                · персонажи: {{ shot.characters.map((character) => character.name).join(', ') || '—' }}
              </p>
              <p class="studio-sheet__meta">
                переход: {{ shot.transition === null ? 'жёсткая склейка' : `${shot.transition.type}, ${formatDuration(shot.transition.durationMs)}` }}
              </p>
            </div>
            <div class="assembly__row-actions">
              <span class="assembly__state" :data-state="shotState(shot.sceneId).state">
                {{ shotState(shot.sceneId).label }}
              </span>
              <RouterLink
                v-if="shot.renderJobId !== null"
                class="studio-button"
                :to="`/jobs/${shot.renderJobId}`"
              >
                Рендер
              </RouterLink>
            </div>
          </li>
        </ul>

        <p v-if="actionError !== null" class="studio-error">
          {{ actionError.message }}
          <span class="studio-error__code">{{ actionError.code }}</span>
        </p>
        <p v-if="actionNotice !== ''" class="assembly__notice">{{ actionNotice }}</p>
        <p v-if="lastRender !== null" class="studio-mono studio-muted">
          рендер поставлен: {{ lastRender.enqueued.length }}, переиспользовано:
          {{ lastRender.reused.length }}, пропущено: {{ lastRender.skipped.length }}
        </p>
        <p v-if="lastAssembly !== null" class="studio-mono studio-muted">
          сборка: задача {{ lastAssembly.jobId }} · кадров {{ lastAssembly.shotCount }} ·
          {{ formatDuration(lastAssembly.totalDurationMs) }}
        </p>
      </div>
    </div>

    <div class="studio-panel">
      <div class="studio-panel__header">
        <h2 class="studio-panel__title">Переходы между кадрами</h2>
        <span class="studio-panel__note">
          Переход накладывает конец кадра на начало следующего: хронометраж эпизода уменьшается
        </span>
      </div>

      <div class="studio-panel__body">
        <form class="assembly__form" @submit.prevent="saveTransition">
          <label class="studio-field">
            <span class="studio-field__label">Кадр</span>
            <select v-model="transitionSceneId" class="studio-field__control">
              <option value="">Выберите кадр</option>
              <option
                v-for="shot in (timelineData?.shots ?? []).slice(0, -1)"
                :key="shot.sceneId"
                :value="shot.sceneId"
              >
                {{ shot.number }}. {{ shot.heading === null ? shot.title : shot.heading }}
              </option>
            </select>
          </label>
          <label class="studio-field">
            <span class="studio-field__label">Тип</span>
            <select v-model="transitionType" class="studio-field__control">
              <option v-for="item in transitionTypes" :key="item.value" :value="item.value">
                {{ item.label }}
              </option>
            </select>
          </label>
          <label class="studio-field">
            <span class="studio-field__label">Длительность, мс</span>
            <input
              v-model.number="transitionDurationMs"
              class="studio-field__control"
              type="number"
              min="100"
              max="3000"
              step="50"
            />
          </label>
          <button class="studio-button" type="submit" :disabled="busy">Сохранить переход</button>
        </form>

        <ul v-if="(timelineData?.shots ?? []).some((shot) => shot.transition !== null)" class="studio-sheet">
          <li
            v-for="shot in (timelineData?.shots ?? []).filter((item) => item.transition !== null)"
            :key="shot.sceneId"
            class="studio-sheet__row"
          >
            <span class="studio-sheet__index">П</span>
            <div>
              <p class="studio-sheet__title">
                {{ shot.number }}. {{ shot.heading === null ? shot.title : shot.heading }}
              </p>
              <p class="studio-sheet__meta">
                {{ shot.transition?.type }} · {{ formatDuration(shot.transition?.durationMs ?? 0) }} ·
                начало перехода {{ formatDuration(shot.transitionStartMs) }}
              </p>
            </div>
            <div class="assembly__row-actions">
              <button
                class="studio-button studio-button--danger"
                type="button"
                :disabled="busy"
                @click="removeTransition(shot.sceneId)"
              >
                Убрать
              </button>
            </div>
          </li>
        </ul>
      </div>
    </div>

    <div class="studio-panel">
      <div class="studio-panel__header">
        <h2 class="studio-panel__title">Аудиодорожки эпизода</h2>
        <span class="studio-panel__note">
          Музыка и звуки ложатся поверх речи сцен; заглушённая дорожка в сборку не попадает
        </span>
      </div>

      <div class="studio-panel__body">
        <StateMessage
          v-if="(timelineData?.audioTracks.length ?? 0) === 0"
          state="empty"
          title="Дорожек пока нет"
          detail="Добавьте музыку или звуковой эффект из материалов проекта."
        />

        <ul v-if="(timelineData?.audioTracks.length ?? 0) > 0" class="studio-sheet">
          <li
            v-for="track in timelineData?.audioTracks ?? []"
            :key="track.id"
            class="studio-sheet__row"
          >
            <span class="studio-sheet__index">А</span>
            <div>
              <p class="studio-sheet__title">{{ track.name }}</p>
              <p class="studio-sheet__meta">
                {{ track.kind }} · {{ track.assetName }} · вход
                {{ formatDuration(track.startMs) }} · громкость {{ track.volume.toFixed(2) }}
              </p>
            </div>
            <div class="assembly__row-actions">
              <StatusBadge :value="track.muted ? 'заглушена' : 'звучит'" />
              <button
                class="studio-button"
                type="button"
                :disabled="busy"
                @click="toggleMute(track)"
              >
                {{ track.muted ? 'Включить' : 'Заглушить' }}
              </button>
              <button
                class="studio-button studio-button--danger"
                type="button"
                :disabled="busy"
                @click="removeTrack(track)"
              >
                Удалить
              </button>
            </div>
          </li>
        </ul>

        <form class="assembly__form" @submit.prevent="addTrack">
          <label class="studio-field">
            <span class="studio-field__label">Название</span>
            <input
              v-model="trackName"
              class="studio-field__control"
              type="text"
              maxlength="200"
              placeholder="Музыка — вступление"
            />
          </label>
          <label class="studio-field">
            <span class="studio-field__label">Вид</span>
            <select v-model="trackKind" class="studio-field__control">
              <option value="music">Музыка</option>
              <option value="sound_effects">Звуковые эффекты</option>
            </select>
          </label>
          <label class="studio-field assembly__field--wide">
            <span class="studio-field__label">Материал</span>
            <select v-model="trackAssetId" class="studio-field__control">
              <option value="">Выберите аудиоматериал</option>
              <option v-for="asset in audioAssets" :key="asset.id" :value="asset.id">
                {{ asset.name }} ({{ asset.category }})
              </option>
            </select>
          </label>
          <label class="studio-field">
            <span class="studio-field__label">Вход, мс</span>
            <input
              v-model.number="trackStartMs"
              class="studio-field__control"
              type="number"
              min="0"
              step="100"
            />
          </label>
          <label class="studio-field">
            <span class="studio-field__label">Громкость</span>
            <input
              v-model.number="trackVolume"
              class="studio-field__control"
              type="number"
              min="0"
              max="1"
              step="0.05"
            />
          </label>
          <button class="studio-button" type="submit" :disabled="busy">Добавить дорожку</button>
        </form>
      </div>
    </div>
  </section>
</template>

<style scoped>
.assembly {
  display: flex;
  flex-direction: column;
  gap: var(--space-6);
  max-width: 72rem;
}

.assembly__header {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.assembly__context {
  margin: 0;
  font-size: 0.8125rem;
  color: var(--color-text-muted);
}

.assembly__title {
  margin: 0;
  font-family: var(--font-display);
  font-size: clamp(1.5rem, 3vw, 2rem);
  font-weight: 600;
  letter-spacing: -0.02em;
}

.assembly__meta {
  display: flex;
  align-items: center;
  gap: var(--space-3);
}

.assembly__actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.assembly__form {
  display: flex;
  align-items: flex-end;
  flex-wrap: wrap;
  gap: var(--space-3);
  margin-top: var(--space-3);
}

.assembly__form .studio-field {
  flex: 1 1 14rem;
}

.assembly__field--wide {
  flex-basis: 100%;
}

.assembly__row-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.assembly__notice {
  margin: var(--space-3) 0 0;
  font-size: 0.8125rem;
  color: var(--color-accent);
}

.assembly__quality {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-3);
  margin: 0 0 var(--space-3);
}

.assembly__state {
  display: inline-flex;
  align-items: center;
  padding: 0.125rem var(--space-2);
  border: 1px solid var(--color-line);
  border-radius: var(--radius-sm);
  font-size: 0.75rem;
  white-space: nowrap;
  color: var(--color-text-muted);
}

.assembly__state[data-state='ok'] {
  border-color: rgba(95, 174, 122, 0.5);
  color: var(--color-ok);
}

.assembly__state[data-state='warning'] {
  border-color: rgba(216, 163, 93, 0.5);
  color: var(--color-warning);
}

.studio-sheet__row[data-severity='error'] .studio-sheet__index {
  border-color: rgba(211, 106, 106, 0.5);
  color: var(--color-fail);
}

.studio-sheet__row[data-severity='warning'] .studio-sheet__index {
  border-color: rgba(216, 163, 93, 0.5);
  color: var(--color-warning);
}

.assembly__link {
  color: inherit;
  text-decoration: none;
}

.assembly__link:hover {
  color: var(--color-accent);
  text-decoration: underline;
}
</style>
