<script setup lang="ts">
/**
 * Блок локального видеодвижка (SPEC-012, этап D1).
 *
 * Блок отвечает на три вопроса до того, как пользователь нажмёт «Сгенерировать»:
 *
 * 1. **Отвечает ли ComfyUI.** Адрес обязан быть loopback, а недоступность
 *    показывается с причиной, а не словом «ошибка».
 * 2. **Готова ли модель.** Набор из трёх файлов проверяется студией: модель
 *    диффузии, текстовый энкодер и VAE. Размер каждого файла и общий объём
 *    видны пользователю, потому что 17 ГиБ скачиваются не «в фоне».
 * 3. **Где установлен ComfyUI.** Каталог общий для изображений и видео: путь
 *    показывается рядом, чтобы пользователь понимал, куда смотреть.
 *
 * Реестр видеомоделей и форма регистрации живут здесь же: без зарегистрированной
 * и утверждённой модели форма постановки видео работать не может, а отдельная
 * админ-панель студии не создаётся (§8 спецификации).
 */
import { onMounted, ref } from 'vue';
import type { VideoModelResponse } from '@mig-studio/contracts';

import { useStudioApi } from '../../shared/api/use-api';
import { useResource } from '../../shared/api/use-resource';
import { ApiError, toApiError } from '../../shared/api/errors';
import { formatBytes } from '../../shared/format-bytes';
import StateMessage from '../../shared/ui/StateMessage.vue';
import StatusBadge from '../../shared/ui/StatusBadge.vue';

const props = defineProps<{
  /** Идентификатор проекта из маршрута. */
  readonly projectId: string;
}>();

const api = useStudioApi();

/** Состояние локального видеодвижка. */
const engine = useResource({
  loader: (signal) => api.readVideoStatus(signal),
});

/** Настройки локального сервера: тот же ComfyUI и тот же каталог установки. */
const settings = useResource({
  loader: (signal) => api.readGenerationSettings(signal),
});

/** Реестр видеомоделей проекта вместе с глобальными. */
const models = useResource({
  loader: (signal) => api.listVideoModels(props.projectId, signal),
  isEmpty: (value) => value.length === 0,
});

const { state: engineState, error: engineError, data: engineData } = engine;
const { data: settingsData } = settings;
const { state: modelsState, error: modelsError, data: modelsData } = models;

const actionError = ref<ApiError | null>(null);
const actionNotice = ref<string>('');
const busy = ref<boolean>(false);
const formOpen = ref<boolean>(false);

// Форма регистрации модели.
const modelName = ref<string>('');
const modelVersion = ref<string>('');
const diffusionFileName = ref<string>('');
const diffusionSize = ref<string>('');
const diffusionSha256 = ref<string>('');
const textEncoderFileName = ref<string>('');
const textEncoderSize = ref<string>('');
const textEncoderSha256 = ref<string>('');
const vaeFileName = ref<string>('');
const vaeSize = ref<string>('');
const vaeSha256 = ref<string>('');
const modelLicenseId = ref<string>('');
const modelLicenseSummary = ref<string>('');
const modelSourceUrl = ref<string>('');
const modelCommercialUse = ref<'approved' | 'review_required' | 'not_allowed'>('review_required');

/** Итоговый объём файлов модели: пользователь видит цену установки. */
function totalSize(model: VideoModelResponse): number {
  return model.diffusionModel.sizeBytes + model.textEncoder.sizeBytes + model.vae.sizeBytes;
}

/** Причина недоступности движка на языке пользователя. */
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
  if (reason === 'object_info_unreadable') {
    return 'не удалось прочитать список узлов сервера';
  }
  return reason;
}

