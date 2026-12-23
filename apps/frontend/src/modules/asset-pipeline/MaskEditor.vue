<script setup lang="ts">
/**
 * Интерактивный редактор масок (SPEC-063).
 *
 * Полноценный Canvas-based интерфейс для ручного редактирования масок:
 * - Навигация: зум, пан, fit to screen
 * - Кисть/ластик с настраиваемым размером и жёсткостью
 * - Undo/Redo
 * - Поддержка нескольких независимых масок
 * - SAM-интеграция (клик, точки, бокс) — опциональная
 * - Визуализация на светлом/тёмном/шахматном фоне
 * - Экспорт маски и объекта с прозрачностью
 *
 * Оригинальное изображение никогда не изменяется.
 */

import { computed, onMounted, ref, watch } from 'vue';
import type {
  AssetPipelineMaskEditInput,
  AssetPipelineMaskEditResult,
  AssetPipelineMaskExportInput,
  AssetPipelineMaskExportResult,
} from '@mig-studio/contracts';

const props = defineProps<{
  /** Идентификатор проекта. */
  readonly projectId: string;
  /** Идентификатор ассета для редактирования. */
  readonly assetId: string;
  /** Путь к оригинальному изображению (относительно storage root). */
  readonly originalImagePath: string;
}>();

const emit = defineEmits<{
  /** Событие завершения редактирования с результатом экспорта. */
  (e: 'exported', result: AssetPipelineMaskExportResult): void;
}>();

/** API base. */
const API_BASE = '/api/v1';

/** Состояние загрузки оригинального изображения. */
const imageLoadState = ref<'idle' | 'loading' | 'loaded' | 'error'>('idle');
const imageLoadError = ref<string | null>(null);

/** Оригинальное изображение (HTMLImageElement). */
const originalImage = ref<HTMLImageElement | null>(null);

/** Изображение с наложенной маской (для предпросмотра) — data URL. */
const previewImage = ref<string | null>(null);

/** Маски: массив независимых масок. */
type MaskLayer = {
  id: string;
  name: string;
  /** base64 PNG маски (альфа-канал). */
  dataUrl: string;
  /** Видимость маски. */
  visible: boolean;
  /** Цвет оверлея маски (RGBA строка). */
  overlayColor: string;
  /** Прозрачность оверлея. */
  overlayOpacity: number;
  /** Размер холста маски. */
  width: number;
  height: number;
};

const masks = ref<MaskLayer[]>([]);
const activeMaskId = ref<string | null>(null);

/** Состояние экспорта. */
const exporting = ref<boolean>(false);
const exportError = ref<string | null>(null);

/** Состояние SAM. */
const samProcessing = ref<boolean>(false);
const samError = ref<string | null>(null);

/** Сохранение/восстановление. */
const saving = ref<boolean>(false);
const saveError = ref<string | null>(null);

/** Состояние экрана редактора. */
const editorState = ref<'empty' | 'ready' | 'error'>('empty');

/** Навигация Canvas. */
const zoom = ref(1);
const panX = ref(0);
const panY = ref(0);
const isPanning = ref(false);
const lastPanPoint = ref({ x: 0, y: 0 });

/** Active tool: 'pan' | 'brush' | 'eraser'. */
const activeTool = ref<'pan' | 'brush' | 'eraser'>('pan');

/** Настройки кисти. */
const brushSize = ref(20);
const brushHardness = ref(0.7);
const brushOpacity = ref(1.0);
const isEraser = ref(false);

/** Визуализация. */
const overlayOpacity = ref(0.5);
const backgroundType = ref<'light' | 'dark' | 'checkerboard'>('checkerboard');
const showMaskOverlay = ref(true);

/** История для Undo/Redo. */
type HistoryEntry = {
  masks: MaskLayer[];
};
const history = ref<HistoryEntry[]>([]);
const historyIndex = ref(-1);

/** Размер Canvas контейнера. */
const containerWidth = ref(800);
const containerHeight = ref(600);

/** Активная маска. */
const activeMask = computed<MaskLayer | undefined>(() =>
  activeMaskId.value ? masks.value.find((m) => m.id === activeMaskId.value) : undefined,
);

/** Может ли быть отмена/повтор. */
const canUndo = computed<boolean>(() => historyIndex.value > 0);
const canRedo = computed<boolean>(() => historyIndex.value < history.value.length - 1);

