<script setup lang="ts">
/**
 * Корневой компонент студии.
 *
 * Компонент только собирает каркас: маршруты и данные разделов живут в
 * feature-модулях, общее состояние — в сторе студии.
 *
 * Клиент API передаётся сюда из точки входа и регистрируется через
 * `provide`: инъекция работает только внутри `setup` (§5.3).
 */
import AppShell from './app/shell/AppShell.vue';
import { provideApiClient } from './shared/api/use-api';
import type { ApiClient } from './shared/api/client';

const props = defineProps<{
  /** Клиент API, созданный точкой входа. */
  readonly api: ApiClient;
}>();

provideApiClient(props.api);
</script>

<template>
  <AppShell />
</template>
