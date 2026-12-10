<script setup lang="ts">
/**
 * Канонические материалы проекта.
 *
 * Экран — рабочее место утверждения: материал создаётся из конкретного ассета
 * библиотеки, версия неизменяема, а решение по версии фиксируется в истории.
 * Интерфейс не меняет содержимое версии: замена материала — это новая версия
 * с причиной, а не правка утверждённого файла.
 */
import { computed, onMounted, ref, watch } from 'vue';
import type {
  AssetResponse,
  CanonicalAssetResponse,
  CanonicalVersionResponse,
  CharacterResponse,
} from '@mig-studio/contracts';
import { CANONICAL_KIND_VALUES } from '@mig-studio/shared';

import { useStudioApi } from '../../shared/api/use-api';
import { useResource } from '../../shared/api/use-resource';
import { ApiError, toApiError } from '../../shared/api/errors';
import { useStudioStore } from '../../shared/state/studio';
import StateMessage from '../../shared/ui/StateMessage.vue';
import StatusBadge from '../../shared/ui/StatusBadge.vue';
import ConfirmDialog from '../../shared/ui/ConfirmDialog.vue';

const props = defineProps<{
  /** Идентификатор проекта из маршрута. */
  readonly projectId: string;
}>();

const api = useStudioApi();
const studio = useStudioStore();

/** Подписи видов канонического материала. */
const KIND_LABELS: Readonly<Record<string, string>> = {
  model_sheet: 'Ракурсная карта',
  turnaround: 'Разворот',
  reference: 'Референс',
};

const canonical = useResource<CanonicalAssetResponse[]>({
  loader: (signal) => api.listCanonicalAssets(props.projectId, signal),
  isEmpty: (value) => value.length === 0,
});

const { state: canonicalState, error: canonicalError, data: canonicalData } = canonical;

const characters = useResource<CharacterResponse[]>({
  loader: (signal) => api.listCharacters(props.projectId, signal),
  isEmpty: (value) => value.length === 0,
});

const assets = useResource<AssetResponse[]>({
  loader: (signal) => api.listAssets(props.projectId, {}, signal),
  isEmpty: (value) => value.length === 0,
});

const { data: charactersData } = characters;
const { data: assetsData } = assets;

// Форма создания версии.
const formCharacterId = ref<string>('');
const formAssetId = ref<string>('');
const formKind = ref<string>('model_sheet');
const formName = ref<string>('');
const formReplacementReason = ref<string>('');
const creating = ref<boolean>(false);
const createError = ref<ApiError | null>(null);
const createNotice = ref<string>('');

/**
 * Материал, замена которого подтверждается пользователем.
 *
 * Замена утверждённого материала меняет канон проекта, поэтому решение
 * оформляется отдельным шагом подтверждения, а не «галочкой» в форме.
 */
const pendingReplacement = ref<CanonicalAssetResponse | null>(null);

/** Материал, к которому готовится замена: персонаж и вид. */
const replacementTarget = ref<{ characterId: string; kind: string } | null>(null);

// Действия над версией.
const busyVersionId = ref<string | null>(null);
const actionError = ref<ApiError | null>(null);
const actionNotice = ref<string>('');
const reasonDrafts = ref<Record<string, string>>({});

/** Ассеты, пригодные в качестве источника версии. */
const sourceAssets = computed<AssetResponse[]>(() =>
  (assetsData.value ?? []).filter((asset) => !asset.isCanonical && asset.status !== 'archived'),
);

/** Количество канонических материалов проекта. */
const materialCount = computed<number>(() => canonicalData.value?.length ?? 0);

/** Создаёт версию канонического материала из выбранного ассета. */
async function createVersion(input: {
  readonly confirmReplacement: boolean;
}): Promise<void> {
  if (formCharacterId.value === '' || formAssetId.value === '') {
    createError.value = new ApiError({
      code: 'VALIDATION_FAILED',
      message: 'Выберите персонажа и материал-источник.',
      status: 400,
    });
    return;
  }

  creating.value = true;
  createError.value = null;
  createNotice.value = '';

  try {
    await api.createCanonicalVersion(props.projectId, formCharacterId.value, {
      assetId: formAssetId.value,
      kind: formKind.value as (typeof CANONICAL_KIND_VALUES)[number],
      ...(formName.value.trim() === '' ? {} : { name: formName.value.trim() }),
      ...(input.confirmReplacement ? { confirmReplacement: true } : {}),
      ...(formReplacementReason.value.trim() === ''
        ? {}
        : { replacementReason: formReplacementReason.value.trim() }),
    });

    createNotice.value = 'Версия создана в статусе черновика.';
    formAssetId.value = '';
    formName.value = '';
    formReplacementReason.value = '';
    pendingReplacement.value = null;
    replacementTarget.value = null;
    await canonical.reload();
    await assets.reload();
  } catch (error: unknown) {
    createError.value = toApiError(error);
  } finally {
    creating.value = false;
  }
}