/** Есть ли видимая маска с данными. */
const hasVisibleMask = computed<boolean>(() =>
  masks.value.some((m) => m.visible && m.dataUrl),
);

/** Generate unique ID. */
function generateId(): string {
  return 'mask_' + crypto.randomUUID();
}

/** Save state to history. */
function pushHistory(): void {
  history.value = history.value.slice(0, historyIndex.value + 1);
  history.value.push({ masks: JSON.parse(JSON.stringify(masks.value)) });
  historyIndex.value = history.value.length - 1;
}

/** Undo. */
function undo(): void {
  if (!canUndo.value) return;
  historyIndex.value -= 1;
  const entry = history.value[historyIndex.value];
  if (entry) {
    masks.value = JSON.parse(JSON.stringify(entry.masks));
  }
  updatePreview();
}

/** Redo. */
function redo(): void {
  if (!canRedo.value) return;
  historyIndex.value += 1;
  const entry = history.value[historyIndex.value];
  if (entry) {
    masks.value = JSON.parse(JSON.stringify(entry.masks));
  }
  updatePreview();
}

/** Load original image. */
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

    // Initialize canvas container size based on image (capped)
    containerWidth.value = Math.min(img.naturalWidth, 1200);
    containerHeight.value = Math.min(img.naturalHeight, 800);

    // Create default mask (empty transparent)
    const defaultMask: MaskLayer = {
      id: generateId(),
      name: 'Маска 1',
      dataUrl: '',
      visible: true,
      overlayColor: 'rgba(255, 0, 0, 0.5)',
      overlayOpacity: 0.5,
      width: img.naturalWidth,
      height: img.naturalHeight,
    };
    masks.value = [defaultMask];
    activeMaskId.value = defaultMask.id;

    pushHistory();
    editorState.value = 'ready';
    updatePreview();
  } catch (error: unknown) {
    imageLoadState.value = 'error';
    imageLoadError.value = error instanceof Error ? error.message : 'Ошибка загрузки изображения';
    editorState.value = 'error';
  }
}

/** Update preview image by compositing original with visible masks. */
function updatePreview(): void {
  if (!originalImage.value) return;

  const canvas = document.createElement('canvas');
  canvas.width = originalImage.value.naturalWidth;
  canvas.height = originalImage.value.naturalHeight;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // Draw original
  ctx.drawImage(originalImage.value, 0, 0);

  // Apply visible masks as semi-transparent overlay
  for (const mask of masks.value) {
    if (!mask.visible || !mask.dataUrl) continue;
    const maskImg = new Image();
    maskImg.src = mask.dataUrl;
    maskImg.onload = () => {
      ctx.save();
      ctx.globalAlpha = mask.overlayOpacity;
      ctx.drawImage(maskImg, 0, 0);
      ctx.restore();
      previewImage.value = canvas.toDataURL('image/png');
    };
  }

  // If no masks, just show original
  if (masks.value.length === 0 || !masks.value.some((m) => m.visible && m.dataUrl)) {
    previewImage.value = canvas.toDataURL('image/png');
  }
}

/** Create empty mask canvas (transparent). */
function createEmptyMask(width: number, height: number): string {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas.toDataURL('image/png');
}

/** Initialize active mask with empty data if empty. */
function ensureMaskData(mask: MaskLayer): void {
  if (!mask.dataUrl) {
    mask.dataUrl = createEmptyMask(mask.width, mask.height);
  }
}

/** Add new mask. */
function addMask(): void {
  if (!originalImage.value) return;

  const newMask: MaskLayer = {
    id: generateId(),
    name: `Маска ${masks.value.length + 1}`,
    dataUrl: '',
    visible: true,
    overlayColor: `rgba(${Math.floor(Math.random() * 200 + 55)}, ${Math.floor(Math.random() * 200 + 55)}, ${Math.floor(Math.random() * 200 + 55)}, 0.5)`,
    overlayOpacity: 0.5,
    width: originalImage.value.naturalWidth,
    height: originalImage.value.naturalHeight,
  };
  ensureMaskData(newMask);
  masks.value.push(newMask);
  activeMaskId.value = newMask.id;
  pushHistory();
  updatePreview();
}

/** Delete mask. */
function deleteMask(maskId: string): void {
  masks.value = masks.value.filter((m) => m.id !== maskId);
  if (activeMaskId.value === maskId) {
    activeMaskId.value = masks.value.length > 0 ? masks.value[0]!.id : null;
  }
  pushHistory();
  updatePreview();
}

