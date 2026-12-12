<script setup lang="ts">
/**
 * Каталог мест действия проекта.
 *
 * Локация принадлежит проекту, а не эпизоду: «комната Геры» из первого
 * эпизода и из второго — одна и та же строка. Фон локации — ассет категории
 * `backgrounds`, поэтому список фонов подтягивается из каталога материалов.
 *
 * Удаления нет: локация архивируется, чтобы история сцен сохраняла место
 * действия. Правка доступна только в статусе `draft`.
 */
import { computed, onMounted, ref, watch } from 'vue';
import { RouterLink } from 'vue-router';
import type { AssetResponse, LocationResponse } from '@mig-studio/contracts';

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

const projectName = computed<string>(() => studio.selectedProject?.name ?? 'Проект');

/** Локации проекта. */
const locations = useResource<LocationResponse[]>({
  loader: (signal) => api.listLocations(props.projectId, signal),
  isEmpty: (value) => value.length === 0,
});

const { state: locationsState, error: locationsError, data: locationsData } = locations;

/** Фоны проекта: материалы категории `backgrounds`. */
const backgrounds = useResource<AssetResponse[]>({
  loader: (signal) => api.listAssets(props.projectId, { category: 'backgrounds' }, signal),
  isEmpty: (value) => value.length === 0,
});

const { data: backgroundsData } = backgrounds;

const actionError = ref<ApiError | null>(null);
const actionNotice = ref<string>('');
const busy = ref<boolean>(false);

const newName = ref<string>('');
const newDescription = ref<string>('');
const newBackgroundAssetId = ref<string>('');

const editingId = ref<string>('');
const editName = ref<string>('');
const editDescription = ref<string>('');
const editBackgroundAssetId = ref<string>('');

/** Локация, которую сейчас правят. */
const editing = computed<LocationResponse | null>(
  () => locationsData.value?.find((location) => location.id === editingId.value) ?? null,
);

/**
 * Выполняет изменяющую операцию и обновляет каталог.
 *
 * Ошибка домена показывается рядом с действием: введённые данные не теряются.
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

/** Создаёт локацию проекта. */
async function createLocation(): Promise<void> {
  const name = newName.value.trim();
  if (name === '') {
    actionError.value = new ApiError({
      code: 'VALIDATION_FAILED',
      message: 'Название локации обязательно.',
      status: 400,
    });
    return;
  }

  await runAction('Локация создана.', async () => {
    await api.createLocation(props.projectId, {
      name,
      description: newDescription.value,
      backgroundAssetId: newBackgroundAssetId.value === '' ? null : newBackgroundAssetId.value,
    });
    newName.value = '';
    newDescription.value = '';
    newBackgroundAssetId.value = '';
    await locations.reload();
  });
}

/** Начинает правку локации. */
function startEdit(location: LocationResponse): void {
  editingId.value = location.id;
  editName.value = location.name;
  editDescription.value = location.description;
  editBackgroundAssetId.value = location.backgroundAssetId ?? '';
}

/** Отменяет правку локации. */
function cancelEdit(): void {
  editingId.value = '';
}

/** Сохраняет изменения локации. */
async function saveLocation(): Promise<void> {
  const location = editing.value;
  if (location === null) {
    return;
  }

  await runAction('Локация сохранена.', async () => {
    await api.updateLocation(props.projectId, location.id, {
      name: editName.value.trim(),
      description: editDescription.value,
      backgroundAssetId: editBackgroundAssetId.value === '' ? null : editBackgroundAssetId.value,
    });
    editingId.value = '';
    await locations.reload();
  });
}

/** Утверждает локацию. */
async function approveLocation(location: LocationResponse): Promise<void> {
  await runAction('Локация утверждена.', async () => {
    await api.approveLocation(props.projectId, location.id);
    await locations.reload();
  });
}

/** Архивирует локацию, освобождая её название. */
async function archiveLocation(location: LocationResponse): Promise<void> {
  await runAction('Локация архивирована.', async () => {
    await api.archiveLocation(props.projectId, location.id);
    await locations.reload();
  });
}

/** Название фона локации для показа. */
function backgroundName(assetId: string | null): string {
  if (assetId === null) {
    return 'фон не выбран';
  }
  const asset = (backgroundsData.value ?? []).find((item) => item.id === assetId);
  return asset?.name ?? 'фон неизвестен';
}

/** Загружает каталог локаций и фоны проекта. */
function reload(): void {
  void locations.reload();
  void backgrounds.reload();
}

onMounted(reload);
watch(() => props.projectId, reload);
</script>

