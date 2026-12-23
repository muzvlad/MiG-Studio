<script setup lang="ts">
/**
 * Конвейер обработки графических ассетов (SPEC-061, P0).
 *
 * Основной сценарий пользователя:
 * Import → Analyze → Background Removal → Segmentation → Mask Edit →
 * Edge Refinement → Export.
 *
 * Тяжёлые GPU-операции (RMBG-2.0, SAM) выполняются через Python-скрипты
 * на backend'е. Если модель недоступна — показывается чёткое сообщение,
 * без подмены фиктивной обработкой.
 */

import { computed, onMounted, ref } from 'vue';
import MaskEditor from './MaskEditor.vue';
import type {
  AssetPipelineBackgroundRemoveInput,
  AssetPipelineBackgroundRemoveResult,
  AssetPipelineEdgeRefineInput,
  AssetPipelineEdgeRefineResult,
  AssetPipelineExportInput,
  AssetPipelineExportResult,
  AssetPipelineImportResult,
  AssetPipelineMaskExportResult,
  AssetPipelineModelAvailability,
  AssetPipelineSegmentInput,
  AssetPipelineSegmentResult,
} from '@mig-studio/contracts';

const props = defineProps<{
  readonly projectId: string;
}>();

/** Этап конвейера. */
type PipelineStage =
  | 'import'
  | 'analyze'
  | 'background-remove'
  | 'segment'
  | 'mask-edit'
  | 'edge-refine'
  | 'export';

/** Все этапы в порядке выполнения. */
const ALL_STAGES: PipelineStage[] = [
  'import',
  'analyze',
  'background-remove',
  'segment',
  'mask-edit',
  'edge-refine',
  'export',
];

/** Метки этапов для интерфейса. */
const STAGE_LABELS: Readonly<Record<PipelineStage, string>> = {
  import: 'Импорт',
  analyze: 'Анализ',
  'background-remove': 'Удаление фона',
  segment: 'Сегментация',
  'mask-edit': 'Редактор маски',
  'edge-refine': 'Контуры',
  export: 'Экспорт',
};

/** Текущий активный этап. */
const currentStage = ref<PipelineStage>('import');

/** Переход к этапу (вперёд только после завершения предыдущего). */
function goToStage(stage: PipelineStage): void {
  const currentIndex = ALL_STAGES.indexOf(currentStage.value);
  const targetIndex = ALL_STAGES.indexOf(stage);
  if (targetIndex <= currentIndex + 1) {
    currentStage.value = stage;
  }
}

/** Состояние импорта. */
const imported = ref<AssetPipelineImportResult | null>(null);
const importing = ref<boolean>(false);
const importError = ref<string | null>(null);

/** Выбранные файлы. */
const selectedFiles = ref<File[]>([]);

/** Состояние анализа. */
const analyzed = ref<{
  width: number;
  height: number;
  mimeType: string;
  sizeBytes: number;
  hasAlpha: boolean;
  colorModel: string;
  estimatedObjectCount: number;
  hasTransparentBackground: boolean;
  analysisTimeMs: number;
} | null>(null);
const analyzing = ref<boolean>(false);
const analyzeError = ref<string | null>(null);

/** Доступность моделей. */
const models = ref<AssetPipelineModelAvailability[]>([]);
const modelsLoading = ref<boolean>(false);
const modelsError = ref<string | null>(null);

/** Состояние удаления фона. */
const backgroundRemoved = ref<AssetPipelineBackgroundRemoveResult | null>(null);
const removingBackground = ref<boolean>(false);
const backgroundError = ref<string | null>(null);

/** Состояние сегментации. */
const segmented = ref<AssetPipelineSegmentResult | null>(null);
const segmenting = ref<boolean>(false);
const segmentError = ref<string | null>(null);

/** Состояние обработки контуров. */
const edgeRefined = ref<AssetPipelineEdgeRefineResult | null>(null);
const refiningEdges = ref<boolean>(false);
const edgeError = ref<string | null>(null);

