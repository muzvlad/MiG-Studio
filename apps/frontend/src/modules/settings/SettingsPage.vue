<script setup lang="ts">
/**
 * Диагностика студии.
 *
 * Экран отвечает на вопрос «почти не работает»: показывает состояние
 * backend, версию API и производственные настройки выбранного проекта.
 * Никаких внутренних путей и трассировок здесь нет — только то, что помогает
 * пользователю понять, куда копать.
 */
import { computed, onMounted, ref, watch } from 'vue';
import type {
  HealthResponse,
  OutputProfileResponse,
  ProductionSettingsResponse,
  StorageDiagnosticsResponse,
  VersionResponse,
} from '@mig-studio/contracts';

import { useStudioApi } from '../../shared/api/use-api';
import { useResource } from '../../shared/api/use-resource';
import { toApiError, type ApiError } from '../../shared/api/errors';
import { useStudioStore } from '../../shared/state/studio';
import StateMessage from '../../shared/ui/StateMessage.vue';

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

const { state: productionState, error: productionError, data: productionData } = production;

/**
 * Диагностика хранилища: файлы, не описанные ни одной строкой metadata.
 *
 * Такой файл — orphan: никто не знает, можно ли его удалять. Файлы старше
 * порога backend переносит в карантин при запуске, younger остаются на месте.
 */
const storage = useResource<StorageDiagnosticsResponse>({
  loader: (signal) => api.getStorageDiagnostics(signal),
  isEmpty: () => false,
});

const { state: storageState, error: storageError, data: storageData } = storage;

/** Время работы backend в формате монтажного таймера. */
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
  return `доступна · схема ${database.schemaVersion ?? '—'}`;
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
});

watch(() => studio.selectedProjectId, reloadProduction);
</script>

<template>
  <section class="settings">
    <header class="settings__header">
      <h1 class="settings__title">Диагностика</h1>
      <p class="settings__lead">
        Состояние процессов студии и производственные параметры выбранного проекта. Все значения
        читаются из работающего backend.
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
          title="Проверяю backend"
          detail="Читаю состояние процесса и версию API."
        />
        <StateMessage
          v-else-if="diagnosticsState === 'offline'"
          state="offline"
          title="Backend недоступен"
          detail="Запустите студию командой npm run dev и повторите попытку."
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
        <h2 class="studio-panel__title">Производственные настройки</h2>
        <button class="studio-button" type="button" @click="reloadProduction">Обновить</button>
      </div>

      <div class="studio-panel__body">
        <StateMessage
          v-if="studio.selectedProjectId === null"
          state="empty"
          title="Проект не выбран"
          detail="Выберите проект, чтобы увидеть его производственные параметры и профили выдачи."
        />
        <StateMessage
          v-else-if="productionState === 'loading'"
          state="loading"
          title="Загружаю настройки"
          detail="Читаю параметры производства выбранного проекта."
        />
        <StateMessage
          v-else-if="productionState === 'offline'"
          state="offline"
          title="Backend недоступен"
          detail="Запустите студию командой npm run dev и повторите попытку."
          :error="productionError"
        />
        <StateMessage
          v-else-if="productionState === 'error'"
          state="error"
          title="Не удалось загрузить настройки"
          :detail="productionError?.message ?? ''"
          :error="productionError"
        />

        <template v-else-if="productionData !== null">
          <dl class="settings__facts">
            <div class="settings__fact">
              <dt>Кадров в секунду</dt>
              <dd class="studio-mono">{{ productionData.settings?.fps ?? '—' }}</dd>
            </div>
            <div class="settings__fact">
              <dt>Рабочий холст</dt>
              <dd class="studio-mono">
                {{ productionData.settings?.masterWidth ?? '—' }}×{{ productionData.settings?.masterHeight ?? '—' }}
              </dd>
            </div>
            <div class="settings__fact">
              <dt>Соотношение сторон</dt>
              <dd class="studio-mono">{{ productionData.settings?.masterAspectRatio ?? '—' }}</dd>
            </div>
          </dl>

          <h3 class="settings__subtitle">Профили выдачи</h3>
          <StateMessage
            v-if="productionData.profiles.length === 0"
            state="empty"
            title="Профилей выдачи нет"
            detail="Профиль выдачи определяет формат публикации: контейнер, кодек и субтитры."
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
              <span class="studio-sheet__meta">rev {{ profile.revision }}</span>
            </li>
          </ul>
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
          title="Проверяю хранилище"
          detail="Сверяю файлы на диске с метаданными студии."
        />
        <StateMessage
          v-else-if="storageState === 'offline'"
          state="offline"
          title="Backend недоступен"
          detail="Запустите студию командой npm run dev и повторите попытку."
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
          detail="Все файлы хранилища описаны материалами, сценами или эпизодами."
        />

        <template v-else-if="storageData !== null">
          <p class="settings__lead">
            Файлы старше {{ storageData.orphanMaxAgeHours }} ч backend переносит в карантин при
            запуске: байты не уничтожаются, файл можно вернуть из раздела «Карантин».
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
                  {{ orphan.sizeBytes }} Б · возраст {{ orphan.ageHours }} ч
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
</style>