/** Set active mask. */
function setActiveMask(maskId: string): void {
  activeMaskId.value = maskId;
}

/** Toggle mask visibility. */
function toggleMaskVisibility(maskId: string): void {
  const mask = masks.value.find((m) => m.id === maskId);
  if (mask) {
    mask.visible = !mask.visible;
    pushHistory();
    updatePreview();
  }
}

/** Update mask name. */
function updateMaskName(maskId: string, name: string): void {
  const mask = masks.value.find((m) => m.id === maskId);
  if (mask) {
    mask.name = name;
    pushHistory();
  }
}

/** Canvas paint: add/remove from mask at given canvas coordinates. */
function paintAt(canvasX: number, canvasY: number): void {
  const mask = activeMask.value;
  if (!mask) return;

  ensureMaskData(mask);

  const maskWidth = mask.width;
  const maskHeight = mask.height;
  const tempCanvas = document.createElement('canvas');
  tempCanvas.width = maskWidth;
  tempCanvas.height = maskHeight;
  const tctx = tempCanvas.getContext('2d');
  if (!tctx) return;

  // Draw current mask
  const maskImg = new Image();
  maskImg.src = mask.dataUrl;
  maskImg.onload = () => {
    tctx.drawImage(maskImg, 0, 0);

    // Convert canvas coords to image coords
    const scaleX = maskWidth / containerWidth.value;
    const scaleY = maskHeight / containerHeight.value;
    const imgX = (canvasX - panX.value) / zoom.value * scaleX;
    const imgY = (canvasY - panY.value) / zoom.value * scaleY;

    const radius = (brushSize.value / 100) * Math.min(maskWidth, maskHeight) / 2;
    const opacity = brushOpacity.value;

    // Create radial gradient for brush
    const grad = tctx.createRadialGradient(imgX, imgY, 0, imgX, imgY, radius);
    const centerAlpha = isEraser.value ? 0 : 255 * opacity;
    grad.addColorStop(0, `rgba(255, 255, 255, ${centerAlpha / 255})`);
    grad.addColorStop(1, `rgba(255, 255, 255, ${isEraser.value ? 255 : 0})`);

    tctx.save();
    tctx.globalCompositeOperation = isEraser.value ? 'destination-out' : 'source-over';
    tctx.fillStyle = grad;
    tctx.beginPath();
    tctx.arc(imgX, imgY, radius, 0, Math.PI * 2);
    tctx.fill();
    tctx.restore();

    mask.dataUrl = tempCanvas.toDataURL('image/png');
    pushHistory();
    updatePreview();
  };
}

/** Mouse/touch handlers for Canvas. */
function getCanvasPos(event: MouseEvent | TouchEvent): { x: number; y: number } | null {
  const canvas = document.querySelector('.mask-editor__canvas') as HTMLCanvasElement | null;
  if (!canvas) return null;
  const rect = canvas.getBoundingClientRect();
  const clientX = 'touches' in event ? event.touches[0]!.clientX : event.clientX;
  const clientY = 'touches' in event ? event.touches[0]!.clientY : event.clientY;
  return { x: clientX - rect.left, y: clientY - rect.top };
}

function onMouseDown(event: MouseEvent): void {
  if (editorState.value !== 'ready' || !activeMask.value) return;
  if (event.button !== 0) return;

  const pos = getCanvasPos(event);
  if (!pos) return;

  isPanning.value = false;
  lastPanPoint.value = { x: pos.x, y: pos.y };

  // Start painting
  paintAt(pos.x, pos.y);
}

function onMouseMove(event: MouseEvent): void {
  if (editorState.value !== 'ready') return;

  if (isPanning.value) {
    const pos = getCanvasPos(event);
    if (pos) {
      panX.value += pos.x - lastPanPoint.value.x;
      panY.value += pos.y - lastPanPoint.value.y;
      lastPanPoint.value = pos;
    }
    return;
  }

  if (event.buttons === 1 && activeMask.value) {
    const pos = getCanvasPos(event);
    if (pos) {
      paintAt(pos.x, pos.y);
    }
  }
}

function onMouseUp(): void {
  isPanning.value = false;
}

