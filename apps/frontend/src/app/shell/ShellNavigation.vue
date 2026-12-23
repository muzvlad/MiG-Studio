<script setup lang="ts">
/**
 * Навигация студии.
 *
 * Разделы разделены на постоянные (обзор, проекты, карантин, задачи,
 * диагностика) и контекстные (Bible, персонажи, анимация, эпизоды, локации,
 * генерация, материалы и канонические материалы выбранного проекта).
 * Контекстные пункты появляются только при выбранном проекте.
 */
import { computed } from 'vue';
import { RouterLink } from 'vue-router';

import { useStudioStore } from '../../shared/state/studio';

const studio = useStudioStore();

const projectId = computed<string | null>(() => studio.selectedProjectId);
const projectName = computed<string>(() => studio.selectedProject?.name ?? 'Проект не выбран');
</script>

<template>
  <nav class="nav" aria-label="Разделы студии">
    <ul class="nav__group">
      <li>
        <RouterLink class="nav__link" to="/">Обзор</RouterLink>
      </li>
      <li>
        <RouterLink class="nav__link" to="/projects">Проекты</RouterLink>
      </li>
      <li>
        <RouterLink class="nav__link" to="/quarantine">Карантин</RouterLink>
      </li>
      <li>
        <RouterLink class="nav__link" to="/jobs">Задачи</RouterLink>
      </li>
      <li>
        <RouterLink class="nav__link" to="/settings">Диагностика</RouterLink>
      </li>
    </ul>

    <p class="nav__caption">{{ projectName }}</p>

    <ul v-if="projectId !== null" class="nav__group">
      <li>
        <RouterLink class="nav__link" :to="`/projects/${projectId}/bible`">Project Bible</RouterLink>
      </li>
      <li>
        <RouterLink class="nav__link" :to="`/projects/${projectId}/characters`">Персонажи</RouterLink>
      </li>
      <li>
        <RouterLink class="nav__link" :to="`/projects/${projectId}/animation-clips`">
          Анимация
        </RouterLink>
      </li>
      <li>
        <RouterLink class="nav__link" :to="`/projects/${projectId}/episodes`">Эпизоды</RouterLink>
      </li>
      <li>
        <RouterLink class="nav__link" :to="`/projects/${projectId}/locations`">Локации</RouterLink>
      </li>
      <li>
        <RouterLink class="nav__link" :to="`/projects/${projectId}/generation`">Генерация</RouterLink>
      </li>
      <li>
        <RouterLink class="nav__link" :to="`/projects/${projectId}/animation-core-test`">Ядро анимации</RouterLink>
      </li>
      <li>
        <RouterLink class="nav__link" :to="`/projects/${projectId}/assets`">Материалы</RouterLink>
      </li>
      <li>
        <RouterLink class="nav__link" :to="`/projects/${projectId}/canonical`">Канонические</RouterLink>
      </li>
    </ul>

    <p v-else class="nav__hint">Выберите проект, чтобы открыть его разделы.</p>
  </nav>
</template>

<style scoped>
.nav {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  padding: var(--space-6) var(--space-4);
  background: var(--color-panel);
  border-right: 1px solid var(--color-line);
}

.nav__group {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  margin: 0;
  padding: 0;
  list-style: none;
}

.nav__link {
  display: block;
  padding: var(--space-2) var(--space-3);
  border-radius: var(--radius-sm);
  color: var(--color-text-muted);
  text-decoration: none;
  transition: background-color 120ms ease, color 120ms ease;
}

.nav__link:hover {
  background: var(--color-panel-raised);
  color: var(--color-text);
}

.nav__link.router-link-active {
  color: var(--color-accent);
  background: rgba(216, 163, 93, 0.1);
}

.nav__caption {
  margin: 0;
  font-size: 0.75rem;
  color: var(--color-text-muted);
  text-transform: none;
}

.nav__hint {
  margin: 0;
  font-size: 0.8125rem;
  color: var(--color-text-muted);
}
</style>
