<script setup lang="ts">
/**
 * Постановка сцены (Stage 12).
 *
 * Компонент собирает производственный вертикальный срез: состав сцены,
 * реплики с локальным голосом и запуск рендера. Данные не выдумываются —
 * слои ссылаются на материалы и утверждённые канонические версии из
 * Asset Manager, а рендер ставит backend и показывает опубликованный MP4.
 *
 * Все изменения применяются копией композиции и сохраняются одним запросом:
 * частично сохранённая постановка сцены невозможна.
 */
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { SCENE_ANIMATION_VALUES, SCENE_LAYER_KIND_VALUES } from '@mig-studio/shared';
import type { SceneLayerKind } from '@mig-studio/shared';
import type {
  AnimationClipResponse,
  AssetResponse,
  CanonicalAssetResponse,
  CharacterProfileVersionResponse,
  JobResponse,
  ProductionEnginesResponse,
  SceneCharacterResponse,
  SceneCompositionResponse,
  SceneDialogueLine,
  SceneLayer,
  SceneRenderResponse,
  VoiceModelResponse,
} from '@mig-studio/contracts';

import { useStudioApi } from '../../shared/api/use-api';
import { useResource } from '../../shared/api/use-resource';
import { toApiError, type ApiError } from '../../shared/api/errors';
import StatusBadge from '../../shared/ui/StatusBadge.vue';
import StateMessage from '../../shared/ui/StateMessage.vue';

const props = defineProps<{
  /** Проект, в котором сняты материалы и голоса. */
  readonly projectId: string;
  /** Сцена, которую ставят. */
  readonly sceneId: string;
  /** Длительность сцены по умолчанию, секунды. */
  readonly durationSeconds: number;
  /** Персонажи, участвующие в сцене. */
  readonly sceneCharacters: readonly SceneCharacterResponse[];
}>();

const emit = defineEmits<{
  /** Рендер поставлен в очередь: страница показывает задачу. */
  rendered: [job: SceneRenderResponse];
}>();

const api = useStudioApi();

/** Подписи типов слоёв. */
const LAYER_KIND_LABELS: Readonly<Record<SceneLayerKind, string>> = {
  background: 'Фон',
  character: 'Персонаж',
  prop: 'Предмет',
};

/** Подписи шаблонов анимации. */
const ANIMATION_LABELS: Readonly<Record<string, string>> = {
  static: 'Без движения',
  idle: 'Дыхание',
  talking: 'Речь',
  gesture_wave: 'Приветствие',
  gesture_point: 'Указание',
  gesture_nod: 'Кивок',
};

const composition = ref<SceneCompositionResponse | null>(null);
const layers = ref<SceneLayer[]>([]);
const dialogue = ref<SceneDialogueLine[]>([]);
const loading = ref<boolean>(true);
const saving = ref<boolean>(false);
const composerError = ref<ApiError | null>(null);

const materials = useResource<AssetResponse[]>({
  loader: (signal) => api.listAssets(props.projectId, undefined, signal),
  isEmpty: (value) => value.length === 0,
});

const canonicalAssets = useResource<CanonicalAssetResponse[]>({
  loader: (signal) => api.listCanonicalAssets(props.projectId, signal),
  isEmpty: (value) => value.length === 0,
});

const voices = useResource<VoiceModelResponse[]>({
  loader: (signal) => api.listVoiceModels({ includeGlobal: true }, signal),
  isEmpty: (value) => value.length === 0,
});

/**
 * Библиотека анимационных клипов проекта.
 *
 * Клипы назначаются слоям персонажа: пустой список означает «клипы не заданы»,
 * и тогда студия подставляет фоновой клип и разговорный клип по репликам.
 */
const animationClips = useResource<AnimationClipResponse[]>({
  loader: (signal) => api.listAnimationClips(props.projectId, signal),
  isEmpty: (value) => value.length === 0,
});

/** Утверждённые клипы: только их можно назначить слою. */
const approvedAnimationClips = computed<readonly AnimationClipResponse[]>(() =>
  (animationClips.data.value ?? []).filter((clip) => clip.status === 'approved'),
);

/** Флаг явного обновления: следующая загрузка запускает проверку движков. */
const enginesRefreshRequested = ref(false);

const engines = useResource<ProductionEnginesResponse>({
  loader: (signal) =>
    enginesRefreshRequested.value
      ? api.refreshProductionEngines(signal)
      : api.getProductionEngines(signal),
});

/** Обновляет статус движков: проверка запускается только по явной команде. */
async function refreshEngines(): Promise<void> {
  enginesRefreshRequested.value = true;
  try {
    await engines.reload();
  } finally {
    enginesRefreshRequested.value = false;
  }
}