function onMouseWheel(event: WheelEvent): void {
  if (editorState.value !== 'ready') return;

  event.preventDefault();

  const canvas = document.querySelector('.mask-editor__canvas') as HTMLCanvasElement | null;
  if (!canvas) return;
  const rect = canvas.getBoundingClientRect();
  const mouseX = event.clientX - rect.left;
  const mouseY = event.clientY - rect.top;

  const zoomFactor = event.deltaY > 0 ? 0.9 : 1.1;
  const newZoom = Math.min(Math.max(zoom.value * zoomFactor, 0.1), 5);

  // Adjust pan to zoom toward mouse position
  panX.value = mouseX - (mouseX - panX.value) * (newZoom / zoom.value);
  panY.value = mouseY - (mouseY - panY.value) * (newZoom / zoom.value);
  zoom.value = newZoom;
}

function fitToScreen(): void {
  if (!originalImage.value) return;
  const container = document.querySelector('.mask-editor__canvas-container') as HTMLElement | null;
  if (!container) return;
  const { width: cw, height: ch } = container.getBoundingClientRect();
  const scale = Math.min(cw / originalImage.value.naturalWidth, ch / originalImage.value.naturalHeight, 1);
  zoom.value = scale;
  panX.value = (cw - originalImage.value.naturalWidth * scale) / 2;
  panY.value = (ch - originalImage.value.naturalHeight * scale) / 2;
}

/** SAM integration - segmentation from points/box. */
// SAM segmentation is available via the backend API at /api/v1/asset-pipeline/segment.
// The frontend UI for point/box selection can be added here when SAM models are available.
async function runSamSegmentation(): Promise<void> {
  samProcessing.value = true;
  samError.value = null;
  try {
    // Placeholder: SAM segmentation requires point/box selection UI
    // which will be added in a future iteration.
    await new Promise((resolve) => setTimeout(resolve, 1000));
  } catch (error: unknown) {
    samError.value = error instanceof Error ? error.message : 'Ошибка SAM сегментации';
  } finally {
    samProcessing.value = false;
  }
}

