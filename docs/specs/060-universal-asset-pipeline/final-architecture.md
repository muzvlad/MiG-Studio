# SPEC-060 — Final Architecture: Архитектура Universal Asset Production Pipeline

**Дата:** 19.12.2026  
**Статус:** В РАЗРАБОТКЕ  
**Объект:** Целевая архитектура универсального конвейера производства графических ассетов

---

## 1. Общая схема архитектуры

```
┌─────────────────────────────────────────────────────────────────────────────────┐
│                          USER INTERFACE LAYER                                   │
│  ┌──────────────┐ ┌──────────────┐ ┌──────────────┐ ┌──────────────────────┐  │
│  │ Asset Import │ │ Segmentation │ │ Quality     │ │ Version Control      │  │
│  │   Editor     │ │   Editor     │ │   Control   │ │   Manager            │  │
│  └──────────────┘ └──────────────┘ └──────────────┘ └──────────────────────┘  │
└─────────────────────────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────────────────────┐
│                         ASSET PROCESSING PIPELINE                               │
│  ┌──────────────┐ ┌──────────────┐ ┌──────────────┐ ┌──────────────────────┐  │
│  │ Generation   │ │ Segmentation │ │ Extraction   │ │ Reconstruction       │  │
│  │   Engine     │ │   Engine     │ │   Engine     │ │     Engine           │  │
│  └──────────────┘ └──────────────┘ └──────────────┘ └──────────────────────┘  │
│  ┌──────────────┐ ┌──────────────┐ ┌──────────────┐ ┌──────────────────────┐  │
│  │ Edge         │ │ Quality      │ │ Assembly     │ │ Version              │  │
│  │   Refinement │ │   Control    │ │   Engine     │ │     Control          │  │
│  └──────────────┘ └──────────────┘ └──────────────┘ └──────────────────────┘  │
└─────────────────────────────────────────────────────────────────────────────────┘
                              │
                              ▼
┌─────────────────────────────────────────────────────────────────────────────────┐
│                         INFRASTRUCTURE LAYER                                    │
│  ┌──────────────┐ ┌──────────────┐ ┌──────────────┐ ┌──────────────────────┐  │
│  │ ComfyUI      │ │   Media      │ │   Storage    │ │   Task Queue         │  │
│  │   Server     │ │   Core       │ │   Manager    │ │   Manager            │  │
│  └──────────────┘ └──────────────┘ └──────────────┘ └──────────────────────┘  │
└─────────────────────────────────────────────────────────────────────────────────┘
```

---

## 2. Целевая архитектура модулей

### 2.1 Generation Engine (Создание изображений)

**Ответственность:** Генерация изображений через локальный ComfyUI сервер.

**Входные данные:**
- modelId (строка)
- prompt (строка)
- negativePrompt (строка)
- width, height (число)
- steps, cfg, seed, samplerName, scheduler (число/строка)
- category, name, description (строка)

**Выходные данные:**
- filePath (строка) — путь к сгенерированному PNG
- width, height (число) — размер изображения
- seed (число) — использованный seed
- checksum (строка) — SHA-256 файла

**Взаимодействие с другими модулями:**
- Вызывается первым в конвейере при создании новых ассетов
- Выход передается в Segmentation Engine для выделения объектов

**Зависимости:**
- @mig-studio/media-core (image-generation.ts, comfy-ui.ts)
- @mig-studio/contracts (generation.ts)
- workers/media-worker/src/generate-image.ts

---

### 2.2 Segmentation Engine (Сегментация объектов)

**Ответственность:** Автоматическое выделение объектов на изображении с помощью нейросетевых моделей.

**Входные данные:**
- imagePath (строка) — путь к исходному изображению
- modelId (строка) — идентификатор модели (RMBG-2.0, SAM, rembg)
- targetObjects (массив строк) — список объектов для выделения
- confidenceThreshold (число) — порог уверенности 0-1