/**
 * Момент последней проверки движков.
 *
 * Показывается пользователю: «готов» — это факт последней проверки, а не
 * предположение о текущем состоянии инструмента.
 */
const enginesCheckedAt = computed<string | null>(() => {
  const status = engines.data.value;
  if (status === undefined || status === null) {
    return null;
  }
  const moments = [
    ...status.tts.map((engine) => engine.checkedAt),
    status.ffmpeg.checkedAt,
  ].filter((moment): moment is string => moment !== null);
  if (moments.length === 0) {
    return null;
  }
  return new Date(moments.sort().at(-1) as string).toLocaleString('ru-RU');
});

/** Изображения, доступные как слои сцены. */
const imageMaterials = computed<readonly AssetResponse[]>(() =>
  (materials.data.value ?? []).filter((asset) => asset.mimeType.startsWith('image/')),
);

/** Утверждённые канонические версии выбранного персонажа сцены. */
const approvedVersions = computed<readonly { id: string; label: string }[]>(() => {
  const characterId = newLayerCharacterId.value;
  if (characterId === '') {
    return [];
  }
  return (canonicalAssets.data.value ?? [])
    .filter((material) => material.characterId === characterId)
    .flatMap((material) =>
      material.versions
        .filter((version) => version.status === 'approved')
        .map((version) => ({
          id: version.id,
          label: `${material.characterName} · ${material.name} · v${version.versionNumber}`,
        })),
    );
});

/** Утверждённые версии производственного профиля выбранного персонажа. */
const approvedProfileVersions = computed<readonly { id: string; label: string }[]>(() => {
  const versions = profileVersions.value[newLayerCharacterId.value] ?? [];
  return versions
    .filter((version) => version.status === 'approved')
    .map((version) => ({
      id: version.id,
      label: `Профиль · v${version.versionNumber}`,
    }));
});

/** Голосовые модели, готовые к синтезу. */
const availableVoices = computed<readonly VoiceModelResponse[]>(() =>
  (voices.data.value ?? []).filter(
    (voice) => voice.status === 'approved' && voice.availability === 'available',
  ),
);

/**
 * Аудиофайлы проекта, доступные для ручной привязки к реплике.
 *
 * Ручной импорт — альтернатива локальному синтезу: реплика ссылается на тот же
 * `audioAssetId`, поэтому сцена не различает источник звука.
 */
const audioMaterials = computed<readonly AssetResponse[]>(() =>
  (materials.data.value ?? []).filter((asset) => asset.mimeType.startsWith('audio/')),
);

async function load(): Promise<void> {
  loading.value = true;
  composerError.value = null;
  // Материалы, канонические версии, голоса и состояние локальных движков —
  // часть постановки: без них слой нечем наполнить, голосом не озвучить, а
  // рендер — нечем собрать. Ошибки загрузки этих блоков показывают сами
  // блоки, поэтому общий счётчик ошибок они не сбрасывают.
  await Promise.all([
    materials.reload(),
    canonicalAssets.reload(),
    voices.reload(),
    engines.reload(),
    animationClips.reload(),
  ]);
  // ponytail: профиль необязателен, поэтому отсутствие или ошибку считаем пустым списком
  const loadedProfiles = await Promise.all(
    props.sceneCharacters.map(async (character) => {
      try {
        const profile = await api.getCharacterProductionProfile(character.characterId);
        return [character.characterId, profile.versions] as const;
      } catch {
        return [character.characterId, []] as const;
      }
    }),
  );
  profileVersions.value = Object.fromEntries(loadedProfiles);
  try {
    const response = await api.getSceneComposition(props.sceneId);
    composition.value = response;
    layers.value = response.layers.map((layer) => ({ ...layer }));
    dialogue.value = response.dialogue.map((line) => ({ ...line }));
  } catch (error: unknown) {
    composerError.value = toApiError(error);
  } finally {
    loading.value = false;
  }
}

watch(() => props.sceneId, () => void load());
void load();

/** Сохраняет композицию сцены. Возвращает `true`, если сохранение прошло. */
async function save(): Promise<boolean> {
  saving.value = true;
  composerError.value = null;
  try {
    const response = await api.updateSceneComposition(props.sceneId, {
      layers: layers.value,
      dialogue: dialogue.value,
    });
    composition.value = response;
    savedNotice.value = true;
    return true;
  } catch (error: unknown) {
    composerError.value = toApiError(error);
    savedNotice.value = false;
    return false;
  } finally {
    saving.value = false;
  }
}