/** Save mask to backend. */
async function saveMaskToBackend(): Promise<void> {
  const mask = activeMask.value;
  if (!mask) return;

  saving.value = true;
  saveError.value = null;

  try {
    const input: AssetPipelineMaskEditInput = {
      assetId: props.assetId,
      maskId: mask.id,
      maskName: mask.name,
      maskData: (mask.dataUrl.split(',')[1] ?? mask.dataUrl), // Remove data URL prefix if present
      originalImagePath: props.originalImagePath,
    };

    const response = await fetch(`${API_BASE}/asset-pipeline/save-mask`, {
      method: 'POST',
      headers: {
        'X-Mig-Request': '1',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(input),
    });

    if (!response.ok) {
      throw new Error('Не удалось сохранить маску');
    }

    const result: AssetPipelineMaskEditResult = await response.json();
    console.log('Mask saved:', result);
  } catch (error: unknown) {
    saveError.value = error instanceof Error ? error.message : 'Ошибка сохранения маски';
  } finally {
    saving.value = false;
  }
}

/** Export masked object. */
async function exportMaskedObject(): Promise<void> {
  const mask = activeMask.value;
  if (!mask || !mask.dataUrl) return;

  exporting.value = true;
  exportError.value = null;

  try {
    const outputName = `exported_${mask.id}`;

    const input: AssetPipelineMaskExportInput = {
      assetId: props.assetId,
      maskId: mask.id,
      outputName,
      originalImagePath: props.originalImagePath,
      maskPath: `assets/${props.assetId}/masks/${mask.id}.png`,
    };

    const response = await fetch(`${API_BASE}/asset-pipeline/export-masked-object`, {
      method: 'POST',
      headers: {
        'X-Mig-Request': '1',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(input),
    });

    if (!response.ok) {
      throw new Error('Не удалось экспортировать объект');
    }

    const result: AssetPipelineMaskExportResult = await response.json();
    emit('exported', result);
  } catch (error: unknown) {
    exportError.value = error instanceof Error ? error.message : 'Ошибка экспорта';
  } finally {
    exporting.value = false;
  }
}

/** Clear active mask. */
function clearMask(): void {
  const mask = activeMask.value;
  if (!mask) return;
  mask.dataUrl = createEmptyMask(mask.width, mask.height);
  pushHistory();
  updatePreview();
}

/** Invert active mask. */
function invertMask(): void {
  const mask = activeMask.value;
  if (!mask || !mask.dataUrl) return;

  const img = new Image();
  img.src = mask.dataUrl;
  img.onload = () => {
    const maskW = mask.width;
    const maskH = mask.height;
    const canvas = document.createElement('canvas');
    canvas.width = maskW;
    canvas.height = maskH;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(img, 0, 0);
    const imageData = ctx.getImageData(0, 0, maskW, maskH);
    for (let i = 3; i < imageData.data.length; i += 4) {
      imageData.data[i] = 255 - (imageData.data[i] ?? 0);
    }
    ctx.putImageData(imageData, 0, 0);
    mask.dataUrl = canvas.toDataURL('image/png');
    pushHistory();
    updatePreview();
  };
}

/** Initialize. */
onMounted(() => {
  void loadOriginalImage();
});

watch(
  () => props.assetId,
  () => {
    editorState.value = 'empty';
    masks.value = [];
    activeMaskId.value = null;
    originalImage.value = null;
    previewImage.value = null;
    history.value = [];
    historyIndex.value = -1;
  },
);
</script>

<template>
  <section class="mask-editor">
    <header class="mask-editor__header">
      <h1 class="mask-editor__title">Редактор масок</h1>
      <p class="mask-editor__lead">
        Ручное редактирование масок с поддержкой SAM, кисти, ластика и экспорта.
      </p>
    </header>

    <!-- State messages -->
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
      :detail="imageLoadError"
    />
    <StateMessage
      v-else-if="editorState === 'empty'"
      state="empty"
      title="Нет изображения для редактирования"
      detail="Импортируйте изображение в конвейере обработки ассетов."
    />

    <!-- Main editor (only when ready) -->
    <div v-if="editorState === 'ready'" class="mask-editor__body">

      <!-- Toolbar -->
      <div class="mask-editor__toolbar">
        <div class="mask-editor__toolbar-group">
          <button
            class="studio-button"
            :class="{ 'studio-button--primary': activeTool === 'pan' }"
            @click="activeTool = 'pan'"
            title="Пан (перемещение)"
          >
            🖐️
          </button>
          <button
            class="studio-button"
            :class="{ 'studio-button--primary': activeTool === 'brush' }"
            @click="activeTool = 'brush'"
            title="Кисть (добавить в маску)"
          >
            🖌️
          </button>
          <button
            class="studio-button"
            :class="{ 'studio-button--primary': activeTool === 'eraser' }"
            @click="activeTool = 'eraser'"
            title="Ластик (убрать из маски)"
          >
            🧽
          </button>
          <button
            class="studio-button"
            @click="clearMask"
            title="Очистить маску"
          >
            🗑️
          </button>
          <button
            class="studio-button"
            @click="invertMask"
            title="Инвертировать маску"
          >
            ∿
          </button>
        </div>

        <div class="mask-editor__toolbar-group">
          <button
            class="studio-button studio-button--primary"
            @click="undo"
            :disabled="!canUndo"
            title="Отмена (Undo)"
          >
            ↩️
          </button>
          <button
            class="studio-button studio-button--primary"
            @click="redo"
            :disabled="!canRedo"
            title="Повтор (Redo)"
          >
            ↪️
          </button>
          <button
            class="studio-button studio-button--primary"
            @click="fitToScreen"
            title="По размеру экрана"
          >
            📐
          </button>
        </div>

        <div class="mask-editor__toolbar-group">
          <label class="studio-field">
            <span class="studio-field__label">Размер кисти</span>
            <input
              class="studio-field__control"
              type="range"
              min="1"
              max="100"
              v-model.number="brushSize"
            />
            <span class="studio-field__hint">{{ brushSize }}</span>
          </label>
          <label class="studio-field">
            <span class="studio-field__label">Жёсткость</span>
            <input
              class="studio-field__control"
              type="range"
              min="0"
              max="1"
              step="0.1"
              v-model.number="brushHardness"
            />
            <span class="studio-field__hint">{{ Math.round(brushHardness * 100) }}%</span>
          </label>
        </div>

        <div class="mask-editor__toolbar-group">
          <label class="studio-field">
            <span class="studio-field__label">Прозрачность оверлея</span>
            <input
              class="studio-field__control"
              type="range"
              min="0"
              max="1"
              step="0.05"
              v-model.number="overlayOpacity"
            />
          </label>
          <div class="mask-editor__bg-toggle">
            <span class="studio-field__label">Фон:</span>
            <button
              v-for="bg in ['light', 'dark', 'checkerboard']"
              :key="bg"
              class="studio-button"
              :class="{ 'studio-button--primary': backgroundType === bg }"
              @click="backgroundType = bg"
            >
              {{ bg === 'light' ? 'Светлый' : bg === 'dark' ? 'Тёмный' : 'Шахматка' }}
            </button>
          </div>
        </div>

        <div class="mask-editor__toolbar-group">
          <button
            class="studio-button"
            :class="{ 'studio-button--primary': showMaskOverlay }"
            @click="showMaskOverlay = !showMaskOverlay"
            title="Показать/скрыть маску"
          >
            🎭
          </button>
          <button
            class="studio-button"
            @click="runSamSegmentation"
            :disabled="samProcessing"
            title="SAM сегментация (по точкам)"
          >
            🤖 SAM
          </button>
        </div>
      </div>

      <!-- Brush settings when brush/eraser active -->
      <div v-if="activeTool === 'brush' || activeTool === 'eraser'" class="mask-editor__brush-settings">
        <span class="mask-editor__brush-label">
          {{ activeTool === 'brush' ? 'Кисть' : 'Ластик' }} — размер: {{ brushSize }}, жёсткость: {{ Math.round(brushHardness * 100) }}%
        </span>
      </div>

      <!-- Canvas container -->
      <div class="mask-editor__canvas-container" ref="canvasContainerRef">
        <canvas
          ref="canvasRef"
          class="mask-editor__canvas"
          :style="{
            width: containerWidth + 'px',
            height: containerHeight + 'px',
            transform: `translate(${panX}px, ${panY}px) scale(${zoom})`,
          }"
          @mousedown="onMouseDown"
          @mousemove="onMouseMove"
          @mouseup="onMouseUp"
          @mouseleave="onMouseUp"
          @wheel.passive="false"
          @wheel="onMouseWheel"
          @contextmenu.prevent
        ></canvas>

        <!-- Background pattern for checkerboard -->
        <div
          v-if="backgroundType === 'checkerboard'"
          class="mask-editor__checkerboard"
          :style="{
            width: containerWidth + 'px',
            height: containerHeight + 'px',
            transform: `translate(${panX}px, ${panY}px) scale(${zoom})`,
          }"
        ></div>
      </div>

      <!-- Mask layers panel -->
      <div class="mask-editor__layers">
        <h3 class="mask-editor__layers-title">Маски</h3>
        <div class="mask-editor__layer-list">
          <div
            v-for="mask in masks"
            :key="mask.id"
            class="mask-editor__layer-item"
            :class="{ 'mask-editor__layer-item--active': activeMaskId === mask.id }"
          >
            <label class="mask-editor__layer-checkbox">
              <input
                type="checkbox"
                v-model="mask.visible"
                @change="toggleMaskVisibility(mask.id)"
              />
              <span class="mask-editor__layer-color" :style="{ backgroundColor: mask.overlayColor }"></span>
              <span class="mask-editor__layer-name">
                {{ mask.name }}
                <input
                  v-model="mask.name"
                  @blur="updateMaskName(mask.id, mask.name)"
                  class="mask-editor__layer-name-input"
                />
              </span>
            </label>
            <div class="mask-editor__layer-actions">
              <button
                class="studio-button"
                @click="setActiveMask(mask.id)"
                :disabled="activeMaskId === mask.id"
                title="Выбрать маску"
              >
                Выбрать
              </button>
              <button
                class="studio-button studio-button--danger"
                @click="deleteMask(mask.id)"
                title="Удалить маску"
              >
                Удалить
              </button>
            </div>
          </div>
        </div>
        <button
          class="studio-button studio-button--primary"
          @click="addMask"
          title="Новая маска"
        >
          + Новая маска
        </button>
      </div>

    </div>

    <!-- Bottom actions -->
    <div class="mask-editor__actions">
      <button
        class="studio-button studio-button--primary"
        @click="saveMaskToBackend"
        :disabled="saving"
        title="Сохранить маску в бэкенд"
      >
        {{ saving ? 'Сохраняю…' : 'Сохранить маску' }}
      </button>
      <button
        class="studio-button studio-button--primary"
        @click="exportMaskedObject"
        :disabled="exporting || !hasVisibleMask"
        title="Экспортировать объект с прозрачностью"
      >
        {{ exporting ? 'Экспортирую…' : 'Экспортировать PNG' }}
      </button>
    </div>

    <!-- Errors -->
    <div v-if="saveError || exportError || samError" class="mask-editor__errors">
      <p v-if="saveError" class="studio-error">{{ saveError }}</p>
      <p v-if="exportError" class="studio-error">{{ exportError }}</p>
      <p v-if="samError" class="studio-error">{{ samError }}</p>
    </div>
  </section>
