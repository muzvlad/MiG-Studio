<script setup lang="ts">
/**
 * Состояние асинхронного блока.
 *
 * У каждой формы и каждого списка есть четыре состояния: загрузка, пустой
 * результат, ошибка домена и недоступность backend. Компонент показывает одно
 * из них и объясняет, что делать дальше; содержимое страницы отдаётся слотом.
 */
import { computed } from 'vue';

import type { ApiError } from '../api/errors';

/** Вид состояния блока. */
export type BlockState = 'loading' | 'empty' | 'error' | 'offline';

const props = withDefaults(
  defineProps<{
    /** Текущее состояние блока. */
    readonly state: BlockState;
    /** Заголовок состояния. */
    readonly title: string;
    /** Пояснение: что произошло и что делать. */
    readonly detail?: string;
    /** Ошибка домена: показывается код и безопасное сообщение. */
    readonly error?: ApiError | null;
  }>(),
  { detail: '', error: null },
);

const isError = computed<boolean>(() => props.state === 'error' || props.state === 'offline');
const errorCode = computed<string>(() => props.error?.code ?? '');
</script>

<template>
  <div class="block" :data-state="state" role="status" aria-live="polite">
    <p class="block__title">{{ title }}</p>
    <p v-if="detail !== ''" class="block__detail">{{ detail }}</p>
    <p v-if="isError && errorCode !== ''" class="block__code">{{ errorCode }}</p>
    <slot />
  </div>
</template>

<style scoped>
.block {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding: var(--space-6);
  border: 1px dashed var(--color-line);
  border-radius: var(--radius-md);
}

.block[data-state='error'],
.block[data-state='offline'] {
  border-style: solid;
  border-color: rgba(211, 106, 106, 0.45);
}

.block__title {
  margin: 0;
  font-family: var(--font-display);
  font-size: 0.9375rem;
  font-weight: 600;
}

.block__detail {
  margin: 0;
  font-size: 0.875rem;
  color: var(--color-text-muted);
  max-width: 46rem;
}

.block__code {
  margin: 0;
  font-family: var(--font-mono);
  font-size: 0.75rem;
  color: var(--color-fail);
}
</style>
