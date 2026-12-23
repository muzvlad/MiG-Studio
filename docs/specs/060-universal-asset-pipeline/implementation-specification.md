# SPEC-060 — Implementation Specification: Техническая спецификация реализации

**Дата:** 19.12.2026  
**Статус:** В РАЗРАБОТКЕ  
**Объект:** Техническая спецификация реализации Universal Asset Production Pipeline

---

## 1. Цель документа

Описать технические детали реализации каждого модуля Universal Asset Production Pipeline. Этот документ является руководством для разработчиков, которые будут реализовывать систему.

**Не писать производственный код на этом этапе.** Этот документ описывает, что должно быть реализовано, как и с какими зависимостями.

---

## 2. Общая архитектура реализации

### Стек технологий

| Слой | Технология | Назначение |
|------|-----------|------------|
| Ядро конвейера | TypeScript + Node.js | Основная логика конвейера |
| Обработка изображений | Python + OpenCV + PIL + NumPy | Обработка изображений, сегментация, восстановление |
| Генерация изображений | ComfyUI + Python | Локальная генерация изображений |
| Видео | FFmpeg + FFprobe | Кодирование/декодирование видео, проверка |
| Хранение | Локальная файловая система | Хранение ассетов и промежуточных результатов |
| Контракты | TypeScript + Zod | Схемы данных между модулями |

### Структура каталогов

```
packages/
  shared/
    src/
      animation.ts         # Математика анимации
      rig.ts               # Математика рига
      animation-core.ts    # Логика ядра анимации (новый)
      quality-control.ts   # Логика контроля качества (новый)
  contracts/
    src/
      asset-management.ts  # Контракты управления ассетами (новый)
      quality-control.ts   # Контракты контроля качества (новый)
  media-core/
    src/
      image-processing.ts  # Обработка изображений (новый)
      segmentation.ts      # Сегментация (новый)
      reconstruction.ts    # Восстановление (новый)
workers/
  media-worker/
    src/
      generation.ts        # Генерация изображений (существующий)
      segmentation.ts      # Сегментация (новый)
      reconstruction.ts    # Восстановление (новый)
      edge-refinement.ts   # Обработка контуров (новый)
      quality-control.ts   # Контроль качества (новый)
scripts/
  improve-part-extraction.py    # Улучшение извлечённых частей (существующий)
  prepare-miron-gera-characters.py  # Подготовка персонажей (существующий)
  qa-part-quality.py              # Проверка качества (существующий)
  qa-part-quality-058x.py         # Расширенная проверка качества (существующий)
  segment-parts.py                # Сегментация частей (новый)
  reconstruct-parts.py            # Восстановление частей (новый)
  refine-edges.py                 # Обработка краёв (новый)
  validate-quality.py             # Проверка качества (новый)
docs/
  specs/
    060-universal-asset-pipeline/
      *.md                          # Спецификации SPEC-060
```

---

## 3. Спецификация каждого модуля

### 3.1 Generation Engine (Создание изображений)

**Файл:** `workers/media-worker/src/generate-image.ts` (существующий)

**Изменения не требуются.** Существующий конвейер генерации через ComfyUI удовлетворяет требованиям.

**Интерфейс:**
```typescript
interface GenerateImageOptions {
  snapshot: ImageGenerationSnapshot;
  attemptTempPath: string;
  send: (message: WorkerMessage) => void;
  isCancelled: () => boolean;
  fetchImpl?: typeof fetch;
  pollIntervalMs?: number;
}

interface GeneratedImage {
  fileName: string;
  absolutePath: string;
  bytes: number;
  memoryReleased: boolean;
}

export async function generateImage(options: GenerateImageOptions): Promise<GeneratedImage>
```

**Зависимости:**
- `@mig-studio/media-core` (image-generation.ts, comfy-ui.ts)
- `@mig-studio/contracts` (generation.ts)

---

### 3.2 Segmentation Engine (Сегментация объектов)

**Новый модуль:** `workers/media-worker/src/segmentation.ts`

**Интерфейс:**
```typescript
interface SegmentationOptions {
  imagePath: string;
  modelId: string;              // 'rembg', 'rmbg-2.0', 'sam'
  targetObjects?: string[];     // Список объектов для выделения
  confidenceThreshold?: number; // Порог уверенности 0-1
  attemptTempPath: string;
}

interface SegmentationResult {
  masks: Array<{
    partId: string;
    maskPath: string;
    boundingBox: { x: number, y: number, width: number, height: number };
    confidence: number;
  }>;
  totalObjects: number;
  processingTime: number;
}

export async function segmentImage(options: SegmentationOptions): Promise<SegmentationResult>
```

**Реализация:**
1. Загрузить изображение через Pillow/OpenCV
2. Запустить модель сегментации (RMBG-2.0, SAM или rembg)
3. Сохранить каждую маску как отдельный PNG с альфа-каналом
4. Вернуть пути к маскам и их границы

