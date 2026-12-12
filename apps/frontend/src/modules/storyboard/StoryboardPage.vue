<script setup lang="ts">
/**
 * Сценарий и раскадровка эпизода.
 *
 * Страница показывает текстовый слой эпизода (сценарий, строки реплик и
 * действий) и производный лист кадров: сервер собирает раскадровку из сцен,
 * строк сценария и композиций, поэтому отдельного хранилища кадров нет.
 *
 * Реплики сценария переносятся в постановку сцены отдельной командой
 * «Синхронизировать с постановкой»: id реплики совпадает с id строки
 * сценария, поэтому уже сгенерированный голос не теряется.
 */
import { computed, onMounted, ref, watch } from 'vue';
import { RouterLink } from 'vue-router';
import type {
  CharacterResponse,
  EpisodeScriptResponse,
  LocationResponse,
  StoryboardLine,
  StoryboardResponse,
} from '@mig-studio/contracts';

import { useStudioApi } from '../../shared/api/use-api';
import { useResource } from '../../shared/api/use-resource';
import { ApiError, toApiError } from '../../shared/api/errors';
import { useStudioStore } from '../../shared/state/studio';
import StateMessage from '../../shared/ui/StateMessage.vue';
import StatusBadge from '../../shared/ui/StatusBadge.vue';

const props = defineProps<{
  /** Идентификатор проекта из маршрута. */
  readonly projectId: string;
  /** Идентификатор эпизода из маршрута. */
  readonly episodeId: string;
}>();

const api = useStudioApi();
const studio = useStudioStore();

const projectName = computed<string>(() => studio.selectedProject?.name ?? 'Проект');

/** Лист кадров вместе с активным сценарием. */
const board = useResource<StoryboardResponse>({
  loader: (signal) => api.getStoryboard(props.episodeId, signal),
  isEmpty: (value) => value.shots.length === 0,
});

const { state: boardState, error: boardError, data: boardData } = board;

/** Локации проекта: из них выбирается место действия кадра. */
const locations = useResource<LocationResponse[]>({
  loader: (signal) => api.listLocations(props.projectId, signal),
  isEmpty: (value) => value.length === 0,
});

const { data: locationsData } = locations;

/** Персонажи проекта: они произносят реплики сценария. */
const characters = useResource<CharacterResponse[]>({
  loader: (signal) => api.listCharacters(props.projectId, signal),
  isEmpty: (value) => value.length === 0,
});

const { data: charactersData } = characters;

const actionError = ref<ApiError | null>(null);
const actionNotice = ref<string>('');
const busy = ref<boolean>(false);

// --- Сценарий эпизода ---
const scriptTitle = ref<string>('');
const scriptLogline = ref<string>('');
const scriptSynopsis = ref<string>('');

const script = computed<EpisodeScriptResponse | null>(() => boardData.value?.script ?? null);
const scriptEditable = computed<boolean>(() => script.value?.status === 'draft');

/** Синхронизирует форму сценария с загруженной ревизией. */
function fillScriptForm(value: EpisodeScriptResponse | null): void {
  scriptTitle.value = value?.title ?? '';
  scriptLogline.value = value?.logline ?? '';
  scriptSynopsis.value = value?.synopsis ?? '';
}

watch(
  script,
  (value) => {
    fillScriptForm(value);
  },
  { immediate: true },
);

/**
 * Выполняет изменяющую операцию и обновляет лист кадров.
 *
 * Ошибка домена показывается рядом с действием: страница не теряет введённые
 * данные и позволяет повторить попытку.
 */
async function runAction(notice: string, action: () => Promise<void>): Promise<void> {
  busy.value = true;
  actionError.value = null;
  actionNotice.value = '';

  try {
    await action();
    actionNotice.value = notice;
  } catch (error: unknown) {
    actionError.value = toApiError(error);
  } finally {
    busy.value = false;
  }
}

/** Создаёт черновик сценария эпизода. */
async function createScript(): Promise<void> {
  const title = scriptTitle.value.trim();
  if (title === '') {
    actionError.value = new ApiError({
      code: 'VALIDATION_FAILED',
      message: 'Название сценария обязательно.',
      status: 400,
    });
    return;
  }

  await runAction('Черновик сценария создан.', async () => {
    await api.createEpisodeScript(props.episodeId, {
      title,
      logline: scriptLogline.value,
      synopsis: scriptSynopsis.value,
    });
    await board.reload();
  });
}

