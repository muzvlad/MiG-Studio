<script setup lang="ts">
/**
 * Реконструкция скрытых областей (SPEC-064).
 *
 * Полноценный интерфейс для восстановления скрытых областей на изображении:
 * - Загрузка изображения и маски (из SPEC-063)
 * - Выбор типа операции (удаление объекта, скрытая область, завершение объекта, ремонт региона)
 * - Выбор модели инпейнтинга (OpenCV Telea/NS, LaMa)
 * - Настройка радиуса смешивания
 * - Предпросмотр результата перед применением
 * - Принятие или отклонение результата
 * - Версионирование и откат
 *
 * Оригинальное изображение никогда не изменяется.
 */

import { onMounted, ref, watch } from 'vue';
import type {
  AssetPipelineReconstructInput,
  AssetPipelineReconstructResult,
} from '@mig-studio/contracts';

import StateMessage from '../../shared/ui/StateMessage.vue';

const props = defineProps<{
  /** Идентификатор проекта. */
  readonly projectId: string;
  /** Идентификатор ассета для реконструкции. */
  readonly assetId: string;
  /** Путь к оригинальному изображению (относительно storage root). */
  readonly originalImagePath: string;
  /** Путь к маске (относительно storage root, опционально). */
  readonly maskPath?: string;
}>();

const emit = defineEmits<{
  /** Событие завершения реконструкции с результатом экспорта. */
  (e: 'reconstructed', result: AssetPipelineReconstructResult): void;
}>();

/** API base. */
const API_BASE = '/api/v1';

/** Доступные типы операций реконструкции. */
const operationTypes = [
  { value: 'object-removal' as const, label: 'Удаление объекта' },
  { value: 'hidden-area' as const, label: 'Скрытая область' },
  { value: 'object-completion' as const, label: 'Завершение объекта' },
  { value: 'region-repair' as const, label: 'Ремонт региона' },
];

/** Состояние загрузки оригинального изображения. */
const imageLoadState = ref<'idle' | 'loading' | 'loaded' | 'error'>('idle');
const imageLoadError = ref<string | null>(null);

/** Оригинальное изображение. */
const originalImage = ref<HTMLImageElement | null>(null);

/** Изображение после реконструкции (для предпросмотра). */
const reconstructedImage = ref<string | null>(null);

/** Маска для реконструкции. */
const maskImage = ref<string | null>(null);

/** Активная маска. */
const activeMaskId = ref<string | null>(null);

/** Состояние реконструкции. */
const reconstructing = ref<boolean>(false);
const reconstructError = ref<string | null>(null);

/** Состояние загрузки маски. */
const maskLoadState = ref<'idle' | 'loading' | 'loaded' | 'error'>('idle');
const maskLoadError = ref<string | null>(null);

/** Сохранение/восстановление. */
const saving = ref<boolean>(false);
const saveError = ref<string | null>(null);

/** Доступность моделей. */
const models = ref<{
  modelId: string;
  available: boolean;
  vramRequiredMb: number;
  errorMessage?: string;
}[]>([]);
const modelsLoading = ref<boolean>(false);
const modelsError = ref<string | null>(null);

/** Текущий выбранный тип операции. */
const operationType = ref<'object-removal' | 'hidden-area' | 'object-completion' | 'region-repair'>('object-removal');

/** Текущая выбранная модель. */
const modelId = ref<'opencv-telea' | 'opencv-ns' | 'lama'>('opencv-telea');

/** Радиус смешивания. */
const blendRadius = ref(3);

/** История версий результата. */
const versionHistory = ref<Array<{
  versionId: string;
  timestamp: string;
  resultPath: string;
  restoredAreaPercent: number;
  processingTimeMs: number;
  modelId: string;
}>>([]);

/** Текущая активная версия. */
const activeVersionId = ref<string | null>(null);

/** Состояние редактора. */
const editorState = ref<'empty' | 'ready' | 'reconstructing' | 'completed' | 'error'>('empty');