/** Состояние экспорта. */
const exported = ref<AssetPipelineExportResult | null>(null);
const exporting = ref<boolean>(false);
const exportError = ref<string | null>(null);

/** Текущий assetId после импорта. */
const assetId = computed<string | null>(() => imported.value?.assetId ?? null);

/** Хранимый путь к рабочей копии. */
const storedPath = computed<string | null>(() => imported.value?.storedPath ?? null);

/** Доступность RMBG-2.0. */
const rmbgModel = computed<AssetPipelineModelAvailability | undefined>(() =>
  models.value.find((m) => m.modelId === 'rmbg-2.0'),
);
const rmbgAvailable = computed<boolean>(() => rmbgModel.value?.available ?? false);
const rmbgModelError = computed<string>(() => rmbgModel.value?.errorMessage ?? 'Модель не найдена');

/** Доступность SAM. */
const samModel = computed<AssetPipelineModelAvailability | undefined>(() =>
  models.value.find((m) => m.modelId === 'sam'),
);
const samAvailable = computed<boolean>(() => samModel.value?.available ?? false);
const samModelError = computed<string>(() => samModel.value?.errorMessage ?? 'Модель не найдена');

/** Базовый URL API. */
const API_BASE = '/api/v1';

async function fetchJson(
  path: string,
  options: RequestInit = {},
): Promise<Response> {
  const response = await fetch(`${API_BASE}${path}`, {
    headers: {
      'X-Mig-Request': '1',
      'Content-Type': 'application/json',
      ...options.headers,
    },
    ...options,
  });
  if (!response.ok) {
    const errorBody = await response.json().catch(() => ({}));
    throw new Error(errorBody.error?.message ?? `HTTP ${response.status}`);
  }
  return response;
}

/** Обработка выбора файлов. */
function onFilesSelected(event: Event): void {
  const input = event.target as HTMLInputElement;
  const files = input.files;
  if (files) {
    selectedFiles.value = Array.from(files);
    importError.value = null;
  }
}

/** Отмена импорта. */
function cancelImport(): void {
  selectedFiles.value = [];
  importError.value = null;
}

/** Импорт изображения. */
async function importImage(): Promise<void> {
  if (selectedFiles.value.length === 0) {
    importError.value = 'Выберите файл для импорта.';
    return;
  }

  const file = selectedFiles.value[0];
  if (!file) {
    importError.value = 'Выберите файл для импорта.';
    return;
  }
  const allowedTypes = ['image/png', 'image/jpeg', 'image/webp'];
  if (!allowedTypes.includes(file.type)) {
    importError.value = `Неподдерживаемый формат: ${file.type}. Доступны: PNG, JPEG, WebP.`;
    return;
  }

  importing.value = true;
  importError.value = null;

  const formData = new FormData();
  formData.append('file', file);

  try {
    const response = await fetch(
      `${API_BASE}/projects/${props.projectId}/asset-pipeline/import`,
      {
        method: 'POST',
        headers: { 'X-Mig-Request': '1' },
        body: formData,
      },
    );

    if (!response.ok) {
      const errorBody = await response.json().catch(() => ({}));
      throw new Error(errorBody.error?.message ?? `HTTP ${response.status}`);
    }

    const result: AssetPipelineImportResult = await response.json();
    imported.value = result;

    // Автоматически переходим к анализу
    goToStage('analyze');
  } catch (error: unknown) {
    importError.value = error instanceof Error ? error.message : 'Ошибка импорта.';
  } finally {
    importing.value = false;
  }
}

