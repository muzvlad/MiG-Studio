<script setup lang="ts">
/**
 * Каталог материалов проекта.
 *
 * Экран отвечает за два сценария: импорт файлов в библиотеку проекта и
 * просмотр состава библиотеки. Тип файла определяет сервер по содержимому —
 * интерфейс не доверяет расширению и показывает MIME-тип из ответа.
 *
 * Импорт отправляет файлы потоком: содержимое не загружается в память
 * страницы целиком, сервер читает multipart по мере поступления.
 */
import { computed, onMounted, ref, watch } from 'vue';
import { RouterLink } from 'vue-router';
import type { AssetImportLimits, AssetResponse } from '@mig-studio/contracts';
import { ASSET_CATEGORY_VALUES, APPROVAL_STATUS_VALUES } from '@mig-studio/shared';

import { useStudioApi } from '../../shared/api/use-api';
import { useResource } from '../../shared/api/use-resource';
import { ApiError, toApiError } from '../../shared/api/errors';
import { useStudioStore } from '../../shared/state/studio';
import StateMessage from '../../shared/ui/StateMessage.vue';
import StatusBadge from '../../shared/ui/StatusBadge.vue';

const props = defineProps<{
  /** Идентификатор проекта из маршрута. */
  readonly projectId: string;
}>();

const api = useStudioApi();
const studio = useStudioStore();

/** Подписи категорий ассетов. */
const CATEGORY_LABELS: Readonly<Record<string, string>> = {
  characters: 'Персонажи',
  character_poses: 'Позы персонажей',
  character_expressions: 'Эмоции персонажей',
  backgrounds: 'Фоны',
  props: 'Реквизит',
  audio: 'Звук',
  music: 'Музыка',
  sound_effects: 'Звуковые эффекты',
  animations: 'Анимации',
  fonts: 'Шрифты',
  other: 'Прочее',
};

/** Размер страницы выборки ассетов: сервер ограничивает ответ. */
const ASSET_PAGE_SIZE = 500;

const assets = useResource<AssetResponse[]>({
  // Библиотека читается постранично: сервер отдаёт ограниченный ответ, а
  // страница собирает все страницы, чтобы пользователь видел полный состав.
  loader: async (signal) => {
    const collected: AssetResponse[] = [];
    let offset = 0;

    for (;;) {
      const page = await api.listAssets(
        props.projectId,
        {
          ...(categoryFilter.value === '' ? {} : { category: categoryFilter.value }),
          ...(statusFilter.value === '' ? {} : { status: statusFilter.value }),
          ...(searchFilter.value === '' ? {} : { search: searchFilter.value }),
          limit: ASSET_PAGE_SIZE,
          offset,
        },
        signal,
      );
      collected.push(...page);

      if (page.length < ASSET_PAGE_SIZE) {
        return collected;
      }
      offset += page.length;
    }
  },
  isEmpty: (value) => value.length === 0,
});

const { state: assetsState, error: assetsError, data: assetsData } = assets;

const limits = ref<AssetImportLimits | null>(null);
const categoryFilter = ref<string>('');
const statusFilter = ref<string>('');
const searchFilter = ref<string>('');

const importCategory = ref<string>('other');
const importDescription = ref<string>('');
const importFiles = ref<File[]>([]);
const importing = ref<boolean>(false);
const importError = ref<ApiError | null>(null);
const importNotice = ref<string>('');

const busyAssetId = ref<string | null>(null);
const actionError = ref<ApiError | null>(null);

/** Количество выбранных для импорта файлов. */
const selectedFileCount = computed<number>(() => importFiles.value.length);

/** Суммарный размер выбранных файлов. */
const selectedBytes = computed<number>(() =>
  importFiles.value.reduce((total, file) => total + file.size, 0),
);

/** Список файлов, выбранных в поле импорта. */
function onFilesSelected(event: Event): void {
  const input = event.target as HTMLInputElement;
  importFiles.value = Array.from(input.files ?? []);
  importError.value = null;
  importNotice.value = '';
}

async function loadLimits(): Promise<void> {
  try {
    limits.value = await api.getAssetImportLimits();
  } catch {
    // Лимиты — подсказка, а не условие операции: сервер проверит их сам.
    limits.value = null;
  }
}

