<script setup lang="ts">
/**
 * SPEC-061 — Animation Core Test: Miron
 *
 * Рендерит тестовую анимацию Мирона через канонический конвейер.
 * Позволяет пользователю запустить рендеринг тестовой анимации и просмотреть результат.
 */

import { computed, ref } from 'vue';

import { useStudioApi } from '../../shared/api/use-api';
import { ApiError, toApiError } from '../../shared/api/errors';
import { useStudioStore } from '../../shared/state/studio';

const props = defineProps<{
  /** Идентификатор проекта из маршрута. */
  readonly projectId: string;
}>();

const api = useStudioApi();
const studio = useStudioStore();

const projectName = computed(() => studio.selectedProject?.name ?? 'Проект');

/** Состояние рендеринга. */
const renderStatus = ref<'idle' | 'rendering' | 'completed' | 'error'>('idle');
const renderProgress = ref<number>(0);
const renderError = ref<ApiError | null>(null);
const renderNotice = ref<string>('');

/**
 * Рендерит тестовую анимацию Мирона через canonical pipeline.
 */
async function renderCoreTest(): Promise<void> {
  renderStatus.value = 'rendering';
  renderProgress.value = 0;
  renderError.value = null;
  renderNotice.value = 'Рендеринг анимации Мирона...';

  try {
    await api.renderAnimationCoreTest(props.projectId);
    renderStatus.value = 'completed';
    renderProgress.value = 100;
    renderNotice.value = 'Рендеринг завершён. Результат доступен в deliverables.';
  } catch (error: unknown) {
    renderStatus.value = 'error';
    renderError.value = toApiError(error);
    renderNotice.value = 'Ошибка рендеринга.';
  }
}

/** Скачать готовый MP4. */
function downloadMp4(): void {
  const url = `/api/v1/projects/${props.projectId}/animation-core-test/download`;
  window.location.href = url;
}

</script>

<template>
  <div class="animation-core-test">
    <h1>{{ projectName }}</h1>
    <p>Статус рендеринга: {{ renderStatus }}</p>
    <button @click="renderCoreTest">{{ renderStatus === 'rendering' ? 'Рендеринг...' : 'Рендерить' }}</button>
    <button @click="downloadMp4">Скачать MP4</button>
  </div>
</template>