/** Доступность набора файлов модели на языке пользователя. */
function availabilityLabel(availability: string): string {
  if (availability === 'available') {
    return 'файлы найдены, размеры совпадают';
  }
  if (availability === 'missing') {
    return 'файл модели отсутствует в каталоге ComfyUI';
  }
  if (availability === 'corrupt') {
    return 'размер файла не совпадает с зафиксированным';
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

/** Разбирает размер файла из текстового поля. */
function parseSize(value: string): number | null {
  const trimmed = value.trim();
  if (trimmed === '' || !/^\d+$/u.test(trimmed)) {
    return null;
  }
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

/** Проверяет SHA-256 из текстового поля. */
function isSha256(value: string): boolean {
  return /^[0-9a-f]{64}$/u.test(value.trim());
}

/**
 * Выполняет изменяющую операцию и обновляет реестр моделей.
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

/** Утверждает карточку модели: после этого её можно использовать. */
async function approveModel(model: VideoModelResponse): Promise<void> {
  await runAction(`Видеомодель «${model.name}» утверждена.`, async () => {
    await api.approveVideoModel(model.id);
    await models.reload();
  });
}

/** Архивирует карточку модели. */
async function archiveModel(model: VideoModelResponse): Promise<void> {
  await runAction(`Видеомодель «${model.name}» архивирована.`, async () => {
    await api.archiveVideoModel(model.id);
    await models.reload();
  });
}

/** Регистрирует видеомодель: студия запоминает файлы и их контрольные суммы. */
async function createModel(): Promise<void> {
  const diffusion = parseSize(diffusionSize.value);
  const textEncoder = parseSize(textEncoderSize.value);
  const vae = parseSize(vaeSize.value);

  if (
    modelName.value.trim() === '' ||
    diffusionFileName.value.trim() === '' ||
    textEncoderFileName.value.trim() === '' ||
    vaeFileName.value.trim() === ''
  ) {
    actionError.value = new ApiError({
      code: 'VALIDATION_FAILED',
      message: 'Имя модели и имена трёх файлов обязательны.',
      status: 400,
    });
    return;
  }
  if (diffusion === null || textEncoder === null || vae === null) {
    actionError.value = new ApiError({
      code: 'VALIDATION_FAILED',
      message: 'Размер каждого файла должен быть целым числом байт.',
      status: 400,
    });
    return;
  }
  if (
    !isSha256(diffusionSha256.value) ||
    !isSha256(textEncoderSha256.value) ||
    !isSha256(vaeSha256.value)
  ) {
    actionError.value = new ApiError({
      code: 'VALIDATION_FAILED',
      message: 'SHA-256 каждого файла — 64 символа в шестнадцатеричном виде.',
      status: 400,
    });
    return;
  }

  await runAction('Видеомодель зарегистрирована.', async () => {
    await api.createVideoModel({
      name: modelName.value.trim(),
      provider: 'comfyui',
      version: modelVersion.value.trim() === '' ? '1.0' : modelVersion.value.trim(),
      diffusionModel: {
        fileName: diffusionFileName.value.trim(),
        sizeBytes: diffusion,
        sha256: diffusionSha256.value.trim(),
      },
      textEncoder: {
        fileName: textEncoderFileName.value.trim(),
        sizeBytes: textEncoder,
        sha256: textEncoderSha256.value.trim(),
      },
      vae: {
        fileName: vaeFileName.value.trim(),
        sizeBytes: vae,
        sha256: vaeSha256.value.trim(),
      },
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
    diffusionFileName.value = '';
    diffusionSize.value = '';
    diffusionSha256.value = '';
    textEncoderFileName.value = '';
    textEncoderSize.value = '';
    textEncoderSha256.value = '';
    vaeFileName.value = '';
    vaeSize.value = '';
    vaeSha256.value = '';
    formOpen.value = false;
    await models.reload();
  });
}

/** Показывает или скрывает форму регистрации. */
function toggleForm(): void {
  formOpen.value = !formOpen.value;
  actionError.value = null;
  actionNotice.value = '';
}

onMounted(() => {
  void engine.reload();
  void settings.reload();
  void models.reload();
});
</script>

<template>
  <div class="studio-panel">
    <div class="studio-panel__header">
      <h2 class="studio-panel__title">Видеодвижок</h2>
      <button class="studio-button" type="button" @click="engine.reload(); settings.reload()">
        Обновить
      </button>
    </div>

    <div class="studio-panel__body">
      <StateMessage
        v-if="engineState === 'loading'"
        state="loading"
        title="Проверяю видеодвижок"
        detail="Спрашиваю ComfyUI о состоянии и списке узлов workflow."
      />
      <StateMessage
        v-else-if="engineState === 'offline'"
        state="offline"
        title="Backend недоступен"
        detail="Запустите студию командой npm run dev и повторите попытку."
        :error="engineError"
      />
      <StateMessage
        v-else-if="engineState === 'error'"
        state="error"
        title="Не удалось проверить видеодвижок"
        :detail="engineError?.message ?? ''"
        :error="engineError"
      />

      <dl v-if="engineData !== null" class="video__facts">
        <div class="video__fact">
          <dt>Состояние</dt>
          <dd>
            <StatusBadge :value="engineData.available ? 'succeeded' : 'failed'" />
            <span v-if="!engineData.available" class="video__fact-note">
              {{ reasonLabel(engineData.reason) }}
            </span>
          </dd>
        </div>
        <div class="video__fact">
          <dt>Адрес</dt>
          <dd class="studio-mono">{{ engineData.endpoint }}</dd>
        </div>
        <div class="video__fact">
          <dt>Версия ComfyUI</dt>
          <dd>{{ engineData.version ?? 'не определена' }}</dd>
        </div>
        <div class="video__fact">
          <dt>Каталог ComfyUI</dt>
          <dd class="studio-mono">
            {{ settingsData?.root ?? (engineData.rootConfigured ? 'задан' : 'не задан') }}
          </dd>
        </div>
        <div class="video__fact">
          <dt>Workflow</dt>
          <dd>
            <StatusBadge :value="engineData.workflowSupported ? 'approved' : 'failed'" />
            <span class="studio-muted">версия {{ engineData.workflowVersion }}</span>
          </dd>
        </div>
      </dl>

      <p v-if="engineData !== null && engineData.missingNodes.length > 0" class="studio-error">
        Установленная версия ComfyUI не поддерживает узлы workflow:
        {{ engineData.missingNodes.join(', ') }}
      </p>

      <h3 class="video__subtitle">Видеомодели</h3>

      <StateMessage
        v-if="modelsState === 'loading'"
        state="loading"
        title="Загружаю реестр видеомоделей"
        detail="Проверяю наличие файлов модели в каталоге ComfyUI."
      />
      <StateMessage
        v-else-if="modelsState === 'error'"
        state="error"
        title="Не удалось загрузить реестр видеомоделей"
        :detail="modelsError?.message ?? ''"
        :error="modelsError"
      />
      <StateMessage
        v-else-if="modelsState === 'empty'"
        state="empty"
        title="Видеомоделей пока нет"
        detail="Зарегистрируйте набор файлов Wan, чтобы студия знала, чем генерирует клипы."
      />

      <ul v-if="(modelsData?.length ?? 0) > 0" class="studio-sheet">
        <li v-for="model in modelsData ?? []" :key="model.id" class="studio-sheet__row">
          <span class="studio-sheet__index">W</span>
          <div>
            <p class="studio-sheet__title">
              {{ model.name }} {{ model.version }}
            </p>
            <p class="studio-sheet__meta">
              диффузия: {{ model.diffusionModel.fileName }} ·
              {{ formatBytes(model.diffusionModel.sizeBytes) }}
            </p>
            <p class="studio-sheet__meta">
              текстовый энкодер: {{ model.textEncoder.fileName }} ·
              {{ formatBytes(model.textEncoder.sizeBytes) }}
            </p>
            <p class="studio-sheet__meta">
              VAE: {{ model.vae.fileName }} · {{ formatBytes(model.vae.sizeBytes) }}
            </p>
            <p class="studio-sheet__meta">
              общий объём: {{ formatBytes(totalSize(model)) }} ·
              {{ availabilityLabel(model.availability) }}
            </p>
            <p class="studio-sheet__meta">
              лицензия: {{ model.licenseId }} — {{ model.licenseSummary }}
            </p>
            <p class="studio-sheet__meta">
              использование: {{ commercialUseLabel(model.commercialUseStatus) }}
            </p>
          </div>
          <div class="video__row-actions">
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

      <button class="studio-button" type="button" @click="toggleForm">
        {{ formOpen ? 'Скрыть форму регистрации' : 'Зарегистрировать видеомодель' }}
      </button>

      <form v-if="formOpen" class="video__form" @submit.prevent="createModel">
        <p class="video__hint">
          Регистрация запоминает имена файлов, их размер и SHA-256. Студия сверяет
          эти значения с диском сама: недокачанный файл ComfyUI принял бы в очередь
          и упал бы уже посреди генерации.
        </p>
        <div class="video__row">
          <label class="studio-field">
            <span class="studio-field__label">Название</span>
            <input
              v-model="modelName"
              class="studio-field__control"
              type="text"
              placeholder="Wan 2.2 TI2V 5B"
            />
          </label>
          <label class="studio-field">
            <span class="studio-field__label">Версия</span>
            <input v-model="modelVersion" class="studio-field__control" type="text" placeholder="1.0" />
          </label>
        </div>

        <fieldset class="video__fieldset">
          <legend class="studio-field__label">Модель диффузии</legend>
          <div class="video__row">
            <label class="studio-field">
              <span class="studio-field__label">Файл</span>
              <input
                v-model="diffusionFileName"
                class="studio-field__control"
                type="text"
                placeholder="wan2.2_ti2v_5B_fp16.safetensors"
              />
            </label>
            <label class="studio-field">
              <span class="studio-field__label">Размер, Б</span>
              <input v-model="diffusionSize" class="studio-field__control" type="text" placeholder="9999658848" />
            </label>
          </div>
          <label class="studio-field">
            <span class="studio-field__label">SHA-256</span>
            <input v-model="diffusionSha256" class="studio-field__control" type="text" />
          </label>
        </fieldset>

        <fieldset class="video__fieldset">
          <legend class="studio-field__label">Текстовый энкодер</legend>
          <div class="video__row">
            <label class="studio-field">
              <span class="studio-field__label">Файл</span>
              <input
                v-model="textEncoderFileName"
                class="studio-field__control"
                type="text"
                placeholder="umt5_xxl_fp8_e4m3fn_scaled.safetensors"
              />
            </label>
            <label class="studio-field">
              <span class="studio-field__label">Размер, Б</span>
              <input v-model="textEncoderSize" class="studio-field__control" type="text" placeholder="6735906897" />
            </label>
          </div>
          <label class="studio-field">
            <span class="studio-field__label">SHA-256</span>
            <input v-model="textEncoderSha256" class="studio-field__control" type="text" />
          </label>
        </fieldset>

        <fieldset class="video__fieldset">
          <legend class="studio-field__label">VAE</legend>
          <div class="video__row">
            <label class="studio-field">
              <span class="studio-field__label">Файл</span>
              <input
                v-model="vaeFileName"
                class="studio-field__control"
                type="text"
                placeholder="wan2.2_vae.safetensors"
              />
            </label>
            <label class="studio-field">
              <span class="studio-field__label">Размер, Б</span>
              <input v-model="vaeSize" class="studio-field__control" type="text" placeholder="1409400960" />
            </label>
          </div>
          <label class="studio-field">
            <span class="studio-field__label">SHA-256</span>
            <input v-model="vaeSha256" class="studio-field__control" type="text" />
          </label>
        </fieldset>

        <div class="video__row">
          <label class="studio-field">
            <span class="studio-field__label">Идентификатор лицензии</span>
            <input
              v-model="modelLicenseId"
              class="studio-field__control"
              type="text"
              placeholder="apache-2.0"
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
        </div>
        <div class="video__row">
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
        </div>

        <button class="studio-button studio-button--primary" type="submit" :disabled="busy">
          Зарегистрировать видеомодель
        </button>
      </form>

      <p v-if="actionError !== null" class="studio-error">
        {{ actionError.message }}
        <span class="studio-error__code">{{ actionError.code }}</span>
      </p>
      <p v-if="actionNotice !== ''" class="video__notice">{{ actionNotice }}</p>
    </div>
  </div>
</template>

<style scoped>
.video__facts {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(13rem, 1fr));
  gap: var(--space-3);
  margin: 0 0 var(--space-4);
}

.video__fact {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  padding: var(--space-3);
  border: 1px solid var(--color-line);
  border-radius: var(--radius-sm);
}

.video__fact dt {
  margin: 0;
  font-size: 0.75rem;
  color: var(--color-text-muted);
}

.video__fact dd {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-2);
  margin: 0;
  font-size: 0.875rem;
  word-break: break-word;
}

.video__fact-note {
  color: var(--color-warning);
}

.video__row {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-3);
}

.video__row .studio-field {
  flex: 1 1 14rem;
}

.video__row-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.video__form {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  margin-top: var(--space-4);
}

.video__fieldset {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  margin: 0;
  padding: var(--space-3);
  border: 1px solid var(--color-line);
  border-radius: var(--radius-sm);
}

.video__hint {
  margin: 0;
  font-size: 0.8125rem;
  color: var(--color-text-muted);
  max-width: 46rem;
}

.video__subtitle {
  width: 100%;
  margin: 0;
  font-family: var(--font-display);
  font-size: 1rem;
  font-weight: 600;
}

.video__notice {
  margin: var(--space-3) 0 0;
  font-size: 0.8125rem;
  color: var(--color-accent);
}
</style>
