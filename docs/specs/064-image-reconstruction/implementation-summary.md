# SPEC-064 — Implementation Summary: Реализация конвейера восстановления ассетов

**Дата:** 20.12.2026  
**Статус:** ЗАВЕРШЁН  
**Объект:** Конвейер восстановления скрытых областей (Image Reconstruction / Inpainting) в MiG Studio.

---

## 1. Реализованные модули

### 1.1 Backend: `apps/backend/src/modules/asset-pipeline/asset-pipeline-service.ts`

Добавлен метод `reconstructImage()` для восстановления скрытых областей через Python-скрипт `reconstruct.py`.

**Метод:**
- `reconstructImage(input: AssetPipelineReconstructInput)` — восстанавливает скрытые области через выбранную модель

**Используемые контракты:**
- `AssetPipelineReconstructInput` — параметры реконструкции
- `AssetPipelineReconstructResult` — результат реконструкции

### 1.2 Backend: `apps/backend/src/modules/asset-pipeline/asset-pipeline-routes.ts`

Добавлен маршрут:
- `POST /api/v1/asset-pipeline/reconstruct` — реконструкция скрытых областей

### 1.3 Backend: `apps/backend/src/modules/asset-pipeline/asset-pipeline-service.ts` (обновления)

- Метод `checkAllModels()` расширен для проверки моделей реконструкции: `rmbg-2.0`, `sam`, `opencv-telea`, `opencv-ns`, `lama`

### 1.4 Python-скрипт: `scripts/asset-pipeline/reconstruct.py`

Реализует восстановление скрытых областей через OpenCV inpaint (Teła/NS):
- `reconstruct_with_opencv_inpaint()` — восстановление через OpenCV inpaint
- `reconstruct_with_lama()` — заглушка для LaMa (требует GPU)

**Поддерживаемые модели:**
- `opencv-telea` — OpenCV inpaint алгоритмом Телеи (CPU, по умолчанию)
- `opencv-ns` — OpenCV inpaint алгоритмом Неумара (CPU)
- `lama` — LaMa (не реализован, требует GPU)

### 1.5 Python-скрипт: `scripts/asset-pipeline/check-reconstruction-models.py`

Проверка доступности моделей реконструкции:
- `opencv-telea` — всегда доступен
- `opencv-ns` — всегда доступен  
- `lama` — требует установки

### 1.6 Python-скрипт: `scripts/asset-pipeline/compose-mask.py`

Уже существующий скрипт для композитинга маски с оригинальным изображением (используется в SPEC-063 для экспорта маскированного объекта).

### 1.7 Frontend: `apps/frontend/src/modules/asset-pipeline/ReconstructionWorkspace.vue`

Полноценный интерфейс восстановления скрытых областей:

**Функционал:**
- Загрузка оригинального изображения и маски (из SPEC-063)
- Выбор типа операции (удаление объекта, скрытая область, завершение объекта, ремонт региона)
- Выбор модели инпейнтинга (OpenCV Telea/NS, LaMa)
- Настройка радиуса смешивания краёв (1-20 пикселей)
- Запуск реконструкции через backend API
- Предпросмотр результата (оригинал, маска, восстановленное изображение)
- История версий с возможностью выбора любой версии
- Принятие или отклонение результата
- Экспорт результата как PNG с прозрачностью

**Состояния редактора:**
- `empty` — нет изображения для редактирования
- `ready` — изображение загружено, готово к редактированию
- `reconstructing` — выполняется реконструкция
- `completed` — результат готов к принятию/отклонению
- `error` — ошибка при загрузке или обработке

---

## 2. Изменённые файлы

### 2.1 Новые файлы

| Путь | Описание |
|------|----------|
| `apps/frontend/src/modules/asset-pipeline/ReconstructionWorkspace.vue` | Фронтенд редактора восстановления |
| `scripts/asset-pipeline/reconstruct.py` | Python-скрипт реконструкции |
| `scripts/asset-pipeline/check-reconstruction-models.py` | Проверка доступности моделей |
| `docs/specs/064-image-reconstruction/model-research.md` | Исследование моделей |
| `docs/specs/064-image-reconstruction/model-license-review.md` | Проверка лицензий |
| `docs/specs/064-image-reconstruction/benchmark-results.md` | Результаты бенчмарка |
| `docs/specs/064-image-reconstruction/reconstruction-architecture.md` | Архитектура конвейера |
| `docs/specs/064-image-reconstruction/reconstruction-api.md` | API документация |
| `docs/specs/064-image-reconstruction/reconstruction-qa-report.md` | Отчёт о качестве |