**Выходные данные:**
- masks (массив { objectId, maskPath, boundingBox, confidence })
- totalObjects (число) — количество найденных объектов
- processingTime (число) — время обработки мс

**Взаимодействие с другими модулями:**
- Получает изображение из Generation Engine или пользовательского импорта
- Передает маски в Extraction Engine для выделения частей

**Зависимости:**
- Python (rembg, RMBG-2.0, SAM)
- @mig-studio/media-core

---

### 2.3 Extraction Engine (Извлечение частей)

**Ответственность:** Разделение персонажа или объекта на отдельные части для дальнейшей анимации.

**Входные данные:**
- imagePath (строка) — путь к изображению
- characterProfile (объект) — документ профиля персонажа
- segmentationMask (строка) — путь к маске сегментации (опционально)
- manualCorrections (массив) — ручные коррекции масок

**Выходные данные:**
- parts (массив { partId, imagePath, pivotX, pivotY, offsetX, offsetY, scale, zIndex })
- manifest (объект) — документ профиля персонажа с путями к частям
- totalParts (число) — количество извлеченных частей

**Взаимодействие с другими модулями:**
- Получает маски из Segmentation Engine
- Передает части в Reconstruction Engine (если нужно восстановление скрытых областей)
- Передает части в Edge Refinement Engine для обработки контуров

**Зависимости:**
- @mig-studio/contracts (characterProfileDocumentSchema)
- @mig-studio/shared (риг и анимация)

---

### 2.4 Reconstruction Engine (Восстановление скрытых областей)

**Ответственность:** Восстановление скрытых областей при разделении перекрывающихся объектов.

**Входные данные:**
- imagePath (строка) — путь к исходному изображению
- maskPath (строка) — путь к маске скрытой области
- modelId (строка) — идентификатор модели (LaMa, SD 1.5 Inpainting)
- blendRadius (число) — радиус смешивания с окружающей областью

**Выходные данные:**
- imagePath (строка) — путь к восстановленному изображению
- restoredArea (число) — процент восстановленной области
- confidence (число) — уверенность восстановления 0-1

**Взаимодействие с другими модулями:**
- Получает маски из Extraction Engine
- Передает восстановленные части в Edge Refinement Engine

**Зависимости:**
- Python (LaMa, SD 1.5 Inpainting, OpenCV)
- @mig-studio/media-core

---

### 2.5 Edge Refinement Engine (Обработка контуров и прозрачности)

**Ответственность:** Обработка краев изображений: анти-алиasing, удаление ореолов, растяжение краёв для перекрытия.

**Входные данные:**
- imagePath (строка) — путь к изображению
- antiAliasLevel (число) — уровень анти-алиасинга 1-4x
- removeHalos (булево) — удалять ли ореолы
- overlapPixels (число) — пикселей перекрытия для суставов
- materialType (строка) — тип материала (hair, skin, fabric, metal, general)

**Выходные данные:**
- imagePath (строка) — путь к обработанному изображению
- edgeQuality (число) — оценка качества краев 0-1
- haloPixels (число) — количество удаленных ореольных пикселей

**Взаимодействие с другими модулями:**
- Получает части из Extraction Engine или Reconstruction Engine
- Передает обработанные части в Assembly Engine

**Зависимости:**
- Python (OpenCV, PIL, NumPy)
- @mig-studio/media-core

---

### 2.6 Quality Control Engine (Автоматическая и визуальная проверка)

**Ответственность:** Автоматическая и визуальная проверка качества ассетов на всех этапах конвейера.

**Входные данные:**
- imagePath (строка) — путь к изображению для проверки
- referencePath (строка) — путь к эталонному изображению (опционально)
- checkTypes (массив строк) — типы проверок (technical, motion, assembly, visual)
- thresholds (объект) — пороговые значения для каждой проверки

