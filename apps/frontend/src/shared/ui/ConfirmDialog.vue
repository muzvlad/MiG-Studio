<script setup lang="ts">
/**
 * Диалог подтверждения необратимого действия.
 *
 * Каноническая замена, удаление чернового эпизода, удаление сцены и
 * архивирование проекта меняют производственную историю. Пользователь должен
 * увидеть, что именно произойдёт, и подтвердить действие отдельной кнопкой.
 *
 * Диалог доступен с клавиатуры: фокус переходит на кнопку подтверждения,
 * Escape отменяет действие, а `aria-labelledby` связывает заголовок с
 * диалогом.
 */
import { nextTick, onMounted, ref } from 'vue';

const props = withDefaults(
  defineProps<{
    /** Заголовок подтверждения. */
    readonly title: string;
    /** Пояснение: что именно изменится. */
    readonly description: string;
    /** Подпись кнопки подтверждения. */
    readonly confirmLabel?: string;
    /** Подпись кнопки отмены. */
    readonly cancelLabel?: string;
    /** Действие опасное: кнопка подтверждения подсвечивается отказом. */
    readonly danger?: boolean;
    /** Действие выполняется: кнопки заблокированы. */
    readonly busy?: boolean;
  }>(),
  {
    confirmLabel: 'Подтвердить',
    cancelLabel: 'Отмена',
    danger: false,
    busy: false,
  },
);

const emit = defineEmits<{
  /** Действие подтверждено пользователем. */
  confirm: [];
  /** Действие отменено пользователем. */
  cancel: [];
}>();

const titleId = `confirm-title-${Math.random().toString(36).slice(2, 10)}`;
const confirmButton = ref<HTMLButtonElement | null>(null);

onMounted(async () => {
  await nextTick();
  confirmButton.value?.focus();
});

function cancel(): void {
  emit('cancel');
}
</script>

<template>
  <div
    class="confirm"
    role="dialog"
    aria-modal="false"
    :aria-labelledby="titleId"
    @keydown.esc="cancel"
  >
    <p :id="titleId" class="confirm__title">{{ title }}</p>
    <p class="confirm__description">{{ description }}</p>
    <div class="confirm__actions">
      <button
        ref="confirmButton"
        class="studio-button"
        :class="danger ? 'studio-button--danger' : 'studio-button--primary'"
        type="button"
        :disabled="busy"
        @click="emit('confirm')"
      >
        {{ busy ? 'Выполняю…' : confirmLabel }}
      </button>
      <button class="studio-button" type="button" :disabled="busy" @click="cancel">
        {{ cancelLabel }}
      </button>
    </div>
  </div>
</template>

<style scoped>
.confirm {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  padding: var(--space-4);
  background: var(--color-panel-raised);
  border: 1px solid var(--color-line);
  border-left: 2px solid var(--color-accent);
  border-radius: var(--radius-sm);
}

.confirm__title {
  margin: 0;
  font-family: var(--font-display);
  font-size: 0.9375rem;
  font-weight: 600;
}

.confirm__description {
  margin: 0;
  font-size: 0.875rem;
  color: var(--color-text-muted);
  max-width: 46rem;
}

.confirm__actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}
</style>
