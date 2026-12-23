<script setup lang="ts">
/**
 * История вариантов видео сцены (SPEC-012, этапы D3 и D4).
 *
 * Панель показывает всё, что происходит с клипом после постановки:
 *
 * - **очередь и прогресс** — из задачи Job Manager, а не из выдуманного
 *   счётчика: значение прогресса приходит от worker'а, который отмечает
 *   честные стадии (в очереди, сэмплирование, скачивание, проверка);
 * - **отмена** — запрос отмены уходит в Job Manager, тот прерывает worker'а, а
 *   worker вызывает `POST /interrupt` у ComfyUI;
 * - **превью** — опубликованный MP4 открывается с сервера задачи: путь к
 *   файлу берётся из результата задачи, а не выдумывается интерфейсом;
 * - **приёмка** — пользователь принимает или отклоняет вариант;
 * - **повторная генерация** — новая задача с теми же параметрами и новым
 *   seed: исходный seed остаётся в истории варианта.
 */
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import type { JobResponse, VideoGenerationRequest, VideoVariantResponse } from '@mig-studio/contracts';

import { useStudioApi } from '../../shared/api/use-api';
import { useResource } from '../../shared/api/use-resource';
import { ApiError, toApiError } from '../../shared/api/errors';
import StateMessage from '../../shared/ui/StateMessage.vue';
import StatusBadge from '../../shared/ui/StatusBadge.vue';

const props = defineProps<{
  /** Идентификатор проекта. */
  readonly projectId: string;
  /** Сцена, варианты которой показываются. */
  readonly sceneId: string;
}>();

const api = useStudioApi();

/** Варианты видео сцены. */
const variants = useResource({
  loader: (signal) => api.listVideoVariants(props.projectId, props.sceneId, signal),
  isEmpty: (value) => value.length === 0,
});

const { state: variantsState, error: variantsError, data: variantsData } = variants;

/** Состояния задач: из них берётся прогресс и имя опубликованного файла. */
const jobs = ref<Record<string, JobResponse>>({});
const resultFileNames = ref<Record<string, string>>({});

const actionError = ref<ApiError | null>(null);
const actionNotice = ref<string>('');
const busy = ref<boolean>(false);

let pollTimer: number | null = null;

/** Варианты, задача которых ещё выполняется. */
const activeVariants = computed<VideoVariantResponse[]>(() =>
  (variantsData.value ?? []).filter(
    (variant) => variant.jobStatus === 'queued' || variant.jobStatus === 'running',
  ),
);

/** Задача варианта, если её состояние уже прочитано. */
function jobOf(variant: VideoVariantResponse): JobResponse | null {
  return jobs.value[variant.jobId] ?? null;
}

/** Имя опубликованного файла результата: путь берётся из задачи. */
function resultFileName(variant: VideoVariantResponse): string | null {
  return resultFileNames.value[variant.jobId] ?? null;
}

/** Адрес файла результата для просмотра. */
function resultUrl(variant: VideoVariantResponse): string | null {
  const fileName = resultFileName(variant);
  if (fileName === null) {
    return null;
  }
  return api.getJobResultUrl(variant.jobId, fileName);
}

/** Читает состояние задачи и запоминает имя опубликованного файла. */
async function readJob(jobId: string): Promise<void> {
  const job = await api.getJob(jobId);
  jobs.value = { ...jobs.value, [jobId]: job };

  const files = job.output?.['files'];
  if (!Array.isArray(files)) {
    return;
  }
  for (const file of files) {
    if (typeof file !== 'object' || file === null) {
      continue;
    }
    const path = (file as { readonly path?: unknown }).path;
    if (typeof path !== 'string' || !path.toLowerCase().endsWith('.mp4')) {
      continue;
    }
    const fileName = path.split('/').at(-1);
    if (fileName !== undefined && fileName !== '') {
      resultFileNames.value = { ...resultFileNames.value, [jobId]: fileName };
    }
  }
}