async function importSelected(): Promise<void> {
  if (importFiles.value.length === 0) {
    importError.value = new ApiError({
      code: 'VALIDATION_FAILED',
      message: 'Выберите хотя бы один файл для импорта.',
      status: 400,
    });
    return;
  }

  importing.value = true;
  importError.value = null;
  importNotice.value = '';

  try {
    const response = await api.importAssets(props.projectId, {
      files: importFiles.value,
      category: importCategory.value,
      ...(importDescription.value.trim() === ''
        ? {}
        : { description: importDescription.value.trim() }),
    });

    const imported = response.items.filter((item) => !item.duplicate).length;
    const duplicates = response.items.length - imported;
    const parts = [`Принято файлов: ${imported}`];
    if (duplicates > 0) {
      parts.push(`дубликатов: ${duplicates}`);
    }
    parts.push(`объём: ${formatBytes(response.totalBytes)}`);
    importNotice.value = `${parts.join(', ')}.`;
    importFiles.value = [];
    importDescription.value = '';
    await assets.reload();
  } catch (error: unknown) {
    importError.value = toApiError(error);
  } finally {
    importing.value = false;
  }
}

async function archiveAsset(asset: AssetResponse): Promise<void> {
  busyAssetId.value = asset.id;
  actionError.value = null;
  try {
    await api.archiveAsset(asset.id);
    await assets.reload();
  } catch (error: unknown) {
    actionError.value = toApiError(error);
  } finally {
    busyAssetId.value = null;
  }
}

async function removeAsset(asset: AssetResponse): Promise<void> {
  busyAssetId.value = asset.id;
  actionError.value = null;
  try {
    await api.deleteAsset(asset.id);
    await assets.reload();
  } catch (error: unknown) {
    actionError.value = toApiError(error);
  } finally {
    busyAssetId.value = null;
  }
}

function reload(): void {
  void assets.reload();
}

/** Возвращает русскую подпись категории ассета. */
function categoryLabel(value: string): string {
  return CATEGORY_LABELS[value] ?? value;
}