/**
 * Отметка об успешном сохранении.
 *
 * Показывает, что постановка действительно ушла на сервер: без неё нельзя
 * отличить сохранённую постановку от несохранённых правок.
 */
const savedNotice = ref<boolean>(false);

// --- Слои ---

const newLayerKind = ref<SceneLayerKind>('background');
const newLayerMaterialId = ref<string>('');
const newLayerCharacterId = ref<string>('');
const newLayerVersionId = ref<string>('');
const newLayerProfileVersionId = ref<string>('');
const profileVersions = ref<Readonly<Record<string, readonly CharacterProfileVersionResponse[]>>>({});

watch(newLayerKind, () => {
  newLayerMaterialId.value = '';
  newLayerCharacterId.value = '';
  newLayerVersionId.value = '';
  newLayerProfileVersionId.value = '';
});

watch(newLayerCharacterId, () => {
  newLayerVersionId.value = '';
  newLayerProfileVersionId.value = '';
});

watch(newLayerVersionId, (value) => {
  if (value !== '') {
    newLayerProfileVersionId.value = '';
    newLayerMaterialId.value = '';
  }
});

watch(newLayerProfileVersionId, (value) => {
  if (value !== '') {
    newLayerVersionId.value = '';
    newLayerMaterialId.value = '';
  }
});

/**
 * Готов ли выбранный источник слоя.
 *
 * Слой ссылается ровно на один источник: каноническую версию, производственный
 * профиль или обычный ассет-спрайт. Без источника слой сохранить нельзя.
 */
const layerSourceReady = computed<boolean>(() => {
  if (newLayerKind.value === 'character') {
    return newLayerCharacterId.value !== '' &&
      (newLayerVersionId.value !== '' ||
        newLayerProfileVersionId.value !== '' ||
        newLayerMaterialId.value !== '');
  }
  return newLayerMaterialId.value !== '';
});

/** Очистить конфликтующие источники слоя персонажа. */
function onCharacterSourceChange(source: 'canonical' | 'profile' | 'material'): void {
  if (source === 'canonical') {
    newLayerProfileVersionId.value = '';
    newLayerMaterialId.value = '';
    return;
  }
  if (source === 'profile') {
    newLayerVersionId.value = '';
    newLayerMaterialId.value = '';
    return;
  }
  newLayerVersionId.value = '';
  newLayerProfileVersionId.value = '';
}

/** Добавляет слой в постановку. */
async function addLayer(): Promise<void> {
  const kind = newLayerKind.value;

  if (kind === 'character') {
    if (newLayerCharacterId.value === '') {
      return;
    }
    const hasVersion = newLayerVersionId.value !== '';
    const profileVersionId = newLayerProfileVersionId.value;
    const usesProfile = profileVersionId !== '';
    layers.value = [
      ...layers.value,
      {
        id: crypto.randomUUID(),
        kind,
        name: characterName(newLayerCharacterId.value),
        assetId: hasVersion || usesProfile ? null : newLayerMaterialId.value,
        canonicalVersionId: hasVersion ? newLayerVersionId.value : null,
        characterId: newLayerCharacterId.value,
        positionX: 0.5,
        positionY: 0.72,
        scale: 0.6,
        zIndex: layers.value.length,
        animation: 'idle',
        startMs: 0,
        endMs: null,
        clips: [],
      },
    ];
    newLayerVersionId.value = '';
    newLayerProfileVersionId.value = '';
    newLayerMaterialId.value = '';
    savedNotice.value = false;

    if (usesProfile) {
      try {
        await api.bindSceneCharacterProfile(props.sceneId, newLayerCharacterId.value, {
          versionId: profileVersionId,
        });
      } catch (error: unknown) {
        composerError.value = toApiError(error);
      }
    }
    return;
  }

  if (newLayerMaterialId.value === '') {
    return;
  }
  const material = imageMaterials.value.find((asset) => asset.id === newLayerMaterialId.value);
  layers.value = [
    ...layers.value,
    {
      id: crypto.randomUUID(),
      kind,
      name: material?.name ?? 'Материал',
      assetId: newLayerMaterialId.value,
      canonicalVersionId: null,
      characterId: null,
      positionX: 0.5,
      positionY: kind === 'background' ? 0.5 : 0.7,
      scale: kind === 'background' ? 1 : 0.3,
      zIndex: kind === 'background' ? 0 : layers.value.length,
      animation: 'static',
      startMs: 0,
      endMs: null,
      clips: [],
    },
  ];
  newLayerMaterialId.value = '';
  savedNotice.value = false;
}