/** Обновляет состояния активных задач и дочитывает имена файлов результата. */
async function refreshJobs(): Promise<void> {
  const variantsList = variantsData.value ?? [];
  const activeIds = variantsList
    .filter((variant) => variant.jobStatus === 'queued' || variant.jobStatus === 'running')
    .map((variant) => variant.jobId);
  const finishedIds = variantsList
    .filter(
      (variant) =>
        variant.assetId !== null && resultFileNames.value[variant.jobId] === undefined,
    )
    .map((variant) => variant.jobId);

  let settled = false;
  for (const jobId of [...activeIds, ...finishedIds]) {
    try {
      const before = jobs.value[jobId]?.status ?? null;
      await readJob(jobId);
      const after = jobs.value[jobId]?.status ?? null;
      if (before !== null && after !== null && before !== after) {
        settled = true;
      }
    } catch (error: unknown) {
      actionError.value = toApiError(error);
    }
  }

  if (settled) {
    await variants.reload();
  }
  if (activeIds.length === 0) {
    stopPolling();
  }
}

/** Запускает опрос состояния задач. */
function startPolling(): void {
  stopPolling();
  pollTimer = window.setInterval(() => {
    void refreshJobs();
  }, 1500);
}

/** Останавливает опрос состояния задач. */
function stopPolling(): void {
  if (pollTimer !== null) {
    window.clearInterval(pollTimer);
    pollTimer = null;
  }
}

