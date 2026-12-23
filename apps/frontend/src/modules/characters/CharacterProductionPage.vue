<script setup lang="ts">
/**
 * Производственный профиль персонажа.
 *
 * Экран собирает анимационного героя: части тела со ссылками на материалы
 * библиотеки, кости рига, позы и голос. Документ версии — иммутабельный
 * снимок, поэтому правка доступна только черновику, а утверждённая версия
 * открывается для чтения.
 *
 * Предпросмотр рисует персонажа тем же кодом, что и будущий рендер worker'а
 * (`packages/shared/src/rig.ts`): расхождение между картинкой на экране и
 * кадром в ролике невозможно по построению.
 */
import { computed, onMounted, ref, watch } from 'vue';
import { RouterLink } from 'vue-router';
import type {
  AssetResponse,
  CharacterProductionProfileResponse,
  CharacterProfileDocument,
  CharacterProfileVersionResponse,
  EpisodeResponse,
  SceneCharacterProfileReferenceResponse,
  SceneResponse,
  VoiceModelResponse,
} from '@mig-studio/contracts';
import { computeRigState, degreesToRadians, orderPartsByLayer } from '@mig-studio/shared';

import { buildImportedProfileDocument, readManifestCharacter } from './character-manifest-import';
import { useStudioApi } from '../../shared/api/use-api';
import { useResource } from '../../shared/api/use-resource';
import { toApiError, type ApiError } from '../../shared/api/errors';
import StateMessage from '../../shared/ui/StateMessage.vue';
import StatusBadge from '../../shared/ui/StatusBadge.vue';

const props = defineProps<{
  /** Проект, в котором лежат материалы и голоса. */
  readonly projectId: string;
  /** Персонаж, чей профиль редактируется. */
  readonly characterId: string;
}>();

const api = useStudioApi();

/** Ширина холста предпросмотра, пиксели. */
const PREVIEW_WIDTH = 480;

/** Ширина части персонажа в предпросмотре, доля холста. */
const PREVIEW_PART_WIDTH = 0.42;

const profile = ref<CharacterProductionProfileResponse | null>(null);
const profileState = ref<'loading' | 'ready' | 'empty' | 'error' | 'offline'>('loading');
const profileError = ref<ApiError | null>(null);
const actionError = ref<ApiError | null>(null);
const actionNotice = ref<string>('');
const manifestError = ref<string>('');
const busy = ref<boolean>(false);

const selectedVersionId = ref<string>('');
const draft = ref<CharacterProfileDocument | null>(null);
const appliedPoseId = ref<string>('');
const canvas = ref<HTMLCanvasElement | null>(null);

const assets = useResource<AssetResponse[]>({
  loader: (signal) => api.listAssets(props.projectId, undefined, signal),
  isEmpty: (value) => value.length === 0,
});

const voices = useResource<VoiceModelResponse[]>({
  loader: (signal) => api.listVoiceModels({ projectId: props.projectId, includeGlobal: true }, signal),
  isEmpty: (value) => value.length === 0,
});

const episodes = useResource<EpisodeResponse[]>({
  loader: (signal) => api.listEpisodes(props.projectId, signal),
  isEmpty: (value) => value.length === 0,
});

const selectedEpisodeId = ref<string>('');
const scenes = ref<SceneResponse[]>([]);
const selectedSceneId = ref<string>('');
const bindings = ref<SceneCharacterProfileReferenceResponse[]>([]);

const versions = computed<CharacterProfileVersionResponse[]>(() => profile.value?.versions ?? []);
const selectedVersion = computed<CharacterProfileVersionResponse | null>(
  () => versions.value.find((version) => version.id === selectedVersionId.value) ?? null,
);
const approvedVersion = computed<CharacterProfileVersionResponse | null>(
  () => versions.value.find((version) => version.status === 'approved') ?? null,
);
const isDraft = computed<boolean>(() => selectedVersion.value?.status === 'draft');

const imageAssets = computed<AssetResponse[]>(() =>
  (assets.data.value ?? []).filter((asset) => asset.mimeType.startsWith('image/')),
);

/** Пары «роль → кость» для редактора. */
const boneRoleEntries = computed<readonly { role: string; boneId: string }[]>(() =>
  Object.entries(draft.value?.boneRoles ?? {}).map(([role, boneId]) => ({ role, boneId })),
);

const appliedPose = computed(() => {
  const document = draft.value;
  if (document === null || appliedPoseId.value === '') {
    return null;
  }
  return document.poses.find((pose) => pose.id === appliedPoseId.value) ?? null;
});

/** Загружает профиль персонажа. */
async function loadProfile(): Promise<void> {
  profileState.value = 'loading';
  profileError.value = null;

  try {
    const response = await api.getCharacterProductionProfile(props.characterId);
    profile.value = response;
    profileState.value = 'ready';

    const first = response.versions[0];
    if (first === undefined) {
      selectedVersionId.value = '';
      draft.value = null;
      return;
    }

    const draftVersion = response.versions.find((version) => version.status === 'draft');
    selectVersion((draftVersion ?? first).id);
  } catch (error: unknown) {
    const apiError = toApiError(error);
    if (apiError.code === 'CHARACTER_PROFILE_NOT_FOUND') {
      profile.value = null;
      profileState.value = 'empty';
      return;
    }
    profileError.value = apiError;
    profileState.value = apiError.code === 'BACKEND_UNAVAILABLE' ? 'offline' : 'error';
  }
}