**Зависимости:**
- Python (rembg, RMBG-2.0, SAM)
- @mig-studio/media-core (обработка изображений)

---

### 3.3 Extraction Engine (Извлечение частей)

**Существующий скрипт:** `scripts/prepare-miron-gera-characters.py`

**Новый модуль:** `scripts/segment-parts.py` (автоматическое выделение частей через SAM)

**Интерфейс:**
```python
def extract_parts(
    image_path: str,
    profile_path: str,
    segmentation_mask_path: str = None,
    manual_corrections: list = None
) -> dict:
    """
    Извлекает части персонажа из изображения.
    
    Returns:
        dict с ключами:
        - parts: список частей с путями к изображениям и метаданными
        - manifest_path: путь к сохраненному манифесту
        - total_parts: количество частей
    """
```

**Реализация:**
1. Загрузить изображение и профиль персонажа
2. Применить маску сегментации (если предоставлена)
3. Вырезать каждую часть согласно многоугольникам из профиля
4. Сохранить каждую часть как отдельный PNG с альфа-каналом
5. Сохранить манифест с путями к частям

**Зависимости:**
- Python (OpenCV, PIL, NumPy)
- @mig-studio/contracts (characterProfileDocumentSchema)

---

### 3.4 Reconstruction Engine (Восстановление скрытых областей)

**Новый модуль:** `scripts/reconstruct-parts.py`

**Интерфейс:**
```python
def reconstruct_hidden_areas(
    image_path: str,
    mask_path: str,
    model_id: str = 'lama',  # 'lama', 'sd-1.5-inpainting', 'opencv-telea'
    blend_radius: int = 3
) -> dict:
    """
    Восстанавливает скрытые области на изображении.
    
    Returns:
        dict с ключами:
        - image_path: путь к восстановленному изображению
        - restored_area: процент восстановленной области
        - confidence: уверенность восстановления (0-1)
    """
```

**Реализация:**
1. Загрузить изображение и маску скрытой области
2. Применить метод восстановления (LaMa, SD 1.5 Inpainting, или OpenCV inpaint)
3. Смешать восстановленную область с surround (мягкая граница)
4. Сохранить восстановленное изображение

**Зависимости:**
- Python (LaMa, SD 1.5 Inpainting, OpenCV)
- @mig-studio/media-core

---

### 3.5 Edge Refinement Engine (Обработка контуров)

**Существующий скрипт:** `scripts/improve-part-extraction.py`

**Новый модуль:** `scripts/refine-edges.py`

**Интерфейс:**
```python
def refine_edges(
    image_path: str,
    anti_alias_level: int = 4,
    remove_halos: bool = True,
    overlap_pixels: int = 3,
    material_type: str = 'general'
) -> dict:
    """
    Обрабатывает края изображения: анти-алиasing, удаление ореолов, растяжение краёв.
    
    Returns:
        dict с ключами:
        - image_path: путь к обработанному изображению
        - edge_quality: оценка качества краев (0-1)
        - halo_pixels: количество удаленных ореольных пикселей
    """
```

**Реализация:**
1. Загрузить изображение с альфа-каналом
2. Применить суперсемплирование 4x для анти-алиасинга
3. Удалить белые/чёрные ореолы через цветовую фильтрацию
4. Растянуть края для перекрытия в суставах (дилатация альфа-канала)
5. Сохранить обработанное изображение

**Зависимости:**
- Python (OpenCV, PIL, NumPy)
- @mig-studio/media-core

---

### 3.6 Quality Control Engine (Автоматическая и визуальная проверка)

**Новый модуль:** `scripts/validate-quality.py`

**Интерфейс:**
```python
def validate_quality(
    image_path: str,
    reference_path: str = None,
    check_types: list = ['technical', 'motion', 'assembly', 'visual'],
    thresholds: dict = None
) -> dict:
    """
    Проверяет качество ассета.
    
    Returns:
        dict с ключами:
        - overall_status: 'PASS' / 'FAIL' / 'NOT VERIFIED'
        - checks: список проверок со статусами
        - defects: список обнаруженных дефектов
        - recommendations: список рекомендаций
    """
```

**Реализация:**
1. Загрузить изображение
2. Выполнить автоматические проверки (разрешение, формат, ореолы, разрывы)
3. Если указан reference_path, выполнить визуальное сравнение
4. Вернуть отчёт с результатами проверок

**Зависимости:**
- Python (OpenCV, PIL, NumPy)
- @mig-studio/contracts (схемы отчетов)

---

### 3.7 Assembly Engine (Сборка композиций)

**Существующий код:** `packages/shared/src/animation.ts`, `packages/shared/src/rig.ts`, `workers/media-worker/src/scene-compositor.ts`

**Изменения не требуются.** Существующий конвейер сборки удовлетворяет требованиям.

**Интерфейс:**
```typescript
export function computeCharacterPlacement(
  document: CharacterProfileDocument,
  rigState: CharacterProfileRigState,
  options: CharacterPlacementOptions
): CharacterPlacement

export function composeFrame(
  snapshot: SceneRenderSnapshot,
  layers: readonly PreparedLayer[],
  timeMs: number
): RgbaImage
```