/** Анализ изображения. */
async function analyzeImage(): Promise<void> {
  if (!storedPath.value || !assetId.value) return;

  analyzing.value = true;
  analyzeError.value = null;

  try {
    const response = await fetchJson('/asset-pipeline/analyze', {
      method: 'POST',
      body: JSON.stringify({
        assetId: assetId.value,
        storedPath: storedPath.value,
      }),
    });

    const result = await response.json();
    analyzed.value = {
      width: result.width,
      height: result.height,
      mimeType: result.mime_type,
      sizeBytes: result.size_bytes,
      hasAlpha: result.has_alpha,
      colorModel: result.color_model,
      estimatedObjectCount: result.estimated_object_count,
      hasTransparentBackground: result.has_transparent_background,
      analysisTimeMs: result.analysis_time_ms,
    };

    goToStage('background-remove');
  } catch (error: unknown) {
    analyzeError.value = error instanceof Error ? error.message : 'Ошибка анализа.';
  } finally {
    analyzing.value = false;
  }
}

/** Проверка доступности моделей. */
async function loadModels(): Promise<void> {
  modelsLoading.value = true;
  modelsError.value = null;

  try {
    const response = await fetchJson('/asset-pipeline/models');
    models.value = await response.json();
  } catch (error: unknown) {
    modelsError.value = error instanceof Error ? error.message : 'Ошибка проверки моделей.';
  } finally {
    modelsLoading.value = false;
  }
}

/** Удаление фона. */
async function removeBackground(): Promise<void> {
  if (!assetId.value) return;

  if (!rmbgAvailable.value) {
    backgroundError.value = `Модель RMBG-2.0 недоступна: ${rmbgModelError.value}`;
    return;
  }

  removingBackground.value = true;
  backgroundError.value = null;

  try {
    const input: AssetPipelineBackgroundRemoveInput = {
      assetId: assetId.value,
      modelId: 'rmbg-2.0',
      preserveEdges: true,
      featherRadius: 0,
    };

    const response = await fetchJson('/asset-pipeline/background-remove', {
      method: 'POST',
      body: JSON.stringify(input),
    });

    const result: AssetPipelineBackgroundRemoveResult = await response.json();
    backgroundRemoved.value = result;

    goToStage('segment');
  } catch (error: unknown) {
    backgroundError.value = error instanceof Error ? error.message : 'Ошибка удаления фона.';
  } finally {
    removingBackground.value = false;
  }
}

/** Сегментация объектов. */
async function segmentObjects(): Promise<void> {
  if (!assetId.value) return;

  if (!samAvailable.value) {
    segmentError.value = `Модель SAM недоступна: ${samModelError.value}`;
    return;
  }

  segmenting.value = true;
  segmentError.value = null;

  try {
    const input: AssetPipelineSegmentInput = {
      assetId: assetId.value,
      modelId: 'sam',
      confidenceThreshold: 0.5,
    };

    const response = await fetchJson('/asset-pipeline/segment', {
      method: 'POST',
      body: JSON.stringify(input),
    });

    const result: AssetPipelineSegmentResult = await response.json();
    segmented.value = result;

    goToStage('mask-edit');
  } catch (error: unknown) {
    segmentError.value = error instanceof Error ? error.message : 'Ошибка сегментации.';
  } finally {
    segmenting.value = false;
  }
}

/** Обработка контуров. */
async function refineEdges(): Promise<void> {
  if (!assetId.value) return;

  refiningEdges.value = true;
  edgeError.value = null;

  try {
    const input: AssetPipelineEdgeRefineInput = {
      assetId: assetId.value,
      antiAliasLevel: 4,
      removeHalos: true,
      overlapPixels: 3,
      materialType: 'general',
    };

    const response = await fetchJson('/asset-pipeline/edge-refine', {
      method: 'POST',
      body: JSON.stringify(input),
    });

    const result: AssetPipelineEdgeRefineResult = await response.json();
    edgeRefined.value = result;

    goToStage('export');
  } catch (error: unknown) {
    edgeError.value = error instanceof Error ? error.message : 'Ошибка обработки контуров.';
  } finally {
    refiningEdges.value = false;
  }
}