/** Удаляет слой из постановки. */
function removeLayer(layerId: string): void {
  layers.value = layers.value.filter((layer) => layer.id !== layerId);
  savedNotice.value = false;
}

/**
 * Назначает слою персонажа сегмент анимационного клипа.
 *
 * Сегмент начинается там, где закончился предыдущий: так клипы не
 * перекрываются, а backend принимает композицию без дополнительных правок.
 */
function addClipSegment(layerId: string): void {
  const clip = approvedAnimationClips.value[0];
  const layer = layers.value.find((item) => item.id === layerId);
  if (clip === undefined || layer === undefined) {
    return;
  }

  const startMs = layer.clips.reduce(
    (latest, segment) => Math.max(latest, segment.endMs),
    layer.startMs,
  );

  layer.clips.push({
    id: crypto.randomUUID(),
    clipId: clip.id,
    startMs,
    endMs: startMs + clip.durationMs,
    speed: 1,
    transitionMs: 0,
  });
  savedNotice.value = false;
}

/** Снимает сегмент клипа со слоя. */
function removeClipSegment(layerId: string, segmentId: string): void {
  const layer = layers.value.find((item) => item.id === layerId);
  if (layer === undefined) {
    return;
  }

  layer.clips = layer.clips.filter((segment) => segment.id !== segmentId);
  savedNotice.value = false;
}

/** Имя персонажа сцены по идентификатору. */
function characterName(characterId: string): string {
  return props.sceneCharacters.find((item) => item.characterId === characterId)?.characterName ?? 'Персонаж';
}

// --- Реплики ---

const newLineCharacterId = ref<string>('');
const newLineText = ref<string>('');
const newLineVoiceId = ref<string>('');
const voicingLineId = ref<string | null>(null);
const voiceError = ref<ApiError | null>(null);

/** Добавляет реплику в постановку. */
function addLine(): void {
  const text = newLineText.value.trim();
  if (text === '') {
    return;
  }
  dialogue.value = [
    ...dialogue.value,
    {
      id: crypto.randomUUID(),
      characterId: newLineCharacterId.value === '' ? null : newLineCharacterId.value,
      text,
      voiceModelId: newLineVoiceId.value === '' ? null : newLineVoiceId.value,
      audioAssetId: null,
      startMs: dialogue.value.length === 0 ? 0 : lastLineEnd(),
      durationMs: null,
    },
  ];
  newLineText.value = '';
  savedNotice.value = false;
}

/** Конец последней реплики, миллисекунды. */
function lastLineEnd(): number {
  const last = dialogue.value[dialogue.value.length - 1];
  if (last === undefined) {
    return 0;
  }
  return last.startMs + (last.durationMs ?? 3000);
}

/** Удаляет реплику из постановки. */
function removeLine(lineId: string): void {
  dialogue.value = dialogue.value.filter((line) => line.id !== lineId);
  savedNotice.value = false;
}

/**
 * Привязывает импортированный аудиофайл к реплике.
 *
 * Длительность сбрасывается: backend измеряет её по самому файлу при сборке
 * снимка, поэтому клиенту не нужно знать длительность заранее.
 */
function attachAudio(line: SceneDialogueLine, assetId: string): void {
  line.audioAssetId = assetId === '' ? null : assetId;
  line.durationMs = null;
  savedNotice.value = false;
}

/** Синтезирует голос реплики локальным движком. */
async function voiceLine(line: SceneDialogueLine): Promise<void> {
  voicingLineId.value = line.id;
  voiceError.value = null;
  try {
    const response = await api.generateSceneVoice(props.sceneId, line.id, {
      ...(line.voiceModelId === null ? {} : { voiceModelId: line.voiceModelId }),
      text: line.text,
    });
    dialogue.value = dialogue.value.map((item) =>
      item.id === line.id
        ? { ...item, audioAssetId: response.audioAssetId, durationMs: response.durationMs }
        : item,
    );
  } catch (error: unknown) {
    voiceError.value = toApiError(error);
  } finally {
    voicingLineId.value = null;
  }
}

/** Адрес аудиофайла реплики. */
function audioUrl(assetId: string | null): string | null {
  if (assetId === null) {
    return null;
  }
  return `/api/v1/assets/${encodeURIComponent(assetId)}/content`;
}

// --- Рендер ---

const renderBusy = ref<boolean>(false);
const renderError = ref<ApiError | null>(null);
const renderJob = ref<JobResponse | null>(null);
let pollTimer: number | null = null;

