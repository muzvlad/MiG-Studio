<script setup lang="ts">
/**
 * Библиотека анимационных клипов.
 *
 * Клип — переиспользуемое движение, адресуемое по семантическим ролям костей,
 * поэтому одна библиотека обслуживает и Мирона, и Геру. Экран позволяет
 * завести клип, описать его дорожки и ключевые кадры, провести клип через
 * утверждение и посмотреть движение на персонаже.
 *
 * Предпросмотр считает позу тем же кодом, что и worker при сборке кадра
 * (`packages/shared/src/animation.ts`): движение на экране и в готовом ролике
 * совпадает по построению.
 */
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { RouterLink } from 'vue-router';
import type {
  AnimationClipDocument,
  AnimationClipResponse,
  CharacterProfileDocument,
  CharacterProductionProfileResponse,
  CharacterResponse,
} from '@mig-studio/contracts';
import {
  applyCharacterTransform,
  applyPartAnimationOpacity,
  buildAnimationPose,
  computeRigState,
  degreesToRadians,
  evaluateAnimationClip,
  orderPartsByLayer,
} from '@mig-studio/shared';

import { useStudioApi } from '../../shared/api/use-api';
import { ApiError, CLIENT_ERROR_CODE, toApiError } from '../../shared/api/errors';
import StateMessage from '../../shared/ui/StateMessage.vue';
import StatusBadge from '../../shared/ui/StatusBadge.vue';

const props = defineProps<{
  /** Проект, в котором лежит библиотека клипов. */
  readonly projectId: string;
}>();

const api = useStudioApi();

/** Высота холста предпросмотра, пиксели. */
const PREVIEW_HEIGHT = 480;

/** Ширина квадратного холста до загрузки профиля, пиксели. */
const PREVIEW_FALLBACK_WIDTH = 480;

/** Частота кадров предпросмотра. */
const PREVIEW_FPS = 24;

/** Длительность одного кадра предпросмотра, миллисекунды. */
const FRAME_STEP_MS = 1000 / PREVIEW_FPS;

/** Ширина части персонажа в предпросмотре, доля холста. */
const PREVIEW_PART_WIDTH = 0.42;

/** Категории клипа: определяют, где клип используется по умолчанию. */
const CATEGORIES = ['idle', 'walk', 'run', 'talk', 'gesture', 'emotion', 'custom'] as const;

const clips = ref<AnimationClipResponse[]>([]);
const state = ref<'loading' | 'ready' | 'error' | 'offline'>('loading');
const loadError = ref<ApiError | null>(null);
const actionError = ref<ApiError | null>(null);
const actionNotice = ref<string>('');
const busy = ref<boolean>(false);

const selectedClipId = ref<string>('');
const draft = ref<AnimationClipDocument | null>(null);

const newName = ref<string>('');
const newCategory = ref<(typeof CATEGORIES)[number]>('gesture');

const characters = ref<CharacterResponse[]>([]);
const previewCharacterId = ref<string>('');
const previewProfile = ref<CharacterProfileDocument | null>(null);
const previewTimeMs = shallowRef<number>(0);
const previewFocus = shallowRef<string>('body');
const previewZoom = shallowRef<number>(1);
const playing = shallowRef<boolean>(false);
const canvas = ref<HTMLCanvasElement | null>(null);

const selectedClip = computed<AnimationClipResponse | null>(
  () => clips.value.find((clip) => clip.id === selectedClipId.value) ?? null,
);
const isDraft = computed<boolean>(() => selectedClip.value?.status === 'draft');
const previewRoles = computed<string[]>(() => {
  const document = previewProfile.value;
  if (document === null) {
    return [];
  }
  return Object.keys(document.boneRoles ?? {}).sort();
});

/** Размер холста повторяет пропорции производственного профиля. */
const previewCanvasWidth = computed<number>(() => {
  const document = previewProfile.value;
  if (document === null) {
    return PREVIEW_FALLBACK_WIDTH;
  }
  return Math.max(
    1,
    Math.round((PREVIEW_HEIGHT * document.canvas.width) / document.canvas.height),
  );
});

