<script setup lang="ts">
/**
 * Обзор студии.
 *
 * Экран показывает состояние текущего производства: проект, количество
 * эпизодов, последние изменения, задачи и статус инструментов. Данные
 * приходят одним агрегатом `GET /api/v1/dashboard`: интерфейс не сходит по
 * пяти ресурсам и не склеивает сводку у себя.
 */
import { computed, onMounted, watch } from 'vue';
import { RouterLink } from 'vue-router';
import type { DashboardResponse } from '@mig-studio/contracts';

import { useStudioApi } from '../../shared/api/use-api';
import { useResource } from '../../shared/api/use-resource';
import { useStudioStore } from '../../shared/state/studio';
import StateMessage from '../../shared/ui/StateMessage.vue';
import StatusBadge from '../../shared/ui/StatusBadge.vue';

const api = useStudioApi();
const studio = useStudioStore();

const projectId = computed<string | null>(() => studio.selectedProjectId);

const overview = useResource<DashboardResponse>({
  loader: (signal) => api.getDashboard(projectId.value, signal),
  isEmpty: (value) =>
    value.project === null && value.jobs.length === 0 && value.recentChanges.length === 0,
});

const { state: overviewState, error: overviewError, data: overviewData } = overview;

const toolStatusLabel = computed<Record<string, string>>(() => ({
  available: 'Доступен',
  unavailable: 'Недоступен',
  misconfigured: 'Неверная конфигурация',
  error: 'Ошибка проверки',
  not_checked: 'Не проверялся',
}));

function reload(): void {
  void overview.reload();
}

onMounted(reload);
watch(projectId, reload);
</script>