**Выходные данные:**
- overallStatus (строка) — PASS / FAIL / NOT VERIFIED
- checks (массив { name, status, details }) — результаты отдельных проверок
- defects (массив { type, location, severity, description }) — обнаруженные дефекты
- recommendations (массив строк) — рекомендации по исправлению

**Взаимодействие с другими модулями:**
- Получает изображения из любого этапа конвейера
- Выдает отчет пользователю для окончательной приемки

**Зависимости:**
- Python (OpenCV, PIL, NumPy)
- @mig-studio/contracts (схемы отчетов)

---

### 2.7 Assembly Engine (Сборка композиций)

**Ответственность:** Сборка персонажей и сцен из отдельных частей с учетом рига, позы и анимации.

**Входные данные:**
- characterProfile (объект) — документ профиля персонажа
- parts (массив { partId, imagePath }) — части персонажа
- animationClip (объект) — документ анимационного клипа
- timeMs (число) — время в клипе мс
- canvasSize (объект { width, height }) — размер холста

**Выходные данные:**
- imagePath (строка) — путь к собранному кадру
- rigState (объект) — состояние рига после сборки
- partsPlacement (массив { partId, anchorX, anchorY, angle, opacity }) — размещение частей

**Взаимодействие с другими модулями:**
- Получает части из Edge Refinement Engine
- Передает собранные кадры в Quality Control Engine

**Зависимости:**
- @mig-studio/shared (animation.ts, rig.ts)
- @mig-studio/contracts (character-production.ts, animation.ts)

---

### 2.8 Version Control (Система версий ассетов)

**Ответственность:** Хранение, версионирование и отслеживание ассетов на всех этапах конвейера.

**Входные данные:**
- assetId (строка) — уникальный идентификатор ассета
- assetType (строка) — тип ассета (character, part, background, overlay)
- sourcePath (строка) — путь к исходному файлу
- processedPath (строка) — путь к обработанному файлу
- metadata (объект) — метаданные ассета (размер, формат, дата создания)
- version (строка) — версия ассета

**Выходные данные:**
- assetRecord (объект) — запись об активе в хранилище
- versionHistory (массив { version, timestamp, changes, author }) — история изменений
- storagePath (строка) — путь к хранящемуся ассету

**Взаимодействие с другими модулями:**
- Хранит все промежуточные результаты конвейера
- Предоставляет доступ к любым версиям ассетов

**Зависимости:**
- @mig-studio/contracts (схемы ассетов)
- Файловая система (локальное хранилище)

---

## 3. Поток данных через конвейер

```
Пользователь загружает изображение →
  1. Generation Engine (опционально, если нужно сгенерировать) →
  2. Segmentation Engine (автоматическое выделение объектов) →
  3. Пользователь выбирает части для извлечения →
  4. Extraction Engine (вырезание частей) →
  5. Reconstruction Engine (восстановление скрытых областей, если нужно) →
  6. Edge Refinement Engine (обработка контуров) →
  7. Quality Control Engine (проверка качества) →
  8. Пользователь проверяет и утверждает →
  9. Version Control (сохранение версии) →
  10. Assembly Engine (сборка в персонажа/сцену) →
  11. Финальная проверка качества →
  12. Ассет готов к использованию
```

---

## 4. Интерфейсы между модулями

### Формат передачи данных между модулями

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

Все промежуточные результаты хранятся в каталоге `temp/` Attempt директории:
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
| module-boundaries.md | `docs/specs/060-universal-asset-pipeline/module-boundaries.md` | Границы модулей (этот документ) |
| priority-matrix.md | `docs/specs/060-universal-asset-pipeline/priority-matrix.md` | Матрица приоритетов |
| implementation-specification.md | `docs/specs/060-universal-asset-pipeline/implementation-specification.md` | Техническая спецификация |
| final-implementation-roadmap.md | `docs/specs/060-universal-asset-pipeline/final-implementation-roadmap.md` | Дорожная карта реализации |
