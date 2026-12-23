<script setup lang="ts">
/**
 * Форма постановки генерации видео (SPEC-012, этапы D2 и D3).
 *
 * Форма работает в двух местах студии: в разделе генерации (сцена выбирается)
 * и на странице эпизода (сцена уже выбрана). Параметры при этом одни и те же,
 * поэтому форма — один компонент, а не две копии.
 *
 * Ключевые решения:
 *
 * 1. **Только поддерживаемые параметры.** Сэмплер, планировщик и сдвиг
 *    зафиксированы официальным workflow Wan и не редактируются: показать их
 *    как поля ввода означало бы предложить то, что снимок задачи не примет.
 * 2. **Профили видны.** У профилей `draft` и `production` значения определяет
 *    студия, поэтому пользователь видит их до запуска, а не после. Числа
 *    берутся из контрактов, а не дублируются здесь.
 * 3. **Параметры `custom` уходят только в профиле `custom`.** Иначе студия
 *    молча проигнорировала бы присланные значения.
 * 4. **Ключевой кадр подтверждается, но не подменяется.** Фон композиции
 *    сцены определяет backend; клиент может лишь подтвердить выбор.
 */
import { computed, onMounted, ref, watch } from 'vue';
import {
  VIDEO_GENERATION_PROFILE_PARAMETERS,
  type VideoGenerationRequest,
  type VideoGenerationResponse,
  type VideoModelResponse,
} from '@mig-studio/contracts';

import { useStudioApi } from '../../shared/api/use-api';
import { useResource } from '../../shared/api/use-resource';
import { ApiError, toApiError } from '../../shared/api/errors';
import StateMessage from '../../shared/ui/StateMessage.vue';

const props = withDefaults(
  defineProps<{
    /** Идентификатор проекта. */
    readonly projectId: string;
    /** Сцена генерации; `null` — сцену выбирает пользователь. */
    readonly sceneId?: string | null;
    /** Заголовок панели формы. */
    readonly title?: string;
  }>(),
  { sceneId: null, title: 'Новая видеогенерация' },
);

const emit = defineEmits<{
  /** Задача поставлена в очередь. */
  readonly enqueued: [response: VideoGenerationResponse];
}>();

const api = useStudioApi();

/** Реестр видеомоделей проекта вместе с глобальными. */
const models = useResource({
  loader: (signal) => api.listVideoModels(props.projectId, signal),
  isEmpty: (value) => value.length === 0,
});

const { state: modelsState, error: modelsError } = models;

/** Эпизоды проекта: нужны, когда сцена ещё не выбрана. */
const episodes = useResource({
  loader: (signal) => api.listEpisodes(props.projectId, signal),
  isEmpty: (value) => value.length === 0,
});

/** Список эпизодов для выбора сцены. */
const episodeList = computed(() => episodes.data.value ?? []);

const selectedEpisodeId = ref<string>('');
const selectedSceneId = ref<string>('');

/** Сцены выбранного эпизода. */
const scenes = useResource({
  loader: (signal) => {
    const episodeId = selectedEpisodeId.value;
    if (episodeId === '') {
      return Promise.resolve([]);
    }
    return api.listScenes(episodeId, signal);
  },
  isEmpty: (value) => value.length === 0,
});

/** Список сцен выбранного эпизода. */
const sceneList = computed(() => scenes.data.value ?? []);

/** Модели, которыми можно генерировать: утверждённые, с лицензией и файлами. */
const usableModels = computed<VideoModelResponse[]>(() =>
  (models.data.value ?? []).filter(
    (model) =>
      model.status === 'approved' &&
      model.commercialUseStatus === 'approved' &&
      model.availability === 'available',
  ),
);

const selectedModelId = ref<string>('');
const mode = ref<'i2v' | 't2v'>('i2v');
const prompt = ref<string>('');
const negativePrompt = ref<string>('');
const profile = ref<'draft' | 'production' | 'custom'>('production');
const seed = ref<string>('');