<template>
  <section class="overview">
    <header class="overview__header">
      <h1 class="overview__title">Обзор производства</h1>
      <p class="overview__lead">
        Состояние выбранного проекта: эпизоды, последние изменения, задачи и доступность
        инструментов. Данные читаются из backend, недоступность сервера отображается
        отдельным состоянием.
      </p>
    </header>

    <div v-if="projectId === null" class="studio-panel">
      <div class="studio-panel__body">
        <StateMessage
          state="empty"
          title="Проект не выбран"
          detail="Выберите проект в шапке студии или создайте первый проект, чтобы открыть производство."
        >
          <RouterLink class="studio-button studio-button--primary" to="/projects">К проектам</RouterLink>
        </StateMessage>
      </div>
    </div>

    <template v-else>
      <div class="studio-strip">
        <div class="studio-strip__step" data-state="active">
          <span class="studio-strip__caption">Проект</span>
          <span class="studio-strip__value">{{ overviewData?.project?.name ?? studio.contextLabel }}</span>
        </div>
        <div class="studio-strip__step" data-state="done">
          <span class="studio-strip__caption">Эпизоды</span>
          <span class="studio-strip__value studio-mono">{{ overviewData?.episodeCount ?? 0 }}</span>
        </div>
        <div class="studio-strip__step">
          <span class="studio-strip__caption">Задачи</span>
          <span class="studio-strip__value studio-mono">{{ overviewData?.jobs.length ?? 0 }}</span>
        </div>
        <div class="studio-strip__step">
          <span class="studio-strip__caption">Инструменты</span>
          <span class="studio-strip__value studio-mono">
            {{ overviewData?.toolStatus.length ?? 0 }}
          </span>
        </div>
      </div>

      <div class="studio-panel">
        <div class="studio-panel__header">
          <h2 class="studio-panel__title">Последние задачи</h2>
          <RouterLink class="studio-button" to="/jobs">Все задачи</RouterLink>
        </div>

        <div class="studio-panel__body">
          <StateMessage
            v-if="overviewState === 'loading'"
            state="loading"
            title="Загружаю обзор"
            detail="Читаю состояние производства из backend."
          />
          <StateMessage
            v-else-if="overviewState === 'offline'"
            state="offline"
            title="Backend недоступен"
            detail="Запустите студию командой npm run dev и повторите попытку."
            :error="overviewError"
          />
          <StateMessage
            v-else-if="overviewState === 'error'"
            state="error"
            title="Не удалось загрузить обзор"
            :detail="overviewError?.message ?? ''"
            :error="overviewError"
          />
          <StateMessage
            v-else-if="overviewState === 'empty'"
            state="empty"
            title="Производство ещё не началось"
            detail="Создайте эпизод и отправьте сцену в обработку — задачи появятся здесь."
          />
          <ul v-else class="studio-sheet">
            <li v-for="job in overviewData?.jobs ?? []" :key="job.id" class="studio-sheet__row">
              <span class="studio-sheet__index">#</span>
              <div>
                <p class="studio-sheet__title">
                  <RouterLink class="overview__link" :to="`/jobs/${job.id}`">{{ job.type }}</RouterLink>
                </p>
                <p class="studio-sheet__meta">
                  {{ job.errorCode ?? new Date(job.createdAt).toLocaleString() }}
                </p>
              </div>
              <StatusBadge :value="job.status" />
            </li>
          </ul>
        </div>
      </div>

      <div class="studio-panel">
        <div class="studio-panel__header">
          <h2 class="studio-panel__title">Последние изменения</h2>
        </div>

        <div class="studio-panel__body">
          <StateMessage
            v-if="(overviewData?.recentChanges.length ?? 0) === 0"
            state="empty"
            title="Изменений пока нет"
            detail="Журнал производства заполняется по мере работы с проектом."
          />
          <ul v-else class="studio-sheet">
            <li
              v-for="change in overviewData?.recentChanges ?? []"
              :key="change.id"
              class="studio-sheet__row"
            >
              <span class="studio-sheet__index">·</span>
              <div>
                <p class="studio-sheet__title">{{ change.summary }}</p>
                <p class="studio-sheet__meta">{{ change.action }}</p>
              </div>
              <span class="studio-sheet__meta">
                {{ new Date(change.createdAt).toLocaleString() }}
              </span>
            </li>
          </ul>
        </div>
      </div>

      <div class="studio-panel">
        <div class="studio-panel__header">
          <h2 class="studio-panel__title">Статус инструментов</h2>
          <RouterLink class="studio-button" to="/settings">К диагностике</RouterLink>
        </div>

        <div class="studio-panel__body">
          <StateMessage
            v-if="(overviewData?.toolStatus.length ?? 0) === 0"
            state="empty"
            title="Инструменты не зарегистрированы"
            detail="Зарегистрированные интеграции появятся здесь со своим статусом."
          />
          <ul v-else class="studio-sheet">
            <li
              v-for="tool in overviewData?.toolStatus ?? []"
              :key="tool.key"
              class="studio-sheet__row"
            >
              <span class="studio-sheet__index" :data-status="tool.status">
                {{ tool.status === 'available' ? 'OK' : '!' }}
              </span>
              <div>
                <p class="studio-sheet__title">{{ tool.displayName }}</p>
                <p class="studio-sheet__meta">
                  {{ toolStatusLabel[tool.status] ?? tool.status }}
                  <template v-if="tool.message"> · {{ tool.message }}</template>
                </p>
              </div>
              <span class="studio-sheet__meta">{{ tool.kind }}</span>
            </li>
          </ul>
        </div>
      </div>
    </template>
  </section>
</template>

<style scoped>
.overview {
  display: flex;
  flex-direction: column;
  gap: var(--space-6);
  max-width: 72rem;
}

.overview__header {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.overview__title {
  margin: 0;
  font-family: var(--font-display);
  font-size: clamp(1.5rem, 3vw, 2rem);
  font-weight: 600;
  letter-spacing: -0.02em;
}

.overview__lead {
  margin: 0;
  max-width: 52rem;
  color: var(--color-text-muted);
}

.overview__link {
  color: inherit;
  text-decoration: none;
}

.overview__link:hover {
  color: var(--color-accent);
  text-decoration: underline;
}
</style>
