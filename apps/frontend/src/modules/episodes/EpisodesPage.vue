<script setup lang="ts">
/**
 * Эпизоды проекта.
 *
 * Экран показывает эпизоды выбранного проекта и создаёт новый. Номер эпизода
 * уникален внутри проекта: конфликт возвращается сервером и показывается как
 * доменная ошибка, а не как пустое состояние.
 */
import { computed, onMounted, ref, watch } from 'vue';
import { RouterLink } from 'vue-router';
import type { EpisodeResponse } from '@mig-studio/contracts';

import { useStudioApi } from '../../shared/api/use-api';
import { useResource } from '../../shared/api/use-resource';
import { ApiError, toApiError } from '../../shared/api/errors';
import { useStudioStore } from '../../shared/state/studio';
import StateMessage from '../../shared/ui/StateMessage.vue';
import StatusBadge from '../../shared/ui/StatusBadge.vue';
import ConfirmDialog from '../../shared/ui/ConfirmDialog.vue';

const props = defineProps<{
  /** Идентификатор проекта из маршрута. */
  readonly projectId: string;
}>();

const api = useStudioApi();
const studio = useStudioStore();

const episodes = useResource<EpisodeResponse[]>({
  loader: (signal) => api.listEpisodes(props.projectId, signal),
  isEmpty: (value) => value.length === 0,
});

const { state: episodesState, error: episodesError, data: episodesData } = episodes;

const episodeNumber = ref<number>(1);
const title = ref<string>('');
const description = ref<string>('');
const targetDurationSeconds = ref<number>(60);
const creating = ref<boolean>(false);
const createError = ref<ApiError | null>(null);

const projectName = computed<string>(() => studio.selectedProject?.name ?? 'Проект');

async function createEpisode(): Promise<void> {
  if (title.value.trim() === '') {
    createError.value = new ApiError({
      code: 'VALIDATION_FAILED',
      message: 'Название эпизода обязательно.',
      status: 400,
    });
    return;
  }

  creating.value = true;
  createError.value = null;

  try {
    await api.createEpisode(props.projectId, {
      episodeNumber: episodeNumber.value,
      title: title.value.trim(),
      ...(description.value.trim() === '' ? {} : { description: description.value.trim() }),
      targetDurationSeconds: targetDurationSeconds.value,
    });
    title.value = '';
    description.value = '';
    episodeNumber.value += 1;
    await episodes.reload();
  } catch (error: unknown) {
    createError.value = toApiError(error);
  } finally {
    creating.value = false;
  }
}

/** Эпизод, ожидающий подтверждения удаления. */
const pendingDeletion = ref<EpisodeResponse | null>(null);
const deletionBusy = ref<boolean>(false);
const deletionError = ref<ApiError | null>(null);

/** Удаляет черновой эпизод после подтверждения. */
async function deleteEpisode(): Promise<void> {
  const episode = pendingDeletion.value;
  if (episode === null) {
    return;
  }

  deletionBusy.value = true;
  deletionError.value = null;

  try {
    await api.deleteEpisode(episode.id);
    pendingDeletion.value = null;
    await episodes.reload();
  } catch (error: unknown) {
    deletionError.value = toApiError(error);
  } finally {
    deletionBusy.value = false;
  }
}

function reload(): void {
  void episodes.reload();
}

onMounted(reload);
watch(() => props.projectId, reload);
</script>