/** Ставит рендер сцены в очередь. */
async function startRender(): Promise<void> {
  renderBusy.value = true;
  renderError.value = null;
  try {
    // Несохранённая правка не должна попасть в кадр: сначала сохраняем
    // постановку, и только потом ставим задачу.
    if (!(await save())) {
      return;
    }
    const response = await api.renderScene(props.sceneId, {
      durationSeconds: props.durationSeconds,
    });
    emit('rendered', response);
    renderJob.value = await api.getJob(response.jobId);
    startPolling();
  } catch (error: unknown) {
    renderError.value = toApiError(error);
  } finally {
    renderBusy.value = false;
  }
}

function startPolling(): void {
  stopPolling();
  pollTimer = window.setInterval(() => {
    void refreshJob();
  }, 1500);
}

function stopPolling(): void {
  if (pollTimer !== null) {
    window.clearInterval(pollTimer);
    pollTimer = null;
  }
}

async function refreshJob(): Promise<void> {
  const current = renderJob.value;
  if (current === null) {
    stopPolling();
    return;
  }
  try {
    const updated = await api.getJob(current.id);
    renderJob.value = updated;
    if (updated.status !== 'queued' && updated.status !== 'running') {
      stopPolling();
    }
  } catch (error: unknown) {
    renderError.value = toApiError(error);
    stopPolling();
  }
}

/** Опубликованные файлы результата рендера. */
const resultFiles = computed<readonly { path: string; size: number }[]>(() => {
  const output = renderJob.value?.output;
  if (output === null || output === undefined) {
    return [];
  }
  const files = output['files'];
  return Array.isArray(files) ? (files as readonly { path: string; size: number }[]) : [];
});

/** Видеофайл результата. */
const videoFile = computed<{ path: string; size: number } | null>(() =>
  resultFiles.value.find((file) => file.path.endsWith('.mp4')) ?? null,
);

/** Адрес видеофайла результата. */
const videoUrl = computed<string | null>(() => {
  const job = renderJob.value;
  const file = videoFile.value;
  if (job === null || file === null) {
    return null;
  }
  return api.getJobResultUrl(job.id, file.path.split('/').pop() ?? 'scene.mp4');
});

onBeforeUnmount(stopPolling);
</script>