/** Доступные точки фокуса: тело, лицо и контрольные суставы. */
const previewFocusOptions = computed<readonly { value: string; label: string }[]>(() => {
  const roles = new Set(previewRoles.value);
  return [
    { value: 'body', label: 'Всё тело' },
    { value: 'head', label: 'Лицо' },
    { value: 'arm_l', label: 'Левое плечо' },
    { value: 'arm_l_forearm', label: 'Левый локоть' },
    { value: 'arm_l_hand', label: 'Левое запястье' },
    { value: 'arm_r', label: 'Правое плечо' },
    { value: 'arm_r_forearm', label: 'Правый локоть' },
    { value: 'leg_l', label: 'Левое бедро' },
    { value: 'leg_l_lower', label: 'Левое колено' },
    { value: 'leg_l_foot', label: 'Левый голеностоп' },
    { value: 'leg_r', label: 'Правое бедро' },
    { value: 'leg_r_lower', label: 'Правое колено' },
    { value: 'leg_r_foot', label: 'Правый голеностоп' },
  ].filter((option) => option.value === 'body' || roles.has(option.value));
});

/** Высота холста предпросмотра, пиксели. */
const previewCanvasHeight = PREVIEW_HEIGHT;

/** Текущая точка фокуса в нормализованных координатах холста. */
const previewFocusPoint = computed<{ x: number; y: number }>(() => {
  const document = previewProfile.value;
  if (document === null || previewFocus.value === 'body') {
    return { x: 0.5, y: 0.5 };
  }

  const clip = draft.value;
  const rig = clip === null
    ? computeRigState(document, null)
    : computeRigState(
      document,
      buildAnimationPose(document, evaluateAnimationClip(clip, previewTimeMs.value)),
    );
  const boneId = document.boneRoles?.[previewFocus.value];
  const state = boneId === undefined ? undefined : rig.bones.get(boneId);
  return { x: state?.x ?? 0.5, y: state?.y ?? 0.5 };
});

/** Загружает библиотеку клипов. */
async function loadClips(): Promise<void> {
  state.value = 'loading';
  loadError.value = null;

  try {
    clips.value = await api.listAnimationClips(props.projectId);
    state.value = 'ready';

    if (selectedClipId.value === '') {
      const first = clips.value[0];
      selectedClipId.value = first?.id ?? '';
      draft.value = first === undefined ? null : cloneDocument(first.document);
    }
  } catch (error: unknown) {
    const apiError = toApiError(error);
    loadError.value = apiError;
    state.value = apiError.code === 'BACKEND_UNAVAILABLE' ? 'offline' : 'error';
  }
}

/** Загружает список персонажей проекта для предпросмотра. */
async function loadCharacters(): Promise<void> {
  try {
    characters.value = await api.listCharacters(props.projectId);
  } catch (error: unknown) {
    actionError.value = toApiError(error);
  }
}

/** Копирует документ: рабочая копия не должна делить объекты с сервером. */
function cloneDocument(value: AnimationClipDocument): AnimationClipDocument {
  return JSON.parse(JSON.stringify(value)) as AnimationClipDocument;
}

/** Выбирает клип и готовит рабочую копию документа. */
function selectClip(clipId: string): void {
  selectedClipId.value = clipId;
  const clip = clips.value.find((item) => item.id === clipId) ?? null;
  draft.value = clip === null ? null : cloneDocument(clip.document);
  previewTimeMs.value = 0;
}

/** Создаёт черновик клипа с пустым документом. */
async function createClip(): Promise<void> {
  const name = newName.value.trim();
  if (name === '') {
    actionError.value = new ApiError({
      code: CLIENT_ERROR_CODE,
      message: 'Имя клипа не может быть пустым.',
      status: 422,
    });
    return;
  }

  await runAction('Черновик клипа создан.', async () => {
    const created = await api.createAnimationClip(props.projectId, {
      name,
      category: newCategory.value,
      document: createEmptyDocument(),
    });
    await loadClips();
    selectClip(created.id);
    newName.value = '';
  });
}

