<script setup lang="ts">
/**
 * Диагностика и настройки.
 *
 * Экран показывает состояние backend, production-параметры проекта,
 * Integration Registry и voice-модели. Тяжёлые проверки интеграций
 * запускаются только по кнопке Refresh.
 */
import { computed, onMounted, ref, watch } from 'vue';
import type {
  HealthResponse,
  IntegrationStatusResponse,
  OutputProfileResponse,
  ProductionSettingsResponse,
  StorageDiagnosticsResponse,
  VersionResponse,
  VoiceModelResponse,
} from '@mig-studio/contracts';

import { useStudioApi } from '../../shared/api/use-api';
import { useResource } from '../../shared/api/use-resource';
import { ApiError, toApiError } from '../../shared/api/errors';
import { useStudioStore } from '../../shared/state/studio';
import StateMessage from '../../shared/ui/StateMessage.vue';
import ConfirmDialog from '../../shared/ui/ConfirmDialog.vue';
import {
  OUTPUT_PROFILE_CONTAINER_VALUES,
  OUTPUT_PROFILE_CODEC_VALUES,
  OUTPUT_PROFILE_ROLE_VALUES,
  REFRAME_POLICY_VALUES,
  SUBTITLE_MODE_VALUES,
} from '@mig-studio/shared';

const api = useStudioApi();
const studio = useStudioStore();

interface Diagnostics {
  readonly health: HealthResponse;
  readonly version: VersionResponse;
}

const diagnostics = useResource<Diagnostics>({
  loader: async (signal) => {
    const [health, version] = await Promise.all([api.getHealth(signal), api.getVersion(signal)]);
    return { health, version };
  },
});

const { state: diagnosticsState, error: diagnosticsError, data: diagnosticsData } = diagnostics;

interface ProductionView {
  readonly settings: ProductionSettingsResponse | null;
  readonly profiles: OutputProfileResponse[];
}

const production = useResource<ProductionView>({
  loader: async (signal) => {
    const id = studio.selectedProjectId;
    if (id === null) {
      return { settings: null, profiles: [] };
    }
    const [settings, profiles] = await Promise.all([
      api.getProductionSettings(id, signal),
      api.listOutputProfiles(id, signal),
    ]);
    return { settings, profiles };
  },
});

const { state: productionState, error: productionLoadError, data: productionData } = production;

// --- Production Settings (Stage 10) ---
const productionForm = ref({
  fps: 24,
  renderSettings: '{}',
  exportSettings: '{}',
  productionSettings: '{}',
});
const productionBusy = ref<boolean>(false);
const productionError = ref<ApiError | null>(null);
const productionNotice = ref<string>('');

/** Заполняет форму значениями, прочитанными с сервера. */
function fillProductionForm(settings: ProductionSettingsResponse | null): void {
  if (settings === null) {
    return;
  }
  productionForm.value = {
    fps: settings.fps,
    renderSettings: JSON.stringify(settings.renderSettings, null, 2),
    exportSettings: JSON.stringify(settings.exportSettings, null, 2),
    productionSettings: JSON.stringify(settings.productionSettings, null, 2),
  };
}

/** Разбирает раздел настроек в JSON-объект. */
function parseSection(text: string): Record<string, unknown> {
  const trimmed = text.trim();
  if (trimmed === '') {
    return {};
  }
  const parsed: unknown = JSON.parse(trimmed);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('Раздел настроек должен быть JSON-объектом.');
  }
  return parsed as Record<string, unknown>;
}

/** Сохраняет Production Settings через собственный ресурс проекта. */
async function saveProductionSettings(): Promise<void> {
  const projectId = studio.selectedProjectId;
  if (projectId === null) {
    return;
  }

  productionBusy.value = true;
  productionError.value = null;
  productionNotice.value = '';

  try {
    const updated = await api.updateProductionSettings(projectId, {
      fps: productionForm.value.fps,
      renderSettings: parseSection(productionForm.value.renderSettings),
      exportSettings: parseSection(productionForm.value.exportSettings),
      productionSettings: parseSection(productionForm.value.productionSettings),
    });
    fillProductionForm(updated);
    productionNotice.value = 'Production-параметры сохранены.';
    await production.reload();
  } catch (error: unknown) {
    if (error instanceof SyntaxError) {
      productionError.value = new ApiError({
        code: 'VALIDATION_FAILED',
        message: error.message,
        status: 400,
      });
    } else {
      productionError.value = toApiError(error);
    }
  } finally {
    productionBusy.value = false;
  }
}

// --- Output Profiles (Stage 10) ---
const profileForm = ref({
  role: 'adapted' as (typeof OUTPUT_PROFILE_ROLE_VALUES)[number],
  name: '',
  aspectRatio: '9:16',
  width: 1080,
  height: 1920,
  exportContainer: 'mp4' as (typeof OUTPUT_PROFILE_CONTAINER_VALUES)[number],
  codec: 'h264' as (typeof OUTPUT_PROFILE_CODEC_VALUES)[number],
  bitrate: '8M',
  subtitleMode: 'burn_in' as (typeof SUBTITLE_MODE_VALUES)[number],
  subtitleFontFamily: 'Inter',
  subtitleFontSizePx: 48,
  subtitleMarginPx: 80,
  subtitleLanguage: 'ru',
  reframePolicy: 'fit_center_safe_area' as (typeof REFRAME_POLICY_VALUES)[number],
  safeAreaTop: 0.05,
  safeAreaBottom: 0.05,
  safeAreaLeft: 0.05,
  safeAreaRight: 0.05,
});
const profileBusy = ref<boolean>(false);
const profileError = ref<ApiError | null>(null);
const profileNotice = ref<string>('');
const editingProfileId = ref<string | null>(null);
const profilePendingArchive = ref<OutputProfileResponse | null>(null);