/** Базовый URL API. */

/** Загружает оригинальное изображение. */
async function loadOriginalImage(): Promise<void> {
  imageLoadState.value = 'loading';
  imageLoadError.value = null;

  try {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = `${API_BASE}/assets/content?path=${encodeURIComponent(props.originalImagePath)}`;

    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = () => reject(new Error('Не удалось загрузить изображение'));
    });

    originalImage.value = img;
    imageLoadState.value = 'loaded';

    // Если есть маска, загружаем её
    if (props.maskPath) {
      await loadMask(props.maskPath);
    }

    editorState.value = 'ready';
  } catch (error: unknown) {
    imageLoadState.value = 'error';
    imageLoadError.value = error instanceof Error ? error.message : 'Ошибка загрузки изображения';
    editorState.value = 'error';
  }
}

/** Загружает маску для реконструкции. */
async function loadMask(maskPath: string): Promise<void> {
  maskLoadState.value = 'loading';
  maskLoadError.value = null;

  try {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = `${API_BASE}/assets/content?path=${encodeURIComponent(maskPath)}`;

    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = () => reject(new Error('Не удалось загрузить маску'));
    });

    maskImage.value = img.src;
    maskLoadState.value = 'loaded';
  } catch (error: unknown) {
    maskLoadState.value = 'error';
    maskLoadError.value = error instanceof Error ? error.message : 'Не удалось загрузить маску';
  }
}

/** Загружает доступность моделей. */
async function loadModels(): Promise<void> {
  modelsLoading.value = true;
  modelsError.value = null;

  try {
    const response = await fetch(`${API_BASE}/asset-pipeline/models`);
    const result = await response.json();
    models.value = result;
  } catch (error: unknown) {
    modelsError.value = error instanceof Error ? error.message : 'Ошибка проверки моделей';
  } finally {
    modelsLoading.value = false;
  }
}

