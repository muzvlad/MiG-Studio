<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import type { HealthResponse } from '@mig-studio/contracts';
import { apiBaseUrl } from '../../app/config';
import { createApiClient } from '../../shared/api/client';

type CheckState = 'idle' | 'checking' | 'ok' | 'error';

const client = createApiClient({ baseUrl: apiBaseUrl });

const state = ref<CheckState>('idle');
const response = ref<HealthResponse | null>(null);
const errorMessage = ref<string>('');

const endpoint = computed<string>(() => {
  const origin = apiBaseUrl === '' ? window.location.origin : apiBaseUrl;
  return `${origin}/api/v1/health`;
});

/** Время работы backend в формате монтажного таймера: `чч:мм:сс.дд`. */
const uptime = computed<string>(() => {
  const totalSeconds = response.value?.uptimeSeconds ?? 0;
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = Math.floor(totalSeconds % 60);
  const hundredths = Math.floor((totalSeconds % 1) * 100);

  const pad = (value: number, size: number): string => String(value).padStart(size, '0');
  return `${pad(hours, 2)}:${pad(minutes, 2)}:${pad(seconds, 2)}.${pad(hundredths, 2)}`;
});

const statusLabel = computed<string>(() => {
  switch (state.value) {
    case 'checking':
      return 'Проверяю backend';
    case 'ok':
      return response.value?.status === 'degraded'
        ? 'Backend работает, база данных недоступна'
        : 'Backend доступен';
    case 'error':
      return 'Backend недоступен';
    case 'idle':
      return 'Проверка не выполнялась';
  }
});

/** Состояние базы данных отделено от состояния backend. */
const databaseLabel = computed<string>(() => {
  const database = response.value?.database;
  if (database === undefined) {
    return '';
  }
  if (database.status === 'unavailable') {
    return 'База данных недоступна';
  }
  const schemaVersion = database.schemaVersion ?? 'без миграций';
  return `База данных доступна · схема ${schemaVersion}`;
});

async function checkHealth(): Promise<void> {
  state.value = 'checking';
  errorMessage.value = '';

  try {
    response.value = await client.getHealth();
    state.value = 'ok';
  } catch (error: unknown) {
    response.value = null;
    state.value = 'error';
    errorMessage.value = error instanceof Error ? error.message : String(error);
  }
}

onMounted(() => {
  void checkHealth();
});
</script>

<template>
  <section class="health">
    <div class="health__header">
      <h2 class="health__title">Состояние backend</h2>
      <p class="health__endpoint">{{ endpoint }}</p>
    </div>

    <div class="health__readout">
      <p class="health__uptime">{{ uptime }}</p>
      <p class="health__uptime-label">время работы процесса</p>
    </div>

    <p class="health__status" :data-state="state" role="status" aria-live="polite">
      <span class="health__dot" aria-hidden="true"></span>
      {{ statusLabel }}
    </p>

    <p v-if="databaseLabel !== ''" class="health__database">
      {{ databaseLabel }}
    </p>

    <p v-if="state === 'error'" class="health__error">
      Ответ не получен: {{ errorMessage }}
    </p>

    <button class="health__button" type="button" :disabled="state === 'checking'" @click="checkHealth">
      Проверить backend
    </button>
  </section>
</template>

<style scoped>
.health {
  display: flex;
  flex-direction: column;
  gap: var(--space-6);
  padding: var(--space-6);
  background: var(--color-panel);
  border: 1px solid var(--color-line);
  border-radius: var(--radius-md);
}

.health__header {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
}

.health__title {
  margin: 0;
  font-family: var(--font-display);
  font-size: 1.0625rem;
  font-weight: 600;
  letter-spacing: -0.01em;
}

.health__endpoint {
  margin: 0;
  font-family: var(--font-mono);
  font-size: 0.8125rem;
  color: var(--color-text-muted);
  overflow-wrap: anywhere;
}

.health__readout {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
}

.health__uptime {
  margin: 0;
  font-family: var(--font-mono);
  font-size: clamp(2.5rem, 8vw, 3.75rem);
  font-variant-numeric: tabular-nums;
  line-height: 1;
  color: var(--color-accent);
}

.health__uptime-label {
  margin: 0;
  font-size: 0.8125rem;
  color: var(--color-text-muted);
}

.health__status {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  margin: 0;
  font-size: 0.9375rem;
}

.health__dot {
  width: 0.5rem;
  height: 0.5rem;
  border-radius: 50%;
  background: var(--color-text-muted);
}

.health__status[data-state='checking'] .health__dot {
  background: var(--color-accent);
}

.health__status[data-state='ok'] .health__dot {
  background: var(--color-ok);
}

.health__status[data-state='error'] .health__dot {
  background: var(--color-fail);
}

.health__database {
  margin: 0;
  font-family: var(--font-mono);
  font-size: 0.8125rem;
  color: var(--color-text-muted);
}

.health__error {
  margin: 0;
  padding: var(--space-3);
  font-family: var(--font-mono);
  font-size: 0.8125rem;
  color: var(--color-fail);
  background: var(--color-ink);
  border-left: 2px solid var(--color-fail);
  border-radius: var(--radius-sm);
  overflow-wrap: anywhere;
}

.health__button {
  align-self: flex-start;
  padding: var(--space-2) var(--space-4);
  background: transparent;
  color: var(--color-text);
  border: 1px solid var(--color-line);
  border-radius: var(--radius-sm);
  cursor: pointer;
  transition: border-color 120ms ease, background-color 120ms ease;
}

.health__button:hover:not(:disabled) {
  border-color: var(--color-accent);
  background: var(--color-panel-raised);
}

.health__button:disabled {
  color: var(--color-text-muted);
  cursor: progress;
}
</style>