/** Пустой документ клипа: одна дорожка персонажа и один ключевой кадр. */
function createEmptyDocument(): AnimationClipDocument {
  return {
    version: 1,
    durationMs: 2000,
    loop: true,
    tracks: [
      {
        target: 'character',
        keyframes: [
          {
            timeMs: 0,
            rotation: 0,
            offsetX: 0,
            offsetY: 0,
            scale: 1,
            opacity: 1,
            interpolation: 'linear',
          },
        ],
      },
    ],
  };
}

/** Сохраняет документ черновика. */
async function saveClip(): Promise<void> {
  const clip = selectedClip.value;
  const document = draft.value;
  if (clip === null || document === null) {
    return;
  }

  await runAction('Документ клипа сохранён.', async () => {
    await api.updateAnimationClip(props.projectId, clip.id, document);
    await loadClips();
    selectClip(clip.id);
  });
}

/** Отправляет клип на проверку. */
async function submitClip(): Promise<void> {
  const clip = selectedClip.value;
  if (clip === null) {
    return;
  }

  await runAction('Клип отправлен на проверку.', async () => {
    await api.submitAnimationClip(props.projectId, clip.id);
    await loadClips();
  });
}

/** Утверждает клип. */
async function approveClip(): Promise<void> {
  const clip = selectedClip.value;
  if (clip === null) {
    return;
  }

  await runAction('Клип утверждён.', async () => {
    await api.approveAnimationClip(props.projectId, clip.id);
    await loadClips();
  });
}

/** Архивирует клип. */
async function archiveClip(): Promise<void> {
  const clip = selectedClip.value;
  if (clip === null) {
    return;
  }

  await runAction('Клип архивирован.', async () => {
    await api.archiveAnimationClip(props.projectId, clip.id);
    await loadClips();
  });
}

/** Выполняет доменное действие и показывает его результат. */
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

// --- Работа с документом ---

/** Добавляет дорожку персонажа или кости. */
function addTrack(): void {
  const document = draft.value;
  if (document === null) {
    return;
  }

  draft.value = {
    ...document,
    tracks: [
      ...document.tracks,
      {
        target: 'bone',
        role: previewRoles.value[0] ?? '',
        keyframes: [
          {
            timeMs: 0,
            rotation: 0,
            offsetX: 0,
            offsetY: 0,
            scale: 1,
            opacity: 1,
            interpolation: 'linear',
          },
        ],
      },
    ],
  };
}

/** Удаляет дорожку клипа. */
function removeTrack(index: number): void {
  const document = draft.value;
  if (document === null) {
    return;
  }

  draft.value = {
    ...document,
    tracks: document.tracks.filter((_, position) => position !== index),
  };
}

/** Добавляет ключевой кадр в конец дорожки. */
function addKeyframe(trackIndex: number): void {
  const document = draft.value;
  if (document === null) {
    return;
  }

  const tracks = document.tracks.map((track, index) => {
    if (index !== trackIndex) {
      return track;
    }

    const last = track.keyframes[track.keyframes.length - 1];
    const timeMs = Math.min(document.durationMs, (last?.timeMs ?? 0) + 500);

    return {
      ...track,
      keyframes: [
        ...track.keyframes,
        {
          timeMs,
          rotation: 0,
          offsetX: 0,
          offsetY: 0,
          scale: 1,
          opacity: 1,
          interpolation: 'linear' as const,
        },
      ],
    };
  });

  draft.value = { ...document, tracks };
}

/** Удаляет ключевой кадр дорожки. */
function removeKeyframe(trackIndex: number, keyframeIndex: number): void {
  const document = draft.value;
  if (document === null) {
    return;
  }

  const tracks = document.tracks.map((track, index) =>
    index === trackIndex
      ? {
          ...track,
          keyframes: track.keyframes.filter((_, position) => position !== keyframeIndex),
        }
      : track,
  );

  draft.value = { ...document, tracks };
}