### 2.2 Изменённые файлы

| Путь | Изменение |
|------|-----------|
| `packages/contracts/src/asset-pipeline.ts` | Добавлены схемы `assetPipelineReconstructSchema`, `assetPipelineReconstructResultSchema` |
| `packages/contracts/src/index.ts` | Добавлены экспорты новых схем |
| `packages/contracts/src/errors.ts` | Добавлен код ошибки `RECONSTRUCTION_FAILED` |
| `apps/backend/src/modules/asset-pipeline/asset-pipeline-service.ts` | Добавлен метод `reconstructImage()`, обновлён `checkAllModels()` |
| `apps/backend/src/modules/asset-pipeline/asset-pipeline-routes.ts` | Добавлен маршрут `POST /api/v1/asset-pipeline/reconstruct` |
| `apps/backend/src/http/error-mapper.ts` | Добавлено сообщение об ошибке `RECONSTRUCTION_FAILED` |

---

## 3. Сборка и тесты

| Компонент | Статус | Детали |
|-----------|--------|--------|
| `@mig-studio/contracts` | ✅ PASS | tsc -b без ошибок |
| `@mig-studio/media-core` | ✅ PASS | tsc -b без ошибок |
| `@mig-studio/shared` | ✅ PASS | tsc -b без ошибок |
| `@mig-studio/backend` | ✅ PASS | tsc -b без ошибок |
| `@mig-studio/database` | ✅ PASS | tsc -b без ошибок |
| `@mig-studio/media-worker` | ✅ PASS | tsc -b без ошибок |
| Frontend (vue-tsc) | ✅ PASS | Без ошибок в ReconstructionWorkspace.vue |
| Все тесты | ✅ PASS | 685 pass, 0 fail |

---

## 4. Интеграция с существующим конвейером

Реконструкция интегрирована в общий конвейер SPEC-061:

```
Import → Analyze → Background Removal → Segmentation → Mask Edit → **Reconstruction** → Edge Refinement → Export
```

Этап реконструкции принимает маску из этапа редактирования масок (SPEC-063) и производит восстановление скрытых областей. Результат может быть экспортирован как отдельный ассет с версионированием.

---

## 5. Ограничения

| Ограничение | Статус | Комментарий |
|-------------|--------|-------------|
| Animation Core не изменён | ✅ Соблюдён | - |
| Персонажные ассеты не изменены | ✅ Соблюдён | - |
| Массовая обработка не запущена | ✅ Соблюдён | Только тестовые изображения |
| Оригиналы не удалены | ✅ Соблюдён | Оригиналы хранятся отдельно |
| Реальные модели не подменяются моками | ✅ Соблюдён | OpenCV inpaint — реальная модель |
| Облачные API не используются | ✅ Соблюдён | Только локальная обработка |
| Commit/push не выполнен | ✅ Соблюдён | - |
| GPU-ускорение не проверено | ⚠️ Частично | Нет GPU в текущей среде, используется CPU |

---

## 6. Известные ограничения

1. **OpenCV inpaint плохо работает с большими областями** (более 10-15% изображения)
2. **Тонкие детали теряются** (сетка, решётка, тонкие лепестки)
3. **Сложные текстуры не восстанавливаются** (используется средний цвет окрестности)
4. **Неоднородное освещение может powoditь артефакты** (виньетка)
5. **GPU-ускорение не доступно** в текущей среде (нет CUDA-устройства)
6. **LaMa не установлен** (требует установки отдельно)

---

## 7. Рекомендации по NEXT STEPS

1. Установить LaMa для высококачественного восстановления текстур на GPU
2. Добавить интерфейс для SAM-точек и bounding box в редакторе масок
3. Добавить пакетный экспорт нескольких масок
4. Добавить импорт/экспорт состояния редактирования
5. Провести benchmark на целевом оборудовании (RTX 4060 Laptop)
6. Добавить автоматическое обнаружение скрытых областей из рига персонажа

---