/** Копирует документ версии: рабочая копия не должна делить объекты с сервером. */
function cloneDocument(value: CharacterProfileDocument): CharacterProfileDocument {
  return JSON.parse(JSON.stringify(value)) as CharacterProfileDocument;
}

/** Выбирает версию и готовит рабочую копию документа. */
function selectVersion(versionId: string): void {
  selectedVersionId.value = versionId;
  const version = versions.value.find((item) => item.id === versionId) ?? null;
  draft.value = version === null ? null : cloneDocument(version.document);
  appliedPoseId.value = '';
}

/** Создаёт черновик новой версии. */
async function createDraft(): Promise<void> {
  await runAction('Создан черновик версии профиля.', async () => {
    const response = await api.createCharacterProfileVersion(props.characterId, {});
    profile.value = response;
    const created = response.versions[0];
    if (created !== undefined) {
      selectVersion(created.id);
    }
  });
}

/** Импортирует манифест в новый черновик профиля. */
/** Импортирует манифест в новый черновик. */
async function importManifest(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  if (file === undefined) {
    return;
  }

  manifestError.value = '';
  let createdId: string | null = null;
  try {
    const value: unknown = JSON.parse(await file.text());
    const character = readManifestCharacter(value, props.characterId);
    const document = buildImportedProfileDocument(character, imageAssets.value);
    const response = await api.createCharacterProfileVersion(props.characterId, { copyApproved: false });
    profile.value = response;
    const created = response.versions[0];
    if (created === undefined) {
      throw new Error('Сервер не вернул созданную версию профиля.');
    }
    createdId = created.id;
    await api.updateCharacterProfileVersion(props.characterId, created.id, document);
    await loadProfile();
    selectVersion(created.id);
  } catch (error: unknown) {
    if (createdId !== null) {
      // ponytail: невалидный импорт не должен плодить пустые черновики.
      await api.archiveCharacterProfileVersion(props.characterId, createdId).catch(() => undefined);
      await loadProfile().catch(() => undefined);
    }
    manifestError.value = error instanceof Error ? error.message : String(error);
  } finally {
    input.value = '';
  }
}

/** Сохраняет документ черновика. */
async function saveDraft(): Promise<void> {
  const version = selectedVersion.value;
  const document = draft.value;
  if (version === null || document === null) {
    return;
  }

  await runAction('Документ профиля сохранён.', async () => {
    await api.updateCharacterProfileVersion(props.characterId, version.id, document);
    await loadProfile();
    selectVersion(version.id);
  });
}

/** Отправляет версию на проверку. */
async function submitVersion(versionId: string): Promise<void> {
  await runAction('Версия отправлена на проверку.', async () => {
    await api.submitCharacterProfileVersion(props.characterId, versionId);
    await loadProfile();
  });
}

/** Утверждает версию. */
async function approveVersion(versionId: string): Promise<void> {
  await runAction('Версия утверждена.', async () => {
    await api.approveCharacterProfileVersion(props.characterId, versionId);
    await loadProfile();
  });
}