/** Заменяет дорожку на заданную: поля документа редактируются по месту. */
function patchTrack(trackIndex: number, patch: Partial<AnimationClipDocument['tracks'][number]>): void {
  const document = draft.value;
  if (document === null) {
    return;
  }

  const tracks = document.tracks.map((track, index) =>
    index === trackIndex ? { ...track, ...patch } : track,
  );

  draft.value = { ...document, tracks };
}

// --- Предпросмотр ---

const imageCache = new Map<string, HTMLImageElement>();

/** Загружает изображение части и возвращает готовое или `null`. */
function loadImage(assetId: string): HTMLImageElement | null {
  const cached = imageCache.get(assetId);
  if (cached !== undefined) {
    return cached.complete && cached.naturalWidth > 0 ? cached : null;
  }

  if (typeof Image === 'undefined') {
    return null;
  }

  const image = new Image();
  image.addEventListener('load', () => {
    drawPreview();
  });
  image.src = `/api/v1/assets/${encodeURIComponent(assetId)}/content`;
  imageCache.set(assetId, image);
  return null;
}

/**
 * Рисует персонажа с применённым клипом.
 *
 * Поза собирается из рига и дельты клипа: кости, которых клип не касается,
 * сохраняют собственные значения.
 */
function drawPreview(): void {
  const element = canvas.value;
  const document = previewProfile.value;
  const clip = draft.value;
  if (element === null || document === null || clip === null) {
    return;
  }

  const context = element.getContext('2d');
  if (context === null) {
    return;
  }

  const width = element.width;
  const height = element.height;
  context.clearRect(0, 0, width, height);
  context.fillStyle = '#141821';
  context.fillRect(0, 0, width, height);

  const animation = evaluateAnimationClip(clip, previewTimeMs.value);
  const pose = buildAnimationPose(document, animation);
  const state = applyPartAnimationOpacity(
    applyCharacterTransform(
      computeRigState(document, pose),
      animation.character,
      document.canvas,
    ),
    animation.parts,
  );
  const partsById = new Map(document.parts.map((part) => [part.id, part]));
  const focus = previewFocusPoint.value;

  context.save();
  context.translate(width / 2, height / 2);
  context.scale(previewZoom.value, previewZoom.value);
  context.translate(-focus.x * width, -focus.y * height);

  for (const partState of orderPartsByLayer(document, state.parts)) {
    const part = partsById.get(partState.id);
    if (part === undefined || part.assetId === '') {
      continue;
    }

    const image = loadImage(part.assetId);
    if (image === null) {
      continue;
    }

    const drawWidth = width * PREVIEW_PART_WIDTH * partState.scale;
    const drawHeight = drawWidth * (image.naturalHeight / Math.max(1, image.naturalWidth));

    context.save();
    context.globalAlpha = partState.opacity;
    context.translate(partState.x * width, partState.y * height);
    context.rotate(degreesToRadians(partState.angle));
    context.drawImage(
      image,
      -partState.pivotX * drawWidth,
      -partState.pivotY * drawHeight,
      drawWidth,
      drawHeight,
    );
    context.restore();
  }

  context.restore();
}

/** Загружает утверждённый профиль выбранного персонажа. */
async function loadPreviewProfile(): Promise<void> {
  if (previewCharacterId.value === '') {
    previewProfile.value = null;
    return;
  }

  try {
    const response: CharacterProductionProfileResponse = await api.getCharacterProductionProfile(
      previewCharacterId.value,
    );
    const approved = response.versions.find((version) => version.status === 'approved');
    previewProfile.value = approved?.document ?? null;
  } catch (error: unknown) {
    previewProfile.value = null;
    actionError.value = toApiError(error);
  }
}

/** Проигрывает клип по времени: предпросмотр показывает то же, что увидит зритель. */
let animationFrame: number | null = null;
let lastTimestamp: number | null = null;