/** Форматирует размер файла в человекочитаемом виде. */
function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} Б`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} КБ`;
  }
  if (bytes < 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;
  }
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} ГБ`;
}

onMounted(() => {
  reload();
  void loadLimits();
});
watch(() => props.projectId, reload);
</script>

<template>
  <section class="assets">
    <header class="assets__header">
      <h1 class="assets__title">Материалы · {{ studio.selectedProject?.name ?? 'Проект' }}</h1>
      <p class="assets__lead">
        Библиотека материалов проекта. Файл определяется по содержимому, а не по расширению;
        одинаковое содержимое повторно не импортируется.
      </p>
    </header>

    <div class="studio-panel">
      <div class="studio-panel__header">
        <h2 class="studio-panel__title">Импорт файлов</h2>
        <p v-if="limits !== null" class="studio-panel__note">
          Не более {{ formatBytes(limits.maxFileBytes) }} на файл и
          {{ formatBytes(limits.maxBatchBytes) }} на пакет.
        </p>
      </div>

      <form class="studio-panel__body assets__form" @submit.prevent="importSelected">
        <label class="studio-field">
          <span class="studio-field__label">Файлы</span>
          <input
            class="studio-field__control"
            type="file"
            multiple
            :disabled="importing"
            @change="onFilesSelected"
          />
          <span v-if="selectedFileCount > 0" class="studio-field__hint">
            Выбрано файлов: {{ selectedFileCount }}, объём {{ formatBytes(selectedBytes) }}.
          </span>
        </label>

        <label class="studio-field">
          <span class="studio-field__label">Категория</span>
          <select v-model="importCategory" class="studio-field__control" :disabled="importing">
            <option v-for="value in ASSET_CATEGORY_VALUES" :key="value" :value="value">
              {{ categoryLabel(value) }}
            </option>
          </select>
        </label>

        <label class="studio-field">
          <span class="studio-field__label">Описание</span>
          <textarea
            v-model="importDescription"
            class="studio-field__control"
            rows="2"
            maxlength="1000"
            :disabled="importing"
          ></textarea>
        </label>

        <div class="assets__form-actions">
          <button class="studio-button studio-button--primary" type="submit" :disabled="importing">
            {{ importing ? 'Импортирую…' : 'Импортировать' }}
          </button>
        </div>

        <p v-if="importNotice !== ''" class="assets__notice">{{ importNotice }}</p>

        <p v-if="importError !== null" class="studio-error">
          {{ importError.message }}
          <span class="studio-error__code">{{ importError.code }}</span>
        </p>
      </form>
    </div>

    <div class="studio-panel">
      <div class="studio-panel__header">
        <h2 class="studio-panel__title">Библиотека материалов</h2>
        <button class="studio-button" type="button" @click="reload">Обновить</button>
      </div>

      <div class="assets__filters">
        <label class="studio-field">
          <span class="studio-field__label">Поиск по имени</span>
          <input
            v-model="searchFilter"
            class="studio-field__control"
            type="search"
            maxlength="200"
            @change="reload"
          />
        </label>

        <label class="studio-field">
          <span class="studio-field__label">Фильтр по категории</span>
          <select v-model="categoryFilter" class="studio-field__control" @change="reload">
            <option value="">Все категории</option>
            <option v-for="value in ASSET_CATEGORY_VALUES" :key="value" :value="value">
              {{ categoryLabel(value) }}
            </option>
          </select>
        </label>

        <label class="studio-field">
          <span class="studio-field__label">Фильтр по статусу</span>
          <select v-model="statusFilter" class="studio-field__control" @change="reload">
            <option value="">Все статусы</option>
            <option v-for="value in APPROVAL_STATUS_VALUES" :key="value" :value="value">
              {{ value }}
            </option>
          </select>
        </label>
      </div>

      <div class="studio-panel__body">
        <StateMessage
          v-if="assetsState === 'loading'"
          state="loading"
          title="Загружаю материалы"
          detail="Читаю состав библиотеки проекта."
        />
        <StateMessage
          v-else-if="assetsState === 'offline'"
          state="offline"
          title="Backend недоступен"
          detail="Запустите студию командой npm run dev и повторите попытку."
          :error="assetsError"
        />
        <StateMessage
          v-else-if="assetsState === 'error'"
          state="error"
          title="Не удалось загрузить материалы"
          :detail="assetsError?.message ?? ''"
          :error="assetsError"
        />
        <StateMessage
          v-else-if="assetsState === 'empty'"
          state="empty"
          title="Материалов пока нет"
          detail="Импортируйте первый файл — он появится в библиотеке проекта."
        />

        <ul v-else class="studio-sheet">
          <li v-for="asset in assetsData ?? []" :key="asset.id" class="studio-sheet__row">
            <span class="studio-sheet__index">{{ asset.category.slice(0, 2).toUpperCase() }}</span>
            <div>
              <p class="studio-sheet__title">
                <RouterLink class="assets__link" :to="`/projects/${projectId}/assets/${asset.id}`">
                  {{ asset.name }}
                </RouterLink>
              </p>
              <p class="studio-sheet__meta assets__row-meta">
                {{ categoryLabel(asset.category) }} · {{ asset.mimeType }} ·
                {{ formatBytes(asset.sizeBytes) }} ·
                сцен: {{ asset.sceneIds.length }}
                <span v-if="asset.supersededByAssetId !== null"> · заменён</span>
              </p>
            </div>
            <div class="assets__row-actions">
              <StatusBadge :value="asset.status" />
              <button
                class="studio-button"
                type="button"
                :disabled="busyAssetId === asset.id || asset.status === 'archived'"
                @click="archiveAsset(asset)"
              >
                В архив
              </button>
              <button
                class="studio-button studio-button--danger"
                type="button"
                :disabled="busyAssetId === asset.id"
                @click="removeAsset(asset)"
              >
                Удалить
              </button>
            </div>
          </li>
        </ul>

        <p v-if="actionError !== null" class="studio-error">
          {{ actionError.message }}
          <span class="studio-error__code">{{ actionError.code }}</span>
        </p>
      </div>
    </div>
  </section>
</template>

<style scoped>
.assets {
  display: flex;
  flex-direction: column;
  gap: var(--space-6);
  max-width: 72rem;
}

.assets__header {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.assets__title {
  margin: 0;
  font-family: var(--font-display);
  font-size: clamp(1.5rem, 3vw, 2rem);
  font-weight: 600;
  letter-spacing: -0.02em;
}

.assets__lead {
  margin: 0;
  max-width: 52rem;
  color: var(--color-text-muted);
}

.assets__form {
  max-width: 40rem;
}

.assets__form-actions {
  display: flex;
  gap: var(--space-3);
}

.assets__notice {
  margin: 0;
  font-size: 0.875rem;
  color: var(--color-text-muted);
}

.assets__filters {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr));
  gap: var(--space-4);
  padding: var(--space-4) var(--space-6);
  border-bottom: 1px solid var(--color-line);
}

.assets__link {
  color: inherit;
  text-decoration: none;
}

.assets__link:hover {
  color: var(--color-accent);
  text-decoration: underline;
}

.assets__row-meta {
  text-align: left;
  overflow-wrap: anywhere;
}

.assets__row-actions {
  display: flex;
  align-items: center;
  gap: var(--space-3);
}
</style>