// Ручные параметры профиля `custom`.
const width = ref<number>(1_280);
const height = ref<number>(704);
const fps = ref<number>(24);
const durationSeconds = ref<number>(5);
const steps = ref<number>(20);
const cfg = ref<number>(5);

const keyframeConfirmed = ref<boolean>(false);
const busy = ref<boolean>(false);
const actionError = ref<ApiError | null>(null);
const enqueued = ref<VideoGenerationResponse | null>(null);

/** Идентификатор сцены генерации: задан страницей или выбран пользователем. */
const effectiveSceneId = computed<string>(() => props.sceneId ?? selectedSceneId.value);

/** Фон композиции выбранной сцены — ключевой кадр режима `i2v`. */
const composition = useResource({
  loader: (signal) => {
    const sceneId = effectiveSceneId.value;
    if (sceneId === '') {
      return Promise.resolve(null);
    }
    return api.getSceneComposition(sceneId, signal);
  },
});

/** Фоновый слой композиции: только он может быть ключевым кадром. */
const backgroundLayer = computed(() => {
  const layers = composition.data.value?.layers ?? [];
  return layers.find((layer) => layer.kind === 'background') ?? null;
});

/** Параметры выбранного профиля: у `custom` — ручные значения. */
const profileParameters = computed(() => {
  if (profile.value === 'draft') {
    return VIDEO_GENERATION_PROFILE_PARAMETERS.draft;
  }
  if (profile.value === 'production') {
    return VIDEO_GENERATION_PROFILE_PARAMETERS.production;
  }
  return {
    width: width.value,
    height: height.value,
    length: 0,
    fps: fps.value,
    steps: steps.value,
    cfg: cfg.value,
  };
});

/** Длительность клипа профиля: число кадров делённое на FPS. */
const profileDuration = computed<string>(() => {
  const parameters = profileParameters.value;
  if (parameters.length === 0) {
    return `${durationSeconds.value} с (число кадров студия приведёт к сетке Wan)`;
  }
  return `${(parameters.length / parameters.fps).toFixed(2)} с`;
});

/** Можно ли поставить задачу: нужны модель, сцена и промпт. */
const canSubmit = computed<boolean>(() => {
  if (busy.value) {
    return false;
  }
  if (usableModels.value.length === 0 || selectedModelId.value === '') {
    return false;
  }
  if (effectiveSceneId.value === '') {
    return false;
  }
  if (prompt.value.trim() === '') {
    return false;
  }
  if (mode.value === 'i2v' && backgroundLayer.value?.assetId == null) {
    return false;
  }
  return true;
});

/** Причина, по которой кнопка запуска недоступна. */
const blockedReason = computed<string>(() => {
  if (usableModels.value.length === 0) {
    return 'Нет утверждённой видеомодели с найденными файлами: зарегистрируйте и утвердите модель.';
  }
  if (selectedModelId.value === '') {
    return 'Выберите видеомодель.';
  }
  if (effectiveSceneId.value === '') {
    return 'Выберите сцену: ключевой кадр берётся из её композиции.';
  }
  if (prompt.value.trim() === '') {
    return 'Промпт обязателен: без него генератор не знает, что показать.';
  }
  if (mode.value === 'i2v' && backgroundLayer.value?.assetId == null) {
    return 'В композиции сцены нет фонового слоя: ключевой кадр не определён.';
  }
  return '';
});

/** Загружает сцены выбранного эпизода. */
function loadScenes(): void {
  selectedSceneId.value = '';
  void scenes.reload();
}

/** Сбрасывает состояние формы при смене сцены. */
watch(effectiveSceneId, () => {
  keyframeConfirmed.value = false;
  void composition.reload();
});

watch(selectedEpisodeId, loadScenes);

watch(
  () => props.sceneId,
  () => {
    void composition.reload();
  },
);

