<script setup lang="ts">
/**
 * Каркас студии.
 *
 * Рабочее пространство производства: слева разделы, сверху контекст проекта и
 * состояние соединения. Каркас владеет только тем, что общее для всех
 * разделов; данные разделов живут в их feature-модулях (§5.2).
 */
import { computed, onMounted, watch } from 'vue';
import { RouterView, useRoute } from 'vue-router';

import ShellNavigation from './ShellNavigation.vue';
import { apiBaseUrl } from '../config';
import { useStudioApi } from '../../shared/api/use-api';
import { useStudioStore } from '../../shared/state/studio';

const studio = useStudioStore();
const api = useStudioApi();
const route = useRoute();

const connectionLabel = computed<string>(() => {
  switch (studio.connection) {
    case 'online':
      return 'Backend на связи';
    case 'offline':
      return 'Backend недоступен';
    case 'unknown':
      return 'Соединение не проверено';
  }
});

/** Заголовок текущего раздела: имя маршрута дополняет контекст проекта. */
const sectionTitle = computed<string>(() => {
  const name = route.name;
  if (name === undefined || typeof name !== 'string') {
    return 'M&G Studio';
  }
  return SECTION_TITLES[name] ?? 'M&G Studio';
});

const SECTION_TITLES: Readonly<Record<string, string>> = {
  dashboard: 'Обзор студии',
  projects: 'Проекты',
  bible: 'Project Bible',
  characters: 'Персонажи',
  episodes: 'Эпизоды',
  episode: 'Производство эпизода',
  canonical: 'Канонические материалы',
  jobs: 'Задачи',
  job: 'Задача',
  settings: 'Диагностика',
};

async function refreshProjects(): Promise<void> {
  try {
    studio.setProjects(await api.listProjects());
    studio.setHealth(await api.getHealth());
  } catch {
    studio.markOffline();
  }
}

onMounted(() => {
  void refreshProjects();
});

// Список проектов обновляется при смене раздела: новый проект должен появиться
// в переключателе без перезагрузки страницы.
watch(
  () => route.fullPath,
  () => {
    void refreshProjects();
  },
);
</script>

<template>
  <div class="studio">
    <header class="studio__header">
      <div class="studio__brand">
        <p class="studio__mark">M&G Studio</p>
        <p class="studio__section">{{ sectionTitle }}</p>
      </div>

      <div class="studio__context">
        <label class="studio__switcher">
          <span class="studio__switcher-label">Проект</span>
          <select
            class="studio__select"
            :value="studio.selectedProjectId ?? ''"
            @change="studio.selectProject(($event.target as HTMLSelectElement).value || null)"
          >
            <option value="">Проект не выбран</option>
            <option v-for="project in studio.projects" :key="project.id" :value="project.id">
              {{ project.name }}
            </option>
          </select>
        </label>

        <p class="studio__connection" :data-state="studio.connection" role="status" aria-live="polite">
          <span class="studio__dot" aria-hidden="true"></span>
          {{ connectionLabel }}
        </p>
      </div>
    </header>

    <div class="studio__body">
      <ShellNavigation />
      <main class="studio__main">
        <RouterView />
      </main>
    </div>

    <footer class="studio__footer">
      <span>Локальная студия производства · API {{ apiBaseUrl === '' ? 'same-origin' : apiBaseUrl }}</span>
      <span class="studio-mono">Foundation · этап 6</span>
    </footer>
  </div>
</template>

<style scoped>
.studio {
  display: grid;
  grid-template-rows: auto minmax(0, 1fr) auto;
  min-height: 100vh;
}

.studio__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-6);
  padding: var(--space-3) var(--space-6);
  background: var(--color-panel);
  border-bottom: 1px solid var(--color-line);
}

.studio__brand {
  display: flex;
  align-items: baseline;
  gap: var(--space-4);
}

.studio__mark {
  margin: 0;
  font-family: var(--font-display);
  font-size: 0.9375rem;
  font-weight: 600;
  letter-spacing: 0.02em;
  color: var(--color-accent);
}

.studio__section {
  margin: 0;
  font-size: 0.875rem;
  color: var(--color-text-muted);
}

.studio__context {
  display: flex;
  align-items: center;
  gap: var(--space-6);
}

.studio__switcher {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}

.studio__switcher-label {
  font-size: 0.75rem;
  color: var(--color-text-muted);
}

.studio__select {
  min-width: 14rem;
  padding: var(--space-1) var(--space-2);
  background: var(--color-ink);
  border: 1px solid var(--color-line);
  border-radius: var(--radius-sm);
}

.studio__connection {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  margin: 0;
  font-size: 0.8125rem;
  color: var(--color-text-muted);
  white-space: nowrap;
}

.studio__dot {
  width: 0.5rem;
  height: 0.5rem;
  border-radius: 50%;
  background: var(--color-text-muted);
}

.studio__connection[data-state='online'] .studio__dot {
  background: var(--color-ok);
}

.studio__connection[data-state='offline'] {
  color: var(--color-fail);
}

.studio__connection[data-state='offline'] .studio__dot {
  background: var(--color-fail);
}

.studio__body {
  display: grid;
  grid-template-columns: 15rem minmax(0, 1fr);
  min-height: 0;
}

.studio__main {
  min-width: 0;
  padding: var(--space-8) var(--space-6);
}

.studio__footer {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: var(--space-2) var(--space-6);
  padding: var(--space-3) var(--space-6);
  border-top: 1px solid var(--color-line);
  font-size: 0.75rem;
  color: var(--color-text-muted);
}

@media (max-width: 60rem) {
  .studio__body {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