<template>
  <section class="locations">
    <header class="locations__header">
      <p class="locations__context">
        <RouterLink class="locations__link" :to="`/projects/${projectId}`">
          {{ projectName }}
        </RouterLink>
      </p>
      <h1 class="locations__title">Локации</h1>
      <p class="locations__lead">
        Места действия переиспользуются между эпизодами. Фон локации — материал
        категории «фоны»; локация архивируется, а не удаляется.
      </p>
    </header>

    <div class="studio-panel">
      <div class="studio-panel__header">
        <h2 class="studio-panel__title">Каталог локаций</h2>
        <button class="studio-button" type="button" @click="reload">Обновить</button>
      </div>

      <div class="studio-panel__body">
        <StateMessage
          v-if="locationsState === 'loading'"
          state="loading"
          title="Загружаю локации"
          detail="Читаю каталог мест действия проекта."
        />
        <StateMessage
          v-else-if="locationsState === 'offline'"
          state="offline"
          title="Backend недоступен"
          detail="Запустите студию командой npm run dev и повторите попытку."
          :error="locationsError"
        />
        <StateMessage
          v-else-if="locationsState === 'error'"
          state="error"
          title="Не удалось загрузить локации"
          :detail="locationsError?.message ?? ''"
          :error="locationsError"
        />
        <StateMessage
          v-else-if="locationsState === 'empty'"
          state="empty"
          title="Локаций пока нет"
          detail="Заведите первое место действия — его можно будет выбрать для кадра."
        />

        <ul v-if="(locationsData?.length ?? 0) > 0" class="studio-sheet">
          <li v-for="location in locationsData ?? []" :key="location.id" class="studio-sheet__row">
            <span class="studio-sheet__index">Л</span>
            <div>
              <p class="studio-sheet__title">{{ location.name }}</p>
              <p class="studio-sheet__meta">
                {{ location.description === '' ? 'без описания' : location.description }}
              </p>
              <p class="studio-sheet__meta">фон: {{ backgroundName(location.backgroundAssetId) }}</p>
            </div>
            <div class="locations__row-actions">
              <StatusBadge :value="location.status" />
              <button
                v-if="location.status === 'draft'"
                class="studio-button"
                type="button"
                :disabled="busy"
                @click="startEdit(location)"
              >
                Изменить
              </button>
              <button
                v-if="location.status === 'draft'"
                class="studio-button studio-button--primary"
                type="button"
                :disabled="busy"
                @click="approveLocation(location)"
              >
                Утвердить
              </button>
              <button
                v-if="location.status !== 'archived'"
                class="studio-button studio-button--danger"
                type="button"
                :disabled="busy"
                @click="archiveLocation(location)"
              >
                В архив
              </button>
            </div>
          </li>
        </ul>

        <form v-if="editing !== null" class="locations__form" @submit.prevent="saveLocation">
          <h3 class="locations__subtitle">Правка локации «{{ editing.name }}»</h3>
          <label class="studio-field">
            <span class="studio-field__label">Название</span>
            <input
              v-model="editName"
              class="studio-field__control"
              type="text"
              maxlength="200"
            />
          </label>
          <label class="studio-field">
            <span class="studio-field__label">Описание</span>
            <input
              v-model="editDescription"
              class="studio-field__control"
              type="text"
              maxlength="10000"
            />
          </label>
          <label class="studio-field">
            <span class="studio-field__label">Фон</span>
            <select v-model="editBackgroundAssetId" class="studio-field__control">
              <option value="">Без фона</option>
              <option v-for="asset in backgroundsData ?? []" :key="asset.id" :value="asset.id">
                {{ asset.name }}
              </option>
            </select>
          </label>
          <div class="locations__form-actions">
            <button class="studio-button studio-button--primary" type="submit" :disabled="busy">
              Сохранить
            </button>
            <button class="studio-button" type="button" :disabled="busy" @click="cancelEdit">
              Отмена
            </button>
          </div>
        </form>
      </div>
    </div>

    <div class="studio-panel">
      <div class="studio-panel__header">
        <h2 class="studio-panel__title">Новая локация</h2>
      </div>

      <div class="studio-panel__body">
        <form class="locations__form" @submit.prevent="createLocation">
          <label class="studio-field">
            <span class="studio-field__label">Название</span>
            <input
              v-model="newName"
              class="studio-field__control"
              type="text"
              maxlength="200"
              placeholder="Комната Геры"
            />
          </label>
          <label class="studio-field">
            <span class="studio-field__label">Описание</span>
            <input
              v-model="newDescription"
              class="studio-field__control"
              type="text"
              maxlength="10000"
              placeholder="Уютная комната с окном"
            />
          </label>
          <label class="studio-field">
            <span class="studio-field__label">Фон</span>
            <select v-model="newBackgroundAssetId" class="studio-field__control">
              <option value="">Без фона</option>
              <option v-for="asset in backgroundsData ?? []" :key="asset.id" :value="asset.id">
                {{ asset.name }}
              </option>
            </select>
            <span class="studio-field__hint">
              Фоном может быть только материал категории «фоны» этого проекта.
            </span>
          </label>
          <button class="studio-button studio-button--primary" type="submit" :disabled="busy">
            Создать локацию
          </button>
        </form>

        <p v-if="actionError !== null" class="studio-error">
          {{ actionError.message }}
          <span class="studio-error__code">{{ actionError.code }}</span>
        </p>
        <p v-if="actionNotice !== ''" class="locations__notice">{{ actionNotice }}</p>
      </div>
    </div>
  </section>
</template>

<style scoped>
.locations {
  display: flex;
  flex-direction: column;
  gap: var(--space-6);
  max-width: 72rem;
}

.locations__header {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.locations__context {
  margin: 0;
  font-size: 0.8125rem;
  color: var(--color-text-muted);
}

.locations__title {
  margin: 0;
  font-family: var(--font-display);
  font-size: clamp(1.5rem, 3vw, 2rem);
  font-weight: 600;
  letter-spacing: -0.02em;
}

.locations__lead {
  margin: 0;
  font-size: 0.8125rem;
  color: var(--color-text-muted);
  max-width: 52rem;
}

.locations__row-actions {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}

.locations__form {
  display: flex;
  align-items: flex-end;
  flex-wrap: wrap;
  gap: var(--space-3);
}

.locations__form .studio-field {
  flex: 1 1 16rem;
}

.locations__form-actions {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}

.locations__subtitle {
  width: 100%;
  margin: 0;
  font-family: var(--font-display);
  font-size: 1rem;
  font-weight: 600;
}

.locations__notice {
  margin: var(--space-3) 0 0;
  font-size: 0.8125rem;
  color: var(--color-accent);
}

.locations__link {
  color: inherit;
  text-decoration: none;
}

.locations__link:hover {
  color: var(--color-accent);
  text-decoration: underline;
}
</style>
