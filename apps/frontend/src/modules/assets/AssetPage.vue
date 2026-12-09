<script setup lang="ts">
/**
 * Карточка материала.
 *
 * Экран показывает состав ассета: метаданные, контрольную сумму, привязки к
 * сценам и ревизии. Содержимое отдаётся сервером потоком по проверенному
 * пути, поэтому для просмотра используется адрес `/api/v1/assets/:id/content`.
 *
 * Удаление ассета — восстанавливаемое: файл уходит в карантин, а не стирается.
 * Возврат выполняется в разделе «Карантин».
 */
import { computed, onMounted, ref, watch } from 'vue';
import { RouterLink } from 'vue-router';
import type { AssetResponse } from '@mig-studio/contracts';

import { useStudioApi } from '../../shared/api/use-api';
import { useResource } from '../../shared/api/use-resource';
import { ApiError, toApiError } from '../../shared/api/errors';
import StateMessage from '../../shared/ui/StateMessage.vue';
import StatusBadge from '../../shared/ui/StatusBadge.vue';

const props = defineProps<{
  /** Идентификатор проекта из маршрута. */
  readonly projectId: string;
  /** Идентификатор ассета из маршрута. */
  readonly assetId: string;
}>();

const api = useStudioApi();

const asset = useResource<AssetResponse>({
  loader: (signal) => api.getAsset(props.assetId, signal),
  isEmpty: () => false,
});

const { state: assetState, error: assetError, data: assetData } = asset;

const description = ref<string>('');
const saving = ref<boolean>(false);
const actionError = ref<ApiError | null>(null);
const notice = ref<string>('');
/** Материал перемещён в карантин: карточка больше не показывает его свойства. */
const deleted = ref<boolean>(false);

/** Ссылка на содержимое файла. */
const contentUrl = computed<string>(() => `/api/v1/assets/${encodeURIComponent(props.assetId)}/content`);

/** Показывается ли содержимое как изображение. */
const isImage = computed<boolean>(() => (assetData.value?.mimeType ?? '').startsWith('image/'));

async function saveDescription(): Promise<void> {
  if (assetData.value === null) {
    return;
  }

  saving.value = true;
  actionError.value = null;
  notice.value = '';

  try {
    await api.updateAsset(props.assetId, { description: description.value });
    notice.value = 'Описание сохранено.';
    await asset.reload();
  } catch (error: unknown) {
    actionError.value = toApiError(error);
  } finally {
    saving.value = false;
  }
}

async function archive(): Promise<void> {
  saving.value = true;
  actionError.value = null;
  notice.value = '';

  try {
    await api.archiveAsset(props.assetId);
    notice.value = 'Материал отправлен в архив.';
    await asset.reload();
  } catch (error: unknown) {
    actionError.value = toApiError(error);
  } finally {
    saving.value = false;
  }
}

async function remove(): Promise<void> {
  saving.value = true;
  actionError.value = null;
  notice.value = '';

  try {
    await api.deleteAsset(props.assetId);
    // После удаления ассета его метаданных больше нет: повторная загрузка
    // вернула бы NOT_FOUND, поэтому карточка закрывается вручную.
    deleted.value = true;
    notice.value = 'Материал перемещён в карантин. Вернуть его можно в разделе «Карантин».';
  } catch (error: unknown) {
    actionError.value = toApiError(error);
  } finally {
    saving.value = false;
  }
}

function reload(): void {
  void asset.reload();
}

watch(
  () => assetData.value?.description,
  (value) => {
    if (value !== undefined && description.value === '') {
      description.value = value;
    }
  },
);

onMounted(reload);
watch(() => props.assetId, reload);
</script>