function tick(timestamp: number): void {
  const clip = draft.value;
  if (!playing.value || clip === null) {
    return;
  }

  if (lastTimestamp !== null) {
    previewTimeMs.value = Math.min(clip.durationMs, previewTimeMs.value + (timestamp - lastTimestamp));
    if (previewTimeMs.value >= clip.durationMs) {
      if (clip.loop) {
        previewTimeMs.value = 0;
      } else {
        previewTimeMs.value = clip.durationMs;
        playing.value = false;
        lastTimestamp = null;
        drawPreview();
        animationFrame = null;
        return;
      }
    }
  }
  lastTimestamp = timestamp;
  drawPreview();
  animationFrame = requestAnimationFrame(tick);
}

/** Останавливает воспроизведение на выбранном кадре. */
function pausePreview(): void {
  playing.value = false;
  lastTimestamp = null;
  if (animationFrame !== null) {
    cancelAnimationFrame(animationFrame);
    animationFrame = null;
  }
}

/** Переключает воспроизведение предпросмотра. */
function togglePlaying(): void {
  if (playing.value) {
    pausePreview();
    return;
  }

  playing.value = true;
  lastTimestamp = null;
  animationFrame = requestAnimationFrame(tick);
}

/** Переходит на соседний кадр клипа. */
function stepPreviewFrame(direction: -1 | 1): void {
  const clip = draft.value;
  if (clip === null) {
    return;
  }

  pausePreview();
  const frame = Math.round(previewTimeMs.value / FRAME_STEP_MS) + direction;
  previewTimeMs.value = Math.min(
    clip.durationMs,
    Math.max(0, frame * FRAME_STEP_MS),
  );
}

/** Возвращает камеру к полному телу. */
function resetPreviewCamera(): void {
  previewFocus.value = 'body';
  previewZoom.value = 1;
}

watch(() => props.projectId, () => void loadClips());
watch(() => previewCharacterId.value, () => void loadPreviewProfile());
watch(
  () =>
    [
      draft.value,
      previewProfile.value,
      previewTimeMs.value,
      previewFocus.value,
      previewZoom.value,
    ] as const,
  () => drawPreview(),
  { deep: true },
);

onMounted(() => {
  void loadClips();
  void loadCharacters();
});

onBeforeUnmount(() => {
  if (animationFrame !== null) {
    cancelAnimationFrame(animationFrame);
    animationFrame = null;
  }
});
</script>