/** Архивирует версию. */
async function archiveVersion(versionId: string): Promise<void> {
  await runAction('Версия архивирована.', async () => {
    await api.archiveCharacterProfileVersion(props.characterId, versionId);
    await loadProfile();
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

/** Создаёт идентификатор элемента документа. */
function newId(prefix: string): string {
  return `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Добавляет часть персонажа. */
function addPart(): void {
  const document = draft.value;
  if (document === null) {
    return;
  }
  const firstAsset = imageAssets.value[0];
  draft.value = {
    ...document,
    parts: [
      ...document.parts,
      {
        id: newId('part'),
        name: `Часть ${document.parts.length + 1}`,
        assetId: firstAsset?.id ?? '',
        boneId: document.bones[0]?.id ?? null,
        pivotX: 0.5,
        pivotY: 0.5,
        offsetX: 0,
        offsetY: 0,
        rotation: 0,
        scale: 1,
        zIndex: document.parts.length + 1,
        opacity: 1,
      },
    ],
  };
}

/** Удаляет часть персонажа. */
function removePart(partId: string): void {
  const document = draft.value;
  if (document === null) {
    return;
  }
  draft.value = { ...document, parts: document.parts.filter((part) => part.id !== partId) };
}

/** Изменяет поле части. */
function updatePart(partId: string, patch: Partial<CharacterProfileDocument['parts'][number]>): void {
  const document = draft.value;
  if (document === null) {
    return;
  }
  draft.value = {
    ...document,
    parts: document.parts.map((part) => (part.id === partId ? { ...part, ...patch } : part)),
  };
}

/** Добавляет кость рига. */
function addBone(): void {
  const document = draft.value;
  if (document === null) {
    return;
  }
  draft.value = {
    ...document,
    bones: [
      ...document.bones,
      {
        id: newId('bone'),
        name: `Кость ${document.bones.length + 1}`,
        parentId: document.bones[0]?.id ?? null,
        offsetX: 0,
        offsetY: 0,
        rotation: 0,
      },
    ],
  };
}

/** Удаляет кость рига вместе с привязанными частями. */
function removeBone(boneId: string): void {
  const document = draft.value;
  if (document === null) {
    return;
  }
  const remaining = document.bones.filter((bone) => bone.id !== boneId);
  draft.value = {
    ...document,
    bones: remaining.map((bone) => (bone.parentId === boneId ? { ...bone, parentId: null } : bone)),
    parts: document.parts.map((part) =>
      part.boneId === boneId ? { ...part, boneId: null } : part,
    ),
  };
}

/** Изменяет поле кости. */
function updateBone(boneId: string, patch: Partial<CharacterProfileDocument['bones'][number]>): void {
  const document = draft.value;
  if (document === null) {
    return;
  }
  draft.value = {
    ...document,
    bones: document.bones.map((bone) => (bone.id === boneId ? { ...bone, ...patch } : bone)),
  };
}

/** Поворачивает кость на заданный угол: результат виден сразу. */
function rotateBone(boneId: string, delta: number): void {
  const bone = draft.value?.bones.find((item) => item.id === boneId);
  if (bone === undefined) {
    return;
  }
  updateBone(boneId, { rotation: bone.rotation + delta });
}

/** Сохраняет текущие углы костей под именем. */
function savePose(): void {
  const document = draft.value;
  if (document === null) {
    return;
  }
  draft.value = {
    ...document,
    poses: [
      ...document.poses,
      {
        id: newId('pose'),
        name: `Поза ${document.poses.length + 1}`,
        transforms: document.bones.map((bone) => ({
          boneId: bone.id,
          rotation: bone.rotation,
          offsetX: bone.offsetX,
          offsetY: bone.offsetY,
          scale: 1,
        })),
      },
    ],
  };
}

/** Удаляет позу. */
function removePose(poseId: string): void {
  const document = draft.value;
  if (document === null) {
    return;
  }
  draft.value = { ...document, poses: document.poses.filter((pose) => pose.id !== poseId) };
}

/** Применяет позу к предпросмотру. */
function applyPose(poseId: string): void {
  appliedPoseId.value = appliedPoseId.value === poseId ? '' : poseId;
}

/** Заменяет карту ролей костей в черновике. */
function setBoneRoles(roles: CharacterProfileDocument['boneRoles']): void {
  const document = draft.value;
  if (document === null) {
    return;
  }
  draft.value = { ...document, boneRoles: roles };
}

/** Добавляет роль для первой кости. */
function addBoneRole(): void {
  const document = draft.value;
  const firstBone = document?.bones[0];
  if (document === undefined || document === null || firstBone === undefined) {
    return;
  }
  const role = `role-${Object.keys(document.boneRoles ?? {}).length + 1}`;
  setBoneRoles({ ...(document.boneRoles ?? {}), [role]: firstBone.id });
}

/** Переименовывает роль. */
function renameBoneRole(role: string, nextRole: string): void {
  const document = draft.value;
  if (document === null) {
    return;
  }
  const roles = { ...(document.boneRoles ?? {}) };
  const boneId = roles[role];
  if (boneId === undefined) {
    return;
  }
  delete roles[role];
  const trimmed = nextRole.trim();
  if (trimmed !== '') {
    roles[trimmed] = boneId;
  }
  setBoneRoles(roles);
}

/** Изменяет кость, адресуемую ролью. */
function updateBoneRole(role: string, boneId: string): void {
  const document = draft.value;
  if (document === null) {
    return;
  }
  setBoneRoles({ ...(document.boneRoles ?? {}), [role]: boneId });
}

/** Удаляет роль. */
function removeBoneRole(role: string): void {
  const document = draft.value;
  if (document === null) {
    return;
  }
  const roles = { ...(document.boneRoles ?? {}) };
  delete roles[role];
  setBoneRoles(roles);
}

/** Меняет голосовую модель профиля. */
function updateVoice(voiceModelId: string): void {
  const document = draft.value;
  if (document === null) {
    return;
  }
  draft.value = {
    ...document,
    voice: { ...document.voice, voiceModelId: voiceModelId === '' ? null : voiceModelId },
  };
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
 * Рисует персонажа по ригу.
 *
 * Части упорядочиваются по слою наложения, а опорные точки костей показываются
 * поверх: пользователь видит, к чему привязана часть.
 */
function drawPreview(): void {
  const element = canvas.value;
  const document = draft.value;
  if (element === null || document === null) {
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

  const state = computeRigState(document, appliedPose.value);
  const partsById = new Map(document.parts.map((part) => [part.id, part]));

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

  context.fillStyle = '#6fa8c7';
  for (const bone of document.bones) {
    const boneState = state.bones.get(bone.id);
    if (boneState === undefined) {
      continue;
    }
    context.beginPath();
    context.arc(boneState.x * width, boneState.y * height, 4, 0, Math.PI * 2);
    context.fill();
  }
}

// --- Привязка к сцене ---

/** Загружает сцены выбранного эпизода. */
async function loadScenes(): Promise<void> {
  if (selectedEpisodeId.value === '') {
    scenes.value = [];
    selectedSceneId.value = '';
    bindings.value = [];
    return;
  }

  try {
    scenes.value = await api.listScenes(selectedEpisodeId.value);
    if (selectedSceneId.value === '') {
      selectedSceneId.value = scenes.value[0]?.id ?? '';
    }
    await loadBindings();
  } catch (error: unknown) {
    actionError.value = toApiError(error);
  }
}

/** Загружает привязки выбранной сцены. */
async function loadBindings(): Promise<void> {
  if (selectedSceneId.value === '') {
    bindings.value = [];
    return;
  }

  try {
    bindings.value = await api.listSceneCharacterProfiles(selectedSceneId.value);
  } catch (error: unknown) {
    actionError.value = toApiError(error);
  }
}

/** Привязывает персонажа сцены к утверждённой версии. */
async function bindProfile(): Promise<void> {
  const version = approvedVersion.value;
  if (version === null || selectedSceneId.value === '') {
    return;
  }

  await runAction('Версия профиля привязана к сцене.', async () => {
    await api.bindSceneCharacterProfile(selectedSceneId.value, props.characterId, {
      versionId: version.id,
    });
    await loadBindings();
  });
}

/** Снимает привязку персонажа сцены. */
async function unbindProfile(characterId: string): Promise<void> {
  await runAction('Привязка сцены снята.', async () => {
    await api.unbindSceneCharacterProfile(selectedSceneId.value, characterId);
    await loadBindings();
  });
}

watch(() => props.characterId, () => void loadProfile());
watch(() => selectedEpisodeId.value, () => void loadScenes());
watch(() => selectedSceneId.value, () => void loadBindings());
watch(
  () => [draft.value, appliedPoseId.value, assets.data.value] as const,
  () => drawPreview(),
  { deep: true },
);

onMounted(() => {
  void loadProfile();
});
</script>

<template>
  <section class="profile">
    <header class="profile__header">
      <h1 class="profile__title">
        Производственный профиль · {{ profile?.characterName ?? 'Персонаж' }}
      </h1>
      <p class="profile__lead">
        Профиль отвечает, из чего собран персонаж и как он движется: части тела со
        ссылками на материалы, кости рига, позы и голос. Утверждённая версия
        неизменна — изменение создаёт новую.
      </p>
      <RouterLink
        class="profile__back"
        :to="{ name: 'characters', params: { projectId: props.projectId } }"
      >
        К списку персонажей
      </RouterLink>
    </header>

    <StateMessage
      v-if="profileState === 'loading'"
      state="loading"
      title="Загружаю производственный профиль"
      detail="Читаю профиль и историю его версий."
    />
    <StateMessage
      v-else-if="profileState === 'offline'"
      state="offline"
      title="Backend недоступен"
      detail="Запустите студию командой npm run dev и повторите попытку."
      :error="profileError"
    />
    <StateMessage
      v-else-if="profileState === 'error'"
      state="error"
      title="Не удалось загрузить профиль"
      :detail="profileError?.message ?? ''"
      :error="profileError"
    />

    <div v-else class="profile__panels">
      <div class="studio-panel">
        <div class="studio-panel__header">
          <h2 class="studio-panel__title">Версии профиля</h2>
          <label class="studio-field">
            <span class="studio-field__label">Импорт манифеста</span>
            <input
              class="studio-field__control"
              type="file"
              accept=".json,application/json"
              :disabled="busy"
              @change="importManifest"
            />
          </label>
          <button
            class="studio-button studio-button--primary"
            type="button"
            :disabled="busy"
            @click="createDraft"
          >
            Создать черновик
          </button>
        </div>

        <div class="studio-panel__body">
          <p v-if="actionError !== null" class="studio-error">
            {{ actionError.message }}
            <span class="studio-error__code">{{ actionError.code }}</span>
          </p>
          <p v-if="actionNotice !== ''" class="studio-notice">{{ actionNotice }}</p>
          <p v-if="manifestError !== ''" class="studio-error">{{ manifestError }}</p>

          <StateMessage
            v-if="profileState === 'empty'"
            state="empty"
            title="Профиля пока нет"
            detail="Создайте черновик: в нём появятся части тела, кости рига и голос."
          />

          <ul v-else class="studio-sheet">
            <li
              v-for="version in versions"
              :key="version.id"
              class="studio-sheet__row"
              :data-selected="version.id === selectedVersionId"
            >
              <div>
                <p class="studio-sheet__title">Версия {{ version.versionNumber }}</p>
                <p class="studio-sheet__meta">
                  частей: {{ version.document.parts.length }} · костей:
                  {{ version.document.bones.length }} · поз: {{ version.document.poses.length }}
                </p>
              </div>
              <div class="profile__row-meta">
                <StatusBadge :value="version.status" />
                <button
                  class="studio-button"
                  type="button"
                  :disabled="busy"
                  @click="selectVersion(version.id)"
                >
                  Открыть
                </button>
                <button
                  v-if="version.status === 'draft'"
                  class="studio-button"
                  type="button"
                  :disabled="busy"
                  @click="submitVersion(version.id)"
                >
                  На проверку
                </button>
                <button
                  v-if="version.status === 'pending_approval'"
                  class="studio-button studio-button--primary"
                  type="button"
                  :disabled="busy"
                  @click="approveVersion(version.id)"
                >
                  Утвердить
                </button>
                <button
                  v-if="version.status !== 'archived'"
                  class="studio-button"
                  type="button"
                  :disabled="busy"
                  @click="archiveVersion(version.id)"
                >
                  Архивировать
                </button>
              </div>
            </li>
          </ul>
        </div>
      </div>

      <div class="studio-panel">
        <div class="studio-panel__header">
          <h2 class="studio-panel__title">Предпросмотр персонажа</h2>
          <p class="studio-panel__note">
            Тот же расчёт кинематики, что и в рендере: предпросмотр не может
            разойтись с кадром.
          </p>
        </div>

        <div class="studio-panel__body profile__preview">
          <canvas
            ref="canvas"
            class="profile__canvas"
            :width="PREVIEW_WIDTH"
            :height="PREVIEW_WIDTH"
            data-testid="profile-canvas"
          ></canvas>

          <div class="profile__preview-side">
            <p class="profile__preview-hint">
              Поворот кости меняет позу сразу: выберите кость и поверните её.
            </p>
            <ul class="profile__bones">
              <li v-for="bone in draft?.bones ?? []" :key="bone.id" class="profile__bone">
                <span class="profile__bone-name">{{ bone.name }}</span>
                <span class="profile__bone-angle">{{ bone.rotation }}°</span>
                <button
                  class="studio-button"
                  type="button"
                  :disabled="!isDraft"
                  @click="rotateBone(bone.id, -15)"
                >
                  −15°
                </button>
                <button
                  class="studio-button"
                  type="button"
                  :disabled="!isDraft"
                  @click="rotateBone(bone.id, 15)"
                >
                  +15°
                </button>
              </li>
            </ul>
            <p v-if="(draft?.bones.length ?? 0) === 0" class="profile__preview-hint">
              Костей пока нет: добавьте их в разделе рига.
            </p>
          </div>
        </div>
      </div>

      <div class="studio-panel">
        <div class="studio-panel__header">
          <h2 class="studio-panel__title">Документ версии</h2>
          <button
            class="studio-button studio-button--primary"
            type="button"
            :disabled="!isDraft || busy"
            @click="saveDraft"
          >
            Сохранить
          </button>
        </div>

        <div class="studio-panel__body profile__editor">
          <p v-if="!isDraft && selectedVersion !== null" class="profile__readonly">
            Версия {{ selectedVersion.versionNumber }} имеет статус
            «{{ selectedVersion.status }}»: её документ неизменяем. Для правок создайте
            черновик.
          </p>

          <section class="profile__section">
            <header class="profile__section-header">
              <h3 class="profile__section-title">Части тела</h3>
              <button class="studio-button" type="button" :disabled="!isDraft" @click="addPart">
                Добавить часть
              </button>
            </header>

            <p v-if="(draft?.parts.length ?? 0) === 0" class="profile__hint">
              Части не заданы: без них профиль нельзя утвердить.
            </p>

            <ul class="profile__items">
              <li v-for="part in draft?.parts ?? []" :key="part.id" class="profile__item">
                <label class="studio-field">
                  <span class="studio-field__label">Название</span>
                  <input
                    class="studio-field__control"
                    type="text"
                    :value="part.name"
                    :disabled="!isDraft"
                    @input="updatePart(part.id, { name: ($event.target as HTMLInputElement).value })"
                  />
                </label>

                <label class="studio-field">
                  <span class="studio-field__label">Материал</span>
                  <select
                    class="studio-field__control"
                    :value="part.assetId"
                    :disabled="!isDraft"
                    @change="updatePart(part.id, { assetId: ($event.target as HTMLSelectElement).value })"
                  >
                    <option value="">Выберите материал</option>
                    <option v-for="asset in imageAssets" :key="asset.id" :value="asset.id">
                      {{ asset.name }}
                    </option>
                  </select>
                </label>

                <label class="studio-field">
                  <span class="studio-field__label">Кость</span>
                  <select
                    class="studio-field__control"
                    :value="part.boneId ?? ''"
                    :disabled="!isDraft"
                    @change="
                      updatePart(part.id, {
                        boneId:
                          ($event.target as HTMLSelectElement).value === ''
                            ? null
                            : ($event.target as HTMLSelectElement).value,
                      })
                    "
                  >
                    <option value="">Без кости</option>
                    <option v-for="bone in draft?.bones ?? []" :key="bone.id" :value="bone.id">
                      {{ bone.name }}
                    </option>
                  </select>
                </label>

                <label class="studio-field">
                  <span class="studio-field__label">Опорная точка X</span>
                  <input
                    class="studio-field__control"
                    type="number"
                    step="0.05"
                    :value="part.pivotX"
                    :disabled="!isDraft"
                    @input="
                      updatePart(part.id, {
                        pivotX: Number(($event.target as HTMLInputElement).value),
                      })
                    "
                  />
                </label>

                <label class="studio-field">
                  <span class="studio-field__label">Опорная точка Y</span>
                  <input
                    class="studio-field__control"
                    type="number"
                    step="0.05"
                    :value="part.pivotY"
                    :disabled="!isDraft"
                    @input="
                      updatePart(part.id, {
                        pivotY: Number(($event.target as HTMLInputElement).value),
                      })
                    "
                  />
                </label>

                <label class="studio-field">
                  <span class="studio-field__label">Сдвиг X</span>
                  <input
                    class="studio-field__control"
                    type="number"
                    step="0.01"
                    :value="part.offsetX"
                    :disabled="!isDraft"
                    @input="
                      updatePart(part.id, {
                        offsetX: Number(($event.target as HTMLInputElement).value),
                      })
                    "
                  />
                </label>

                <label class="studio-field">
                  <span class="studio-field__label">Сдвиг Y</span>
                  <input
                    class="studio-field__control"
                    type="number"
                    step="0.01"
                    :value="part.offsetY"
                    :disabled="!isDraft"
                    @input="
                      updatePart(part.id, {
                        offsetY: Number(($event.target as HTMLInputElement).value),
                      })
                    "
                  />
                </label>

                <label class="studio-field">
                  <span class="studio-field__label">Поворот</span>
                  <input
                    class="studio-field__control"
                    type="number"
                    step="1"
                    :value="part.rotation"
                    :disabled="!isDraft"
                    @input="
                      updatePart(part.id, {
                        rotation: Number(($event.target as HTMLInputElement).value),
                      })
                    "
                  />
                </label>

                <label class="studio-field">
                  <span class="studio-field__label">Масштаб</span>
                  <input
                    class="studio-field__control"
                    type="number"
                    step="0.05"
                    :value="part.scale"
                    :disabled="!isDraft"
                    @input="
                      updatePart(part.id, {
                        scale: Number(($event.target as HTMLInputElement).value),
                      })
                    "
                  />
                </label>

                <label class="studio-field">
                  <span class="studio-field__label">Слой</span>
                  <input
                    class="studio-field__control"
                    type="number"
                    step="1"
                    :value="part.zIndex"
                    :disabled="!isDraft"
                    @input="
                      updatePart(part.id, {
                        zIndex: Number(($event.target as HTMLInputElement).value),
                      })
                    "
                  />
                </label>

                <button
                  class="studio-button"
                  type="button"
                  :disabled="!isDraft"
                  @click="removePart(part.id)"
                >
                  Удалить
                </button>
              </li>
            </ul>
          </section>

          <section class="profile__section">
            <header class="profile__section-header">
              <h3 class="profile__section-title">Риг</h3>
              <button class="studio-button" type="button" :disabled="!isDraft" @click="addBone">
                Добавить кость
              </button>
            </header>

            <ul class="profile__items">
              <li v-for="bone in draft?.bones ?? []" :key="bone.id" class="profile__item">
                <label class="studio-field">
                  <span class="studio-field__label">Название</span>
                  <input
                    class="studio-field__control"
                    type="text"
                    :value="bone.name"
                    :disabled="!isDraft"
                    @input="updateBone(bone.id, { name: ($event.target as HTMLInputElement).value })"
                  />
                </label>

                <label class="studio-field">
                  <span class="studio-field__label">Родитель</span>
                  <select
                    class="studio-field__control"
                    :value="bone.parentId ?? ''"
                    :disabled="!isDraft"
                    @change="
                      updateBone(bone.id, {
                        parentId:
                          ($event.target as HTMLSelectElement).value === ''
                            ? null
                            : ($event.target as HTMLSelectElement).value,
                      })
                    "
                  >
                    <option value="">Корень</option>
                    <option
                      v-for="candidate in draft?.bones ?? []"
                      :key="candidate.id"
                      :value="candidate.id"
                      :disabled="candidate.id === bone.id"
                    >
                      {{ candidate.name }}
                    </option>
                  </select>
                </label>

                <label class="studio-field">
                  <span class="studio-field__label">Сдвиг X</span>
                  <input
                    class="studio-field__control"
                    type="number"
                    step="0.01"
                    :value="bone.offsetX"
                    :disabled="!isDraft"
                    @input="
                      updateBone(bone.id, {
                        offsetX: Number(($event.target as HTMLInputElement).value),
                      })
                    "
                  />
                </label>

                <label class="studio-field">
                  <span class="studio-field__label">Сдвиг Y</span>
                  <input
                    class="studio-field__control"
                    type="number"
                    step="0.01"
                    :value="bone.offsetY"
                    :disabled="!isDraft"
                    @input="
                      updateBone(bone.id, {
                        offsetY: Number(($event.target as HTMLInputElement).value),
                      })
                    "
                  />
                </label>

                <label class="studio-field">
                  <span class="studio-field__label">Поворот</span>
                  <input
                    class="studio-field__control"
                    type="number"
                    step="1"
                    :value="bone.rotation"
                    :disabled="!isDraft"
                    @input="
                      updateBone(bone.id, {
                        rotation: Number(($event.target as HTMLInputElement).value),
                      })
                    "
                  />
                </label>

                <button
                  class="studio-button"
                  type="button"
                  :disabled="!isDraft"
                  @click="removeBone(bone.id)"
                >
                  Удалить
                </button>
              </li>
            </ul>
          </section>

          <section class="profile__section">
            <header class="profile__section-header">
              <h3 class="profile__section-title">Роли костей</h3>
              <button
                class="studio-button"
                type="button"
                :disabled="!isDraft"
                @click="addBoneRole"
              >
                Добавить роль
              </button>
            </header>

            <p class="profile__hint">
              Анимационные клипы адресуют кость по роли, поэтому один клип работает
              с разными персонажами.
            </p>

            <ul class="profile__items">
              <li v-for="entry in boneRoleEntries" :key="entry.role" class="profile__item">
                <label class="studio-field">
                  <span class="studio-field__label">Роль</span>
                  <input
                    class="studio-field__control"
                    type="text"
                    :value="entry.role"
                    :disabled="!isDraft"
                    @change="renameBoneRole(entry.role, ($event.target as HTMLInputElement).value)"
                  />
                </label>

                <label class="studio-field">
                  <span class="studio-field__label">Кость</span>
                  <select
                    class="studio-field__control"
                    :value="entry.boneId"
                    :disabled="!isDraft"
                    @change="updateBoneRole(entry.role, ($event.target as HTMLSelectElement).value)"
                  >
                    <option
                      v-for="bone in draft?.bones ?? []"
                      :key="bone.id"
                      :value="bone.id"
                    >
                      {{ bone.name }}
                    </option>
                  </select>
                </label>

                <button
                  class="studio-button"
                  type="button"
                  :disabled="!isDraft"
                  @click="removeBoneRole(entry.role)"
                >
                  Удалить
                </button>
              </li>
            </ul>
          </section>

          <section class="profile__section">
            <header class="profile__section-header">
              <h3 class="profile__section-title">Позы</h3>
              <button class="studio-button" type="button" :disabled="!isDraft" @click="savePose">
                Сохранить позу
              </button>
            </header>

            <ul class="profile__poses">
              <li v-for="pose in draft?.poses ?? []" :key="pose.id" class="profile__pose">
                <span class="profile__pose-name">{{ pose.name }}</span>
                <button
                  class="studio-button"
                  type="button"
                  :disabled="!isDraft"
                  @click="applyPose(pose.id)"
                >
                  {{ appliedPoseId === pose.id ? 'Снять' : 'Применить' }}
                </button>
                <button
                  class="studio-button"
                  type="button"
                  :disabled="!isDraft"
                  @click="removePose(pose.id)"
                >
                  Удалить
                </button>
              </li>
            </ul>
          </section>

          <section class="profile__section">
            <header class="profile__section-header">
              <h3 class="studio-panel__title">Голос</h3>
            </header>

            <div class="profile__voice">
              <label class="studio-field">
                <span class="studio-field__label">Голосовая модель</span>
                <select
                  class="studio-field__control"
                  :value="draft?.voice.voiceModelId ?? ''"
                  :disabled="!isDraft"
                  @change="updateVoice(($event.target as HTMLSelectElement).value)"
                >
                  <option value="">Без голоса</option>
                  <option v-for="voice in voices.data.value ?? []" :key="voice.id" :value="voice.id">
                    {{ voice.name }} · {{ voice.language }}
                  </option>
                </select>
              </label>

              <label class="studio-field">
                <span class="studio-field__label">Скорость</span>
                <input
                  class="studio-field__control"
                  type="number"
                  step="0.05"
                  min="0.5"
                  max="2"
                  :value="draft?.voice.speed ?? 1"
                  :disabled="!isDraft"
                  @input="
                    draft !== null &&
                    (draft = {
                      ...draft,
                      voice: {
                        ...draft.voice,
                        speed: Number(($event.target as HTMLInputElement).value),
                      },
                    })
                  "
                />
              </label>

              <label class="studio-field">
                <span class="studio-field__label">Тон</span>
                <input
                  class="studio-field__control"
                  type="number"
                  step="0.5"
                  min="-12"
                  max="12"
                  :value="draft?.voice.pitch ?? 0"
                  :disabled="!isDraft"
                  @input="
                    draft !== null &&
                    (draft = {
                      ...draft,
                      voice: {
                        ...draft.voice,
                        pitch: Number(($event.target as HTMLInputElement).value),
                      },
                    })
                  "
                />
              </label>

              <label class="studio-field">
                <span class="studio-field__label">Пауза, мс</span>
                <input
                  class="studio-field__control"
                  type="number"
                  step="50"
                  min="0"
                  max="10000"
                  :value="draft?.voice.pauseMs ?? 0"
                  :disabled="!isDraft"
                  @input="
                    draft !== null &&
                    (draft = {
                      ...draft,
                      voice: {
                        ...draft.voice,
                        pauseMs: Number(($event.target as HTMLInputElement).value),
                      },
                    })
                  "
                />
              </label>
            </div>
          </section>
        </div>
      </div>

      <div class="studio-panel">
        <div class="studio-panel__header">
          <h2 class="studio-panel__title">Привязка к сцене</h2>
          <p class="studio-panel__note">
            Сцена помнит точную утверждённую версию: новая версия профиля не
            меняет уже собранную сцену молча.
          </p>
        </div>

        <div class="studio-panel__body profile__scene">
          <label class="studio-field">
            <span class="studio-field__label">Эпизод</span>
            <select v-model="selectedEpisodeId" class="studio-field__control">
              <option value="">Выберите эпизод</option>
              <option v-for="episode in episodes.data.value ?? []" :key="episode.id" :value="episode.id">
                {{ episode.episodeNumber }}. {{ episode.title }}
              </option>
            </select>
          </label>

          <label class="studio-field">
            <span class="studio-field__label">Сцена</span>
            <select v-model="selectedSceneId" class="studio-field__control">
              <option value="">Выберите сцену</option>
              <option v-for="scene in scenes" :key="scene.id" :value="scene.id">
                {{ scene.sortOrder }}. {{ scene.title }}
              </option>
            </select>
          </label>

          <button
            class="studio-button studio-button--primary"
            type="button"
            :disabled="busy || approvedVersion === null || selectedSceneId === ''"
            @click="bindProfile"
          >
            Привязать утверждённую версию
          </button>

          <p v-if="approvedVersion === null" class="profile__hint">
            Утверждённой версии пока нет: привязать сцену не к чему.
          </p>

          <ul class="studio-sheet">
            <li v-for="binding in bindings" :key="binding.characterId" class="studio-sheet__row">
              <div>
                <p class="studio-sheet__title">{{ binding.characterName }}</p>
                <p class="studio-sheet__meta">версия {{ binding.versionNumber }}</p>
              </div>
              <div class="profile__row-meta">
                <StatusBadge :value="binding.status" />
                <button
                  class="studio-button"
                  type="button"
                  :disabled="busy"
                  @click="unbindProfile(binding.characterId)"
                >
                  Отвязать
                </button>
              </div>
            </li>
          </ul>
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.profile {
  display: flex;
  flex-direction: column;
  gap: var(--space-6);
  max-width: 82rem;
}

.profile__header {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.profile__title {
  margin: 0;
  font-family: var(--font-display);
  font-size: clamp(1.5rem, 3vw, 2rem);
  font-weight: 600;
  letter-spacing: -0.02em;
}

.profile__lead {
  margin: 0;
  max-width: 56rem;
  color: var(--color-text-muted);
}

.profile__back {
  color: var(--color-accent);
  font-size: 0.875rem;
}

.profile__panels {
  display: flex;
  flex-direction: column;
  gap: var(--space-6);
}

.profile__row-meta {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  flex-wrap: wrap;
}

.profile__preview {
  display: grid;
  grid-template-columns: minmax(18rem, 28rem) 1fr;
  gap: var(--space-6);
  align-items: start;
}

.profile__canvas {
  width: 100%;
  height: auto;
  border: 1px solid var(--color-line);
  border-radius: var(--radius-md);
  background: #141821;
}

.profile__preview-side {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.profile__preview-hint,
.profile__hint {
  margin: 0;
  color: var(--color-text-muted);
  font-size: 0.875rem;
}

.profile__bones {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  margin: 0;
  padding: 0;
  list-style: none;
}

.profile__bone {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}

.profile__bone-name {
  flex: 1;
  font-size: 0.9375rem;
}

.profile__bone-angle {
  font-family: var(--font-mono);
  font-size: 0.8125rem;
  color: var(--color-text-muted);
}

.profile__editor {
  display: flex;
  flex-direction: column;
  gap: var(--space-6);
}

.profile__section {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.profile__section-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
}

.profile__section-title {
  margin: 0;
  font-family: var(--font-display);
  font-size: 1.0625rem;
  font-weight: 600;
}

.profile__items {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  margin: 0;
  padding: 0;
  list-style: none;
}

.profile__item {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr));
  gap: var(--space-3);
  align-items: end;
  padding: var(--space-3);
  border: 1px solid var(--color-line);
  border-radius: var(--radius-md);
}

.profile__poses {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  margin: 0;
  padding: 0;
  list-style: none;
}

.profile__pose {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}

.profile__pose-name {
  flex: 1;
  font-size: 0.9375rem;
}

.profile__voice {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(11rem, 1fr));
  gap: var(--space-4);
}

.profile__readonly {
  margin: 0;
  padding: var(--space-3);
  border: 1px solid var(--color-warning);
  border-radius: var(--radius-md);
  color: var(--color-text-muted);
  font-size: 0.9375rem;
}

.profile__scene {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  align-items: flex-start;
}

.studio-notice {
  margin: 0;
  color: var(--color-ok);
  font-size: 0.875rem;
}
</style>