/** Разбирает seed из текстового поля. */
function parseSeed(): number | null | 'invalid' {
  const trimmed = seed.value.trim();
  if (trimmed === '') {
    return null;
  }
  const parsed = Number(trimmed);
  if (!Number.isInteger(parsed) || parsed < 0 || parsed > 4_294_967_295) {
    return 'invalid';
  }
  return parsed;
}

/** Загружает блоки формы: модели, эпизоды и композицию выбранной сцены. */
onMounted(() => {
  void models.reload();
  void episodes.reload();
  void scenes.reload();
  void composition.reload();
});

/** Ставит генерацию видео в очередь. */
async function submit(): Promise<void> {
  const parsedSeed = parseSeed();
  if (parsedSeed === 'invalid') {
    actionError.value = new ApiError({
      code: 'VALIDATION_FAILED',
      message: 'Seed должен быть целым числом от 0 до 4 294 967 295 или пустым.',
      status: 400,
    });
    return;
  }

  const backgroundAssetId = backgroundLayer.value?.assetId ?? null;
  const request: VideoGenerationRequest = {
    modelId: selectedModelId.value,
    sceneId: effectiveSceneId.value,
    mode: mode.value,
    keyframeAssetId:
      mode.value === 'i2v' && keyframeConfirmed.value ? backgroundAssetId : null,
    prompt: prompt.value.trim(),
    negativePrompt: negativePrompt.value.trim(),
    profile: profile.value,
    seed: parsedSeed,
    ...(profile.value === 'custom'
      ? {
          width: width.value,
          height: height.value,
          fps: fps.value,
          durationSeconds: durationSeconds.value,
          steps: steps.value,
          cfg: cfg.value,
        }
      : {}),
  };

  busy.value = true;
  actionError.value = null;
  enqueued.value = null;

  try {
    const response = await api.generateVideo(props.projectId, request);
    enqueued.value = response;
    emit('enqueued', response);
  } catch (error: unknown) {
    actionError.value = toApiError(error);
  } finally {
    busy.value = false;
  }
}
</script>