/** Экспорт результата. */
async function exportImage(): Promise<void> {
  if (!assetId.value || !storedPath.value) return;

  exporting.value = true;
  exportError.value = null;

  try {
    const input: AssetPipelineExportInput = {
      assetId: assetId.value,
      sourcePath: storedPath.value,
      outputName: 'exported',
      preserveAlpha: true,
      resolution: 'original',
    };

    const response = await fetchJson('/asset-pipeline/export', {
      method: 'POST',
      body: JSON.stringify(input),
    });

    const result: AssetPipelineExportResult = await response.json();
    exported.value = result;
  } catch (error: unknown) {
    exportError.value = error instanceof Error ? error.message : 'Ошибка экспорта.';
  } finally {
    exporting.value = false;
  }
}

/** Обработка экспорта из редактора масок. */
async function onMaskExported(result: AssetPipelineMaskExportResult): Promise<void> {
  exported.value = {
    assetId: result.assetId,
    exportPath: result.exportPath,
    width: result.width,
    height: result.height,
    sizeBytes: result.sizeBytes,
    checksumSha256: result.checksumSha256,
    versionId: result.versionId,
  };
  goToStage('export');
}

/** Сброс конвейера к началу. */
function resetPipeline(): void {
  imported.value = null;
  selectedFiles.value = [];
  analyzed.value = null;
  backgroundRemoved.value = null;
  segmented.value = null;
  edgeRefined.value = null;
  exported.value = null;
  importError.value = null;
  analyzeError.value = null;
  backgroundError.value = null;
  segmentError.value = null;
  edgeError.value = null;
  exportError.value = null;
  currentStage.value = 'import';
}

onMounted(() => {
  void loadModels();
});
</script>