<template>
  <div class="composer">
    <StateMessage
      v-if="loading"
      state="loading"
      title="Загружаю постановку сцены"
      detail="Читаю слои и реплики сцены."
    />

    <p v-if="composerError !== null" class="studio-error">
      {{ composerError.message }}
      <span class="studio-error__code">{{ composerError.code }}</span>
    </p>

    <template v-else>
      <section class="composer__block">
        <header class="composer__header">
          <h3 class="composer__title">Слои сцены</h3>
          <span class="studio-mono studio-muted">{{ layers.length }} слой(ев)</span>
        </header>

        <div v-if="layers.length > 0" class="composer__stage" aria-label="Схема сцены">
          <span
            v-for="layer in layers"
            :key="layer.id"
            class="composer__marker"
            :class="`composer__marker--${layer.kind}`"
            :style="{
              left: `${layer.positionX * 100}%`,
              top: `${layer.positionY * 100}%`,
              width: `${Math.min(100, layer.scale * 100)}%`,
            }"
            :title="layer.name"
          ></span>
        </div>

        <ul v-if="layers.length > 0" class="studio-sheet">
          <li v-for="layer in layers" :key="layer.id" class="studio-sheet__row composer__layer">
            <span class="studio-sheet__index">{{ LAYER_KIND_LABELS[layer.kind] }}</span>
            <div class="composer__layer-fields">
              <label class="studio-field">
                <span class="studio-field__label">Позиция X</span>
                <input
                  v-model.number="layer.positionX"
                  class="studio-field__control"
                  type="number"
                  min="0"
                  max="1"
                  step="0.01"
                />
              </label>
              <label class="studio-field">
                <span class="studio-field__label">Позиция Y</span>
                <input
                  v-model.number="layer.positionY"
                  class="studio-field__control"
                  type="number"
                  min="0"
                  max="1"
                  step="0.01"
                />
              </label>
              <label class="studio-field">
                <span class="studio-field__label">Масштаб</span>
                <input
                  v-model.number="layer.scale"
                  class="studio-field__control"
                  type="number"
                  min="0.05"
                  max="3"
                  step="0.05"
                />
              </label>
              <label class="studio-field">
                <span class="studio-field__label">Порядок</span>
                <input
                  v-model.number="layer.zIndex"
                  class="studio-field__control"
                  type="number"
                  min="0"
                  max="999"
                  step="1"
                />
              </label>
              <label class="studio-field">
                <span class="studio-field__label">Анимация</span>
                <select v-model="layer.animation" class="studio-field__control">
                  <option v-for="value in SCENE_ANIMATION_VALUES" :key="value" :value="value">
                    {{ ANIMATION_LABELS[value] ?? value }}
                  </option>
                </select>
              </label>
            </div>
            <div v-if="layer.kind === 'character'" class="composer__clips">
              <p class="studio-muted">
                {{
                  layer.clips.length === 0
                    ? 'Клипы не заданы: студия подставит фоновой клип и разговорный клип по репликам.'
                    : 'Сегменты анимации:'
                }}
              </p>
              <div
                v-for="segment in layer.clips"
                :key="segment.id"
                class="composer__clip"
              >
                <select
                  v-model="segment.clipId"
                  class="studio-field__control"
                >
                  <option
                    v-for="clip in approvedAnimationClips"
                    :key="clip.id"
                    :value="clip.id"
                  >
                    {{ clip.name }}
                  </option>
                </select>
                <input
                  v-model.number="segment.startMs"
                  class="studio-field__control"
                  type="number"
                  min="0"
                  step="100"
                  aria-label="Начало сегмента, мс"
                />
                <input
                  v-model.number="segment.endMs"
                  class="studio-field__control"
                  type="number"
                  min="0"
                  step="100"
                  aria-label="Конец сегмента, мс"
                />
                <input
                  v-model.number="segment.speed"
                  class="studio-field__control"
                  type="number"
                  min="0.25"
                  max="4"
                  step="0.25"
                  aria-label="Скорость клипа"
                />
                <input
                  v-model.number="segment.transitionMs"
                  class="studio-field__control"
                  type="number"
                  min="0"
                  max="2000"
                  step="50"
                  aria-label="Переход, мс"
                />
                <button
                  class="studio-button studio-button--danger"
                  type="button"
                  @click="removeClipSegment(layer.id, segment.id)"
                >
                  Убрать
                </button>
              </div>
              <button
                class="studio-button"
                type="button"
                :disabled="approvedAnimationClips.length === 0"
                @click="addClipSegment(layer.id)"
              >
                Назначить клип
              </button>
            </div>
            <button class="studio-button studio-button--danger" type="button" @click="removeLayer(layer.id)">
              Убрать
            </button>
          </li>
        </ul>

        <StateMessage
          v-else
          state="empty"
          title="В сцене нет слоёв"
          detail="Добавьте фон, персонажа или предмет — иначе рендеру нечего показывать."
        />

        <form class="composer__form" @submit.prevent="addLayer">
          <label class="studio-field">
            <span class="studio-field__label">Тип слоя</span>
            <select v-model="newLayerKind" class="studio-field__control">
              <option v-for="value in SCENE_LAYER_KIND_VALUES" :key="value" :value="value">
                {{ LAYER_KIND_LABELS[value] }}
              </option>
            </select>
          </label>

          <label v-if="newLayerKind === 'character'" class="studio-field">
            <span class="studio-field__label">Персонаж сцены</span>
            <select v-model="newLayerCharacterId" class="studio-field__control">
              <option value="">Выберите персонажа</option>
              <option v-for="character in sceneCharacters" :key="character.characterId" :value="character.characterId">
                {{ character.characterName }}
              </option>
            </select>
          </label>

          <label v-if="newLayerKind === 'character'" class="studio-field">
            <span class="studio-field__label">Каноническая версия</span>
            <select v-model="newLayerVersionId" class="studio-field__control" @change="onCharacterSourceChange('canonical')">
              <option value="">Без версии — спрайт из материалов</option>
              <option v-for="version in approvedVersions" :key="version.id" :value="version.id">
                {{ version.label }}
              </option>
            </select>
          </label>

          <label v-if="newLayerKind === 'character'" class="studio-field">
            <span class="studio-field__label">Производственный профиль</span>
            <select v-model="newLayerProfileVersionId" class="studio-field__control" @change="onCharacterSourceChange('profile')">
              <option value="">Без профиля</option>
              <option v-for="version in approvedProfileVersions" :key="version.id" :value="version.id">
                {{ version.label }}
              </option>
            </select>
          </label>

          <label class="studio-field">
            <span class="studio-field__label">
              {{ newLayerKind === 'character' ? 'Спрайт персонажа' : 'Материал' }}
            </span>
            <select v-model="newLayerMaterialId" class="studio-field__control" @change="onCharacterSourceChange('material')">
              <option value="">Без спрайта</option>
              <option v-for="material in imageMaterials" :key="material.id" :value="material.id">
                {{ material.name }}
              </option>
            </select>
          </label>

          <button class="studio-button" type="submit" :disabled="!layerSourceReady">
            Добавить слой
          </button>
        </form>
      </section>

      <section class="composer__block">
        <header class="composer__header">
          <h3 class="composer__title">Реплики и звук</h3>
          <span class="studio-mono studio-muted">{{ dialogue.length }} реплик(и)</span>
        </header>

        <ul v-if="dialogue.length > 0" class="studio-sheet">
          <li v-for="line in dialogue" :key="line.id" class="studio-sheet__row composer__line">
            <span class="studio-sheet__index">{{ line.characterId === null ? '—' : characterName(line.characterId) }}</span>
            <div class="composer__line-body">
              <p class="studio-sheet__title">{{ line.text }}</p>
              <p class="studio-sheet__meta">
                старт {{ (line.startMs / 1000).toFixed(1) }} с ·
                {{ line.durationMs === null ? 'звука нет' : `${(line.durationMs / 1000).toFixed(1)} с` }}
              </p>
              <label class="studio-field">
                <span class="studio-field__label">Аудио реплики</span>
                <select
                  class="studio-field__control"
                  :value="line.audioAssetId ?? ''"
                  @change="attachAudio(line, ($event.target as HTMLSelectElement).value)"
                >
                  <option value="">Без звука</option>
                  <option v-for="material in audioMaterials" :key="material.id" :value="material.id">
                    {{ material.name }}
                  </option>
                </select>
              </label>
              <audio
                v-if="audioUrl(line.audioAssetId) !== null"
                class="composer__player"
                controls
                preload="none"
                :src="audioUrl(line.audioAssetId) ?? undefined"
              ></audio>
            </div>
            <div class="composer__line-actions">
              <button
                class="studio-button studio-button--primary"
                type="button"
                :disabled="voicingLineId !== null || line.voiceModelId === null"
                @click="voiceLine(line)"
              >
                {{ voicingLineId === line.id ? 'Озвучиваю…' : 'Озвучить' }}
              </button>
              <button class="studio-button studio-button--danger" type="button" @click="removeLine(line.id)">
                Убрать
              </button>
            </div>
          </li>
        </ul>

        <StateMessage
          v-else
          state="empty"
          title="Реплик пока нет"
          detail="Добавьте реплику, выберите голос и синтезируйте звук локально."
        />

        <form class="composer__form" @submit.prevent="addLine">
          <label class="studio-field">
            <span class="studio-field__label">Персонаж</span>
            <select v-model="newLineCharacterId" class="studio-field__control">
              <option value="">Без персонажа</option>
              <option v-for="character in sceneCharacters" :key="character.characterId" :value="character.characterId">
                {{ character.characterName }}
              </option>
            </select>
          </label>
          <label class="studio-field composer__wide">
            <span class="studio-field__label">Текст реплики</span>
            <input
              v-model="newLineText"
              class="studio-field__control"
              type="text"
              maxlength="2000"
              placeholder="Что говорит персонаж"
            />
          </label>
          <label class="studio-field">
            <span class="studio-field__label">Голос</span>
            <select v-model="newLineVoiceId" class="studio-field__control">
              <option value="">Без голоса</option>
              <option v-for="voice in availableVoices" :key="voice.id" :value="voice.id">
                {{ voice.name }} · {{ voice.language }}
              </option>
            </select>
          </label>
          <button class="studio-button" type="submit">Добавить реплику</button>
        </form>

        <p v-if="voiceError !== null" class="studio-error">
          {{ voiceError.message }}
          <span class="studio-error__code">{{ voiceError.code }}</span>
        </p>
      </section>

      <section class="composer__block">
        <header class="composer__header">
          <h3 class="composer__title">Рендер</h3>
          <span class="studio-mono studio-muted">{{ props.durationSeconds }} с · 1920×1080</span>
        </header>

        <div class="composer__engines">
          <span
            v-for="engine in engines.data.value?.tts ?? []"
            :key="engine.provider"
            class="composer__engine"
            :data-state="engine.available ? 'on' : 'off'"
          >
            {{ engine.provider }}: {{ engine.available ? 'готов' : (engine.reason ?? 'недоступен') }}
          </span>
          <span
            class="composer__engine"
            :data-state="engines.data.value?.ffmpeg.available === true ? 'on' : 'off'"
          >
            ffmpeg: {{ engines.data.value?.ffmpeg.available === true ? 'готов' : (engines.data.value?.ffmpeg.reason ?? 'недоступен') }}
          </span>
          <button
            class="studio-button"
            type="button"
            :disabled="engines.state.value === 'loading'"
            @click="refreshEngines"
          >
            Обновить
          </button>
          <span v-if="enginesCheckedAt !== null" class="studio-mono studio-muted">
            Проверено: {{ enginesCheckedAt }}
          </span>
        </div>

        <div class="composer__actions">
          <button class="studio-button studio-button--primary" type="button" :disabled="saving" @click="save">
            {{ saving ? 'Сохраняю…' : 'Сохранить постановку' }}
          </button>
          <button class="studio-button" type="button" :disabled="renderBusy" @click="startRender">
            {{ renderBusy ? 'Ставлю в очередь…' : 'Запустить рендер' }}
          </button>
          <span v-if="savedNotice" class="composer__saved">Постановка сохранена</span>
        </div>

        <p v-if="renderError !== null" class="studio-error">
          {{ renderError.message }}
          <span class="studio-error__code">{{ renderError.code }}</span>
        </p>

        <div v-if="renderJob !== null" class="composer__job">
          <StatusBadge :value="renderJob.status" />
          <span class="studio-mono">{{ renderJob.progress }}%</span>
          <span v-if="renderJob.errorCode !== null" class="studio-error__code">{{ renderJob.errorCode }}</span>
        </div>

        <video
          v-if="videoUrl !== null"
          class="composer__video"
          controls
          preload="metadata"
          :src="videoUrl"
        ></video>

        <a
          v-if="videoUrl !== null"
          class="studio-button composer__export"
          :href="videoUrl"
          :download="`scene-${props.sceneId}.mp4`"
        >
          Скачать MP4
        </a>
      </section>
    </template>
  </div>
