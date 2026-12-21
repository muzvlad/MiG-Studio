# SPEC-064 — Reconstruction Architecture: Архитектура восстановления скрытых областей

**Дата:** 20.12.2026  
**Статус:** ЗАВЕРШЁН  
**Объект:** Архитектура конвейера восстановления скрытых областей (Inpainting) в MiG Studio.

---

## 1. Общая схема

```
Пользователь → UI (MaskEditor → ReconstructionWorkspace) → Backend API → Python-скрипт → Результат
```

Поток данных:
1. Пользователь выбирает изображение и маску (из SPEC-063)
2. Выбирает тип операции и модель инпейнтинга
3. Backend вызывает Python-скрипт `reconstruct.py`
4. Результат сохраняется как новый ассет с версионированием
5. Пользователь видит предпросмотр и принимает или отклоняет результат

---

## 2. Модуль Reconstruction (backend)

### 2.1 Сервис: `AssetPipelineService.reconstructImage()`

Метод добавлен в существующий сервис `AssetPipelineService` в `apps/backend/src/modules/asset-pipeline/asset-pipeline-service.ts`.

**Входные параметры:**
- `assetId` — идентификатор ассета
- `imagePath` — путь к исходному изображению
- `maskPath` — путь к маске скрытой области
- `maskId` — идентификатор маски (из SPEC-063)
- `modelId` — идентификатор модели (`opencv-telea`, `opencv-ns`, `lama`)
- `operationType` — тип операции (`object-removal`, `hidden-area`, `object-completion`, `region-repair`)
- `blendRadius` — радиус смешивания краёв (1-20)

**Выходные данные:**
- `assetId` — идентификатор ассета
- `maskId` — идентификатор использованной маски
- `resultPath` — путь к восстановленному изображению
- `restoredAreaPercent` — процент восстановленной области
- `processingTimeMs` — время обработки
- `modelId` — использованная модель
- `vramPeakMb` — пиковое потребление VRAM (если применимо)
- `versionId` — идентификатор версии

### 2.2 Маршруты API

| Маршрут | Метод | Описание |
|---------|-------|----------|
| `POST /api/v1/asset-pipeline/reconstruct` | POST | Восстановление скрытых областей |

### 2.3 Python-скрипт: `scripts/asset-pipeline/reconstruct.py`

Скрипт выполняет инпейнтинг с использованием:
- OpenCV inpaint (Teła или NS) — основной метод, работает на CPU
- LaMa — альтернатива для GPU (не реализована в текущей версии)

**Аргументы командной строки:**
- `--input` — путь к исходному изображению
- `--mask` — путь к маске скрытой области
- `--output` — путь к результату
- `--model` — модель (`opencv-telea`, `opencv-ns`, `lama`)
- `--blend-radius` — радиус смешивания краёв (по умолчанию 3)
- `--output-json` — выводить результат в формате JSON

---

## 3. Интеграция с существующим конвейером

### 3.1 Спецификации SPEC-060

| Модуль SPEC-060 | Реализация SPEC-064 | Путь |
|-----------------|---------------------|------|
| Reconstruction Engine | Backend сервис + Python-скрипт | `apps/backend/src/modules/asset-pipeline/`, `scripts/asset-pipeline/reconstruct.py` |
| Version Control | Существующая система версий | `packages/contracts/src/asset-pipeline.ts` |

### 3.2 Поток данных

```
Пользователь загружает изображение →
  1. Import (SPEC-061) →
  2. Analyze (SPEC-061) →
  3. Background Removal / Segmentation (SPEC-061/062) →
  4. Mask Edit (SPEC-063) →
  5. **Reconstruction (SPEC-064)** →
  6. Edge Refinement (SPEC-061) →
  7. Quality Control →
  8. Пользователь проверяет и утверждает →
  9. Version Control →
  10. Assembly → Готовый ассет
```

### 3.3 Хранение промежуточных результатов

```
temp/
  attempt-{id}/
    input/
      original.png
    mask/
      mask.png
    reconstruction/
      restored/
        restored.png
    quality-control/
      report.json
```

---

## 4. Управление ресурсами

### 4.1 VRAM управление

| Модель | VRAM (CPU) | VRAM (GPU, оценка) |
|--------|------------|-------------------|
| OpenCV inpaint | 0 MB (CPU-only) | 0 MB (CPU-only) |
| LaMa | N/A (требует GPU) | ~2-4 GB |

**Стратегия:** Последовательная обработка. Каждый вызов reconstruct.py запускается в отдельном процессе и завершается после получения результата, освобождая все ресурсы.

### 4.2 RAM управление

| Модель | Пиковая RAM |
|--------|-------------|
| OpenCV inpaint | ~40 MB |
| LaMa (оценка) | ~1-2 GB |

Промежуточные изображения хранятся на диске, а не в памяти.

---

## 5. Обработка ошибок

| Ошибка | Код | Описание |
|--------|-----|----------|
| Модель недоступна | `MODEL_UNAVAILABLE` | Запрашиваемая модель не установлена |
| Файл не найден | `ANIMATION_CLIP_INVALID` | Исходное изображение или маска не найдены |
| Ошибка реконструкции | `RECONSTRUCTION_FAILED` | Ошибка выполнения Python-скрипта |

---