<template>
  <section class="episodes">
    <header class="episodes__header">
      <h1 class="episodes__title">Эпизоды · {{ projectName }}</h1>
      <p class="episodes__lead">
        Эпизод — единица производства: внутри него живут сцены, из них собираются задачи и
        результаты.
      </p>
    </header>

    <div class="studio-panel">
      <div class="studio-panel__header">
        <h2 class="studio-panel__title">Новый эпизод</h2>
      </div>
      <form class="studio-panel__body episodes__form" @submit.prevent="createEpisode">
        <label class="studio-field">
          <span class="studio-field__label">Номер</span>
          <input
            v-model.number="episodeNumber"
            class="studio-field__control"
            type="number"
            min="1"
            step="1"
            :disabled="creating"
          />
        </label>

        <label class="studio-field">
          <span class="studio-field__label">Название</span>
          <input
            v-model="title"
            class="studio-field__control"
            type="text"
            maxlength="200"
            placeholder="Например: «Первый луч над городом»"
            :disabled="creating"
          />
        </label>

        <label class="studio-field">
          <span class="studio-field__label">Длительность, секунд</span>
          <input
            v-model.number="targetDurationSeconds"
            class="studio-field__control"
            type="number"
            min="1"
            step="1"
            :disabled="creating"
          />
        </label>

        <label class="studio-field">
          <span class="studio-field__label">Описание</span>
          <textarea
            v-model="description"
            class="studio-field__control"
            rows="2"
            maxlength="10000"
            :disabled="creating"
          ></textarea>
        </label>

        <div class="episodes__form-actions">
          <button class="studio-button studio-button--primary" type="submit" :disabled="creating">
            {{ creating ? 'Создаю…' : 'Создать эпизод' }}
          </button>
        </div>

        <p v-if="createError !== null" class="studio-error">
          {{ createError.message }}
          <span class="studio-error__code">{{ createError.code }}</span>
        </p>
      </form>
    </div>

    <div class="studio-panel">
      <div class="studio-panel__header">
        <h2 class="studio-panel__title">Эпизоды проекта</h2>
        <button class="studio-button" type="button" @click="reload">Обновить</button>
      </div>

      <div class="studio-panel__body">
        <StateMessage
          v-if="episodesState === 'loading'"
          state="loading"
          title="Загружаю эпизоды"
          detail="Читаю производственный план проекта."
        />
        <StateMessage
          v-else-if="episodesState === 'offline'"
          state="offline"
          title="Backend недоступен"
          detail="Запустите студию командой npm run dev и повторите попытку."
          :error="episodesError"
        />
        <StateMessage
          v-else-if="episodesState === 'error'"
          state="error"
          title="Не удалось загрузить эпизоды"
          :detail="episodesError?.message ?? ''"
          :error="episodesError"
        />
        <StateMessage
          v-else-if="episodesState === 'empty'"
          state="empty"
          title="Эпизодов пока нет"
          detail="Создайте первый эпизод — после этого появятся сцены и задачи."
        />
        <ul v-else class="studio-sheet">
          <li v-for="episode in episodesData ?? []" :key="episode.id" class="studio-sheet__row">
            <span class="studio-sheet__index">{{ String(episode.episodeNumber).padStart(2, '0') }}</span>
            <div>
              <p class="studio-sheet__title">
                <RouterLink
                  class="episodes__link"
                  :to="`/projects/${projectId}/episodes/${episode.id}`"
                >
                  {{ episode.title }}
                </RouterLink>
              </p>
              <p class="studio-sheet__meta">
                {{ episode.description === '' ? 'без описания' : episode.description }}
              </p>
            </div>
            <div class="episodes__row-meta">
              <StatusBadge :value="episode.status" />
              <span class="studio-sheet__meta">{{ episode.targetDurationSeconds }} с</span>
              <button
                v-if="episode.status === 'idea'"
                class="studio-button studio-button--danger"
                type="button"
                @click="pendingDeletion = episode"
              >
                Удалить
              </button>
            </div>
          </li>
        </ul>

        <ConfirmDialog
          v-if="pendingDeletion !== null"
          title="Удалить черновой эпизод?"
          :description="`Эпизод «${pendingDeletion.title}» будет удалён. Файлы эпизода переносятся в карантин, а не стираются: удаление можно отменить до очистки карантина. Эпизоды вне статуса «idea» удалить нельзя — их архивируют.`"
          confirm-label="Удалить эпизод"
          danger
          :busy="deletionBusy"
          @confirm="deleteEpisode"
          @cancel="pendingDeletion = null"
        />

        <p v-if="deletionError !== null" class="studio-error">
          {{ deletionError.message }}
          <span class="studio-error__code">{{ deletionError.code }}</span>
        </p>
      </div>
    </div>
  </section>
</template>

<style scoped>
.episodes {
  display: flex;
  flex-direction: column;
  gap: var(--space-6);
  max-width: 72rem;
}

.episodes__header {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.episodes__title {
  margin: 0;
  font-family: var(--font-display);
  font-size: clamp(1.5rem, 3vw, 2rem);
  font-weight: 600;
  letter-spacing: -0.02em;
}

.episodes__lead {
  margin: 0;
  max-width: 52rem;
  color: var(--color-text-muted);
}

.episodes__form {
  max-width: 34rem;
}

.episodes__form-actions {
  display: flex;
  gap: var(--space-3);
}

.episodes__link {
  color: inherit;
  text-decoration: none;
}

.episodes__link:hover {
  color: var(--color-accent);
  text-decoration: underline;
}

.episodes__row-meta {
  display: flex;
  align-items: center;
  gap: var(--space-3);
}
</style>
