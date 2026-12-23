<script setup lang="ts">
/**
 * Раздел локальной генерации изображений.
 *
 * Страница показывает три вещи, и порядок отвечает вопросу «с чего начать»:
 *
 * 1. **Состояние локального сервера.** ComfyUI необязателен: его отсутствие —
 *    не поломка студии, а понятное состояние с причиной. Адрес обязан быть
 *    loopback, и это гарантия кода, а не обещание.
 * 2. **Реестр моделей.** Модель без подтверждённой лицензии использовать
 *    нельзя, поэтому утверждение модели — отдельное действие, а не следствие
 *    регистрации.
 * 3. **Постановка генерации.** Промпт, модель и параметры sampling'а;
 *    результат приходит задачей и попадает в каталог материалов.
 */
import { computed, onMounted, ref, watch } from 'vue';
import { RouterLink } from 'vue-router';
import type {
  GenerationImageResponse,
  GenerationModelResponse,
  GenerationSettingsResponse,
  GenerationStatusResponse,
  ImageGenerationRequest,
} from '@mig-studio/contracts';

import { useStudioApi } from '../../shared/api/use-api';
import { useResource } from '../../shared/api/use-resource';
import { ApiError, toApiError } from '../../shared/api/errors';
import { useStudioStore } from '../../shared/state/studio';
import StateMessage from '../../shared/ui/StateMessage.vue';
import StatusBadge from '../../shared/ui/StatusBadge.vue';
import VideoEnginePanel from '../video/VideoEnginePanel.vue';
import VideoGenerationForm from '../video/VideoGenerationForm.vue';

const props = defineProps<{
  /** Идентификатор проекта из маршрута. */
  readonly projectId: string;
}>();

const api = useStudioApi();
const studio = useStudioStore();

const projectName = computed<string>(() => studio.selectedProject?.name ?? 'Проект');

/** Состояние локального сервера генерации. */
const status = useResource<GenerationStatusResponse>({
  loader: (signal) => api.readGenerationStatus(signal),
});

/** Настройки локального сервера генерации. */
const settings = useResource<GenerationSettingsResponse>({
  loader: (signal) => api.readGenerationSettings(signal),
});

/** Реестр моделей проекта и глобальные модели. */
const models = useResource<GenerationModelResponse[]>({
  loader: (signal) => api.listGenerationModels(props.projectId, signal),
  isEmpty: (value) => value.length === 0,
});

/** Задачи генерации проекта. */
const images = useResource<GenerationImageResponse[]>({
  loader: (signal) => api.listGenerationImages(props.projectId, signal),
  isEmpty: (value) => value.length === 0,
});

const { state: statusState, error: statusError, data: statusData } = status;
const { data: settingsData } = settings;
const { state: modelsState, error: modelsError, data: modelsData } = models;
const { state: imagesState, error: imagesError, data: imagesData } = images;

const actionError = ref<ApiError | null>(null);
const actionNotice = ref<string>('');
const busy = ref<boolean>(false);

/** Модели, которыми можно рисовать: утверждённые и с разрешённой лицензией. */
const usableModels = computed<GenerationModelResponse[]>(() =>
  (modelsData.value ?? []).filter(
    (model) => model.status === 'approved' && model.commercialUseStatus === 'approved',
  ),
);

/** Модель, выбранная для новой генерации. */
const selectedModelId = ref<string>('');

/** Текущая выбранная модель. */
const selectedModel = computed<GenerationModelResponse | null>(
  () => usableModels.value.find((model) => model.id === selectedModelId.value) ?? null,
);

// Параметры генерации.
const prompt = ref<string>('');
const negativePrompt = ref<string>('');
const width = ref<number>(1_024);
const height = ref<number>(1_024);
const steps = ref<number>(20);
const cfg = ref<number>(7);
const seed = ref<string>('');
const category = ref<'backgrounds' | 'props'>('backgrounds');
const assetName = ref<string>('');
const description = ref<string>('');

// Настройки локального сервера.
const endpointInput = ref<string>('');
const rootInput = ref<string>('');

// Регистрация модели.
const modelName = ref<string>('');
const modelVersion = ref<string>('');
const modelFileName = ref<string>('');
const modelLicenseId = ref<string>('');
const modelLicenseSummary = ref<string>('');
const modelSourceUrl = ref<string>('');
const modelCommercialUse = ref<'approved' | 'review_required' | 'not_allowed'>('review_required');

