<script setup lang="ts">
/**
 * Значок статуса.
 *
 * Показывает русскую подпись машинного значения и цветовой тон. Цвет несёт
 * смысл состояния, а не украшает: один акцент на экране остаётся за активным
 * производственным состоянием (§5.5).
 */
import { computed } from 'vue';

import { statusLabel, statusTone } from './status-labels';

const props = defineProps<{
  /** Машинное значение статуса. */
  readonly value: string;
}>();

const label = computed<string>(() => statusLabel(props.value));
const tone = computed<string>(() => statusTone(props.value));
</script>

<template>
  <span class="badge" :data-tone="tone">{{ label }}</span>
</template>

<style scoped>
.badge {
  display: inline-flex;
  align-items: center;
  padding: 0.125rem var(--space-2);
  border: 1px solid var(--color-line);
  border-radius: var(--radius-sm);
  font-size: 0.75rem;
  white-space: nowrap;
  color: var(--color-text-muted);
}

.badge[data-tone='active'] {
  border-color: var(--color-accent);
  color: var(--color-accent);
}

.badge[data-tone='success'] {
  border-color: rgba(95, 174, 122, 0.5);
  color: var(--color-ok);
}

.badge[data-tone='warning'] {
  border-color: rgba(216, 163, 93, 0.5);
  color: var(--color-warning);
}

.badge[data-tone='danger'] {
  border-color: rgba(211, 106, 106, 0.5);
  color: var(--color-fail);
}

.badge[data-tone='info'] {
  border-color: rgba(111, 168, 199, 0.5);
  color: var(--color-info);
}
</style>
