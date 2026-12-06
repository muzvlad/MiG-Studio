<script setup lang="ts">
import HealthPanel from './modules/health/HealthPanel.vue';
</script>

<template>
  <div class="shell">
    <header class="shell__header">
      <p class="shell__mark">M&G Studio</p>
      <h1 class="shell__title">Производственный каркас запущен</h1>
      <p class="shell__lead">
        Это стартовый экран Foundation. Он показывает, что frontend собран и отвечает, и позволяет
        проверить доступность backend в одном клике.
      </p>
    </header>

    <main class="shell__main">
      <HealthPanel />
    </main>

    <footer class="shell__footer">
      <span>Foundation · этап 1 · workspace и toolchain base</span>
      <span class="shell__footer-note">Vue 3 · Vite · TypeScript</span>
    </footer>
  </div>
</template>

<style scoped>
.shell {
  display: flex;
  flex-direction: column;
  gap: var(--space-8);
  min-height: 100vh;
  max-width: 46rem;
  margin: 0 auto;
  padding: var(--space-12) var(--space-6) var(--space-8);
}

.shell__header {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  animation: shell-rise 320ms ease-out both;
}

.shell__mark {
  margin: 0;
  font-family: var(--font-display);
  font-size: 0.9375rem;
  font-weight: 600;
  letter-spacing: 0.02em;
  color: var(--color-accent);
}

.shell__title {
  margin: 0;
  font-family: var(--font-display);
  font-size: clamp(1.75rem, 5vw, 2.5rem);
  font-weight: 600;
  line-height: 1.1;
  letter-spacing: -0.02em;
  text-wrap: balance;
}

.shell__lead {
  margin: 0;
  max-width: 34rem;
  color: var(--color-text-muted);
  text-wrap: pretty;
}

.shell__main {
  animation: shell-rise 320ms 80ms ease-out both;
}

.shell__footer {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2) var(--space-6);
  margin-top: auto;
  padding-top: var(--space-4);
  border-top: 1px solid var(--color-line);
  font-size: 0.8125rem;
  color: var(--color-text-muted);
}

.shell__footer-note {
  font-family: var(--font-mono);
}

@keyframes shell-rise {
  from {
    opacity: 0;
    transform: translateY(6px);
  }

  to {
    opacity: 1;
    transform: none;
  }
}
</style>
