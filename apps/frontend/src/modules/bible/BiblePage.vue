<script setup lang="ts">
/**
 * Project Bible.
 *
 * Bible хранит художественные договорённости проекта: визуальный стиль, правила
 * сценария и метаданные. Секции редактируются как JSON: сервер проверяет
 * границу домена (ADR-035) и возвращает конкретное нарушение, которое
 * показывается пользователю без stack trace.
 */
import { computed, onMounted, ref, watch } from 'vue';
import type { BibleResponse } from '@mig-studio/contracts';

import { useStudioApi } from '../../shared/api/use-api';
import { useResource } from '../../shared/api/use-resource';
import { ApiError, toApiError } from '../../shared/api/errors';
import { useStudioStore } from '../../shared/state/studio';
import StateMessage from '../../shared/ui/StateMessage.vue';

const props = defineProps<{
  /** Идентификатор проекта из маршрута. */
  readonly projectId: string;
}>();

const api = useStudioApi();
const studio = useStudioStore();

const bible = useResource<BibleResponse>({
  loader: (signal) => api.getBible(props.projectId, signal),
});

const { state: bibleState, error: bibleError, data: bibleData } = bible;

type SectionKey = 'visualStyle' | 'scriptRules' | 'metadata';

const SECTION_TITLES: Readonly<Record<SectionKey, string>> = {
  visualStyle: 'Визуальный стиль',
  scriptRules: 'Правила сценария',
  metadata: 'Метаданные',
};

const drafts = ref<Record<SectionKey, string>>({
  visualStyle: '',
  scriptRules: '',
  metadata: '',
});

const activeSection = ref<SectionKey>('visualStyle');
const saving = ref<boolean>(false);
const saveError = ref<ApiError | null>(null);
const savedNotice = ref<string>('');

const sections = computed<readonly SectionKey[]>(() => ['visualStyle', 'scriptRules', 'metadata']);

/** Разбирает раздел Bible в JSON-объект. */
function parseSection(text: string): Record<string, unknown> {
  const trimmed = text.trim();
  if (trimmed === '') {
    return {};
  }

  const parsed: unknown = JSON.parse(trimmed);
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error('Секция Bible должна быть JSON-объектом.');
  }
  return parsed as Record<string, unknown>;
}

function fillDrafts(source: BibleResponse): void {
  drafts.value = {
    visualStyle: JSON.stringify(source.visualStyle, null, 2),
    scriptRules: JSON.stringify(source.scriptRules, null, 2),
    metadata: JSON.stringify(source.metadata, null, 2),
  };
}

async function saveSection(): Promise<void> {
  saving.value = true;
  saveError.value = null;
  savedNotice.value = '';

  try {
    const payload = parseSection(drafts.value[activeSection.value]);
    const updated = await api.updateBible(props.projectId, {
      [activeSection.value]: payload,
    });
    fillDrafts(updated);
    savedNotice.value = `Раздел «${SECTION_TITLES[activeSection.value]}» сохранён.`;
  } catch (error: unknown) {
    if (error instanceof SyntaxError) {
      saveError.value = new ApiError({
        code: 'VALIDATION_FAILED',
        message: error.message,
        status: 400,
      });
    } else {
      saveError.value = toApiError(error);
    }
  } finally {
    saving.value = false;
  }
}

function reload(): void {
  void bible.reload();
}

watch(
  () => bibleData.value,
  (value) => {
    if (value !== null) {
      fillDrafts(value);
    }
  },
);

onMounted(reload);
watch(() => props.projectId, reload);
</script>

<template>
  <section class="bible">
    <header class="bible__header">
      <h1 class="bible__title">Project Bible · {{ studio.selectedProject?.name ?? 'Проект' }}</h1>
      <p class="bible__lead">
        Bible — договорённости проекта: как выглядит и как звучит работа, по каким правилам пишется
        сценарий. Данные персонажей и технические параметры сюда не помещаются.
      </p>
    </header>

    <div class="studio-panel">
      <div class="studio-panel__header">
        <h2 class="studio-panel__title">Разделы Bible</h2>
        <button class="studio-button" type="button" @click="reload">Обновить</button>
      </div>

      <div class="studio-panel__body">
        <StateMessage
          v-if="bibleState === 'loading'"
          state="loading"
          title="Загружаю Bible"
          detail="Читаю договорённости проекта из backend."
        />
        <StateMessage
          v-else-if="bibleState === 'offline'"
          state="offline"
          title="Backend недоступен"
          detail="Запустите студию командой npm run dev и повторите попытку."
          :error="bibleError"
        />
        <StateMessage
          v-else-if="bibleState === 'error'"
          state="error"
          title="Не удалось загрузить Bible"
          :detail="bibleError?.message ?? ''"
          :error="bibleError"
        />

        <template v-else>
          <div class="bible__tabs" role="tablist" aria-label="Разделы Bible">
            <button
              v-for="section in sections"
              :key="section"
              class="bible__tab"
              type="button"
              role="tab"
              :aria-selected="activeSection === section"
              :data-active="activeSection === section"
              @click="activeSection = section"
            >
              {{ SECTION_TITLES[section] }}
            </button>
          </div>

          <form class="bible__form" @submit.prevent="saveSection">
            <label class="studio-field">
              <span class="studio-field__label">{{ SECTION_TITLES[activeSection] }} · JSON</span>
              <textarea
                v-model="drafts[activeSection]"
                class="studio-field__control bible__editor"
                rows="14"
                spellcheck="false"
                :disabled="saving"
              ></textarea>
              <span class="studio-field__hint">
                Секция принимает только JSON-объект: без массивов объектов, без коллекций
                персонажей и технических параметров.
              </span>
            </label>

            <div class="bible__actions">
              <button class="studio-button studio-button--primary" type="submit" :disabled="saving">
                {{ saving ? 'Сохраняю…' : 'Сохранить раздел' }}
              </button>
              <p v-if="savedNotice !== ''" class="bible__notice">{{ savedNotice }}</p>
            </div>

            <p v-if="saveError !== null" class="studio-error">
              {{ saveError.message }}
              <span class="studio-error__code">{{ saveError.code }}</span>
            </p>
          </form>
        </template>
      </div>
    </div>
  </section>
</template>

<style scoped>
.bible {
  display: flex;
  flex-direction: column;
  gap: var(--space-6);
  max-width: 72rem;
}

.bible__header {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.bible__title {
  margin: 0;
  font-family: var(--font-display);
  font-size: clamp(1.5rem, 3vw, 2rem);
  font-weight: 600;
  letter-spacing: -0.02em;
}

.bible__lead {
  margin: 0;
  max-width: 52rem;
  color: var(--color-text-muted);
}

.bible__tabs {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.bible__tab {
  padding: var(--space-2) var(--space-4);
  background: transparent;
  color: var(--color-text-muted);
  border: 1px solid var(--color-line);
  border-radius: var(--radius-sm);
  cursor: pointer;
}

.bible__tab[data-active='true'] {
  color: var(--color-accent);
  border-color: var(--color-accent);
}

.bible__form {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.bible__editor {
  min-height: 18rem;
}

.bible__actions {
  display: flex;
  align-items: center;
  gap: var(--space-4);
}

.bible__notice {
  margin: 0;
  font-size: 0.8125rem;
  color: var(--color-ok);
}
</style>