/** Сохраняет изменения сценария. */
async function saveScript(): Promise<void> {
  await runAction('Сценарий сохранён.', async () => {
    await api.updateEpisodeScript(props.episodeId, {
      title: scriptTitle.value.trim(),
      logline: scriptLogline.value,
      synopsis: scriptSynopsis.value,
    });
    await board.reload();
  });
}

/** Отправляет сценарий на проверку. */
async function submitScript(): Promise<void> {
  await runAction('Сценарий отправлен на проверку.', async () => {
    await api.submitEpisodeScript(props.episodeId);
    await board.reload();
  });
}

/** Утверждает сценарий. */
async function approveScript(): Promise<void> {
  await runAction('Сценарий утверждён.', async () => {
    await api.approveEpisodeScript(props.episodeId);
    await board.reload();
  });
}

/** Заводит новую ревизию сценария. */
async function createRevision(): Promise<void> {
  await runAction('Новая ревизия сценария создана.', async () => {
    await api.createEpisodeScript(props.episodeId, {
      title: scriptTitle.value.trim() === '' ? 'Новая ревизия' : scriptTitle.value.trim(),
      logline: scriptLogline.value,
      synopsis: scriptSynopsis.value,
    });
    await board.reload();
  });
}

// --- Строки сценария ---
const selectedSceneId = ref<string>('');

const selectedShot = computed(() => {
  const shots = boardData.value?.shots ?? [];
  return shots.find((shot) => shot.sceneId === selectedSceneId.value) ?? shots[0] ?? null;
});

watch(
  () => boardData.value?.shots.map((shot) => shot.sceneId).join(','),
  () => {
    const shots = boardData.value?.shots ?? [];
    if (shots.length === 0) {
      selectedSceneId.value = '';
      return;
    }
    if (!shots.some((shot) => shot.sceneId === selectedSceneId.value)) {
      selectedSceneId.value = shots[0]?.sceneId ?? '';
    }
  },
);

/** Строки выбранной сцены: сервер отдаёт их вместе с листом кадров. */
const selectedLines = computed<readonly StoryboardLine[]>(() => selectedShot.value?.lines ?? []);

const newLineKind = ref<'action' | 'dialogue'>('dialogue');
const newLineCharacterId = ref<string>('');
const newLineText = ref<string>('');

/** Добавляет строку сценария в выбранную сцену. */
async function addLine(): Promise<void> {
  const shot = selectedShot.value;
  const text = newLineText.value.trim();
  if (shot === null || text === '') {
    actionError.value = new ApiError({
      code: 'VALIDATION_FAILED',
      message: 'Текст строки обязателен.',
      status: 400,
    });
    return;
  }

  if (newLineKind.value === 'dialogue' && newLineCharacterId.value === '') {
    actionError.value = new ApiError({
      code: 'VALIDATION_FAILED',
      message: 'Для реплики нужен персонаж.',
      status: 400,
    });
    return;
  }

  await runAction('Строка сценария добавлена.', async () => {
    await api.createScriptLine(shot.sceneId, {
      kind: newLineKind.value,
      text,
      characterId: newLineKind.value === 'dialogue' ? newLineCharacterId.value : null,
    });
    newLineText.value = '';
    await board.reload();
  });
}

/** Удаляет строку сценария. */
async function removeLine(line: StoryboardLine): Promise<void> {
  const shot = selectedShot.value;
  if (shot === null) {
    return;
  }

  await runAction('Строка сценария удалена.', async () => {
    await api.deleteScriptLine(shot.sceneId, line.id);
    await board.reload();
  });
}

/** Поднимает строку на позицию выше. */
async function moveLine(line: StoryboardLine, offset: -1 | 1): Promise<void> {
  const shot = selectedShot.value;
  if (shot === null) {
    return;
  }

  const lines = [...selectedLines.value];
  const index = lines.findIndex((item) => item.id === line.id);
  const target = index + offset;
  if (index < 0 || target < 0 || target >= lines.length) {
    return;
  }

  const reordered = [...lines];
  const [moved] = reordered.splice(index, 1);
  if (moved === undefined) {
    return;
  }
  reordered.splice(target, 0, moved);

  await runAction('Порядок строк обновлён.', async () => {
    await api.reorderScriptLines(shot.sceneId, {
      lineIds: reordered.map((item) => item.id),
    });
    await board.reload();
  });
}