/** Подставляет значения профиля в форму редактирования. */
function startEditProfile(profile: OutputProfileResponse): void {
  editingProfileId.value = profile.id;
  profileError.value = null;
  profileNotice.value = '';
  profileForm.value = {
    role: profile.role,
    name: profile.name,
    aspectRatio: profile.aspectRatio,
    width: profile.width,
    height: profile.height,
    exportContainer: profile.exportContainer,
    codec: profile.codec,
    bitrate: profile.bitrate,
    subtitleMode: profile.subtitleSettings.mode,
    subtitleFontFamily: profile.subtitleSettings.fontFamily,
    subtitleFontSizePx: profile.subtitleSettings.fontSizePx,
    subtitleMarginPx: profile.subtitleSettings.marginPx,
    subtitleLanguage: profile.subtitleSettings.language,
    reframePolicy: profile.reframePolicy.policy,
    safeAreaTop: profile.reframePolicy.safeArea.top,
    safeAreaBottom: profile.reframePolicy.safeArea.bottom,
    safeAreaLeft: profile.reframePolicy.safeArea.left,
    safeAreaRight: profile.reframePolicy.safeArea.right,
  };
}

/** Возвращает форму в режим создания. */
function resetProfileForm(): void {
  editingProfileId.value = null;
  profileError.value = null;
  profileNotice.value = '';
  profileForm.value = {
    role: 'adapted',
    name: '',
    aspectRatio: '9:16',
    width: 1080,
    height: 1920,
    exportContainer: 'mp4',
    codec: 'h264',
    bitrate: '8M',
    subtitleMode: 'burn_in',
    subtitleFontFamily: 'Inter',
    subtitleFontSizePx: 48,
    subtitleMarginPx: 80,
    subtitleLanguage: 'ru',
    reframePolicy: 'fit_center_safe_area',
    safeAreaTop: 0.05,
    safeAreaBottom: 0.05,
    safeAreaLeft: 0.05,
    safeAreaRight: 0.05,
  };
}

/** Создаёт или обновляет профиль выдачи. */
async function saveProfile(): Promise<void> {
  const projectId = studio.selectedProjectId;
  if (projectId === null) {
    return;
  }

  profileBusy.value = true;
  profileError.value = null;
  profileNotice.value = '';

  const payload = {
    name: profileForm.value.name.trim(),
    aspectRatio: profileForm.value.aspectRatio,
    width: profileForm.value.width,
    height: profileForm.value.height,
    exportContainer: profileForm.value.exportContainer,
    codec: profileForm.value.codec,
    bitrate: profileForm.value.bitrate.trim(),
    subtitleSettings: {
      mode: profileForm.value.subtitleMode,
      fontFamily: profileForm.value.subtitleFontFamily.trim(),
      fontSizePx: profileForm.value.subtitleFontSizePx,
      marginPx: profileForm.value.subtitleMarginPx,
      language: profileForm.value.subtitleLanguage.trim(),
    },
    reframePolicy: {
      policy: profileForm.value.reframePolicy,
      safeArea: {
        top: profileForm.value.safeAreaTop,
        bottom: profileForm.value.safeAreaBottom,
        left: profileForm.value.safeAreaLeft,
        right: profileForm.value.safeAreaRight,
      },
    },
  };

  try {
    if (editingProfileId.value !== null) {
      await api.updateOutputProfile(projectId, editingProfileId.value, payload);
      profileNotice.value = 'Профиль выдачи обновлён.';
    } else {
      await api.createOutputProfile(projectId, {
        role: profileForm.value.role,
        ...payload,
      });
      profileNotice.value = 'Профиль выдачи создан.';
    }
    resetProfileForm();
    await production.reload();
  } catch (error: unknown) {
    profileError.value = toApiError(error);
  } finally {
    profileBusy.value = false;
  }
}

/** Архивирует профиль выдачи после подтверждения. */
async function archiveProfile(): Promise<void> {
  const projectId = studio.selectedProjectId;
  const profile = profilePendingArchive.value;
  if (projectId === null || profile === null) {
    return;
  }

  profileBusy.value = true;
  profileError.value = null;
  profileNotice.value = '';

  try {
    await api.archiveOutputProfile(projectId, profile.id);
    profileNotice.value = `Профиль «${profile.name}» архивирован.`;
    profilePendingArchive.value = null;
    await production.reload();
  } catch (error: unknown) {
    profileError.value = toApiError(error);
  } finally {
    profileBusy.value = false;
  }
}

const storage = useResource<StorageDiagnosticsResponse>({
  loader: (signal) => api.getStorageDiagnostics(signal),
  isEmpty: () => false,
});
const { state: storageState, error: storageError, data: storageData } = storage;