<template>
  <section class="clips">
    <header class="clips__header">
      <h1 class="clips__title">Анимационная библиотека</h1>
      <p class="clips__lead">
        Клип — переиспользуемое движение персонажа: дорожки адресуют кости по
        семантическим ролям, поэтому один клип работает и у Мирона, и у Геры.
        Утверждённый клип неизменен — исправление создаёт новый.
      </p>
      <RouterLink
        class="clips__back"
        :to="{ name: 'characters', params: { projectId: props.projectId } }"
      >
        К персонажам
      </RouterLink>
    </header>

    <StateMessage
      v-if="state === 'loading'"
      state="loading"
      title="Загружаю библиотеку клипов"
      detail="Читаю клипы проекта и их жизненный цикл."
    />
    <StateMessage
      v-else-if="state === 'offline'"
      state="offline"
      title="Backend недоступен"
      detail="Запустите студию командой npm run dev и повторите попытку."
      :error="loadError"
    />
    <StateMessage
      v-else-if="state === 'error'"
      state="error"
      title="Не удалось загрузить библиотеку клипов"
      :detail="loadError?.message ?? ''"
      :error="loadError"
    />

    <div v-else class="clips__panels">
      <div class="studio-panel">
        <div class="studio-panel__header">
          <h2 class="studio-panel__title">Клипы проекта</h2>
          <span class="studio-panel__note">всего: {{ clips.length }}</span>
        </div>

        <div class="studio-panel__body">
          <p v-if="actionError !== null" class="studio-error">
            {{ actionError.message }}
            <span class="studio-error__code">{{ actionError.code }}</span>
          </p>
          <p v-if="actionNotice !== ''" class="studio-notice">{{ actionNotice }}</p>

          <div class="clips__create">
            <label class="studio-field">
              <span class="studio-field__label">Имя клипа</span>
              <input
                v-model="newName"
                class="studio-input"
                type="text"
                maxlength="120"
                placeholder="Например: машет правой рукой"
              />
            </label>
            <label class="studio-field">
              <span class="studio-field__label">Категория</span>
              <select v-model="newCategory" class="studio-input">
                <option v-for="category in CATEGORIES" :key="category" :value="category">
                  {{ category }}
                </option>
              </select>
            </label>
            <button
              class="studio-button studio-button--primary"
              type="button"
              :disabled="busy"
              @click="createClip"
            >
              Создать черновик
            </button>
          </div>

          <StateMessage
            v-if="clips.length === 0"
            state="empty"
            title="Клипов пока нет"
            detail="Создайте первый черновик: в нём появятся дорожки и ключевые кадры."
          />

          <ul v-else class="studio-sheet">
            <li
              v-for="clip in clips"
              :key="clip.id"
              class="studio-sheet__row"
              :class="{ 'studio-sheet__row--active': clip.id === selectedClipId }"
            >
              <div>
                <p class="studio-sheet__title">{{ clip.name }}</p>
                <p class="studio-muted">
                  {{ clip.category }} · {{ clip.document.tracks.length }} дорожек ·
                  {{ clip.durationMs }} мс
                </p>
              </div>
              <div class="clips__row-meta">
                <StatusBadge :value="clip.status" />
                <button
                  class="studio-button"
                  type="button"
                  :disabled="busy"
                  @click="selectClip(clip.id)"
                >
                  Открыть
                </button>
              </div>
            </li>
          </ul>
        </div>
      </div>

      <div v-if="selectedClip !== null && draft !== null" class="studio-panel">
        <div class="studio-panel__header">
          <h2 class="studio-panel__title">Документ клипа</h2>
          <div class="clips__actions">
            <button
              v-if="isDraft"
              class="studio-button studio-button--primary"
              type="button"
              :disabled="busy"
              @click="saveClip"
            >
              Сохранить
            </button>
            <button
              v-if="selectedClip.status === 'draft'"
              class="studio-button"
              type="button"
              :disabled="busy"
              @click="submitClip"
            >
              На проверку
            </button>
            <button
              v-if="selectedClip.status === 'pending_approval'"
              class="studio-button"
              type="button"
              :disabled="busy"
              @click="approveClip"
            >
              Утвердить
            </button>
            <button
              v-if="selectedClip.status !== 'archived'"
              class="studio-button studio-button--danger"
              type="button"
              :disabled="busy"
              @click="archiveClip"
            >
              Архивировать
            </button>
          </div>
        </div>

        <div class="studio-panel__body">
          <div class="clips__params">
            <label class="studio-field">
              <span class="studio-field__label">Длительность, мс</span>
              <input
                v-model.number="draft.durationMs"
                class="studio-input"
                type="number"
                min="100"
                max="600000"
                step="100"
                :disabled="!isDraft"
              />
            </label>
            <label class="studio-field clips__loop">
              <span class="studio-field__label">Зацикливание</span>
              <input
                v-model="draft.loop"
                type="checkbox"
                :disabled="!isDraft"
              />
            </label>
          </div>

          <article
            v-for="(track, trackIndex) in draft.tracks"
            :key="trackIndex"
            class="clips__track"
          >
            <header class="clips__track-header">
              <select
                class="studio-input clips__track-target"
                :value="track.target"
                :disabled="!isDraft"
                @change="patchTrack(trackIndex, { target: ($event.target as HTMLSelectElement).value as 'character' | 'bone' })"
              >
                <option value="character">весь персонаж</option>
                <option value="bone">кость по роли</option>
              </select>
              <input
                v-if="track.target === 'bone'"
                class="studio-input"
                type="text"
                list="clip-roles"
                placeholder="роль кости"
                :value="track.role ?? ''"
                :disabled="!isDraft"
                @input="patchTrack(trackIndex, { role: ($event.target as HTMLInputElement).value })"
              />
              <button
                class="studio-button"
                type="button"
                :disabled="!isDraft"
                @click="addKeyframe(trackIndex)"
              >
                Ключевой кадр
              </button>
              <button
                class="studio-button studio-button--danger"
                type="button"
                :disabled="!isDraft"
                @click="removeTrack(trackIndex)"
              >
                Удалить дорожку
              </button>
            </header>

            <div class="clips__keyframes">
              <div
                v-for="(keyframe, keyframeIndex) in track.keyframes"
                :key="keyframeIndex"
                class="clips__keyframe"
              >
                <label class="studio-field">
                  <span class="studio-field__label">время, мс</span>
                  <input
                    v-model.number="keyframe.timeMs"
                    class="studio-input"
                    type="number"
                    min="0"
                    :max="draft.durationMs"
                    step="50"
                    :disabled="!isDraft"
                  />
                </label>
                <label class="studio-field">
                  <span class="studio-field__label">поворот, °</span>
                  <input
                    v-model.number="keyframe.rotation"
                    class="studio-input"
                    type="number"
                    step="1"
                    :disabled="!isDraft"
                  />
                </label>
                <label class="studio-field">
                  <span class="studio-field__label">сдвиг X</span>
                  <input
                    v-model.number="keyframe.offsetX"
                    class="studio-input"
                    type="number"
                    step="0.01"
                    :disabled="!isDraft"
                  />
                </label>
                <label class="studio-field">
                  <span class="studio-field__label">сдвиг Y</span>
                  <input
                    v-model.number="keyframe.offsetY"
                    class="studio-input"
                    type="number"
                    step="0.01"
                    :disabled="!isDraft"
                  />
                </label>
                <label class="studio-field">
                  <span class="studio-field__label">масштаб</span>
                  <input
                    v-model.number="keyframe.scale"
                    class="studio-input"
                    type="number"
                    min="0.01"
                    step="0.05"
                    :disabled="!isDraft"
                  />
                </label>
                <label class="studio-field">
                  <span class="studio-field__label">интерполяция</span>
                  <select
                    v-model="keyframe.interpolation"
                    class="studio-input"
                    :disabled="!isDraft"
                  >
                    <option value="linear">linear</option>
                    <option value="step">step</option>
                  </select>
                </label>
                <button
                  class="studio-button studio-button--danger"
                  type="button"
                  :disabled="!isDraft"
                  @click="removeKeyframe(trackIndex, keyframeIndex)"
                >
                  Удалить
                </button>
              </div>
            </div>
          </article>

          <button class="studio-button" type="button" :disabled="!isDraft" @click="addTrack">
            Добавить дорожку
          </button>
        </div>
      </div>

      <div class="studio-panel">
        <div class="studio-panel__header">
          <h2 class="studio-panel__title">Предпросмотр</h2>
          <div class="clips__actions">
            <select v-model="previewCharacterId" class="studio-input clips__character">
              <option value="">персонаж не выбран</option>
              <option v-for="character in characters" :key="character.id" :value="character.id">
                {{ character.name }}
              </option>
            </select>
            <button class="studio-button" type="button" @click="togglePlaying">
              {{ playing ? 'Пауза' : 'Играть' }}
            </button>
          </div>
        </div>

        <div class="studio-panel__body">
          <p class="studio-muted">
            Поза считается тем же кодом, что и кадр в ролике. Нужен персонаж с
            утверждённым производственным профилем: клип адресует кости по ролям.
          </p>
          <p v-if="previewProfile === null" class="studio-muted">
            Выберите персонажа с утверждённым профилем, чтобы увидеть движение.
          </p>
          <div class="clips__preview-controls">
            <label class="studio-field">
              <span class="studio-field__label">Фокус</span>
              <select v-model="previewFocus" class="studio-input">
                <option
                  v-for="option in previewFocusOptions"
                  :key="option.value"
                  :value="option.value"
                >
                  {{ option.label }}
                </option>
              </select>
            </label>
            <label class="studio-field">
              <span class="studio-field__label">
                Приближение: {{ previewZoom.toFixed(1) }}×
              </span>
              <input
                v-model.number="previewZoom"
                type="range"
                min="1"
                max="5"
                step="0.1"
                data-testid="preview-zoom"
              />
            </label>
            <button class="studio-button" type="button" @click="resetPreviewCamera">
              Всё тело
            </button>
          </div>
          <canvas
            ref="canvas"
            class="clips__canvas"
            data-testid="animation-canvas"
            :width="previewCanvasWidth"
            :height="previewCanvasHeight"
          />
          <div class="clips__frame-controls">
            <button
              class="studio-button"
              type="button"
              aria-label="Предыдущий кадр"
              @click="stepPreviewFrame(-1)"
            >
              Назад
            </button>
            <label class="studio-field clips__timeline">
              <span class="studio-field__label">
                Время клипа: {{ Math.round(previewTimeMs) }} мс
              </span>
              <input
                v-model.number="previewTimeMs"
                type="range"
                min="0"
                :max="draft?.durationMs ?? 2000"
                :step="FRAME_STEP_MS"
                @input="pausePreview"
                data-testid="preview-timeline"
              />
            </label>
            <button
              class="studio-button"
              type="button"
              aria-label="Следующий кадр"
              @click="stepPreviewFrame(1)"
            >
              Вперёд
            </button>
          </div>
          <datalist id="clip-roles">
            <option v-for="role in previewRoles" :key="role" :value="role" />
          </datalist>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.clips {
  display: flex;
  flex-direction: column;
  gap: var(--space-6);
}