/**
 * Выполняет изменяющую операцию и обновляет затронутые блоки.
 *
 * Ошибка домена показывается рядом с действием: введённые данные не теряются.
 */
async function runAction(
  notice: string,
  action: () => Promise<void>,
): Promise<void> {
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

/** Перезагружает все блоки страницы. */
function reload(): void {
  void status.reload();
  void settings.reload();
  void models.reload();
  void images.reload();
}

/** Сохраняет настройки локального сервера генерации. */
async function saveSettings(): Promise<void> {
  await runAction('Настройки локального сервера сохранены.', async () => {
    await api.writeGenerationSettings({
      endpoint: endpointInput.value.trim() === '' ? null : endpointInput.value.trim(),
      root: rootInput.value.trim() === '' ? null : rootInput.value.trim(),
    });
    await settings.reload();
    await status.reload();
  });
}

/** Регистрирует модель генерации в проекте. */
async function createModel(): Promise<void> {
  const name = modelName.value.trim();
  const fileName = modelFileName.value.trim();
  if (name === '' || fileName === '') {
    actionError.value = new ApiError({
      code: 'VALIDATION_FAILED',
      message: 'Имя модели и имя файла чекпойнта обязательны.',
      status: 400,
    });
    return;
  }

  await runAction('Модель зарегистрирована.', async () => {
    await api.createGenerationModel(props.projectId, {
      name,
      provider: 'comfyui',
      version: modelVersion.value.trim() === '' ? '1.0' : modelVersion.value.trim(),
      modelFileName: fileName,
      licenseId: modelLicenseId.value.trim() === '' ? 'unknown' : modelLicenseId.value.trim(),
      licenseSummary:
        modelLicenseSummary.value.trim() === '' ? 'Лицензия не описана' : modelLicenseSummary.value.trim(),
      sourceUrl:
        modelSourceUrl.value.trim() === '' ? 'local://comfyui' : modelSourceUrl.value.trim(),
      commercialUseStatus: modelCommercialUse.value,
      status: 'draft',
    });
    modelName.value = '';
    modelVersion.value = '';
    modelFileName.value = '';
    modelLicenseId.value = '';
    modelLicenseSummary.value = '';
    modelSourceUrl.value = '';
    await models.reload();
  });
}

/** Утверждает карточку модели: после этого её можно использовать. */
async function approveModel(model: GenerationModelResponse): Promise<void> {
  await runAction(`Модель «${model.name}» утверждена.`, async () => {
    await api.approveGenerationModel(model.id);
    await models.reload();
  });
}

/** Архивирует карточку модели. */
async function archiveModel(model: GenerationModelResponse): Promise<void> {
  await runAction(`Модель «${model.name}» архивирована.`, async () => {
    await api.archiveGenerationModel(model.id);
    await models.reload();
  });
}

/** Ставит генерацию изображения в очередь. */
async function generate(): Promise<void> {
  const model = selectedModel.value;
  if (model === null) {
    actionError.value = new ApiError({
      code: 'GENERATION_MODEL_NOT_APPROVED',
      message: 'Выберите утверждённую модель с разрешённой лицензией.',
      status: 422,
    });
    return;
  }
  if (prompt.value.trim() === '') {
    actionError.value = new ApiError({
      code: 'VALIDATION_FAILED',
      message: 'Промпт обязателен: без него генератор не знает, что рисовать.',
      status: 400,
    });
    return;
  }
  if (assetName.value.trim() === '') {
    actionError.value = new ApiError({
      code: 'VALIDATION_FAILED',
      message: 'Укажите имя материала: по нему фон или предмет попадёт в каталог.',
      status: 400,
    });
    return;
  }

  const parsedSeed = seed.value.trim() === '' ? null : Number(seed.value.trim());
  if (parsedSeed !== null && !Number.isInteger(parsedSeed)) {
    actionError.value = new ApiError({
      code: 'VALIDATION_FAILED',
      message: 'Seed должен быть целым числом или пустым.',
      status: 400,
    });
    return;
  }

  const input: ImageGenerationRequest = {
    modelId: model.id,
    prompt: prompt.value.trim(),
    negativePrompt: negativePrompt.value.trim(),
    width: width.value,
    height: height.value,
    steps: steps.value,
    cfg: cfg.value,
    seed: parsedSeed,
    samplerName: 'euler',
    scheduler: 'normal',
    category: category.value,
    name: assetName.value.trim(),
    description: description.value.trim(),
  };

  await runAction('Генерация поставлена в очередь.', async () => {
    await api.generateImage(props.projectId, input);
    await images.reload();
  });
}

/** Причина недоступности локального сервера на языке пользователя. */
function reasonLabel(reason: string | null): string {
  if (reason === null) {
    return '';
  }
  if (reason === 'not_reachable') {
    return 'сервер не отвечает';
  }
  if (reason === 'timeout') {
    return 'сервер не ответил вовремя';
  }
  if (reason === 'http_error') {
    return 'сервер ответил ошибкой';
  }
  if (reason === 'not_configured') {
    return 'сервер не настроен';
  }
  return reason;
}

/** Доступность файла чекпойнта на языке пользователя. */
function availabilityLabel(availability: string): string {
  if (availability === 'available') {
    return 'файл найден';
  }
  if (availability === 'missing') {
    return 'файл не найден';
  }
  return 'проверка невозможна: каталог ComfyUI не задан';
}

/** Право коммерческого использования на языке пользователя. */
function commercialUseLabel(status: string): string {
  if (status === 'approved') {
    return 'коммерческое использование разрешено';
  }
  if (status === 'review_required') {
    return 'коммерческое использование требует проверки';
  }
  return 'коммерческое использование запрещено';
}

onMounted(reload);
watch(() => props.projectId, reload);
</script>

<template>
  <section class="generation">
    <header class="generation__header">
      <p class="generation__context">
        <RouterLink class="generation__link" to="/projects">
          {{ projectName }}
        </RouterLink>
      </p>
      <h1 class="generation__title">Генерация</h1>
      <p class="generation__lead">
        Локальная генерация фонов и предметов через ComfyUI на этой машине.
        Облачные сервисы студия не использует: адрес сервера обязан быть
        loopback, а персонажи и канонические материалы через этот раздел не
        создаются.
      </p>
    </header>

    <div class="studio-panel">
      <div class="studio-panel__header">
        <h2 class="studio-panel__title">Локальный сервер</h2>
        <button class="studio-button" type="button" @click="reload">Обновить</button>
      </div>

      <div class="studio-panel__body">
        <StateMessage
          v-if="statusState === 'loading'"
          state="loading"
          title="Проверяю локальный сервер"
          detail="Спрашиваю ComfyUI о состоянии."
        />
        <StateMessage
          v-else-if="statusState === 'offline'"
          state="offline"
          title="Backend недоступен"
          detail="Запустите студию командой npm run dev и повторите попытку."
          :error="statusError"
        />
        <StateMessage
          v-else-if="statusState === 'error'"
          state="error"
          title="Не удалось проверить локальный сервер"
          :detail="statusError?.message ?? ''"
          :error="statusError"
        />

        <dl v-if="statusData !== null" class="generation__facts">
          <div class="generation__fact">
            <dt>Состояние</dt>
            <dd>
              <StatusBadge :value="statusData.available ? 'succeeded' : 'failed'" />
              <span v-if="!statusData.available" class="generation__fact-note">
                {{ reasonLabel(statusData.reason) }}
              </span>
            </dd>
          </div>
          <div class="generation__fact">
            <dt>Адрес</dt>
            <dd>{{ statusData.endpoint }}</dd>
          </div>
          <div class="generation__fact">
            <dt>Версия ComfyUI</dt>
            <dd>{{ statusData.version ?? 'не определена' }}</dd>
          </div>
          <div class="generation__fact">
            <dt>Каталог установки</dt>
            <dd>{{ statusData.rootConfigured ? 'задан' : 'не задан' }}</dd>
          </div>
        </dl>

        <form class="generation__form" @submit.prevent="saveSettings">
          <label class="studio-field">
            <span class="studio-field__label">Адрес сервера</span>
            <input
              v-model="endpointInput"
              class="studio-field__control"
              type="text"
              placeholder="http://127.0.0.1:8188"
            />
            <span class="studio-field__hint">
              Только loopback: 127.0.0.1, ::1 или localhost.
            </span>
          </label>
          <label class="studio-field">
            <span class="studio-field__label">Каталог ComfyUI</span>
            <input
              v-model="rootInput"
              class="studio-field__control"
              type="text"
              :placeholder="settingsData?.root ?? 'D:\\ComfyUI'"
            />
            <span class="studio-field__hint">
              Нужен, чтобы студия могла проверить наличие файла модели.
            </span>
          </label>
          <button class="studio-button studio-button--primary" type="submit" :disabled="busy">
            Сохранить настройки
          </button>
        </form>

        <div v-if="statusData !== null && statusData.checkpoints.length > 0" class="generation__checkpoints">
          <h3 class="generation__subtitle">Найденные чекпойнты</h3>
          <ul class="generation__checkpoint-list">
            <li v-for="checkpoint in statusData.checkpoints" :key="checkpoint">
              {{ checkpoint }}
            </li>
          </ul>
        </div>
      </div>
    </div>

    <div class="studio-panel">
      <div class="studio-panel__header">
        <h2 class="studio-panel__title">Модели генерации</h2>
      </div>

      <div class="studio-panel__body">
        <StateMessage
          v-if="modelsState === 'loading'"
          state="loading"
          title="Загружаю реестр моделей"
          detail="Читаю карточки моделей проекта и глобальные."
        />
        <StateMessage
          v-else-if="modelsState === 'error'"
          state="error"
          title="Не удалось загрузить реестр моделей"
          :detail="modelsError?.message ?? ''"
          :error="modelsError"
        />
        <StateMessage
          v-else-if="modelsState === 'empty'"
          state="empty"
          title="Моделей пока нет"
          detail="Зарегистрируйте чекпойнт, чтобы студия знала, чем рисует."
        />

        <ul v-if="(modelsData?.length ?? 0) > 0" class="studio-sheet">
          <li v-for="model in modelsData ?? []" :key="model.id" class="studio-sheet__row">
            <span class="studio-sheet__index">М</span>
            <div>
              <p class="studio-sheet__title">
                {{ model.name }} {{ model.version }}
              </p>
              <p class="studio-sheet__meta">файл: {{ model.modelFileName }}</p>
              <p class="studio-sheet__meta">
                лицензия: {{ model.licenseId }} — {{ model.licenseSummary }}
              </p>
              <p class="studio-sheet__meta">
                использование: {{ commercialUseLabel(model.commercialUseStatus) }} ·
                {{ availabilityLabel(model.availability) }}
              </p>
            </div>
            <div class="generation__row-actions">
              <StatusBadge :value="model.status" />
              <button
                v-if="model.status !== 'approved'"
                class="studio-button studio-button--primary"
                type="button"
                :disabled="busy"
                @click="approveModel(model)"
              >
                Утвердить
              </button>
              <button
                v-if="model.status !== 'archived'"
                class="studio-button studio-button--danger"
                type="button"
                :disabled="busy"
                @click="archiveModel(model)"
              >
                В архив
              </button>
            </div>
          </li>
        </ul>

        <form class="generation__form generation__form--stack" @submit.prevent="createModel">
          <h3 class="generation__subtitle">Новая модель</h3>
          <label class="studio-field">
            <span class="studio-field__label">Название</span>
            <input
              v-model="modelName"
              class="studio-field__control"
              type="text"
              placeholder="SDXL Base"
            />
          </label>
          <label class="studio-field">
            <span class="studio-field__label">Версия</span>
            <input
              v-model="modelVersion"
              class="studio-field__control"
              type="text"
              placeholder="1.0"
            />
          </label>
          <label class="studio-field">
            <span class="studio-field__label">Файл чекпойнта</span>
            <input
              v-model="modelFileName"
              class="studio-field__control"
              type="text"
              placeholder="sdxl_base.safetensors"
            />
            <span class="studio-field__hint">
              Имя файла внутри каталога models/checkpoints ComfyUI.
            </span>
          </label>
          <label class="studio-field">
            <span class="studio-field__label">Идентификатор лицензии</span>
            <input
              v-model="modelLicenseId"
              class="studio-field__control"
              type="text"
              placeholder="creativeml-openrail-m"
            />
          </label>
          <label class="studio-field">
            <span class="studio-field__label">Краткое описание лицензии</span>
            <input
              v-model="modelLicenseSummary"
              class="studio-field__control"
              type="text"
              placeholder="Коммерческое использование разрешено"
            />
          </label>
          <label class="studio-field">
            <span class="studio-field__label">Источник</span>
            <input
              v-model="modelSourceUrl"
              class="studio-field__control"
              type="text"
              placeholder="https://huggingface.co/..."
            />
          </label>
          <label class="studio-field">
            <span class="studio-field__label">Использование в коммерческих целях</span>
            <select v-model="modelCommercialUse" class="studio-field__control">
              <option value="approved">Разрешено</option>
              <option value="review_required">Требует проверки</option>
              <option value="not_allowed">Запрещено</option>
            </select>
          </label>
          <button class="studio-button studio-button--primary" type="submit" :disabled="busy">
            Зарегистрировать модель
          </button>
        </form>
      </div>
    </div>

    <div class="studio-panel">
      <div class="studio-panel__header">
        <h2 class="studio-panel__title">Новая генерация</h2>
      </div>

      <div class="studio-panel__body">
        <form class="generation__form generation__form--stack" @submit.prevent="generate">
          <label class="studio-field">
            <span class="studio-field__label">Модель</span>
            <select v-model="selectedModelId" class="studio-field__control">
              <option value="">Выберите утверждённую модель</option>
              <option v-for="model in usableModels" :key="model.id" :value="model.id">
                {{ model.name }} {{ model.version }}
              </option>
            </select>
            <span class="studio-field__hint">
              Использовать можно только утверждённые модели с разрешённой лицензией.
            </span>
          </label>
          <label class="studio-field">
            <span class="studio-field__label">Промпт</span>
            <textarea
              v-model="prompt"
              class="studio-field__control"
              rows="4"
              placeholder="Уютная комната Геры, мягкий дневной свет"
            />
          </label>
          <label class="studio-field">
            <span class="studio-field__label">Негативный промпт</span>
            <textarea
              v-model="negativePrompt"
              class="studio-field__control"
              rows="2"
              placeholder="размытость, лишние пальцы"
            />
          </label>
          <div class="generation__row">
            <label class="studio-field">
              <span class="studio-field__label">Ширина</span>
              <input v-model.number="width" class="studio-field__control" type="number" min="64" max="2048" step="8" />
            </label>
            <label class="studio-field">
              <span class="studio-field__label">Высота</span>
              <input v-model.number="height" class="studio-field__control" type="number" min="64" max="2048" step="8" />
            </label>
            <label class="studio-field">
              <span class="studio-field__label">Шаги</span>
              <input v-model.number="steps" class="studio-field__control" type="number" min="1" max="150" />
            </label>
            <label class="studio-field">
              <span class="studio-field__label">CFG</span>
              <input v-model.number="cfg" class="studio-field__control" type="number" min="0" max="30" step="0.5" />
            </label>
            <label class="studio-field">
              <span class="studio-field__label">Seed</span>
              <input v-model="seed" class="studio-field__control" type="text" placeholder="случайный" />
            </label>
          </div>
          <div class="generation__row">
            <label class="studio-field">
              <span class="studio-field__label">Категория</span>
              <select v-model="category" class="studio-field__control">
                <option value="backgrounds">Фон</option>
                <option value="props">Предмет</option>
              </select>
            </label>
            <label class="studio-field">
              <span class="studio-field__label">Имя материала</span>
              <input
                v-model="assetName"
                class="studio-field__control"
                type="text"
                placeholder="Комната Геры, день"
              />
            </label>
          </div>
          <label class="studio-field">
            <span class="studio-field__label">Описание</span>
            <input
              v-model="description"
              class="studio-field__control"
              type="text"
              placeholder="Задний план для сцен в квартире"
            />
          </label>
          <button class="studio-button studio-button--primary" type="submit" :disabled="busy">
            Поставить в очередь
          </button>
        </form>
      </div>
    </div>

    <div class="studio-panel">
      <div class="studio-panel__header">
        <h2 class="studio-panel__title">Задачи генерации</h2>
        <button class="studio-button" type="button" @click="reload">Обновить</button>
      </div>

      <div class="studio-panel__body">
        <StateMessage
          v-if="imagesState === 'loading'"
          state="loading"
          title="Загружаю задачи генерации"
          detail="Читаю историю генераций проекта."
        />
        <StateMessage
          v-else-if="imagesState === 'error'"
          state="error"
          title="Не удалось загрузить задачи генерации"
          :detail="imagesError?.message ?? ''"
          :error="imagesError"
        />
        <StateMessage
          v-else-if="imagesState === 'empty'"
          state="empty"
          title="Генераций пока нет"
          detail="Поставьте первую генерацию — результат появится в каталоге материалов."
        />

        <ul v-if="(imagesData?.length ?? 0) > 0" class="studio-sheet">
          <li v-for="image in imagesData ?? []" :key="image.jobId" class="studio-sheet__row">
            <span class="studio-sheet__index">Г</span>
            <div>
              <p class="studio-sheet__title">{{ image.assetName }}</p>
              <p class="studio-sheet__meta">{{ image.prompt }}</p>
              <p class="studio-sheet__meta">
                {{ image.width }}×{{ image.height }} · seed {{ image.seed }} · {{ image.modelName }}
              </p>
              <p v-if="image.errorMessage !== null" class="generation__job-error">
                {{ image.errorMessage }}
              </p>
            </div>
            <div class="generation__row-actions">
              <StatusBadge :value="image.status" />
              <span v-if="image.assetId !== null" class="generation__asset-mark">материал создан</span>
            </div>
          </li>
        </ul>

        <p v-if="actionError !== null" class="studio-error">
          {{ actionError.message }}
          <span class="studio-error__code">{{ actionError.code }}</span>
        </p>
        <p v-if="actionNotice !== ''" class="generation__notice">{{ actionNotice }}</p>
      </div>
    </div>

    <VideoEnginePanel :project-id="projectId" />

    <VideoGenerationForm :project-id="projectId" title="Новая видеогенерация" />
  </section>
</template>

<style scoped>
.generation {
  display: flex;
  flex-direction: column;
  gap: var(--space-6);
  max-width: 72rem;
}

.generation__header {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.generation__context {
  margin: 0;
  font-size: 0.8125rem;
  color: var(--color-text-muted);
}

.generation__title {
  margin: 0;
  font-family: var(--font-display);
  font-size: clamp(1.5rem, 3vw, 2rem);
  font-weight: 600;
  letter-spacing: -0.02em;
}

.generation__lead {
  margin: 0;
  font-size: 0.8125rem;
  color: var(--color-text-muted);
  max-width: 52rem;
}

.generation__facts {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(13rem, 1fr));
  gap: var(--space-3);
  margin: 0 0 var(--space-4);
}

.generation__fact {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  padding: var(--space-3);
  border: 1px solid var(--color-line);
  border-radius: var(--radius-sm);
}

.generation__fact dt {
  margin: 0;
  font-size: 0.75rem;
  color: var(--color-text-muted);
}

.generation__fact dd {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  margin: 0;
  font-size: 0.875rem;
  word-break: break-word;
}

.generation__fact-note {
  color: var(--color-warning);
}

.generation__form {
  display: flex;
  align-items: flex-end;
  flex-wrap: wrap;
  gap: var(--space-3);
}

.generation__form--stack {
  align-items: stretch;
  flex-direction: column;
}

.generation__form .studio-field {
  flex: 1 1 16rem;
}

.generation__form--stack .studio-field {
  flex: none;
}

.generation__row {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-3);
}

.generation__row .studio-field {
  flex: 1 1 8rem;
}

.generation__row-actions {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}

.generation__asset-mark {
  font-size: 0.75rem;
  color: var(--color-ok);
}

.generation__job-error {
  margin: var(--space-1) 0 0;
  font-size: 0.75rem;
  color: var(--color-fail);
}

.generation__subtitle {
  width: 100%;
  margin: 0;
  font-family: var(--font-display);
  font-size: 1rem;
  font-weight: 600;
}

.generation__checkpoints {
  margin-top: var(--space-4);
}

.generation__checkpoint-list {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
  margin: var(--space-2) 0 0;
  padding: 0;
  list-style: none;
}

.generation__checkpoint-list li {
  padding: 0.125rem var(--space-2);
  border: 1px solid var(--color-line);
  border-radius: var(--radius-sm);
  font-size: 0.75rem;
  color: var(--color-text-muted);
}

.generation__notice {
  margin: var(--space-3) 0 0;
  font-size: 0.8125rem;
  color: var(--color-accent);
}

.generation__link {
  color: inherit;
  text-decoration: none;
}

.generation__link:hover {
  color: var(--color-accent);
  text-decoration: underline;
}
</style>