/** Переносит реплики сценария в постановку выбранной сцены. */
async function syncComposition(): Promise<void> {
  const shot = selectedShot.value;
  if (shot === null) {
    return;
  }

  await runAction('Реплики перенесены в постановку.', async () => {
    await api.syncSceneScript(shot.sceneId);
    await board.reload();
  });
}

/** Форматирует длительность в миллисекундах как секунды с сотыми. */
function formatDuration(durationMs: number): string {
  return `${(durationMs / 1000).toFixed(2)} с`;
}

/** Загружает лист кадров и справочники страницы. */
function reload(): void {
  void board.reload();
  void locations.reload();
  void characters.reload();
}

onMounted(reload);
watch(() => props.episodeId, reload);
</script>

<template>
  <section class="storyboard">
    <header class="storyboard__header">
      <p class="storyboard__context">
        <RouterLink class="storyboard__link" :to="`/projects/${projectId}/episodes/${episodeId}`">
          {{ projectName }} · производство эпизода
        </RouterLink>
      </p>
      <h1 class="storyboard__title">Сценарий и раскадровка</h1>
      <div class="storyboard__meta">
        <StatusBadge v-if="script !== null" :value="script.status" />
        <span class="studio-mono studio-muted">
          кадров: {{ boardData?.shots.length ?? 0 }} · хронометраж:
          {{ formatDuration(boardData?.totalDurationMs ?? 0) }}
        </span>
      </div>
    </header>

    <div class="studio-strip">
      <div class="studio-strip__step" data-state="done">
        <span class="studio-strip__caption">Сценарий</span>
        <span class="studio-strip__value">{{ script?.status ?? 'нет' }}</span>
      </div>
      <div
        class="studio-strip__step"
        :data-state="selectedShot === null ? 'idle' : 'active'"
      >
        <span class="studio-strip__caption">Кадр</span>
        <span class="studio-strip__value">
          {{ selectedShot === null ? 'не выбран' : `${selectedShot.number}. ${selectedShot.title}` }}
        </span>
      </div>
      <div
        class="studio-strip__step"
        :data-state="(boardData?.totalDurationMs ?? 0) > (boardData?.targetDurationMs ?? 0) ? 'active' : 'done'"
      >
        <span class="studio-strip__caption">Хронометраж</span>
        <span class="studio-strip__value">{{ formatDuration(boardData?.totalDurationMs ?? 0) }}</span>
      </div>
      <div class="studio-strip__step" data-state="idle">
        <span class="studio-strip__caption">Цель</span>
        <span class="studio-strip__value">{{ formatDuration(boardData?.targetDurationMs ?? 0) }}</span>
      </div>
    </div>

    <div class="studio-panel">
      <div class="studio-panel__header">
        <h2 class="studio-panel__title">Сценарий эпизода</h2>
        <div class="storyboard__actions">
          <button class="studio-button" type="button" @click="reload">Обновить</button>
          <button
            v-if="script === null"
            class="studio-button studio-button--primary"
            type="button"
            :disabled="busy"
            @click="createScript"
          >
            Создать сценарий
          </button>
          <button
            v-else-if="scriptEditable"
            class="studio-button studio-button--primary"
            type="button"
            :disabled="busy"
            @click="saveScript"
          >
            Сохранить
          </button>
          <button
            v-else
            class="studio-button studio-button--primary"
            type="button"
            :disabled="busy"
            @click="createRevision"
          >
            Новая ревизия
          </button>
        </div>
      </div>

      <div class="studio-panel__body">
        <StateMessage
          v-if="boardState === 'loading'"
          state="loading"
          title="Загружаю сценарий"
          detail="Читаю сценарий и лист кадров эпизода."
        />
        <StateMessage
          v-else-if="boardState === 'offline'"
          state="offline"
          title="Backend недоступен"
          detail="Запустите студию командой npm run dev и повторите попытку."
          :error="boardError"
        />
        <StateMessage
          v-else-if="boardState === 'error'"
          state="error"
          title="Не удалось загрузить сценарий"
          :detail="boardError?.message ?? ''"
          :error="boardError"
        />

        <form class="storyboard__form" @submit.prevent="script === null ? createScript() : saveScript()">
          <label class="studio-field">
            <span class="studio-field__label">Название</span>
            <input
              v-model="scriptTitle"
              class="studio-field__control"
              type="text"
              maxlength="200"
              placeholder="Название сценария"
              :disabled="script !== null && !scriptEditable"
            />
          </label>
          <label class="studio-field">
            <span class="studio-field__label">Логлайн</span>
            <input
              v-model="scriptLogline"
              class="studio-field__control"
              type="text"
              maxlength="2000"
              placeholder="О чём эпизод в одной строке"
              :disabled="script !== null && !scriptEditable"
            />
          </label>
          <label class="studio-field storyboard__field--wide">
            <span class="studio-field__label">Синопсис</span>
            <textarea
              v-model="scriptSynopsis"
              class="studio-field__control"
              rows="4"
              maxlength="20000"
              placeholder="Краткое содержание эпизода"
              :disabled="script !== null && !scriptEditable"
            />
          </label>
        </form>

        <div v-if="script !== null" class="storyboard__lifecycle">
          <button
            v-if="script.status === 'draft'"
            class="studio-button"
            type="button"
            :disabled="busy"
            @click="submitScript"
          >
            Отправить на проверку
          </button>
          <button
            v-if="script.status === 'pending_approval'"
            class="studio-button studio-button--primary"
            type="button"
            :disabled="busy"
            @click="approveScript"
          >
            Утвердить сценарий
          </button>
          <span class="studio-mono studio-muted">сцен в сценарии: {{ script.sceneCount }}</span>
        </div>

        <p v-if="actionError !== null" class="studio-error">
          {{ actionError.message }}
          <span class="studio-error__code">{{ actionError.code }}</span>
        </p>
        <p v-if="actionNotice !== ''" class="storyboard__notice">{{ actionNotice }}</p>
      </div>
    </div>

    <div class="studio-panel">
      <div class="studio-panel__header">
        <h2 class="studio-panel__title">Лист кадров</h2>
        <span class="studio-panel__note">
          Кадры собраны из сцен эпизода: тип, движение камеры, локация и хронометраж
        </span>
      </div>

      <div class="studio-panel__body">
        <StateMessage
          v-if="boardState === 'ready' && (boardData?.shots.length ?? 0) === 0"
          state="empty"
          title="Кадров пока нет"
          detail="Создайте сцены в производственной странице эпизода — они попадут в раскадровку."
        />

        <ul v-if="(boardData?.shots.length ?? 0) > 0" class="studio-sheet">
          <li
            v-for="shot in boardData?.shots ?? []"
            :key="shot.sceneId"
            class="studio-sheet__row"
            :class="{ 'studio-sheet__row--active': shot.sceneId === selectedShot?.sceneId }"
            @click="selectedSceneId = shot.sceneId"
          >
            <span class="studio-sheet__index">{{ String(shot.number).padStart(2, '0') }}</span>
            <div>
              <p class="studio-sheet__title">
                {{ shot.heading === null ? shot.title : shot.heading }}
              </p>
              <p class="studio-sheet__meta">
                {{ shot.shotType ?? 'тип не задан' }} · {{ shot.cameraMovement ?? 'камера не задана' }}
                · {{ shot.locationName ?? 'локация не задана' }}
              </p>
              <p class="studio-sheet__meta">
                {{ formatDuration(shot.startMs) }} → {{ formatDuration(shot.startMs + shot.durationMs) }}
                · реплики: {{ shot.lines.length }} · персонажи:
                {{ shot.characters.map((character) => character.name).join(', ') || '—' }}
              </p>
            </div>
            <div class="storyboard__row-actions">
              <span v-if="shot.overflowMs > 0" class="storyboard__overflow">
                перебор {{ formatDuration(shot.overflowMs) }}
              </span>
              <StatusBadge :value="script?.status ?? 'draft'" />
            </div>
          </li>
        </ul>
      </div>
    </div>

    <div v-if="selectedShot !== null" class="studio-panel">
      <div class="studio-panel__header">
        <h2 class="studio-panel__title">
          Строки сценария · кадр {{ selectedShot.number }}
        </h2>
        <button
          class="studio-button studio-button--primary"
          type="button"
          :disabled="busy"
          @click="syncComposition"
        >
          Синхронизировать с постановкой
        </button>
      </div>

      <div class="studio-panel__body">
        <StateMessage
          v-if="selectedLines.length === 0"
          state="empty"
          title="Строк пока нет"
          detail="Добавьте действие или реплику: строки сценария задают порядок говорящих."
        />

        <ul v-if="selectedLines.length > 0" class="studio-sheet">
          <li v-for="line in selectedLines" :key="line.id" class="studio-sheet__row">
            <span class="studio-sheet__index">{{ line.kind === 'dialogue' ? 'Р' : 'Д' }}</span>
            <div>
              <p class="studio-sheet__title">
                <template v-if="line.kind === 'dialogue'">{{ line.characterName }}: </template>
                {{ line.text }}
              </p>
              <p class="studio-sheet__meta">
                {{ line.kind === 'dialogue' ? 'реплика' : 'действие' }} · оценка
                {{ formatDuration(line.estimatedDurationMs) }}
              </p>
            </div>
            <div class="storyboard__row-actions">
              <button
                class="studio-button"
                type="button"
                :disabled="busy"
                @click="moveLine(line, -1)"
              >
                Выше
              </button>
              <button
                class="studio-button"
                type="button"
                :disabled="busy"
                @click="moveLine(line, 1)"
              >
                Ниже
              </button>
              <button
                class="studio-button studio-button--danger"
                type="button"
                :disabled="busy"
                @click="removeLine(line)"
              >
                Удалить
              </button>
            </div>
          </li>
        </ul>

        <form class="storyboard__form" @submit.prevent="addLine">
          <label class="studio-field">
            <span class="studio-field__label">Тип строки</span>
            <select v-model="newLineKind" class="studio-field__control">
              <option value="dialogue">Реплика</option>
              <option value="action">Действие</option>
            </select>
          </label>
          <label v-if="newLineKind === 'dialogue'" class="studio-field">
            <span class="studio-field__label">Персонаж</span>
            <select v-model="newLineCharacterId" class="studio-field__control">
              <option value="">Выберите персонажа</option>
              <option v-for="character in charactersData ?? []" :key="character.id" :value="character.id">
                {{ character.name }}
              </option>
            </select>
          </label>
          <label class="studio-field storyboard__field--wide">
            <span class="studio-field__label">Текст</span>
            <input
              v-model="newLineText"
              class="studio-field__control"
              type="text"
              maxlength="4000"
              placeholder="Текст реплики или действия"
            />
          </label>
          <button class="studio-button" type="submit" :disabled="busy">Добавить строку</button>
        </form>
      </div>
    </div>

    <div class="studio-panel">
      <div class="studio-panel__header">
        <h2 class="studio-panel__title">Локации проекта</h2>
        <RouterLink class="studio-button" :to="`/projects/${projectId}/locations`">
          Каталог локаций
        </RouterLink>
      </div>

      <div class="studio-panel__body">
        <StateMessage
          v-if="(locationsData?.length ?? 0) === 0"
          state="empty"
          title="Локаций пока нет"
          detail="Заведите места действия в каталоге локаций — они переиспользуются между эпизодами."
        />
        <ul v-else class="studio-sheet">
          <li v-for="location in locationsData ?? []" :key="location.id" class="studio-sheet__row">
            <span class="studio-sheet__index">Л</span>
            <div>
              <p class="studio-sheet__title">{{ location.name }}</p>
              <p class="studio-sheet__meta">
                {{ location.description === '' ? 'без описания' : location.description }}
              </p>
            </div>
            <StatusBadge :value="location.status" />
          </li>
        </ul>
      </div>
    </div>
  </section>