// --- Integrations (Stage 9) ---
const integrations = useResource<IntegrationStatusResponse[]>({
  loader: (signal) => api.listIntegrations(signal),
  isEmpty: (items) => items.length === 0,
});
const { state: integrationsState, error: integrationsError, data: integrationsData } = integrations;
const refreshBusy = ref(false);
const refreshError = ref<ApiError | null>(null);

async function refreshIntegrations(): Promise<void> {
  refreshBusy.value = true;
  refreshError.value = null;
  try {
    await api.refreshIntegrations();
    await integrations.reload();
  } catch (error: unknown) {
    refreshError.value = toApiError(error);
  } finally {
    refreshBusy.value = false;
  }
}

function integrationStatusLabel(status: string): string {
  const map: Record<string, string> = {
    available: 'Доступен',
    unavailable: 'Недоступен',
    misconfigured: 'Неверная конфигурация',
    error: 'Ошибка проверки',
    not_checked: 'Не проверялся',
  };
  return map[status] ?? status;
}

// --- Voice models (Stage 9) ---
const voices = useResource<VoiceModelResponse[]>({
  loader: (signal) =>
    api.listVoiceModels(
      studio.selectedProjectId
        ? { projectId: studio.selectedProjectId, includeGlobal: true }
        : undefined,
      signal,
    ),
  isEmpty: (items) => items.length === 0,
});
const { state: voicesState, error: voicesError, data: voicesData } = voices;

const voiceBusy = ref(false);
const voiceError = ref<ApiError | null>(null);
const editingVoiceId = ref<string | null>(null);
const voiceForm = ref({
  projectScope: 'global' as 'global' | 'project',
  name: '',
  provider: 'piper' as const,
  language: 'ru_RU',
  version: '1.0',
  modelFileName: '',
  voicesRootLabel: 'default',
  modelCardAssetId: '',
  datasetLicense: '',
  baseModel: '',
  commercialUseStatus: 'review_required' as 'approved' | 'review_required' | 'not_allowed',
  status: 'draft' as 'draft' | 'approved' | 'archived',
});

function resetVoiceForm(): void {
  editingVoiceId.value = null;
  voiceForm.value = {
    projectScope: studio.selectedProjectId ? 'project' : 'global',
    name: '',
    provider: 'piper',
    language: 'ru_RU',
    version: '1.0',
    modelFileName: '',
    voicesRootLabel: 'default',
    modelCardAssetId: '',
    datasetLicense: '',
    baseModel: '',
    commercialUseStatus: 'review_required',
    status: 'draft',
  };
  voiceError.value = null;
}

function startEditVoice(model: VoiceModelResponse): void {
  editingVoiceId.value = model.id;
  voiceError.value = null;
  voiceForm.value = {
    projectScope: model.projectId ? 'project' : 'global',
    name: model.name,
    provider: 'piper',
    language: model.language,
    version: model.version,
    modelFileName: model.modelFileName,
    voicesRootLabel: model.voicesRootLabel,
    modelCardAssetId: model.modelCardAssetId,
    datasetLicense: model.datasetLicense,
    baseModel: model.baseModel,
    commercialUseStatus: model.commercialUseStatus,
    status: model.status,
  };
}

async function saveVoice(): Promise<void> {
  voiceBusy.value = true;
  voiceError.value = null;
  try {
    if (editingVoiceId.value) {
      await api.updateVoiceModel(editingVoiceId.value, {
        name: voiceForm.value.name,
        language: voiceForm.value.language,
        version: voiceForm.value.version,
        modelFileName: voiceForm.value.modelFileName,
        voicesRootLabel: voiceForm.value.voicesRootLabel,
        modelCardAssetId: voiceForm.value.modelCardAssetId,
        datasetLicense: voiceForm.value.datasetLicense,
        baseModel: voiceForm.value.baseModel,
        commercialUseStatus: voiceForm.value.commercialUseStatus,
        status: voiceForm.value.status,
      });
    } else {
      const projectId =
        voiceForm.value.projectScope === 'project' ? studio.selectedProjectId : null;
      await api.createVoiceModel({
        projectId: projectId ?? null,
        name: voiceForm.value.name,
        provider: voiceForm.value.provider,
        language: voiceForm.value.language,
        version: voiceForm.value.version,
        modelFileName: voiceForm.value.modelFileName,
        voicesRootLabel: voiceForm.value.voicesRootLabel,
        modelCardAssetId: voiceForm.value.modelCardAssetId,
        datasetLicense: voiceForm.value.datasetLicense,
        baseModel: voiceForm.value.baseModel,
        trainingChain: {},
        commercialUseStatus: voiceForm.value.commercialUseStatus,
        status: voiceForm.value.status,
      });
    }
    resetVoiceForm();
    await voices.reload();
  } catch (error: unknown) {
    voiceError.value = toApiError(error);
  } finally {
    voiceBusy.value = false;
  }
}

const uptime = computed<string>(() => {
  const totalSeconds = diagnosticsData.value?.health.uptimeSeconds ?? 0;
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = Math.floor(totalSeconds % 60);
  const pad = (value: number, size: number): string => String(value).padStart(size, '0');
  return `${pad(hours, 2)}:${pad(minutes, 2)}:${pad(seconds, 2)}`;
});