</template>

<style scoped>
.composer {
  display: flex;
  flex-direction: column;
  gap: var(--space-6);
}

.composer__block {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.composer__header {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--space-3);
}

.composer__title {
  margin: 0;
  font-family: var(--font-display);
  font-size: 1rem;
  font-weight: 600;
}

.composer__stage {
  position: relative;
  aspect-ratio: 16 / 9;
  border: 1px solid var(--color-line);
  border-radius: var(--radius-md);
  background:
    linear-gradient(180deg, rgb(255 255 255 / 4%), rgb(0 0 0 / 24%)),
    var(--color-ink);
  overflow: hidden;
}

.composer__marker {
  position: absolute;
  transform: translate(-50%, -50%);
  min-width: 2rem;
  min-height: 2rem;
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-accent);
  background: rgb(255 255 255 / 8%);
}

.composer__marker--background {
  inset: 0;
  width: 100% !important;
  height: 100%;
  transform: none;
  border-color: var(--color-line);
}

.composer__marker--character {
  border-color: var(--color-accent);
}

.composer__marker--prop {
  border-color: var(--color-text-muted);
}

.composer__layer-fields {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(7rem, 1fr));
  gap: var(--space-2);
  flex: 1 1 30rem;
}

.composer__clips {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  flex: 1 1 20rem;
}