<template>
  <section class="asset-pipeline">
    <header class="asset-pipeline__header">
      <h1 class="asset-pipeline__title">Конвейер обработки ассетов</h1>
      <p class="asset-pipeline__lead">
        Import &rarr; Analyze &rarr; Background Removal &rarr; Segmentation &rarr; Mask Edit &rarr; Edge Refinement &rarr; Export
      </p>
    </header>

    <!-- Прогресс этапов -->
    <nav class="asset-pipeline__progress">
      <ol class="asset-pipeline__steps">
        <li
          v-for="stage in ALL_STAGES"
          :key="stage"
          :class="[
            'asset-pipeline__step',
            { 'asset-pipeline__step--active': currentStage === stage },
            { 'asset-pipeline__step--completed': ALL_STAGES.indexOf(stage) < ALL_STAGES.indexOf(currentStage) },
            { 'asset-pipeline__step--available': ALL_STAGES.indexOf(stage) <= ALL_STAGES.indexOf(currentStage) + 1 },
          ]"
        >
          <span class="asset-pipeline__step-number">{{ ALL_STAGES.indexOf(stage) + 1 }}</span>
          <span class="asset-pipeline__step-label">{{ STAGE_LABELS[stage] }}</span>
        </li>
      </ol>
    </nav>

    <!-- Основное содержимое по этапам -->
    <div class="asset-pipeline__body">

      <!-- Этап 1: Импорт -->
      <div v-if="currentStage === 'import'" class="asset-pipeline__stage asset-pipeline__stage--import">
        <h2 class="asset-pipeline__stage-title">Импорт изображения</h2>
        <p class="asset-pipeline__stage-description">
          Загрузите исходное изображение (PNG, JPEG, WebP). Оригинал сохраняется без изменений.
        </p>

        <div class="studio-panel">
          <div class="studio-panel__body">
            <form class="asset-pipeline__import-form" @submit.prevent="importImage">
              <label class="studio-field">
                <span class="studio-field__label">Изображение</span>
                <input
                  class="studio-field__control"
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  @change="onFilesSelected"
                />
                <span class="studio-field__hint">
                  Поддерживаемые форматы: PNG, JPEG, WebP.
                </span>
              </label>

              <div class="asset-pipeline__import-actions">
                <button
                  class="studio-button studio-button--primary"
                  type="submit"
                  :disabled="importing"
                >
                  {{ importing ? 'Импортирую…' : 'Импортировать' }}
                </button>
                <button
                  v-if="importing"
                  class="studio-button studio-button--danger"
                  type="button"
                  @click="cancelImport"
                >
                  Отменить
                </button>
              </div>

              <p v-if="importError" class="studio-error">{{ importError }}</p>
            </form>
          </div>
        </div>

        <div v-if="imported" class="asset-pipeline__import-result">
          <h3>Импортировано</h3>
          <p><strong>ID ассета:</strong> {{ imported.assetId }}</p>
          <p><strong>Размер:</strong> {{ imported.width }}×{{ imported.height }}</p>
          <p><strong>Формат:</strong> {{ imported.mimeType }}</p>
          <p><strong>Альфа-канал:</strong> {{ imported.hasAlpha ? 'Есть' : 'Нет' }}</p>
          <p><strong>Цветовая модель:</strong> {{ imported.colorModel }}</p>
          <button
            class="studio-button"
            type="button"
            @click="goToStage('analyze')"
          >
            Перейти к анализу
          </button>
        </div>
      </div>

      <!-- Этап 2: Анализ -->
      <div v-else-if="currentStage === 'analyze'" class="asset-pipeline__stage asset-pipeline__stage--analyze">
        <h2 class="asset-pipeline__stage-title">Анализ изображения</h2>

        <div class="studio-panel">
          <div class="studio-panel__body">
            <button
              v-if="!analyzed"
              class="studio-button studio-button--primary"
              @click="analyzeImage"
              :disabled="analyzing"
            >
              {{ analyzing ? 'Анализирую…' : 'Проанализировать изображение' }}
            </button>

            <p v-if="analyzing" class="studio-field__hint">Анализ выполняется…</p>

            <p v-if="analyzeError" class="studio-error">{{ analyzeError }}</p>

            <div v-if="analyzed" class="asset-pipeline__analysis-result">
              <h3>Результаты анализа</h3>
              <ul class="asset-pipeline__analysis-list">
                <li><strong>Разрешение:</strong> {{ analyzed.width }}×{{ analyzed.height }}</li>
                <li><strong>Формат:</strong> {{ analyzed.mimeType }}</li>
                <li><strong>Размер файла:</strong> {{ analyzed.sizeBytes }} байт</li>
                <li><strong>Альфа-канал:</strong> {{ analyzed.hasAlpha ? 'Есть' : 'Нет' }}</li>
                <li><strong>Цветовая модель:</strong> {{ analyzed.colorModel }}</li>
                <li><strong>Примерное количество объектов:</strong> {{ analyzed.estimatedObjectCount }}</li>
                <li><strong>Прозрачный фон:</strong> {{ analyzed.hasTransparentBackground ? 'Да' : 'Нет' }}</li>
                <li><strong>Время анализа:</strong> {{ analyzed.analysisTimeMs }} мс</li>
              </ul>
            </div>
          </div>
        </div>
      </div>

      <!-- Этап 3: Удаление фона -->
      <div v-else-if="currentStage === 'background-remove'" class="asset-pipeline__stage asset-pipeline__stage--background-remove">
        <h2 class="asset-pipeline__stage-title">Удаление фона (RMBG-2.0)</h2>

        <div class="studio-panel">
          <div class="studio-panel__body">
            <div v-if="modelsLoading" class="state-loading">
              Проверяю доступность моделей…
            </div>

            <div v-else-if="modelsError" class="studio-error">
              {{ modelsError }}
            </div>

            <div v-else>
              <p class="asset-pipeline__model-status">
                <span
                  :class="[
                    'asset-pipeline__model-badge',
                    { 'asset-pipeline__model-badge--available': rmbgAvailable },
                  ]"
                >
                  {{ rmbgAvailable ? 'Доступно' : 'Недоступно' }}
                </span>
                {{ rmbgModelError }}
              </p>

              <button
                v-if="rmbgAvailable"
                class="studio-button studio-button--primary"
                @click="removeBackground"
                :disabled="removingBackground"
              >
                {{ removingBackground ? 'Удаляю фон…' : 'Удалить фон' }}
              </button>

              <button
                v-else
                class="studio-button studio-button--disabled"
                disabled
              >
                Модель недоступна
              </button>

              <p v-if="removingBackground" class="studio-field__hint">Обработка на GPU…</p>
              <p v-if="backgroundError" class="studio-error">{{ backgroundError }}</p>
            </div>

            <div v-if="backgroundRemoved" class="asset-pipeline__result-preview">
              <h3>Результат удаления фона</h3>
              <ul class="asset-pipeline__result-list">
                <li><strong>Процент удалённого фона:</strong> {{ backgroundRemoved.removedAreaPercent }}%</li>
                <li><strong>Время обработки:</strong> {{ backgroundRemoved.processingTimeMs }} мс</li>
                <li><strong>Модель:</strong> {{ backgroundRemoved.modelId }}</li>
                <li v-if="backgroundRemoved.vramPeakMb"><strong>Пик VRAM:</strong> {{ backgroundRemoved.vramPeakMb }} МБ</li>
              </ul>
              <button
                class="studio-button"
                type="button"
                @click="goToStage('segment')"
              >
                Перейти к сегментации
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- Этап 4: Сегментация -->
      <div v-else-if="currentStage === 'segment'" class="asset-pipeline__stage asset-pipeline__stage--segment">
        <h2 class="asset-pipeline__stage-title">Сегментация объектов (SAM)</h2>

        <div class="studio-panel">
          <div class="studio-panel__body">
            <div v-if="modelsLoading" class="state-loading">
              Проверяю доступность моделей…
            </div>

            <div v-else-if="modelsError" class="studio-error">
              {{ modelsError }}
            </div>

            <div v-else>
              <p class="asset-pipeline__model-status">
                <span
                  :class="[
                    'asset-pipeline__model-badge',
                    { 'asset-pipeline__model-badge--available': samAvailable },
                  ]"
                >
                  {{ samAvailable ? 'Доступно' : 'Недоступно' }}
                </span>
                {{ samModelError }}
              </p>

              <button
                v-if="samAvailable"
                class="studio-button studio-button--primary"
                @click="segmentObjects"
                :disabled="segmenting"
              >
                {{ segmenting ? 'Сегментирую…' : 'Сегментировать объекты' }}
              </button>

              <button
                v-else
                class="studio-button studio-button--disabled"
                disabled
              >
                Модель недоступна
              </button>

              <p v-if="segmenting" class="studio-field__hint">Сегментация на GPU…</p>
              <p v-if="segmentError" class="studio-error">{{ segmentError }}</p>
            </div>

            <div v-if="segmented" class="asset-pipeline__result-preview">
              <h3>Результат сегментации</h3>
              <ul class="asset-pipeline__result-list">
                <li><strong>Найдено объектов:</strong> {{ segmented.totalObjects }}</li>
                <li><strong>Время обработки:</strong> {{ segmented.processingTimeMs }} мс</li>
                <li><strong>Модель:</strong> {{ segmented.modelId }}</li>
                <li v-if="segmented.vramPeakMb"><strong>Пик VRAM:</strong> {{ segmented.vramPeakMb }} МБ</li>
              </ul>
              <button
                class="studio-button"
                type="button"
                @click="goToStage('mask-edit')"
              >
                Перейти к редактору маски
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- Этап 5: Редактор маски -->
      <div v-else-if="currentStage === 'mask-edit'" class="asset-pipeline__stage asset-pipeline__stage--mask-edit">
        <h2 class="asset-pipeline__stage-title">Редактор масок</h2>
        <p class="asset-pipeline__stage-description">
          Ручное уточнение масок: кисть, ластик, зум, перемещение, SAM-сегментация и экспорт.
        </p>

        <div class="studio-panel">
          <div class="studio-panel__body">
            <MaskEditor
              v-if="imported"
              :projectId="props.projectId"
              :assetId="imported.assetId"
              :originalImagePath="imported.originalPath"
              @exported="onMaskExported"
            />
            <div v-else class="asset-pipeline__mask-editor-placeholder">
              <p>Импортируйте изображение для доступа к редактору масок.</p>
            </div>
          </div>
        </div>
      </div>

      <!-- Этап 6: Обработка контуров -->
      <div v-else-if="currentStage === 'edge-refine'" class="asset-pipeline__stage asset-pipeline__stage--edge-refine">
        <h2 class="asset-pipeline__stage-title">Обработка контуров</h2>

        <div class="studio-panel">
          <div class="studio-panel__body">
            <button
              v-if="!edgeRefined"
              class="studio-button studio-button--primary"
              @click="refineEdges"
              :disabled="refiningEdges"
            >
              {{ refiningEdges ? 'Обрабатываю…' : 'Обработать контуры' }}
            </button>

            <p v-if="refiningEdges" class="studio-field__hint">Обработка на CPU…</p>
            <p v-if="edgeError" class="studio-error">{{ edgeError }}</p>

            <div v-if="edgeRefined" class="asset-pipeline__result-preview">
              <h3>Результат обработки контуров</h3>
              <ul class="asset-pipeline__result-list">
                <li><strong>Оценка качества краёв:</strong> {{ edgeRefined.edgeQuality }}</li>
                <li><strong>Удалено ореольных пикселей:</strong> {{ edgeRefined.haloPixels }}</li>
                <li><strong>Время обработки:</strong> {{ edgeRefined.processingTimeMs }} мс</li>
              </ul>
              <button
                class="studio-button"
                type="button"
                @click="goToStage('export')"
              >
                Перейти к экспорту
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- Этап 7: Экспорт -->
      <div v-else-if="currentStage === 'export'" class="asset-pipeline__stage asset-pipeline__stage--export">
        <h2 class="asset-pipeline__stage-title">Экспорт результата</h2>

        <div class="studio-panel">
          <div class="studio-panel__body">
            <button
              v-if="!exported"
              class="studio-button studio-button--primary"
              @click="exportImage"
              :disabled="exporting"
            >
              {{ exporting ? 'Экспортирую…' : 'Экспортировать PNG' }}
            </button>

            <p v-if="exporting" class="studio-field__hint">Сохраняю результат…</p>
            <p v-if="exportError" class="studio-error">{{ exportError }}</p>

            <div v-if="exported" class="asset-pipeline__result-preview">
              <h3>Результат экспорта</h3>
              <ul class="asset-pipeline__result-list">
                <li><strong>Путь к файлу:</strong> {{ exported.exportPath }}</li>
                <li><strong>Разрешение:</strong> {{ exported.width }}×{{ exported.height }}</li>
                <li><strong>Размер файла:</strong> {{ exported.sizeBytes }} байт</li>
                <li><strong>Версия:</strong> {{ exported.versionId }}</li>
                <li><strong>Контрольная сумма SHA-256:</strong> {{ exported.checksumSha256 }}</li>
              </ul>
              <p class="asset-pipeline__export-notice">
                Оригинал сохранён отдельно. Результат доступен в Asset Manager.
              </p>
            </div>
          </div>
        </div>
      </div>

    </div>

    <!-- Действия -->
    <div class="asset-pipeline__actions">
      <button
        class="studio-button"
        type="button"
        @click="resetPipeline"
      >
        Начать заново
      </button>
    </div>
  </section>