/**
 * Отправляет форму создания версии.
 *
 * Если у персонажа уже есть утверждённый материал того же вида, сначала
 * запрашивается подтверждение замены: она меняет канон проекта.
 */
async function submitVersionForm(): Promise<void> {
  const characterId = formCharacterId.value;
  const kind = formKind.value;

  const existing = (canonicalData.value ?? []).find(
    (material) => material.characterId === characterId && material.kind === kind,
  );

  if (existing !== undefined && existing.approvedVersionId !== null) {
    pendingReplacement.value = existing;
    replacementTarget.value = { characterId, kind };
    return;
  }

  await createVersion({ confirmReplacement: false });
}

/** Подтверждает замену утверждённого материала и создаёт новую версию. */
async function confirmReplacement(): Promise<void> {
  await createVersion({ confirmReplacement: true });
}

/** Отправляет версию на проверку. */
async function submitVersion(material: CanonicalAssetResponse, version: CanonicalVersionResponse): Promise<void> {
  await runVersionAction(version, () => api.submitCanonicalVersion(material.id, version.id));
}

/** Утверждает версию: при замене причина обязательна. */
async function approveVersion(material: CanonicalAssetResponse, version: CanonicalVersionResponse): Promise<void> {
  const reason = (reasonDrafts.value[version.id] ?? '').trim();
  await runVersionAction(version, () =>
    api.approveCanonicalVersion(material.id, version.id, reason === '' ? {} : { reason }),
  );
}

/** Отклоняет версию с указанием причины. */
async function rejectVersion(material: CanonicalAssetResponse, version: CanonicalVersionResponse): Promise<void> {
  const reason = (reasonDrafts.value[version.id] ?? '').trim();
  await runVersionAction(version, () =>
    api.rejectCanonicalVersion(material.id, version.id, reason === '' ? {} : { reason }),
  );
}

/** Архивирует версию. */
async function archiveVersion(material: CanonicalAssetResponse, version: CanonicalVersionResponse): Promise<void> {
  await runVersionAction(version, () => api.archiveCanonicalVersion(material.id, version.id));
}

/** Восстанавливает архивированную версию. */
async function restoreVersion(material: CanonicalAssetResponse, version: CanonicalVersionResponse): Promise<void> {
  await runVersionAction(version, () => api.restoreCanonicalVersion(material.id, version.id));
}

/** Выполняет действие над версией и обновляет список материалов. */
async function runVersionAction(
  version: CanonicalVersionResponse,
  action: () => Promise<unknown>,
): Promise<void> {
  busyVersionId.value = version.id;
  actionError.value = null;
  actionNotice.value = '';

  try {
    await action();
    actionNotice.value = `Версия ${version.versionNumber}: решение принято.`;
    await canonical.reload();
  } catch (error: unknown) {
    actionError.value = toApiError(error);
  } finally {
    busyVersionId.value = null;
  }
}

/** Адрес содержимого версии: файл отдаётся по идентификатору версии. */
function contentUrl(material: CanonicalAssetResponse, version: CanonicalVersionResponse): string {
  return `/api/v1/canonical-assets/${encodeURIComponent(material.id)}/versions/${encodeURIComponent(version.id)}/content`;
}

/** Возвращает русскую подпись вида материала. */
function kindLabel(value: string): string {
  return KIND_LABELS[value] ?? value;
}

/** Форматирует размер файла в человекочитаемом виде. */
function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} Б`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} КБ`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;
}

function reload(): void {
  void canonical.reload();
  void characters.reload();
  void assets.reload();
}

onMounted(reload);
watch(() => props.projectId, reload);
</script>