.composer__clip {
  display: grid;
  grid-template-columns: minmax(0, 1fr) repeat(4, minmax(4.5rem, auto)) auto;
  align-items: center;
  gap: var(--space-2);
}

.composer__line-body {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  flex: 1 1 24rem;
}

.composer__line-actions {
  display: flex;
  gap: var(--space-2);
}

.composer__player {
  max-width: 22rem;
  height: 2rem;
}

.composer__form {
  display: flex;
  align-items: flex-end;
  flex-wrap: wrap;
  gap: var(--space-3);
}

.composer__form .studio-field {
  flex: 1 1 14rem;
}

.composer__wide {
  flex: 2 1 22rem !important;
}

.composer__engines {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.composer__engine {
  padding: 0.125rem 0.5rem;
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-line);
  font-size: 0.75rem;
  color: var(--color-text-muted);
}

.composer__engine[data-state='on'] {
  border-color: var(--color-accent);
  color: var(--color-text);
}

.composer__actions {
  display: flex;
  gap: var(--space-3);
  flex-wrap: wrap;
}

.composer__saved {
  align-self: center;
  font-size: 0.8125rem;
  color: var(--color-text-muted);
}

.composer__job {
  display: flex;
  align-items: center;
  gap: var(--space-3);
}

.composer__video {
  width: 100%;
  max-width: 48rem;
  border-radius: var(--radius-md);
  border: 1px solid var(--color-line);
  background: #000;
}

.composer__export {
  align-self: flex-start;
  text-decoration: none;
}
</style>