const databaseLabel = computed<string>(() => {
  const database = diagnosticsData.value?.health.database;
  if (database === undefined) {
    return '—';
  }
  if (database.status === 'unavailable') {
    return 'недоступна';
  }
  return `доступна (schema ${database.schemaVersion ?? '—'})`;
});

const checkError = ref<ApiError | null>(null);

async function check(): Promise<void> {
  checkError.value = null;
  try {
    await diagnostics.reload();
    const health = diagnosticsData.value?.health;
    if (health !== undefined && health !== null) {
      studio.setHealth(health);
    }
  } catch (error: unknown) {
    checkError.value = toApiError(error);
    studio.markOffline();
  }
}

function reloadProduction(): void {
  void production.reload();
}

function reloadStorage(): void {
  void storage.reload();
}

onMounted(() => {
  void diagnostics.reload();
  reloadProduction();
  void storage.reload();
  void integrations.reload();
  resetVoiceForm();
  void voices.reload();
});

watch(
  () => productionData.value,
  (value) => {
    if (value !== null) {
      fillProductionForm(value.settings);
    }
  },
);

watch(() => studio.selectedProjectId, () => {
  reloadProduction();
  resetVoiceForm();
  resetProfileForm();
  void voices.reload();
});
</script>

<template>
  <section class="settings">
    <header class="settings__header">
      <h1 class="settings__title">Настройки</h1>
      <p class="settings__lead">
        Диагностика backend, интеграций и voice-моделей. Тяжёлые проверки запускаются
        только вручную.
      </p>
    </header>

    <div class="studio-panel">
      <div class="studio-panel__header">
        <h2 class="studio-panel__title">Backend</h2>
        <button class="studio-button" type="button" @click="check">Проверить</button>
      </div>

      <div class="studio-panel__body">
        <StateMessage
          v-if="diagnosticsState === 'loading'"
          state="loading"
          title="Проверка backend"
          detail="Получаем состояние сервиса и версию API."
        />
        <StateMessage
          v-else-if="diagnosticsState === 'offline'"
          state="offline"
          title="Backend недоступен"
          detail="Запустите стек через npm run dev и повторите попытку."
          :error="diagnosticsError"
        />
        <StateMessage
          v-else-if="diagnosticsState === 'error'"
          state="error"
          title="Не удалось получить состояние backend"
          :detail="diagnosticsError?.message ?? ''"
          :error="diagnosticsError"
        />

        <template v-else-if="diagnosticsData !== null">
          <div class="studio-strip">
            <div class="studio-strip__step" data-state="active">
              <span class="studio-strip__caption">Статус</span>
              <span class="studio-strip__value">{{ diagnosticsData.health.status }}</span>
            </div>
            <div class="studio-strip__step">
              <span class="studio-strip__caption">Время работы</span>
              <span class="studio-strip__value studio-mono">{{ uptime }}</span>
            </div>
            <div class="studio-strip__step">
              <span class="studio-strip__caption">База данных</span>
              <span class="studio-strip__value">{{ databaseLabel }}</span>
            </div>
            <div class="studio-strip__step">
              <span class="studio-strip__caption">Версия API</span>
              <span class="studio-strip__value studio-mono">{{ diagnosticsData.version.version }}</span>
            </div>
          </div>

          <p v-if="checkError !== null" class="studio-error">
            {{ checkError.message }}
            <span class="studio-error__code">{{ checkError.code }}</span>
          </p>
        </template>
      </div>
    </div>

    <div class="studio-panel">
      <div class="studio-panel__header">
        <h2 class="studio-panel__title">Интеграции</h2>
        <button class="studio-button" type="button" :disabled="refreshBusy" @click="refreshIntegrations">
          {{ refreshBusy ? 'Проверяем...' : 'Обновить статусы' }}
        </button>
      </div>
      <div class="studio-panel__body">
        <p class="settings__lead">
          Проверка доступности выполняется только по кнопке. Отсутствие инструмента — штатная ситуация.
        </p>
        <p v-if="refreshError !== null" class="studio-error">
          {{ refreshError.message }} <span class="studio-error__code">{{ refreshError.code }}</span>
        </p>
        <StateMessage
          v-if="integrationsState === 'loading'"
          state="loading"
          title="Загрузка статусов"
          detail="Читаем сохранённые статусы интеграций."
        />
        <StateMessage
          v-else-if="integrationsState === 'offline'"
          state="offline"
          title="Backend недоступен"
          detail="Не удалось загрузить статусы интеграций."
          :error="integrationsError"
        />
        <StateMessage
          v-else-if="integrationsState === 'error'"
          state="error"
          title="Не удалось загрузить интеграции"
          :detail="integrationsError?.message ?? ''"
          :error="integrationsError"
        />
        <StateMessage
          v-else-if="integrationsState === 'empty'"
          state="empty"
          title="Интеграции не найдены"
          detail="Нажмите «Обновить статусы», чтобы выполнить первую проверку."
        />
        <ul v-else-if="integrationsData !== null" class="studio-sheet">
          <li v-for="item in integrationsData" :key="item.key" class="studio-sheet__row">
            <span class="studio-sheet__index" :data-status="item.status">{{ item.status === 'available' ? 'OK' : '!' }}</span>
            <div>
              <p class="studio-sheet__title">{{ item.displayName }}</p>
              <p class="studio-sheet__meta">
                {{ integrationStatusLabel(item.status) }}
                <template v-if="item.version"> · {{ item.version }}</template>
                <template v-if="item.message"> · {{ item.message }}</template>
              </p>
            </div>
            <span class="studio-sheet__meta">
              {{ item.lastCheckedAt ? new Date(item.lastCheckedAt).toLocaleString() : 'не проверялся' }}
            </span>
          </li>
        </ul>
      </div>
    </div>

    <div class="studio-panel">
      <div class="studio-panel__header">
        <h2 class="studio-panel__title">Voice-модели (Piper)</h2>
        <button class="studio-button" type="button" @click="resetVoiceForm">Новая модель</button>
      </div>
      <div class="studio-panel__body">
        <p class="settings__lead">
          Каталог локальных voice-моделей. Абсолютные пути не отображаются; доступность файла проверяется на backend.
        </p>

        <form class="settings__form" @submit.prevent="saveVoice">
          <div class="settings__form-grid">
            <label class="settings__field">
              <span>Scope</span>
              <select v-model="voiceForm.projectScope" class="studio-input" :disabled="!!editingVoiceId">
                <option value="global">Глобальная</option>
                <option value="project" :disabled="!studio.selectedProjectId">Проектная</option>
              </select>
            </label>
            <label class="settings__field">
              <span>Имя (model name)</span>
              <input v-model="voiceForm.name" class="studio-input" required />
            </label>
            <label class="settings__field">
              <span>Язык</span>
              <input v-model="voiceForm.language" class="studio-input" required />
            </label>
            <label class="settings__field">
              <span>Версия</span>
              <input v-model="voiceForm.version" class="studio-input" required />
            </label>
            <label class="settings__field">
              <span>Файл модели (.onnx)</span>
              <input v-model="voiceForm.modelFileName" class="studio-input" placeholder="ru_RU-denis-medium.onnx" required />
            </label>
            <label class="settings__field">
              <span>Каталог голосов (label)</span>
              <input v-model="voiceForm.voicesRootLabel" class="studio-input" placeholder="default" required />
            </label>
            <label class="settings__field">
              <span>Model card asset ID</span>
              <input v-model="voiceForm.modelCardAssetId" class="studio-input" required />
            </label>
            <label class="settings__field">
              <span>Лицензия датасета</span>
              <input v-model="voiceForm.datasetLicense" class="studio-input" required />
            </label>
            <label class="settings__field">
              <span>Base model</span>
              <input v-model="voiceForm.baseModel" class="studio-input" required />
            </label>
            <label class="settings__field">
              <span>Commercial use</span>
              <select v-model="voiceForm.commercialUseStatus" class="studio-input">
                <option value="approved">approved</option>
                <option value="review_required">review_required</option>
                <option value="not_allowed">not_allowed</option>
              </select>
            </label>
            <label class="settings__field">
              <span>Статус</span>
              <select v-model="voiceForm.status" class="studio-input">
                <option value="draft">draft</option>
                <option value="approved">approved</option>
                <option value="archived">archived</option>
              </select>
            </label>
          </div>
          <p v-if="voiceError !== null" class="studio-error">
            {{ voiceError.message }} <span class="studio-error__code">{{ voiceError.code }}</span>
          </p>
          <div class="settings__actions">
            <button class="studio-button" type="submit" :disabled="voiceBusy">
              {{ voiceBusy ? 'Сохраняем...' : (editingVoiceId ? 'Сохранить изменения' : 'Добавить модель') }}
            </button>
            <button v-if="editingVoiceId" class="studio-button" type="button" @click="resetVoiceForm">Отмена</button>
          </div>
        </form>

        <StateMessage
          v-if="voicesState === 'loading'"
          state="loading"
          title="Загрузка voice-моделей"
          detail="Читаем каталог моделей."
        />
        <StateMessage
          v-else-if="voicesState === 'offline'"
          state="offline"
          title="Backend недоступен"
          detail="Не удалось загрузить voice-модели."
          :error="voicesError"
        />
        <StateMessage
          v-else-if="voicesState === 'error'"
          state="error"
          title="Не удалось загрузить voice-модели"
          :detail="voicesError?.message ?? ''"
          :error="voicesError"
        />
        <StateMessage
          v-else-if="voicesState === 'empty'"
          state="empty"
          title="Voice-модели не зарегистрированы"
          detail="Добавьте локальную модель Piper. Если файл отсутствует, модель будет помечена как missing."
        />
        <ul v-else-if="voicesData !== null" class="studio-sheet">
          <li v-for="model in voicesData" :key="model.id" class="studio-sheet__row">
            <span class="studio-sheet__index">{{ model.availability === 'available' ? 'OK' : '—' }}</span>
            <div>
              <p class="studio-sheet__title">{{ model.name }} <span class="studio-sheet__meta">v{{ model.version }}</span></p>
              <p class="studio-sheet__meta">
                {{ model.provider }} · {{ model.language }} · {{ model.projectId ? 'project' : 'global' }} · {{ model.status }} · {{ model.commercialUseStatus }}
                · file: {{ model.modelFileName }} ({{ model.voicesRootLabel }})
                · {{ model.availability === 'available' ? 'файл найден' : 'файл отсутствует' }}
              </p>
            </div>
            <button class="studio-button" type="button" @click="startEditVoice(model)">Изменить</button>
          </li>
        </ul>
      </div>
    </div>

    <div class="studio-panel">
      <div class="studio-panel__header">
        <h2 class="studio-panel__title">Production-параметры</h2>
        <button class="studio-button" type="button" @click="reloadProduction">Обновить</button>
      </div>

      <div class="studio-panel__body">
        <StateMessage
          v-if="studio.selectedProjectId === null"
          state="empty"
          title="Проект не выбран"
          detail="Выберите проект, чтобы увидеть его production-параметры и профили вывода."
        />
        <StateMessage
          v-else-if="productionState === 'loading'"
          state="loading"
          title="Загрузка параметров"
          detail="Читаем production-настройки выбранного проекта."
        />
        <StateMessage
          v-else-if="productionState === 'offline'"
          state="offline"
          title="Backend недоступен"
          detail="Запустите стек через npm run dev и повторите попытку."
          :error="productionLoadError"
        />
        <StateMessage
          v-else-if="productionState === 'error'"
          state="error"
          title="Не удалось загрузить параметры"
          :detail="productionLoadError?.message ?? ''"
          :error="productionLoadError"
        />

        <template v-else-if="productionData !== null">
          <dl class="settings__facts">
            <div class="settings__fact">
              <dt>Кадров в секунду</dt>
              <dd class="studio-mono">{{ productionData.settings?.fps ?? '—' }}</dd>
            </div>
            <div class="settings__fact">
              <dt>Master-размер</dt>
              <dd class="studio-mono">
                {{ productionData.settings?.masterWidth ?? '—' }}×{{ productionData.settings?.masterHeight ?? '—' }}
              </dd>
            </div>
            <div class="settings__fact">
              <dt>Соотношение сторон</dt>
              <dd class="studio-mono">{{ productionData.settings?.masterAspectRatio ?? '—' }}</dd>
            </div>
          </dl>

          <h3 class="settings__subtitle">Production-параметры</h3>
          <p class="settings__lead">
            Растр и соотношение сторон master-кадра закреплены в Foundation и не меняются.
            Редактируются частота кадров и три технических раздела.
          </p>
          <form class="settings__form" @submit.prevent="saveProductionSettings">
            <div class="settings__form-grid">
              <label class="settings__field">
                <span>Кадров в секунду</span>
                <input
                  v-model.number="productionForm.fps"
                  class="studio-input"
                  type="number"
                  min="1"
                  max="240"
                  step="1"
                  :disabled="productionBusy"
                />
              </label>
            </div>
            <label class="settings__field">
              <span>Render-настройки (JSON)</span>
              <textarea
                v-model="productionForm.renderSettings"
                class="studio-input settings__json"
                rows="4"
                spellcheck="false"
                :disabled="productionBusy"
              ></textarea>
            </label>
            <label class="settings__field">
              <span>Export-настройки (JSON)</span>
              <textarea
                v-model="productionForm.exportSettings"
                class="studio-input settings__json"
                rows="4"
                spellcheck="false"
                :disabled="productionBusy"
              ></textarea>
            </label>
            <label class="settings__field">
              <span>Производственные настройки (JSON)</span>
              <textarea
                v-model="productionForm.productionSettings"
                class="studio-input settings__json"
                rows="4"
                spellcheck="false"
                :disabled="productionBusy"
              ></textarea>
            </label>
            <p v-if="productionNotice !== ''" class="settings__notice">{{ productionNotice }}</p>
            <p v-if="productionError !== null" class="studio-error">
              {{ productionError.message }}
              <span class="studio-error__code">{{ productionError.code }}</span>
            </p>
            <div class="settings__actions">
              <button class="studio-button studio-button--primary" type="submit" :disabled="productionBusy">
                {{ productionBusy ? 'Сохраняю…' : 'Сохранить параметры' }}
              </button>
            </div>
          </form>

          <h3 class="settings__subtitle">Профили вывода</h3>
          <StateMessage
            v-if="productionData.profiles.length === 0"
            state="empty"
            title="Профили вывода не настроены"
            detail="Профили вывода создаются вместе с проектом: master, shorts и адаптации."
          />
          <ul v-else class="studio-sheet">
            <li v-for="profile in productionData.profiles" :key="profile.id" class="studio-sheet__row">
              <span class="studio-sheet__index">{{ profile.role === 'master' ? 'M' : 'A' }}</span>
              <div>
                <p class="studio-sheet__title">{{ profile.name }}</p>
                <p class="studio-sheet__meta">
                  {{ profile.width }}×{{ profile.height }} · {{ profile.aspectRatio }} ·
                  {{ profile.exportContainer }}/{{ profile.codec }} · {{ profile.bitrate }}
                </p>
              </div>
              <div class="settings__row-actions">
                <span class="studio-sheet__meta">rev {{ profile.revision }}</span>
                <button
                  class="studio-button"
                  type="button"
                  :disabled="profileBusy || profile.status === 'archived'"
                  @click="startEditProfile(profile)"
                >
                  Изменить
                </button>
                <button
                  v-if="profile.status !== 'archived'"
                  class="studio-button studio-button--danger"
                  type="button"
                  :disabled="profileBusy"
                  @click="profilePendingArchive = profile"
                >
                  В архив
                </button>
              </div>
            </li>
          </ul>

          <ConfirmDialog
            v-if="profilePendingArchive !== null"
            title="Архивировать профиль выдачи?"
            :description="`Профиль «${profilePendingArchive.name}» перестанет использоваться при выдаче. Архивный профиль можно восстановить только созданием нового.`"
            confirm-label="Архивировать"
            danger
            :busy="profileBusy"
            @confirm="archiveProfile"
            @cancel="profilePendingArchive = null"
          />

          <h3 class="settings__subtitle">
            {{ editingProfileId === null ? 'Новый профиль вывода' : 'Изменение профиля вывода' }}
          </h3>
          <form class="settings__form" @submit.prevent="saveProfile">
            <div class="settings__form-grid">
              <label class="settings__field">
                <span>Роль</span>
                <select v-model="profileForm.role" class="studio-input" :disabled="profileBusy || editingProfileId !== null">
                  <option v-for="value in OUTPUT_PROFILE_ROLE_VALUES" :key="value" :value="value">
                    {{ value }}
                  </option>
                </select>
              </label>
              <label class="settings__field">
                <span>Название</span>
                <input
                  v-model="profileForm.name"
                  class="studio-input"
                  type="text"
                  maxlength="200"
                  required
                  :disabled="profileBusy"
                />
              </label>
              <label class="settings__field">
                <span>Соотношение сторон</span>
                <select v-model="profileForm.aspectRatio" class="studio-input" :disabled="profileBusy">
                  <option value="16:9">16:9</option>
                  <option value="9:16">9:16</option>
                </select>
              </label>
              <label class="settings__field">
                <span>Ширина</span>
                <input
                  v-model.number="profileForm.width"
                  class="studio-input"
                  type="number"
                  min="2"
                  step="2"
                  :disabled="profileBusy"
                />
              </label>
              <label class="settings__field">
                <span>Высота</span>
                <input
                  v-model.number="profileForm.height"
                  class="studio-input"
                  type="number"
                  min="2"
                  step="2"
                  :disabled="profileBusy"
                />
              </label>
              <label class="settings__field">
                <span>Контейнер</span>
                <select v-model="profileForm.exportContainer" class="studio-input" :disabled="profileBusy">
                  <option v-for="value in OUTPUT_PROFILE_CONTAINER_VALUES" :key="value" :value="value">
                    {{ value }}
                  </option>
                </select>
              </label>
              <label class="settings__field">
                <span>Кодек</span>
                <select v-model="profileForm.codec" class="studio-input" :disabled="profileBusy">
                  <option v-for="value in OUTPUT_PROFILE_CODEC_VALUES" :key="value" :value="value">
                    {{ value }}
                  </option>
                </select>
              </label>
              <label class="settings__field">
                <span>Битрейт</span>
                <input
                  v-model="profileForm.bitrate"
                  class="studio-input"
                  type="text"
                  maxlength="16"
                  placeholder="8M"
                  required
                  :disabled="profileBusy"
                />
              </label>
              <label class="settings__field">
                <span>Субтитры</span>
                <select v-model="profileForm.subtitleMode" class="studio-input" :disabled="profileBusy">
                  <option v-for="value in SUBTITLE_MODE_VALUES" :key="value" :value="value">
                    {{ value }}
                  </option>
                </select>
              </label>
              <label class="settings__field">
                <span>Шрифт субтитров</span>
                <input
                  v-model="profileForm.subtitleFontFamily"
                  class="studio-input"
                  type="text"
                  maxlength="200"
                  :disabled="profileBusy"
                />
              </label>
              <label class="settings__field">
                <span>Размер шрифта, px</span>
                <input
                  v-model.number="profileForm.subtitleFontSizePx"
                  class="studio-input"
                  type="number"
                  min="1"
                  max="1000"
                  step="1"
                  :disabled="profileBusy"
                />
              </label>
              <label class="settings__field">
                <span>Отступ субтитров, px</span>
                <input
                  v-model.number="profileForm.subtitleMarginPx"
                  class="studio-input"
                  type="number"
                  min="0"
                  max="1000"
                  step="1"
                  :disabled="profileBusy"
                />
              </label>
              <label class="settings__field">
                <span>Язык субтитров</span>
                <input
                  v-model="profileForm.subtitleLanguage"
                  class="studio-input"
                  type="text"
                  maxlength="32"
                  :disabled="profileBusy"
                />
              </label>
              <label class="settings__field">
                <span>Политика перекадрирования</span>
                <select v-model="profileForm.reframePolicy" class="studio-input" :disabled="profileBusy">
                  <option v-for="value in REFRAME_POLICY_VALUES" :key="value" :value="value">
                    {{ value }}
                  </option>
                </select>
              </label>
              <label class="settings__field">
                <span>Safe area сверху</span>
                <input
                  v-model.number="profileForm.safeAreaTop"
                  class="studio-input"
                  type="number"
                  min="0"
                  max="1"
                  step="0.01"
                  :disabled="profileBusy"
                />
              </label>
              <label class="settings__field">
                <span>Safe area снизу</span>
                <input
                  v-model.number="profileForm.safeAreaBottom"
                  class="studio-input"
                  type="number"
                  min="0"
                  max="1"
                  step="0.01"
                  :disabled="profileBusy"
                />
              </label>
              <label class="settings__field">
                <span>Safe area слева</span>
                <input
                  v-model.number="profileForm.safeAreaLeft"
                  class="studio-input"
                  type="number"
                  min="0"
                  max="1"
                  step="0.01"
                  :disabled="profileBusy"
                />
              </label>
              <label class="settings__field">
                <span>Safe area справа</span>
                <input
                  v-model.number="profileForm.safeAreaRight"
                  class="studio-input"
                  type="number"
                  min="0"
                  max="1"
                  step="0.01"
                  :disabled="profileBusy"
                />
              </label>
            </div>
            <p v-if="profileNotice !== ''" class="settings__notice">{{ profileNotice }}</p>
            <p v-if="profileError !== null" class="studio-error">
              {{ profileError.message }}
              <span class="studio-error__code">{{ profileError.code }}</span>
            </p>
            <div class="settings__actions">
              <button class="studio-button studio-button--primary" type="submit" :disabled="profileBusy">
                {{ profileBusy ? 'Сохраняю…' : (editingProfileId === null ? 'Создать профиль' : 'Сохранить профиль') }}
              </button>
              <button
                v-if="editingProfileId !== null"
                class="studio-button"
                type="button"
                :disabled="profileBusy"
                @click="resetProfileForm"
              >
                Отмена
              </button>
            </div>
          </form>
        </template>
      </div>
    </div>

    <div class="studio-panel">
      <div class="studio-panel__header">
        <h2 class="studio-panel__title">Файлы без владельца</h2>
        <button class="studio-button" type="button" @click="reloadStorage">Обновить</button>
      </div>

      <div class="studio-panel__body">
        <StateMessage
          v-if="storageState === 'loading'"
          state="loading"
          title="Проверка хранилища"
          detail="Сверяем файлы на диске с метаданными в базе."
        />
        <StateMessage
          v-else-if="storageState === 'offline'"
          state="offline"
          title="Backend недоступен"
          detail="Запустите стек через npm run dev и повторите попытку."
          :error="storageError"
        />
        <StateMessage
          v-else-if="storageState === 'error'"
          state="error"
          title="Не удалось проверить хранилище"
          :detail="storageError?.message ?? ''"
          :error="storageError"
        />
        <StateMessage
          v-else-if="storageData !== null && storageData.orphans.length === 0"
          state="empty"
          title="Файлов без владельца нет"
          detail="Все файлы хранилища привязаны к ассетам, сценам или эпизодам."
        />

        <template v-else-if="storageData !== null">
          <p class="settings__lead">
            Порог отчёта {{ storageData.orphanMaxAgeHours }} ч. Backend не удаляет такие файлы автоматически.
          </p>
          <ul class="studio-sheet">
            <li
              v-for="orphan in storageData.orphans"
              :key="orphan.relativePath"
              class="studio-sheet__row"
            >
              <span class="studio-sheet__index">?</span>
              <div>
                <p class="studio-sheet__title settings__path">{{ orphan.relativePath }}</p>
                <p class="studio-sheet__meta">
                  {{ orphan.sizeBytes }} B · возраст {{ orphan.ageHours }} ч
                </p>
              </div>
            </li>
          </ul>
        </template>
      </div>
    </div>
  </section>