</template>

<style scoped>
.storyboard {
  display: flex;
  flex-direction: column;
  gap: var(--space-6);
  max-width: 72rem;
}

.storyboard__header {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.storyboard__context {
  margin: 0;
  font-size: 0.8125rem;
  color: var(--color-text-muted);
}

.storyboard__title {
  margin: 0;
  font-family: var(--font-display);
  font-size: clamp(1.5rem, 3vw, 2rem);
  font-weight: 600;
  letter-spacing: -0.02em;
}

.storyboard__meta {
  display: flex;
  align-items: center;
  gap: var(--space-3);
}

.storyboard__actions {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}

.storyboard__form {
  display: flex;
  align-items: flex-end;
  flex-wrap: wrap;
  gap: var(--space-3);
}

.storyboard__form .studio-field {
  flex: 1 1 18rem;
}

.storyboard__field--wide {
  flex-basis: 100%;
}

.storyboard__lifecycle {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-3);
  margin-top: var(--space-3);
}

.storyboard__row-actions {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}

.storyboard__overflow {
  font-family: var(--font-mono);
  font-size: 0.75rem;
  color: var(--color-fail);
}

.storyboard__notice {
  margin: var(--space-3) 0 0;
  font-size: 0.8125rem;
  color: var(--color-accent);
}

.storyboard__link {
  color: inherit;
  text-decoration: none;
}

.storyboard__link:hover {
  color: var(--color-accent);
  text-decoration: underline;
}
</style>