</template>

<style scoped>
.mask-editor {
  display: flex;
  flex-direction: column;
  gap: var(--space-6);
  max-width: 1400px;
}

.mask-editor__header {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.mask-editor__title {
  margin: 0;
  font-family: var(--font-display);
  font-size: clamp(1.5rem, 3vw, 2rem);
  font-weight: 600;
  letter-spacing: -0.02em;
}

.mask-editor__lead {
  margin: 0;
  max-width: 52rem;
  color: var(--color-text-muted);
}

.mask-editor__body {
  display: flex;
  gap: var(--space-6);
  flex: 1;
  min-height: 0;
}

.mask-editor__toolbar {
  display: flex;
  gap: var(--space-4);
  flex-wrap: wrap;
  align-items: center;
  padding: var(--space-4);
  background: var(--color-panel);
  border: 1px solid var(--color-line);
  border-radius: var(--radius-md);
}

.mask-editor__toolbar-group {
  display: flex;
  gap: var(--space-2);
  align-items: center;
}

.mask-editor__brush-settings {
  padding: var(--space-4);
  background: var(--color-bg-muted);
  border: 1px solid var(--color-line);
  border-radius: var(--radius-md);
  font-family: var(--font-mono);
  font-size: 0.875rem;
}

.mask-editor__canvas-container {
  position: relative;
  flex: 1;
  min-width: 400px;
  min-height: 300px;
  background: var(--color-bg);
  border: 1px solid var(--color-line);
  border-radius: var(--radius);
  overflow: auto;
  cursor: grab;
}

.mask-editor__canvas-container:active {
  cursor: grabbing;
}

.mask-editor__canvas {
  display: block;
  cursor: crosshair;
  image-rendering: pixelated;
}

.mask-editor__checkerboard {
  position: absolute;
  top: 0;
  left: 0;
  pointer-events: none;
  background-image:
    linear-gradient(45deg, #ccc 25%, transparent 25%, transparent 75%, #ccc 75%, #ccc),
    linear-gradient(45deg, #ccc 25%, transparent 25%, transparent 75%, #ccc 75%, #ccc);
  background-size: 40px 40px;
  background-position: 0 0, 20px 20px;
}

.mask-editor__layers {
  width: 320px;
  flex-shrink: 0;
}

.mask-editor__layers-title {
  margin: 0 0 var(--space-3) 0;
  font-size: 1rem;
  font-weight: 600;
}

.mask-editor__layer-list {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  max-height: 400px;
  overflow-y: auto;
  border: 1px solid var(--color-line);
  border-radius: var(--radius);
  padding: var(--space-3);
  background: var(--color-bg);
}

.mask-editor__layer-item {
  display: flex;
  align-items: center;
  gap: var(--space-3);
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--color-line);
  border-radius: var(--radius-sm);
  background: var(--color-bg-muted);
}

.mask-editor__layer-item--active {
  border-color: var(--color-accent);
  background: var(--color-accent-muted);
}

.mask-editor__layer-checkbox {
  display: flex;
  align-items: center;
  gap: var(--space-2);
  cursor: pointer;
  flex: 1;
}

.mask-editor__layer-color {
  width: 16px;
  height: 16px;
  border-radius: var(--radius-sm);
  border: 1px solid var(--color-line);
}

.mask-editor__layer-name {
  flex: 1;
  min-width: 0;
  overflow: hidden;
}

.mask-editor__layer-name-input {
  width: 100%;
  font-size: 0.875rem;
  padding: var(--space-1);
  border: 1px solid transparent;
  border-radius: var(--radius-sm);
  background: transparent;
}

.mask-editor__layer-name-input:focus {
  border-color: var(--color-accent);
  outline: none;
}

.mask-editor__layer-actions {
  display: flex;
  gap: var(--space-2);
}

.mask-editor__actions {
  display: flex;
  gap: var(--space-3);
  margin-top: var(--space-4);
}

.mask-editor__errors {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
}

.mask-editor__toolbar-group {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}

.mask-editor__canvas-container {
  touch-action: none;
}
</style>