<template>
  <section class="canonical">
    <header class="canonical__header">
      <h1 class="canonical__title">Канонические материалы · {{ studio.selectedProject?.name ?? 'Проект' }}</h1>
      <p class="canonical__lead">
        Утверждённый материал — это версия с неизменяемым файлом и подтверждённой
        контрольной суммой. Замена материала создаёт новую версию с причиной:
        прежняя версия остаётся в истории и на диске.
      </p>
    </header>

    <div class="studio-panel">
      <div class="studio-panel__header">
        <h2 class="studio-panel__title">Новая версия материала</h2>
        <p class="studio-panel__note">
          Источник — конкретный файл библиотеки. Он переходит в канонический
          каталог вместе со своей контрольной суммой.
        </p>
      </div>

      <form class="studio-panel__body canonical__form" @submit.prevent="submitVersionForm">
        <label class="studio-field">
          <span class="studio-field__label">Персонаж</span>
          <select v-model="formCharacterId" class="studio-field__control" :disabled="creating">
            <option value="">Выберите персонажа</option>
            <option v-for="character in charactersData ?? []" :key="character.id" :value="character.id">
              {{ character.name }}
            </option>
          </select>
        </label>

        <label class="studio-field">
          <span class="studio-field__label">Материал-источник</span>
          <select v-model="formAssetId" class="studio-field__control" :disabled="creating">
            <option value="">Выберите файл библиотеки</option>
            <option v-for="asset in sourceAssets" :key="asset.id" :value="asset.id">
              {{ asset.name }} · {{ asset.mimeType }}
            </option>
          </select>
          <span v-if="sourceAssets.length === 0" class="studio-field__hint">
            Свободных файлов нет: импортируйте материал в библиотеку проекта.
          </span>
        </label>

        <label class="studio-field">
          <span class="studio-field__label">Вид материала</span>
          <select v-model="formKind" class="studio-field__control" :disabled="creating">
            <option v-for="value in CANONICAL_KIND_VALUES" :key="value" :value="value">
              {{ kindLabel(value) }}
            </option>
          </select>
        </label>

        <label class="studio-field">
          <span class="studio-field__label">Название материала</span>
          <input
            v-model="formName"
            class="studio-field__control"
            type="text"
            maxlength="120"
            :disabled="creating"
          />
          <span class="studio-field__hint">Пусто — берётся имя файла-источника.</span>
        </label>

        <label class="studio-field">
          <span class="studio-field__label">Причина замены</span>
          <input
            v-model="formReplacementReason"
            class="studio-field__control"
            type="text"
            maxlength="1000"
            :disabled="creating"
          />
          <span class="studio-field__hint">
            Обязательна, если материал уже утверждён: решение должно быть объяснимо.
          </span>
        </label>

        <ConfirmDialog
          v-if="pendingReplacement !== null"
          title="Заменить утверждённый канонический материал?"
          :description="`У персонажа «${pendingReplacement.characterName}» уже утверждён материал «${pendingReplacement.name}». Новая верция станет заменой после утверждения, прежняя останется в истории и на диске.`"
          confirm-label="Подтвердить замену"
          :busy="creating"
          @confirm="confirmReplacement"
          @cancel="pendingReplacement = null; replacementTarget = null"
        />

        <div class="canonical__form-actions">
          <button class="studio-button studio-button--primary" type="submit" :disabled="creating">
            {{ creating ? 'Создаю…' : 'Создать версию' }}
          </button>
        </div>

        <p v-if="createNotice !== ''" class="canonical__notice">{{ createNotice }}</p>

        <p v-if="createError !== null" class="studio-error">
          {{ createError.message }}
          <span class="studio-error__code">{{ createError.code }}</span>
        </p>
      </form>
    </div>

    <div class="studio-panel">
      <div class="studio-panel__header">
        <h2 class="studio-panel__title">Материалы проекта</h2>
        <p class="studio-panel__note">Всего материалов: {{ materialCount }}.</p>
        <button class="studio-button" type="button" @click="reload">Обновить</button>
      </div>

      <div class="studio-panel__body">
        <StateMessage
          v-if="canonicalState === 'loading'"
          state="loading"
          title="Загружаю канонические материалы"
          detail="Читаю историю версий проекта."
        />
        <StateMessage
          v-else-if="canonicalState === 'offline'"
          state="offline"
          title="Backend недоступен"
          detail="Запустите студию командой npm run dev и повторите попытку."
          :error="canonicalError"
        />
        <StateMessage
          v-else-if="canonicalState === 'error'"
          state="error"
          title="Не удалось загрузить канонические материалы"
          :detail="canonicalError?.message ?? ''"
          :error="canonicalError"
        />
        <StateMessage
          v-else-if="canonicalState === 'empty'"
          state="empty"
          title="Канонических материалов пока нет"
          detail="Создайте первую версию из файла библиотеки проекта."
        />

        <div v-else class="canonical__materials">
          <article v-for="material in canonicalData ?? []" :key="material.id" class="canonical__material">
            <header class="canonical__material-header">
              <div>
                <h3 class="canonical__material-title">{{ material.name }}</h3>
                <p class="studio-sheet__meta">
                  {{ material.characterName }} · {{ kindLabel(material.kind) }}
                </p>
              </div>
              <StatusBadge :value="material.status" />
            </header>

            <p v-if="material.approvedVersionId === null" class="canonical__hint">
              Утверждённой версии нет: материал нельзя использовать в производстве.
            </p>

            <ul class="studio-sheet">
              <li v-for="version in material.versions" :key="version.id" class="studio-sheet__row">
                <span class="studio-sheet__index">v{{ version.versionNumber }}</span>

                <div>
                  <p class="studio-sheet__title">
                    <a class="canonical__link" :href="contentUrl(material, version)" target="_blank" rel="noreferrer">
                      {{ version.originalFilename }}
                    </a>
                  </p>
                  <p class="studio-sheet__meta canonical__row-meta">
                    {{ version.mimeType }} · {{ formatBytes(version.sizeBytes) }} ·
                    SHA-256 {{ version.checksumSha256.slice(0, 12) }}…
                    <span v-if="version.replacementReason !== null">
                      · причина: {{ version.replacementReason }}
                    </span>
                  </p>
                  <p class="studio-sheet__meta canonical__row-meta">
                    Создана: {{ version.createdAt }} ·
                    <span v-if="version.submittedAt !== null">на проверке: {{ version.submittedAt }} ·</span>
                    <span v-if="version.approvedAt !== null">утверждена: {{ version.approvedAt }} ·</span>
                    <span v-if="version.archivedAt !== null">в архиве: {{ version.archivedAt }}</span>
                  </p>
                </div>

                <div class="canonical__row-actions">
                  <StatusBadge :value="version.status" />

                  <button
                    v-if="version.status === 'draft'"
                    class="studio-button"
                    type="button"
                    :disabled="busyVersionId === version.id"
                    @click="submitVersion(material, version)"
                  >
                    На проверку
                  </button>

                  <input
                    v-if="version.status === 'draft' || version.status === 'pending_approval'"
                    v-model="reasonDrafts[version.id]"
                    class="canonical__reason"
                    type="text"
                    maxlength="1000"
                    placeholder="Причина решения"
                    :disabled="busyVersionId === version.id"
                  />

                  <button
                    v-if="version.status === 'draft' || version.status === 'pending_approval'"
                    class="studio-button studio-button--primary"
                    type="button"
                    :disabled="busyVersionId === version.id"
                    @click="approveVersion(material, version)"
                  >
                    Утвердить
                  </button>

                  <button
                    v-if="version.status === 'pending_approval'"
                    class="studio-button"
                    type="button"
                    :disabled="busyVersionId === version.id"
                    @click="rejectVersion(material, version)"
                  >
                    Отклонить
                  </button>

                  <button
                    v-if="version.status !== 'archived'"
                    class="studio-button"
                    type="button"
                    :disabled="busyVersionId === version.id"
                    @click="archiveVersion(material, version)"
                  >
                    В архив
                  </button>

                  <button
                    v-if="version.status === 'archived'"
                    class="studio-button"
                    type="button"
                    :disabled="busyVersionId === version.id"
                    @click="restoreVersion(material, version)"
                  >
                    Вернуть в строй
                  </button>
                </div>
              </li>
            </ul>
          </article>
        </div>

        <p v-if="actionNotice !== ''" class="canonical__notice">{{ actionNotice }}</p>

        <p v-if="actionError !== null" class="studio-error">
          {{ actionError.message }}
          <span class="studio-error__code">{{ actionError.code }}</span>
        </p>
      </div>
    </div>
  </section>
