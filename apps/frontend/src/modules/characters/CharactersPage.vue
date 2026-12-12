<script setup lang="ts">
/**
 * Персонажи проекта.
 *
 * Экран показывает состав персонажей и позволяет создать нового. Канонические
 * материалы персонажа появляются на этапе 8, поэтому здесь доступен только
 * CRUD — как и в API.
 */
import { onMounted, ref, watch } from 'vue';
import { RouterLink } from 'vue-router';
import type { CharacterResponse } from '@mig-studio/contracts';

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

const characters = useResource<CharacterResponse[]>({
  loader: (signal) => api.listCharacters(props.projectId, signal),
  isEmpty: (value) => value.length === 0,
});

const { state: charactersState, error: charactersError, data: charactersData } = characters;

const name = ref<string>('');
const description = ref<string>('');
const age = ref<string>('');
const height = ref<string>('');
const creating = ref<boolean>(false);
const createError = ref<ApiError | null>(null);

async function createCharacter(): Promise<void> {
  if (name.value.trim() === '') {
    createError.value = new ApiError({
      code: 'VALIDATION_FAILED',
      message: 'Имя персонажа обязательно.',
      status: 400,
    });
    return;
  }

  creating.value = true;
  createError.value = null;

  try {
    await api.createCharacter(props.projectId, {
      name: name.value.trim(),
      ...(description.value.trim() === '' ? {} : { description: description.value.trim() }),
      ...(age.value.trim() === '' ? {} : { age: age.value.trim() }),
      ...(height.value.trim() === '' ? {} : { height: height.value.trim() }),
    });
    name.value = '';
    description.value = '';
    age.value = '';
    height.value = '';
    await characters.reload();
  } catch (error: unknown) {
    createError.value = toApiError(error);
  } finally {
    creating.value = false;
  }
}

function reload(): void {
  void characters.reload();
}

onMounted(reload);
watch(() => props.projectId, reload);
</script>

<template>
  <section class="characters">
    <header class="characters__header">
      <h1 class="characters__title">Персонажи · {{ studio.selectedProject?.name ?? 'Проект' }}</h1>
      <p class="characters__lead">
        Персонажи — действующие лица проекта. Их данные не дублируются в Bible: Bible хранит
        правила, персонажи — сущности.
      </p>
    </header>

    <div class="studio-panel">
      <div class="studio-panel__header">
        <h2 class="studio-panel__title">Новый персонаж</h2>
      </div>
      <form class="studio-panel__body characters__form" @submit.prevent="createCharacter">
        <label class="studio-field">
          <span class="studio-field__label">Имя</span>
          <input v-model="name" class="studio-field__control" type="text" maxlength="200" :disabled="creating" />
        </label>

        <label class="studio-field">
          <span class="studio-field__label">Возраст</span>
          <input v-model="age" class="studio-field__control" type="text" maxlength="100" :disabled="creating" />
        </label>

        <label class="studio-field">
          <span class="studio-field__label">Рост</span>
          <input v-model="height" class="studio-field__control" type="text" maxlength="100" :disabled="creating" />
        </label>

        <label class="studio-field characters__wide">
          <span class="studio-field__label">Описание</span>
          <textarea v-model="description" class="studio-field__control" rows="3" maxlength="10000" :disabled="creating"></textarea>
        </label>

        <div class="characters__form-actions">
          <button class="studio-button studio-button--primary" type="submit" :disabled="creating">
            {{ creating ? 'Создаю…' : 'Создать персонажа' }}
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
        <h2 class="studio-panel__title">Персонажи проекта</h2>
        <button class="studio-button" type="button" @click="reload">Обновить</button>
      </div>

      <div class="studio-panel__body">
        <StateMessage
          v-if="charactersState === 'loading'"
          state="loading"
          title="Загружаю персонажей"
          detail="Читаю состав персонажей из backend."
        />
        <StateMessage
          v-else-if="charactersState === 'offline'"
          state="offline"
          title="Backend недоступен"
          detail="Запустите студию командой npm run dev и повторите попытку."
          :error="charactersError"
        />
        <StateMessage
          v-else-if="charactersState === 'error'"
          state="error"
          title="Не удалось загрузить персонажей"
          :detail="charactersError?.message ?? ''"
          :error="charactersError"
        />
        <StateMessage
          v-else-if="charactersState === 'empty'"
          state="empty"
          title="Персонажей пока нет"
          detail="Добавьте первого персонажа — он появится в списке act'а."
        />
        <ul v-else class="studio-sheet">
          <li v-for="(character, index) in charactersData ?? []" :key="character.id" class="studio-sheet__row">
            <span class="studio-sheet__index">{{ String(index + 1).padStart(2, '0') }}</span>
            <div>
              <p class="studio-sheet__title">{{ character.name }}</p>
              <p class="studio-sheet__meta">
                {{ character.description === '' ? 'без описания' : character.description }}
              </p>
            </div>
            <div class="characters__row-meta">
              <StatusBadge :value="character.approvalStatus" />
              <span class="studio-sheet__meta">{{ character.age === '' ? '—' : character.age }}</span>
              <RouterLink
                class="studio-button"
                :to="{
                  name: 'character-production',
                  params: { projectId: props.projectId, characterId: character.id },
                }"
              >
                Профиль
              </RouterLink>
            </div>
          </li>
        </ul>
      </div>
    </div>
  </section>
</template>

<style scoped>
.characters {
  display: flex;
  flex-direction: column;
  gap: var(--space-6);
  max-width: 72rem;
}

.characters__header {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.characters__title {
  margin: 0;
  font-family: var(--font-display);
  font-size: clamp(1.5rem, 3vw, 2rem);
  font-weight: 600;
  letter-spacing: -0.02em;
}

.characters__lead {
  margin: 0;
  max-width: 52rem;
  color: var(--color-text-muted);
}

.characters__form {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr));
  gap: var(--space-4);
  max-width: 46rem;
}

.characters__wide {
  grid-column: 1 / -1;
}

.characters__form-actions {
  grid-column: 1 / -1;
  display: flex;
  gap: var(--space-3);
}

.characters__row-meta {
  display: flex;
  align-items: center;
  gap: var(--space-3);
}
</style>