<template>
  <div class="studio-panel">
    <div class="studio-panel__header">
      <h2 class="studio-panel__title">{{ title }}</h2>
      <button class="studio-button" type="button" @click="models.reload()">Обновить модели</button>
    </div>

    <div class="studio-panel__body">
      <StateMessage
        v-if="modelsState === 'loading'"
        state="loading"
        title="Загружаю видеомодели"
        detail="Читаю реестр моделей проекта и глобальные."
      />
      <StateMessage
        v-else-if="modelsState === 'error'"
        state="error"
        title="Не удалось загрузить видеомодели"
        :detail="modelsError?.message ?? ''"
        :error="modelsError"
      />
      <StateMessage
        v-else-if="usableModels.length === 0"
        state="empty"
        title="Готовая видеомодель недоступна"
        detail="Нужна утверждённая модель с разрешённой лицензией и найденными файлами."
      />

      <form class="video__form" @submit.prevent="submit">
        <label class="studio-field">
          <span class="studio-field__label">Видеомодель</span>
          <select v-model="selectedModelId" class="studio-field__control">
            <option value="">Выберите видеомодель</option>
            <option v-for="model in usableModels" :key="model.id" :value="model.id">
              {{ model.name }} {{ model.version }}
            </option>
          </select>
        </label>

        <template v-if="sceneId === null">
          <label class="studio-field">
            <span class="studio-field__label">Эпизод</span>
            <select v-model="selectedEpisodeId" class="studio-field__control">
              <option value="">Выберите эпизод</option>
              <option v-for="episode in episodeList" :key="episode.id" :value="episode.id">
                {{ episode.title }}
              </option>
            </select>
          </label>

          <label class="studio-field">
            <span class="studio-field__label">Сцена</span>
            <select v-model="selectedSceneId" class="studio-field__control" :disabled="selectedEpisodeId === ''">
              <option value="">Выберите сцену</option>
              <option v-for="scene in sceneList" :key="scene.id" :value="scene.id">
                {{ scene.title }}
              </option>
            </select>
            <span class="studio-field__hint">
              Ключевой кадр берётся из фонового слоя композиции выбранной сцены.
            </span>
          </label>
        </template>

        <fieldset class="video__fieldset">
          <legend class="studio-field__label">Режим</legend>
          <div class="video__row">
            <label class="studio-radio">
              <input v-model="mode" type="radio" value="i2v" />
              <span>По ключевому кадру</span>
            </label>
            <label class="video__radio">
              <input v-model="mode" type="radio" value="t2v" />
              <span>По тексту</span>
            </label>
          </div>
          <span class="studio-field__hint">
            Основной режим — по ключевому кадру: клип продолжает то, что собрано в
            кадре сцены.
          </span>
        </fieldset>

        <div v-if="mode === 'i2v'" class="video__keyframe">
          <p class="studio-field__label">Ключевой кадр</p>
          <div v-if="backgroundLayer?.assetId" class="video__keyframe-body">
            <img
              class="video__keyframe-image"
              :src="`/api/v1/assets/${encodeURIComponent(backgroundLayer.assetId)}/content`"
              alt="Фон сцены — ключевой кадр"
            />
            <div>
              <p class="video__keyframe-title">{{ backgroundLayer.name }}</p>
              <p class="studio-field__hint">
                Фон композиции сцены. Студия использует его в любом случае: подтверждение
                лишь фиксирует выбор явно.
              </p>
              <label class="video__radio">
                <input v-model="keyframeConfirmed" type="checkbox" />
                <span>Подтверждаю ключевой кадр</span>
              </label>
            </div>
          </div>
          <p v-else class="video__keyframe-empty">
            В композиции сцены нет фонового слоя: ключевой кадр не определён.
          </p>
        </div>

        <label class="studio-field">
          <span class="studio-field__label">Промпт</span>
          <textarea
            v-model="prompt"
            class="studio-field__control"
            rows="3"
            placeholder="Мирон и Гера идут по лесной тропинке, мягкий дневной свет"
          />
        </label>

        <label class="studio-field">
          <span class="studio-field__label">Негативный промпт</span>
          <textarea
            v-model="negativePrompt"
            class="studio-field__control"
            rows="2"
            placeholder="размытость, лишние пальцы, искажение лица"
          />
        </label>

        <fieldset class="video__fieldset">
          <legend class="studio-field__label">Профиль</legend>
          <div class="video__row">
            <label class="video__radio">
              <input v-model="profile" type="radio" value="draft" />
              <span>Черновик</span>
            </label>
            <label class="video__radio">
              <input v-model="profile" type="radio" value="production" />
              <span>Продакшн</span>
            </label>
            <label class="video__radio">
              <input v-model="profile" type="radio" value="custom" />
              <span>Свой</span>
            </label>
          </div>
          <p class="video__profile">
            {{ profileParameters.width }}×{{ profileParameters.height }} ·
            {{ profileDuration }} · {{ profileParameters.fps }} FPS ·
            {{ profileParameters.steps }} шагов · CFG {{ profileParameters.cfg }}
          </p>
          <span class="studio-field__hint">
            Сэмплер, планировщик и сдвиг зафиксированы официальным workflow Wan и не
            меняются.
          </span>
        </fieldset>

        <template v-if="profile === 'custom'">
          <div class="video__row">
            <label class="studio-field">
              <span class="studio-field__label">Ширина</span>
              <input v-model.number="width" class="studio-field__control" type="number" min="256" max="1920" step="32" />
            </label>
            <label class="studio-field">
              <span class="studio-field__label">Высота</span>
              <input v-model.number="height" class="studio-field__control" type="number" min="256" max="1920" step="32" />
            </label>
          </div>
          <div class="video__row">
            <label class="studio-field">
              <span class="studio-field__label">FPS</span>
              <input v-model.number="fps" class="studio-field__control" type="number" min="1" max="60" />
            </label>
            <label class="studio-field">
              <span class="studio-field__label">Длительность, с</span>
              <input v-model.number="durationSeconds" class="studio-field__control" type="number" min="1" max="30" step="0.5" />
            </label>
            <label class="studio-field">
              <span class="studio-field__label">Шаги</span>
              <input v-model.number="steps" class="studio-field__control" type="number" min="1" max="150" />
            </label>
            <label class="studio-field">
              <span class="studio-field__label">CFG</span>
              <input v-model.number="cfg" class="studio-field__control" type="number" min="0" max="30" step="0.5" />
            </label>
          </div>
          <span class="studio-field__hint">
            Размер кадра округляется вниз до кратного 32, число кадров — до допустимой
            для Wan сетки. Итоговые значения студия показывает после постановки.
          </span>
        </template>

        <label class="studio-field">
          <span class="studio-field__label">Seed</span>
          <input v-model="seed" class="studio-field__control" type="text" placeholder="случайный" />
          <span class="studio-field__hint">
            Пусто — студия выберет seed сама и зафиксирует его в задаче.
          </span>
        </label>

        <p v-if="blockedReason !== ''" class="video__blocked">{{ blockedReason }}</p>

        <button class="studio-button studio-button--primary" type="submit" :disabled="!canSubmit">
          {{ busy ? 'Ставлю в очередь…' : 'Поставить в очередь' }}
        </button>
      </form>

      <p v-if="actionError !== null" class="studio-error">
        {{ actionError.message }}
        <span class="studio-error__code">{{ actionError.code }}</span>
      </p>

      <div v-if="enqueued !== null" class="video__result">
        <p class="studio-sheet__title">Задача поставлена в очередь</p>
        <p class="studio-field__hint">
          {{ enqueued.width }}×{{ enqueued.height }} · {{ enqueued.length }} кадр(ов) ·
          {{ enqueued.fps }} FPS · {{ enqueued.durationSeconds.toFixed(2) }} с · seed
          {{ enqueued.seed }} · профиль «{{ enqueued.profile }}»
        </p>
        <p class="studio-field__hint">Задача: {{ enqueued.jobId }}</p>
      </div>
    </div>
  </div>