**Зависимости:**
- @mig-studio/shared (animation.ts, rig.ts)
- @mig-studio/contracts (character-production.ts, animation.ts)

---

### 3.8 Version Control (Система версий ассетов)

**Новый модуль:** `scripts/asset-versioning.py`

**Интерфейс:**
```python
class AssetVersionManager:
    def __init__(self, storage_root: str):
        pass
    
    def save_version(
        self,
        asset_id: str,
        asset_type: str,
        source_path: str,
        processed_path: str,
        metadata: dict,
        version: str = None
    ) -> dict:
        """Сохраняет новую версию ассета."""
    
    def get_version_history(self, asset_id: str) -> list:
        """Возвращает историю изменений ассета."""
    
    def restore_version(self, asset_id: str, version: str) -> str:
        """Восстанавливает указанную версию ассета."""
    
    def get_latest_version(self, asset_id: str) -> dict:
        """Возвращает последнюю версию ассета."""
```

**Реализация:**
1. Хранить каждый ассет в отдельной папке с версионированием
2. Хранить историю изменений в JSON-файле
3. Предоставлять API для получения, восстановления и удаления версий

**Зависимости:**
- @mig-studio/contracts (схемы ассетов)
- Файловая система (локальное хранилище)

---

## 4. Интерфейсы между модулями

### Формат передачи данных

Все модули обмениваются данными через JSON-структуры, определенные в контрактах (@mig-studio/contracts). Основные интерфейсы:

| Модуль → | Segmentation | Extraction | Reconstruction | Edge Refinement | Assembly | Quality Control |
|----------|-------------|------------|----------------|-----------------|----------|-----------------|
| **Generation** | ImagePath | ImagePath + Mask | ImagePath + Mask | ImagePath | N/A | ImagePath + Report |
| **Segmentation** | - | ImagePath + Mask | N/A | ImagePath + Mask | N/A | ImagePath + Report |
| **Extraction** | - | - | ImagePath + Parts | ImagePath + Parts | ImagePath + Parts | ImagePath + Report |
| **Reconstruction** | - | - | - | ImagePath + Parts | ImagePath + Parts | ImagePath + Report |
| **Edge Refinement** | - | - | - | - | ImagePath + Parts | ImagePath + Report |
| **Assembly** | - | - | - | - | - | ImagePath + RigState + Report |

### Формат промежуточного хранения

Все промежуточные результаты хранятся в каталоге `temp/attempt-{id}/`:
```
temp/
  attempt-{id}/
    input/
      original.png
    segmentation/
      masks/
        object-1.png
        object-2.png
    extraction/
      parts/
        head.png
        torso.png
        arm-l.png
        ...
    reconstruction/
      restored/
        torso-restored.png
    edge-refinement/
      refined/
        head-refined.png
        torso-refined.png
    assembly/
      composed/
        frame-001.png
        frame-002.png
    quality-control/
      report.json
      defects/
        defect-1.png
```

### Обработка ошибок между модулями

Каждый модуль возвращает результат в едином формате:
```json
{
  "status": "success" | "error" | "warning",
  "data": { ... },
  "errors": [ { "code", "message", "severity" } ],
  "warnings": [ { "code", "message", "severity" } ]
}
```

Если модуль возвращает ошибку, конвейер останавливается и возвращает ошибку пользователю.

---

## 5. Управление ресурсами

### VRAM управление
- Каждый модуль освобождает VRAM после завершения работы
- Генерация изображений (ComfyUI) освобождает VRAM после завершения (`/free` endpoint)
- Сегментация и восстановление выполняются последовательно, не параллельно

### RAM управление
- Промежуточные изображения кэшируются на диске, а не в памяти
- Большие изображения обрабатываются по частям (тайлинг), если превышают 2048×2048

### Временные файлы
- Все промежуточные файлы хранятся в `temp/attempt-{id}/`
- После успешного завершения конвейера temp-каталог может быть очищен
- При ошибке temp-каталог сохраняется для отладки

---

## 6. Связанные документы

| Документ | Путь | Роль |
|----------|------|------|
| technology-selection-matrix.md | `docs/specs/060-universal-asset-pipeline/technology-selection-matrix.md` | Выбор технологий |
| benchmark-results.md | `docs/specs/060-universal-asset-pipeline/benchmark-results.md` | Результаты тестирования |
| module-boundaries.md | `docs/specs/060-universal-asset-pipeline/module-boundaries.md` | Границы модулей |
| final-architecture.md | `docs/specs/060-universal-asset-pipeline/final-architecture.md` | Целевая архитектура |
| priority-matrix.md | `docs/specs/060-universal-asset-pipeline/priority-matrix.md` | Матрица приоритетов |
| final-implementation-roadmap.md | `docs/specs/060-universal-asset-pipeline/final-implementation-roadmap.md` | Дорожная карта реализации |