</template>

<style scoped>
.settings {
  display: flex;
  flex-direction: column;
  gap: var(--space-6);
  max-width: 72rem;
}

.settings__header {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.settings__title {
  margin: 0;
  font-family: var(--font-display);
  font-size: clamp(1.5rem, 3vw, 2rem);
  font-weight: 600;
  letter-spacing: -0.02em;
}

.settings__lead {
  margin: 0;
  max-width: 52rem;
  color: var(--color-text-muted);
}

.settings__facts {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr));
  gap: var(--space-4);
  margin: 0;
}

.settings__fact {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
}

.settings__fact dt {
  font-size: 0.75rem;
  color: var(--color-text-muted);
}

.settings__fact dd {
  margin: 0;
  font-size: 0.9375rem;
}

.settings__subtitle {
  margin: 0;
  font-family: var(--font-display);
  font-size: 1rem;
  font-weight: 600;
}

.settings__path {
  font-family: var(--font-mono);
  font-size: 0.8125rem;
  overflow-wrap: anywhere;
}

.settings__form {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  padding: var(--space-4);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-2);
}

.settings__form-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr));
  gap: var(--space-3);
}

.settings__field {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  font-size: 0.8125rem;
  color: var(--color-text-muted);
}

.settings__actions {
  display: flex;
  gap: var(--space-2);
}

.settings__row-actions {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}

.settings__notice {
  margin: 0;
  font-size: 0.8125rem;
  color: var(--color-ok);
}

.settings__json {
  font-family: var(--font-mono);
  font-size: 0.8125rem;
  line-height: 1.5;
  resize: vertical;
}
</style>