</template>

<style scoped>
.video__form {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.video__fieldset {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  margin: 0;
  padding: var(--space-3);
  border: 1px solid var(--color-line);
  border-radius: var(--radius-sm);
}

.video__row {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-3);
}

.video__row .studio-field {
  flex: 1 1 10rem;
}

.video__radio {
  display: inline-flex;
  align-items: center;
  gap: var(--space-2);
  font-size: 0.875rem;
}

.video__profile {
  margin: 0;
  font-family: var(--font-mono);
  font-size: 0.8125rem;
  color: var(--color-text-muted);
}

.video__keyframe {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding: var(--space-3);
  border: 1px solid var(--color-line);
  border-radius: var(--radius-sm);
}

.video__keyframe-body {
  display: flex;
  align-items: flex-start;
  gap: var(--space-4);
}

.video__keyframe-image {
  width: 12rem;
  max-height: 8rem;
  object-fit: cover;
  border: 1px solid var(--color-line);
  border-radius: var(--radius-sm);
  background: var(--color-ink);
}

.video__keyframe-title {
  margin: 0 0 var(--space-1);
  font-family: var(--font-display);
  font-size: 0.9375rem;
  font-weight: 600;
}

.video__keyframe-empty {
  margin: 0;
  font-size: 0.8125rem;
  color: var(--color-fail);
}

.video__blocked {
  margin: 0;
  font-size: 0.8125rem;
  color: var(--color-warning);
}

.video__result {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  padding: var(--space-3);
  border: 1px solid var(--color-accent);
  border-radius: var(--radius-sm);
}
</style>