.clips__header {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.clips__title {
  margin: 0;
  font-family: var(--font-display);
  font-size: 1.5rem;
  font-weight: 600;
  letter-spacing: -0.02em;
}

.clips__lead {
  margin: 0;
  max-width: 68ch;
  color: var(--color-text-muted);
  font-size: 0.9375rem;
  line-height: 1.55;
}

.clips__back {
  align-self: flex-start;
  color: var(--color-accent);
  font-size: 0.875rem;
}

.clips__panels {
  display: flex;
  flex-direction: column;
  gap: var(--space-6);
}

.clips__create {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 10rem auto;
  align-items: end;
  gap: var(--space-4);
}

.clips__actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.clips__row-meta {
  display: flex;
  align-items: center;
  gap: var(--space-3);
}

.clips__params {
  display: grid;
  grid-template-columns: 12rem 10rem;
  gap: var(--space-4);
}

.clips__loop {
  justify-content: center;
}

.clips__track {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  padding: var(--space-4);
  background: var(--color-panel-raised);
  border: 1px solid var(--color-line);
  border-radius: var(--radius-sm);
}

.clips__track-header {
  display: grid;
  grid-template-columns: 12rem minmax(0, 1fr) auto auto;
  align-items: end;
  gap: var(--space-3);
}

.clips__keyframes {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.clips__keyframe {
  display: grid;
  grid-template-columns: repeat(6, minmax(0, 1fr)) auto;
  align-items: end;
  gap: var(--space-3);
}

.clips__character {
  min-width: 12rem;
}

.clips__preview-controls {
  display: grid;
  grid-template-columns: minmax(10rem, 1fr) minmax(12rem, 1fr) auto;
  align-items: end;
  gap: var(--space-3);
}

.clips__frame-controls {
  display: grid;
  grid-template-columns: auto minmax(12rem, 1fr) auto;
  align-items: end;
  gap: var(--space-3);
}

.clips__timeline {
  min-width: 0;
}

.clips__canvas {
  display: block;
  width: auto;
  max-width: 100%;
  max-height: 640px;
  height: auto;
  background: var(--color-ink);
  border: 1px solid var(--color-line);
  border-radius: var(--radius-sm);
}

.studio-notice {
  margin: 0;
  padding: var(--space-3) var(--space-4);
  color: var(--color-text);
  background: rgba(95, 174, 122, 0.08);
  border-left: 2px solid var(--color-accent);
  border-radius: var(--radius-sm);
  font-size: 0.875rem;
}

@media (max-width: 960px) {
  .clips__create,
  .clips__params,
  .clips__track-header,
  .clips__preview-controls,
  .clips__frame-controls,
  .clips__keyframe {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