<template>
  <section class="asset">
    <header class="asset__header">
      <p class="asset__back">
        <RouterLink class="asset__link" :to="`/projects/${projectId}/assets`">
          К библиотеке материалов
        </RouterLink>
      </p>
      <h1 class="asset__title">{{ assetData?.name ?? 'Материал' }}</h1>
    </header>

    <StateMessage
      v-if="assetState === 'loading'"
      state="loading"
      title="Загружаю материал"
      detail="Читаю метаданные ассета."
    />
    <StateMessage
      v-else-if="assetState === 'offline'"
      state="offline"
      title="Backend недоступен"
      detail="Запустите студию командой npm run dev и повторите попытку."
      :error="assetError"
    />
    <StateMessage
      v-else-if="assetState === 'error'"
      state="error"
      title="Не удалось загрузить материал"
      :detail="assetError?.message ?? ''"
      :error="assetError"
    />

    <div v-else-if="deleted" class="studio-panel">
      <div class="studio-panel__header">
        <h2 class="studio-panel__title">Материал в карантине</h2>
      </div>
      <div class="studio-panel__body asset__form">
        <p class="asset__notice">{{ notice }}</p>
        <div class="asset__actions">
          <RouterLink class="studio-button" :to="`/projects/${projectId}/assets`">
            К библиотеке материалов
          </RouterLink>
          <RouterLink class="studio-button studio-button--primary" to="/quarantine">
            К карантину
          </RouterLink>
        </div>
      </div>
    </div>

    <div v-else-if="assetData !== null" class="asset__body">
      <div class="studio-panel">
        <div class="studio-panel__header">
          <h2 class="studio-panel__title">Содержимое</h2>
          <span class="studio-panel__note">{{ assetData.mimeType }}</span>
        </div>
        <div class="studio-panel__body asset__preview">
          <img
            v-if="isImage"
            class="asset__image"
            :src="contentUrl"
            :alt="assetData.name"
          />
          <a v-else class="studio-button" :href="contentUrl" download>Скачать файл</a>
        </div>
      </div>

      <div class="studio-panel">
        <div class="studio-panel__header">
          <h2 class="studio-panel__title">Свойства</h2>
          <StatusBadge :value="assetData.status" />
        </div>
        <dl class="studio-panel__body asset__facts">
          <div class="asset__fact">
            <dt>Идентификатор</dt>
            <dd class="studio-mono">{{ assetData.id }}</dd>
          </div>
          <div class="asset__fact">
            <dt>Путь в хранилище</dt>
            <dd class="studio-mono">{{ assetData.storedPath }}</dd>
          </div>
          <div class="asset__fact">
            <dt>Размер</dt>
            <dd class="studio-mono">{{ assetData.sizeBytes }} Б</dd>
          </div>
          <div class="asset__fact">
            <dt>SHA-256</dt>
            <dd class="studio-mono">{{ assetData.checksumSha256 }}</dd>
          </div>
          <div class="asset__fact">
            <dt>Сцены</dt>
            <dd class="studio-mono">{{ assetData.sceneIds.length }}</dd>
          </div>
          <div v-if="assetData.supersedesAssetId !== null" class="asset__fact">
            <dt>Заменяет ревизию</dt>
            <dd class="studio-mono">{{ assetData.supersedesAssetId }}</dd>
          </div>
          <div v-if="assetData.supersededByAssetId !== null" class="asset__fact">
            <dt>Заменён ревизией</dt>
            <dd class="studio-mono">{{ assetData.supersededByAssetId }}</dd>
          </div>
          <div v-if="assetData.isCanonical" class="asset__fact">
            <dt>Каноническая версия</dt>
            <dd class="studio-mono">{{ assetData.canonicalVersionId ?? '—' }}</dd>
          </div>
        </dl>
      </div>

      <div class="studio-panel">
        <div class="studio-panel__header">
          <h2 class="studio-panel__title">Описание и действия</h2>
        </div>
        <form class="studio-panel__body asset__form" @submit.prevent="saveDescription">
          <label class="studio-field">
            <span class="studio-field__label">Описание</span>
            <textarea
              v-model="description"
              class="studio-field__control"
              rows="3"
              maxlength="10000"
              :disabled="saving"
            ></textarea>
          </label>

          <div class="asset__actions">
            <button class="studio-button studio-button--primary" type="submit" :disabled="saving">
              {{ saving ? 'Сохраняю…' : 'Сохранить описание' }}
            </button>
            <button
              class="studio-button"
              type="button"
              :disabled="saving || assetData.status === 'archived'"
              @click="archive"
            >
              В архив
            </button>
            <button
              class="studio-button studio-button--danger"
              type="button"
              :disabled="saving"
              @click="remove"
            >
              Удалить в карантин
            </button>
          </div>

          <p v-if="notice !== ''" class="asset__notice">{{ notice }}</p>

          <p v-if="actionError !== null" class="studio-error">
            {{ actionError.message }}
            <span class="studio-error__code">{{ actionError.code }}</span>
          </p>
        </form>
      </div>
    </div>
  </section>
</template>

<style scoped>
.asset {
  display: flex;
  flex-direction: column;
  gap: var(--space-6);
  max-width: 72rem;
}

.asset__header {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.asset__back {
  margin: 0;
}

.asset__link {
  color: var(--color-text-muted);
  font-size: 0.8125rem;
  text-decoration: none;
}

.asset__link:hover {
  color: var(--color-accent);
  text-decoration: underline;
}

.asset__title {
  margin: 0;
  font-family: var(--font-display);
  font-size: clamp(1.5rem, 3vw, 2rem);
  font-weight: 600;
  letter-spacing: -0.02em;
  overflow-wrap: anywhere;
}

.asset__body {
  display: flex;
  flex-direction: column;
  gap: var(--space-6);
}

.asset__preview {
  align-items: flex-start;
}

.asset__image {
  max-width: 100%;
  max-height: 32rem;
  border: 1px solid var(--color-line);
  border-radius: var(--radius-sm);
  background: var(--color-ink);
}

.asset__facts {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(16rem, 1fr));
  gap: var(--space-4);
  margin: 0;
}

.asset__fact {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
}

.asset__fact dt {
  font-size: 0.75rem;
  color: var(--color-text-muted);
}

.asset__fact dd {
  margin: 0;
  font-size: 0.8125rem;
  overflow-wrap: anywhere;
}

.asset__form {
  max-width: 44rem;
}

.asset__actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-3);
}

.asset__notice {
  margin: 0;
  font-size: 0.875rem;
  color: var(--color-text-muted);
}
</style>
