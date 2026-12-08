<script setup lang="ts">
/**
 * Редактор сцены.
 *
 * Форма работает с одной сценой: получает её данными и сообщает о сохранении
 * событием. Состояние сохраняется только после успешного ответа сервера —
 * несохранённая правка не должна выглядеть как сохранённая (§5.3 п. 5).
 */
import { ref, watch } from 'vue';
import { SCENE_READINESS_STATUS_VALUES } from '@mig-studio/shared';
import type { SceneResponse } from '@mig-studio/contracts';

import { useStudioApi } from '../../shared/api/use-api';
import { toApiError, type ApiError } from '../../shared/api/errors';
import { statusLabel } from '../../shared/ui/status-labels';

const props = defineProps<{
  /** Сцена, которую редактирует форма. */
  readonly scene: SceneResponse;
}>();

const emit = defineEmits<{
  /** Сцена сохранена сервером. */
  saved: [scene: SceneResponse];
}>();

const api = useStudioApi();

const title = ref<string>(props.scene.title);
const description = ref<string>(props.scene.description);
const durationSeconds = ref<number>(props.scene.durationSeconds);
const scriptText = ref<string>(props.scene.scriptText);
const notes = ref<string>(props.scene.notes);
const readinessStatus = ref<string>(props.scene.readinessStatus);
const saving = ref<boolean>(false);
const saveError = ref<ApiError | null>(null);

watch(
  () => props.scene.id,
  () => {
    title.value = props.scene.title;
    description.value = props.scene.description;
    durationSeconds.value = props.scene.durationSeconds;
    scriptText.value = props.scene.scriptText;
    notes.value = props.scene.notes;
    readinessStatus.value = props.scene.readinessStatus;
    saveError.value = null;
  },
);

async function save(): Promise<void> {
  saving.value = true;
  saveError.value = null;

  try {
    const saved = await api.updateScene(props.scene.id, {
      title: title.value.trim(),
      description: description.value,
      durationSeconds: durationSeconds.value,
      scriptText: scriptText.value,
      notes: notes.value,
      readinessStatus: readinessStatus.value as SceneResponse['readinessStatus'],
    });
    emit('saved', saved);
  } catch (error: unknown) {
    saveError.value = toApiError(error);
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <form class="editor" @submit.prevent="save">
    <div class="editor__grid">
      <label class="studio-field">
        <span class="studio-field__label">Название сцены</span>
        <input v-model="title" class="studio-field__control" type="text" maxlength="200" :disabled="saving" />
      </label>

      <label class="studio-field">
        <span class="studio-field__label">Длительность, секунд</span>
        <input
          v-model.number="durationSeconds"
          class="studio-field__control"
          type="number"
          min="1"
          step="1"
          :disabled="saving"
        />
      </label>

      <label class="studio-field">
        <span class="studio-field__label">Готовность</span>
        <select v-model="readinessStatus" class="studio-field__control" :disabled="saving">
          <option v-for="value in SCENE_READINESS_STATUS_VALUES" :key="value" :value="value">
            {{ statusLabel(value) }}
          </option>
        </select>
      </label>

      <label class="studio-field editor__wide">
        <span class="studio-field__label">Описание</span>
        <textarea v-model="description" class="studio-field__control" rows="2" maxlength="10000" :disabled="saving"></textarea>
      </label>

      <label class="studio-field editor__wide">
        <span class="studio-field__label">Сценарий</span>
        <textarea v-model="scriptText" class="studio-field__control" rows="8" maxlength="200000" :disabled="saving"></textarea>
      </label>

      <label class="studio-field editor__wide">
        <span class="studio-field__label">Заметки</span>
        <textarea v-model="notes" class="studio-field__control" rows="3" maxlength="20000" :disabled="saving"></textarea>
      </label>
    </div>

    <div class="editor__actions">
      <button class="studio-button studio-button--primary" type="submit" :disabled="saving">
        {{ saving ? 'Сохраняю…' : 'Сохранить сцену' }}
      </button>
    </div>

    <p v-if="saveError !== null" class="studio-error">
      {{ saveError.message }}
      <span class="studio-error__code">{{ saveError.code }}</span>
    </p>
  </form>
</template>

<style scoped>
.editor {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.editor__grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(14rem, 1fr));
  gap: var(--space-4);
}

.editor__wide {
  grid-column: 1 / -1;
}

.editor__actions {
  display: flex;
  gap: var(--space-3);
}
</style>