</template>

<style scoped>
.canonical {
  display: flex;
  flex-direction: column;
  gap: var(--space-6);
  max-width: 72rem;
}

.canonical__header {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.canonical__title {
  margin: 0;
  font-family: var(--font-display);
  font-size: clamp(1.5rem, 3vw, 2rem);
  font-weight: 600;
  letter-spacing: -0.02em;
}

.canonical__lead {
  margin: 0;
  max-width: 52rem;
  color: var(--color-text-muted);
}

.canonical__form {
  max-width: 40rem;
}

.canonical__form-actions {
  display: flex;
  gap: var(--space-3);
}

.canonical__check {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  font-size: 0.875rem;
}

.canonical__notice {
  margin: 0;
  font-size: 0.875rem;
  color: var(--color-text-muted);
}

.canonical__materials {
  display: flex;
  flex-direction: column;
  gap: var(--space-6);
}

.canonical__material {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}

.canonical__material-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: var(--space-4);
}

.canonical__material-title {
  margin: 0;
  font-family: var(--font-display);
  font-size: 1.0625rem;
  font-weight: 600;
}

.canonical__hint {
  margin: 0;
  font-size: 0.875rem;
  color: var(--color-warning);
}

.canonical__link {
  color: inherit;
  text-decoration: none;
}

.canonical__link:hover {
  color: var(--color-accent);
  text-decoration: underline;
}

.canonical__row-meta {
  text-align: left;
  overflow-wrap: anywhere;
}

.canonical__row-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: var(--space-2);
}

.canonical__reason {
  min-width: 14rem;
  padding: var(--space-1) var(--space-2);
  background: var(--color-ink);
  border: 1px solid var(--color-line);
  border-radius: var(--radius-sm);
  font-size: 0.8125rem;
}
</style>