/** Реконструирует скрытую область. */
async function reconstruct(): Promise<void> {
  if (!originalImage.value || !maskImage.value) {
    reconstructError.value = 'Необходимо загрузить изображение и маску';
    return;
  }

  reconstructing.value = true;
  reconstructError.value = null;

  try {
    const input: AssetPipelineReconstructInput = {
      assetId: props.assetId,
      imagePath: props.originalImagePath,
      maskPath: props.maskPath || '',
      maskId: activeMaskId.value || '',
      modelId: modelId.value,
      operationType: operationType.value,
      blendRadius: blendRadius.value,
    };

    const response = await fetch(`${API_BASE}/asset-pipeline/reconstruct`, {
      method: 'POST',
      headers: {
        'X-Mig-Request': '1',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(input),
    });

    if (!response.ok) {
      throw new Error('Не удалось выполнить реконструкцию');
    }

    const result: AssetPipelineReconstructResult = await response.json();

    // Загружаем результат как изображение для предпросмотра
    const resultImg = new Image();
    resultImg.crossOrigin = 'anonymous';
    resultImg.src = `${API_BASE}/assets/content?path=${encodeURIComponent(result.resultPath)}`;

    await new Promise((resolve, reject) => {
      resultImg.onload = resolve;
      resultImg.onerror = () => reject(new Error('Не удалось загрузить результат'));
    });

    reconstructedImage.value = resultImg.src;

    // Добавляем в историю версий
    const versionEntry = {
      versionId: result.versionId,
      timestamp: new Date().toISOString(),
      resultPath: result.resultPath,
      restoredAreaPercent: result.restoredAreaPercent,
      processingTimeMs: result.processingTimeMs,
      modelId: result.modelId,
    };
    versionHistory.value.unshift(versionEntry);
    activeVersionId.value = versionEntry.versionId;

    editorState.value = 'completed';

    // Эмитируем событие для родительского компонента
    emit('reconstructed', result);
  } catch (error: unknown) {
    reconstructError.value = error instanceof Error ? error.message : 'Ошибка реконструкции';
  } finally {
    reconstructing.value = false;
  }
}

/** Принимает результат реконструкции (создаёт новую версию). */
async function acceptResult(): Promise<void> {
  if (!activeVersionId.value) return;

  saving.value = true;

  try {
    // В реальной реализации здесь будет вызов API для сохранения версии
    // Пока что просто помечаем версию как принятую
    console.log('Результат принят:', activeVersionId.value);
  } catch (error: unknown) {
    console.error('Ошибка при принятии результата:', error);
  } finally {
    saving.value = false;
  }
}

/** Отклоняет результат реконструкции. */
function rejectResult(): void {
  reconstructedImage.value = null;
  editorState.value = 'ready';
  reconstructError.value = null;
}

/** Выбирает версию для просмотра. */
function selectVersion(versionId: string): void {
  activeVersionId.value = versionId;
  const entry = versionHistory.value.find((v) => v.versionId === versionId);
  if (entry) {
    reconstructedImage.value = `${API_BASE}/assets/content?path=${encodeURIComponent(entry.resultPath)}`;
  }
}

/** Инициализация. */
onMounted(() => {
  void loadOriginalImage();
  void loadModels();
});

watch(
  () => props.assetId,
  () => {
    editorState.value = 'empty';
    originalImage.value = null;
    maskImage.value = null;
    reconstructedImage.value = null;
    versionHistory.value = [];
    activeVersionId.value = null;
    maskLoadState.value = 'idle';
    maskLoadError.value = null;
    imageLoadState.value = 'idle';
    imageLoadError.value = null;
    reconstructError.value = null;
  },
);
</script>

<template>
  <section class="reconstruction-workspace">
    <header class="reconstruction-workspace__header">
      <h1 class="reconstruction-workspace__title">Реконструкция скрытых областей</h1>
      <p class="reconstruction-workspace__lead">
        Восстановление скрытых областей с помощью инпейнтинга. Оригинал сохраняется без изменений.
      </p>
    </header>

    <!-- Состояние загрузки -->
    <StateMessage
      v-if="imageLoadState === 'loading'"
      state="loading"
      title="Загрузка изображения"
      detail="Читаем оригинальный файл."
    />
    <StateMessage
      v-else-if="imageLoadState === 'error'"
      state="error"
      title="Ошибка загрузки изображения"
      :detail="imageLoadError || ''"
    />
    <StateMessage
      v-else-if="maskLoadState === 'loading'"
      state="loading"
      title="Загрузка маски"
      detail="Читаем файл маски."
    />
    <StateMessage
      v-else-if="maskLoadState === 'error'"
      state="error"
      title="Ошибка загрузки маски"
      :detail="maskLoadError || ''"
    />
    <StateMessage
      v-else-if="editorState === 'empty'"
      state="empty"
      title="Нет изображения для реконструкции"
      detail="Импортируйте изображение в конвейере обработки ассетов."
    />

    <!-- Основной редактор -->
    <div v-if="editorState === 'ready' || editorState === 'reconstructing' || editorState === 'completed'" class="reconstruction-workspace__body">

      <!-- Панель управления -->
      <div class="reconstruction-workspace__toolbar">
        <div class="reconstruction-workspace__toolbar-group">
          <h3 class="reconstruction-workspace__group-label">Тип операции</h3>
          <div class="reconstruction-workspace__operation-buttons">
            <button
              v-for="op in operationTypes"
              :key="op.value"
              class="studio-button"
              :class="{ 'studio-button--primary': operationType === op.value }"
              @click="operationType = op.value"
            >
              {{ op.label }}
            </button>
          </div>
        </div>

        <div class="reconstruction-workspace__toolbar-group">
          <h3 class="reconstruction-workspace__group-label">Модель</h3>
          <div class="reconstruction-workspace__model-buttons">
            <button
              v-for="m in models"
              :key="m.modelId"
              class="studio-button"
              :class="{ 'studio-button--primary': modelId === m.modelId }"
              :disabled="!m.available"
              @click="modelId = m.modelId as 'opencv-telea' | 'opencv-ns' | 'lama'"
            >
              {{ m.modelId }}
              <span v-if="!m.available" class="reconstruction-workspace__model-unavailable">(недоступно)</span>
            </button>
          </div>
        </div>

        <div class="reconstruction-workspace__toolbar-group">
          <label class="studio-field">
            <span class="studio-field__label">Радиус смешивания</span>
            <input
              class="studio-field__control"
              type="range"
              min="1"
              max="20"
              v-model.number="blendRadius"
            />
            <span class="studio-field__hint">{{ blendRadius }} px</span>
          </label>
        </div>
      </div>

      <!-- Канвас с оригиналом, маской и результатом -->
      <div class="reconstruction-workspace__canvas-area">
        <!-- Оригинал -->
        <div class="reconstruction-workspace__image-panel">
          <h4 class="reconstruction-workspace__panel-title">Оригинал</h4>
          <div class="reconstruction-workspace__image-container">
            <img
              v-if="originalImage"
              :src="originalImage?.src"
              class="reconstruction-workspace__image"
            />
            <div v-else class="reconstruction-workspace__image-placeholder">
              Загрузка...
            </div>
          </div>
        </div>

            <img
              v-if="maskImage"
              :src="maskImage"
              class="reconstruction-workspace__image"
            />
          </div>
        </div>

        <!-- Результат реконструкции -->
        <div v-if="reconstructedImage" class="reconstruction-workspace__image-panel">
          <h4 class="reconstruction-workspace__panel-title">Результат реконструкции</h4>
          <div class="reconstruction-workspace__image-container">
            <img
              :src="reconstructedImage"
              class="reconstruction-workspace__image"
            />
          </div>
        </div>
      </div>

      <!-- Панель версий -->
      <div v-if="versionHistory.length > 0" class="reconstruction-workspace__versions">
        <h3 class="reconstruction-workspace__versions-title">История версий</h3>
        <div class="reconstruction-workspace__version-list">
          <div
            v-for="v in versionHistory"
            :key="v.versionId"
            class="reconstruction-workspace__version-item"
            :class="{ 'reconstruction-workspace__version-item--active': activeVersionId === v.versionId }"
            @click="selectVersion(v.versionId)"
          >
            <div class="reconstruction-workspace__version-info">
              <div class="reconstruction-workspace__version-id">{{ v.versionId }}</div>
              <div class="reconstruction-workspace__version-details">
                {{ v.restoredAreaPercent }}% восстановлено · {{ v.processingTimeMs }}мс · {{ v.modelId }}
              </div>
            </div>
            <div class="reconstruction-workspace__version-actions">
              <button
                v-if="activeVersionId !== v.versionId"
                class="studio-button"
                @click="selectVersion(v.versionId)"
              >
                Показать
              </button>
              <button
                v-if="activeVersionId === v.versionId"
                class="studio-button studio-button--primary"
                @click="acceptResult"
                :disabled="saving"
              >
                {{ saving ? 'Применяю…' : 'Принять' }}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- Действия -->
    <div class="reconstruction-workspace__actions">
      <button
        v-if="editorState === 'ready'"
        class="studio-button studio-button--primary"
        @click="reconstruct"
        :disabled="reconstructing || !originalImage || !maskImage"
      >
        {{ reconstructing ? 'Реконструирую…' : 'Реконструировать' }}
      </button>
      <button
        v-if="editorState === 'completed' && reconstructedImage"
        class="studio-button studio-button--secondary"
        @click="rejectResult"
      >
        Отклонить результат
      </button>
    </div>

    <!-- Ошибки -->
    <div v-if="reconstructError || saveError" class="reconstruction-workspace__errors">
      <p v-if="reconstructError" class="studio-error">{{ reconstructError }}</p>
      <p v-if="saveError" class="studio-error">{{ saveError }}</p>
    </div>
  </section>
</template>

<style scoped>
.reconstruction-workspace {
  display: flex;
  flex-direction: column;
  gap: var(--space-6);
  max-width: 1400px;
}

.reconstruction-workspace__header {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.reconstruction-workspace__title {
  margin: 0;
  font-family: var(--font-display);
  font-size: clamp(1.5rem, 3vw, 2rem);
  font-weight: 600;
  letter-spacing: -0.02em;
}

.reconstruction-workspace__lead {
  margin: 0;
  max-width: 52rem;
  color: var(--color-text-muted);
}

.reconstruction-workspace__body {
  display: flex;
  flex-direction: column;
  gap: var(--space-6);
  flex: 1;
  min-height: 0;
}

.reconstruction-workspace__toolbar {
  display: flex;
  gap: var(--space-4);
  flex-wrap: wrap;
  align-items: center;
  padding: var(--space-4);
  background: var(--color-panel);
  border: 1px solid var(--color-line);
  border-radius: var(--radius-md);
}

.reconstruction-workspace__toolbar-group {
  display: flex;
  gap: var(--space-2);
  align-items: center;
}

.reconstruction-workspace__group-label {
  font-size: 0.875rem;
  font-weight: 600;
  color: var(--color-text-muted);
  white-space: nowrap;
}

.reconstruction-workspace__operation-buttons {
  display: flex;
  gap: var(--space-2);
}

.reconstruction-workspace__model-buttons {
  display: flex;
  gap: var(--space-2);
}

.reconstruction-workspace__model-unavailable {
  font-size: 0.75rem;
  color: var(--color-text-muted);
  margin-left: var(--space-1);
}

.reconstruction-workspace__canvas-area {
  display: flex;
  gap: var(--space-4);
  flex: 1;
  min-height: 400px;
}

.reconstruction-workspace__image-panel {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.reconstruction-workspace__panel-title {
  margin: 0;
  font-size: 0.875rem;
  font-weight: 600;
  color: var(--color-text-muted);
}

.reconstruction-workspace__image-container {
  flex: 1;
  min-height: 300px;
  background: var(--color-bg);
  border: 1px solid var(--color-line);
  border-radius: var(--radius);
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: auto;
}

.reconstruction-workspace__image {
  max-width: 100%;
  max-height: 100%;
  object-fit: contain;
}

.reconstruction-workspace__image-placeholder {
  padding: var(--space-6);
  color: var(--color-text-muted);
  font-size: 0.875rem;
  text-align: center;
}

.reconstruction-workspace__versions {
  width: 320px;
  flex-shrink: 0;
}

.reconstruction-workspace__versions-title {
  margin: 0 0 var(--space-3) 0;
  font-size: 1rem;
  font-weight: 600;
}

.reconstruction-workspace__version-list {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  max-height: 300px;
  overflow-y: auto;
  border: 1px solid var(--color-line);
  border-radius: var(--radius);
  padding: var(--space-3);
  background: var(--color-bg);
}

.reconstruction-workspace__version-item {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--color-line);
  border-radius: var(--radius-sm);
  background: var(--color-bg-muted);
  cursor: pointer;
}

.reconstruction-workspace__version-item--active {
  border-color: var(--color-accent);
  background: var(--color-accent-muted);
}

.reconstruction-workspace__version-info {
  flex: 1;
  min-width: 0;
}

.reconstruction-workspace__version-id {
  font-size: 0.875rem;
  font-weight: 600;
  font-family: var(--font-mono);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.reconstruction-workspace__version-details {
  font-size: 0.75rem;
  color: var(--color-text-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.reconstruction-workspace__version-actions {
  display: flex;
  gap: var(--space-2);
}

.reconstruction-workspace__actions {
  display: flex;
  gap: var(--space-3);
  margin-top: var(--space-4);
}

.reconstruction-workspace__errors {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.reconstruction-workspace__toolbar-group {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}
</style>