/** Выполняет изменяющую операцию и обновляет список вариантов. */
async function runAction(
  notice: string,
  action: () => Promise<void>,
): Promise<void> {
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

/** Принимает вариант: решение остаётся в истории сцены. */
async function accept(variant: VideoVariantResponse): Promise<void> {
  await runAction('Вариант принят.', async () => {
    await api.decideVideoVariant(props.projectId, variant.id, 'accepted');
    await variants.reload();
  });
}

/** Отклоняет вариант. */
async function reject(variant: VideoVariantResponse): Promise<void> {
  await runAction('Вариант отклонён.', async () => {
    await api.decideVideoVariant(props.projectId, variant.id, 'rejected');
    await variants.reload();
  });
}

/** Отменяет задачу: worker прерывает генерацию в ComfyUI. */
async function cancel(variant: VideoVariantResponse): Promise<void> {
  await runAction('Задача отменена.', async () => {
    await api.cancelJob(variant.jobId);
    await variants.reload();
    await refreshJobs();
  });
}

/**
 * Ставит повторную генерацию с теми же параметрами.
 *
 * Seed не переносится: новый клип должен отличаться от предыдущего. Исходный
 * seed остаётся в истории варианта, и его можно ввести вручную, чтобы повторить
 * именно тот результат.
 */
async function repeat(variant: VideoVariantResponse): Promise<void> {
  const request: VideoGenerationRequest = {
    modelId: variant.modelId,
    sceneId: variant.sceneId,
    mode: variant.mode,
    keyframeAssetId: null,
    prompt: variant.prompt,
    negativePrompt: variant.negativePrompt,
    profile: variant.profile,
    seed: null,
    ...(variant.profile === 'custom'
      ? {
          width: variant.width,
          height: variant.height,
          fps: variant.fps,
          durationSeconds: variant.length / variant.fps,
          steps: variant.steps,
          cfg: variant.cfg,
        }
      : {}),
  };

  await runAction('Повторная генерация поставлена в очередь.', async () => {
    await api.generateVideo(props.projectId, request);
    await variants.reload();
    startPolling();
  });
}

/** Перезагружает варианты и состояния задач. */
function reload(): void {
  void variants.reload();
  void refreshJobs();
}

watch(
  () => props.sceneId,
  () => {
    jobs.value = {};
    resultFileNames.value = {};
    reload();
  },
);

// Варианты приходят после первой загрузки: имена опубликованных файлов и
// прогресс активных задач читаются по ним.
watch(variantsData, () => {
  void refreshJobs();
});

watch(activeVariants, (value) => {
  if (value.length > 0) {
    startPolling();
  } else {
    stopPolling();
  }
});

onMounted(reload);
onBeforeUnmount(stopPolling);
</script>

<template>
  <div class="studio-panel">
    <div class="studio-panel__header">
      <h2 class="studio-panel__title">Варианты видео</h2>
      <button class="studio-button" type="button" @click="reload">Обновить</button>
    </div>

    <div class="studio-panel__body">
      <StateMessage
        v-if="variantsState === 'loading'"
        state="loading"
        title="Загружаю варианты видео"
        detail="Читаю историю генераций сцены."
      />
      <StateMessage
        v-else-if="variantsState === 'offline'"
        state="offline"
        title="Backend недоступен"
        detail="Не удалось загрузить историю вариантов."
        :error="variantsError"
      />
      <StateMessage
        v-else-if="variantsState === 'error'"
        state="error"
        title="Не удалось загрузить варианты видео"
        :detail="variantsError?.message ?? ''"
        :error="variantsError"
      />
      <StateMessage
        v-else-if="variantsState === 'empty'"
        state="empty"
        title="Вариантов пока нет"
        detail="Поставьте генерацию — клип появится здесь вместе с прогрессом."
      />

      <ul v-if="(variantsData?.length ?? 0) > 0" class="studio-sheet">
        <li v-for="variant in variantsData ?? []" :key="variant.id" class="studio-sheet__row video__variant">
          <span class="studio-sheet__index">V</span>
          <div class="video__variant-body">
            <p class="studio-sheet__title">
              {{ variant.modelName }} · {{ variant.profile }} · {{ variant.mode }}
            </p>
            <p class="studio-sheet__meta">
              {{ variant.width }}×{{ variant.height }} · {{ variant.length }} кадр(ов) ·
              {{ variant.fps }} FPS · {{ variant.durationSeconds.toFixed(2) }} с · seed
              {{ variant.seed }}
            </p>
            <p class="studio-sheet__meta">{{ variant.prompt }}</p>

            <div class="video__progress">
              <StatusBadge :value="variant.jobStatus" />
              <span class="studio-mono">{{ jobOf(variant)?.progress ?? 0 }}%</span>
              <span class="studio-mono studio-muted">
                попыток: {{ jobOf(variant)?.attempts ?? 0 }}/{{ jobOf(variant)?.maxAttempts ?? 1 }}
              </span>
              <StatusBadge :value="variant.decision" />
            </div>

            <p v-if="variant.errorMessage !== null" class="studio-error">
              {{ variant.errorMessage }}
              <span v-if="variant.errorCode !== null" class="studio-error__code">{{ variant.errorCode }}</span>
            </p>

            <video
              v-if="resultUrl(variant) !== null"
              class="video__preview"
              controls
              preload="metadata"
              :src="resultUrl(variant) ?? undefined"
            ></video>
          </div>

          <div class="video__row-actions">
            <button
              v-if="variant.assetId !== null && variant.decision === 'pending'"
              class="studio-button studio-button--primary"
              type="button"
              :disabled="busy"
              @click="accept(variant)"
            >
              Принять
            </button>
            <button
              v-if="variant.assetId !== null && variant.decision === 'pending'"
              class="studio-button studio-button--danger"
              type="button"
              :disabled="busy"
              @click="reject(variant)"
            >
              Отклонить
            </button>
            <button
              v-if="variant.jobStatus === 'queued' || variant.jobStatus === 'running'"
              class="studio-button studio-button--danger"
              type="button"
              :disabled="busy"
              @click="cancel(variant)"
            >
              Отменить
            </button>
            <button
              class="studio-button"
              type="button"
              :disabled="busy"
              @click="repeat(variant)"
            >
              Сгенерировать заново
            </button>
          </div>
        </li>
      </ul>

      <p v-if="actionError !== null" class="studio-error">
        {{ actionError.message }}
        <span class="studio-error__code">{{ actionError.code }}</span>
      </p>
      <p v-if="actionNotice !== ''" class="video__notice">{{ actionNotice }}</p>
    </div>
  </div>
</template>

<style scoped>
.video__variant-body {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.video__progress {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: var(--space-2);
  font-size: 0.8125rem;
}

.video__preview {
  width: min(28rem, 100%);
  border: 1px solid var(--color-line);
  border-radius: var(--radius-sm);
  background: var(--color-ink);
}

.video__row-actions {
  display: flex;
  align-items: flex-start;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.video__notice {
  margin: 0;
  font-size: 0.8125rem;
  color: var(--color-accent);
}
</style>