</template>

<style scoped>
.asset-pipeline {
  display: flex;
  flex-direction: column;
  gap: var(--space-6);
  max-width: 72rem;
}

.asset-pipeline__header {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.asset-pipeline__title {
  margin: 0;
  font-family: var(--font-display);
  font-size: clamp(1.5rem, 3vw, 2rem);
  font-weight: 600;
  letter-spacing: -0.02em;
}

.asset-pipeline__lead {
  margin: 0;
  max-width: 52rem;
  color: var(--color-text-muted);
}

.asset-pipeline__progress {
  margin-bottom: var(--space-4);
}

.asset-pipeline__steps {
  display: flex;
  gap: var(--space-2);
  list-style: none;
  padding: 0;
  margin: 0;
  overflow-x: auto;
  padding-bottom: var(--space-2);
}

.asset-pipeline__step {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: var(--space-1);
  min-width: 9rem;
  padding: var(--space-3) var(--space-2);
  border: 1px solid var(--color-line);
  border-radius: var(--radius);
  background: var(--color-bg);
  color: var(--color-text-muted);
  font-size: 0.875rem;
  white-space: nowrap;
}

.asset-pipeline__step--available {
  border-color: var(--color-accent);
  color: var(--color-text);
}

.asset-pipeline__step--active {
  border-color: var(--color-accent);
  background: var(--color-accent-muted);
  color: var(--color-text);
}

.asset-pipeline__step--completed {
  border-color: var(--color-success);
  color: var(--color-success);
}

.asset-pipeline__step-number {
  font-size: 0.75rem;
  font-weight: 700;
  opacity: 0.6;
}

.asset-pipeline__step--active .asset-pipeline__step-number,
.asset-pipeline__step--completed .asset-pipeline__step-number {
  opacity: 1;
}

.asset-pipeline__step-label {
  font-size: 0.75rem;
}

.asset-pipeline__body {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.asset-pipeline__stage {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.asset-pipeline__stage-title {
  margin: 0;
  font-size: 1.25rem;
  font-weight: 600;
}

.asset-pipeline__stage-description {
  margin: 0;
  color: var(--color-text-muted);
}

.asset-pipeline__import-form {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  max-width: 40rem;
}

.asset-pipeline__import-actions {
  display: flex;
  gap: var(--space-3);
}

.asset-pipeline__import-result {
  border: 1px solid var(--color-line);
  border-radius: var(--radius);
  padding: var(--space-4);
  background: var(--color-bg-muted);
}

.asset-pipeline__import-result h3 {
  margin: 0 0 var(--space-2) 0;
  font-size: 1rem;
}

.asset-pipeline__analysis-list {
  list-style: none;
  padding: 0;
  margin: 0;
  display: grid;
  gap: var(--space-2);
}

.asset-pipeline__analysis-list li {
  padding: var(--space-2) var(--space-3);
  background: var(--color-bg);
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-line);
}

.asset-pipeline__model-status {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  margin-bottom: var(--space-3);
}

.asset-pipeline__model-badge {
  padding: var(--space-1) var(--space-2);
  border-radius: var(--radius);
  font-size: 0.75rem;
  font-weight: 600;
}

.asset-pipeline__model-badge--available {
  background: var(--color-success-muted);
  color: var(--color-success);
  border: 1px solid var(--color-success);
}

.asset-pipeline__result-preview {
  border: 1px solid var(--color-line);
  border-radius: var(--radius);
  padding: var(--space-4);
  background: var(--color-bg-muted);
}

.asset-pipeline__result-preview h3 {
  margin: 0 0 var(--space-2) 0;
  font-size: 1rem;
}

.asset-pipeline__result-list {
  list-style: none;
  padding: 0;
  margin: 0 0 var(--space-3) 0;
  display: grid;
  gap: var(--space-2);
}

.asset-pipeline__result-list li {
  padding: var(--space-2) var(--space-3);
  background: var(--color-bg);
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-line);
}

.asset-pipeline__mask-editor-placeholder {
  padding: var(--space-6);
  background: var(--color-bg-muted);
  border: 1px dashed var(--color-line);
  border-radius: var(--radius);
  text-align: center;
  color: var(--color-text-muted);
}

.asset-pipeline__export-notice {
  margin: var(--space-3) 0 0 0;
  font-size: 0.875rem;
  color: var(--color-text-muted);
  font-style: italic;
}

.asset-pipeline__actions {
  display: flex;
  gap: var(--space-3);
  margin-top: var(--space-4);
}

.state-loading {
  padding: var(--space-4);
  color: var(--color-text-muted);
  font-style: italic;
}

.studio-button--disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
</style>
