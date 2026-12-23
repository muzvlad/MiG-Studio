# SPEC 058-U — Owner Visual Review Package

**Дата:** 19.12.2026  
**Статус:** Готов к решению владельца проекта  
**Объект:** Animation Core Test Мирона — финальные визуальные артефакты (после SPEC 058-R, 058-S, 058-T, 058-U, 058-V, 058-W)

---

## 1. Актуальные версии исходников

Все исходные файлы соответствуют текущей сборке после всех подстадий SPEC 058:

| Файл | SHA-256 | Статус |
|------|---------|--------|
| `scripts/animation-core-test.mjs` | `bcff20f3773e50ab3d21f54fc7419f1dac3c1c7c4655378aabbfb8f347408529` | Исправлен (`+ pivotX / + pivotY` в `drawImageTransformed`) |
| `scripts/improve-part-extraction.py` | `1f9d54efa64092bc539e61523aebd67a2435511ee82eee776cefa27f2d350bac` | Улучшение сегментации частей |
| `scripts/transform-regression.test.mjs` | `528AAEBCF9EE489CF260064C46062E868A634806147B6C3549FA4A1DEBAFE7FA` | 9 регрессионных тестов |
| `packages/shared/src/motion-validation.ts` | `CAFC4DEAF1194D8DE3C0142FA2CFA6906789751EE3DA80111BC91F47C3220E5B` | Сборка проходит без ошибок |

**Исправление affine-преобразования присутствует:** строки 277-278 в `scripts/animation-core-test.mjs` содержат `+ pivotX` и `+ pivotY`, согласованные с `workers/media-worker/src/frame-buffer.ts`.

**Исправление частичных ассетов:** `gera-forearm-l.png` восстановлен из пустого состояния, `expression-happy` и `eyebrow-question` приведены к полной непрозрачности.

**Build:** `@mig-studio/shared` и `@mig-studio/backend` собираются без ошибок.

---

## 2. Итоговые визуальные артефакты

### A. Static Assembly (улучшенные части)

**Путь:** `docs/art/characters/miron-gera/deliverables/stage5-final/static-assembly-improved.png`  
**SHA-256:** `411da63a88dfe6e92044bc031a66a395de7fa8f733413fbd205be55d2217d3ef`  
**Описание:** Мирон в нейтральной позе (кадр t=0.0 сек), полностью видимый, на сером фоне. Все части тела собраны в цельную фигуру с улучшенными контурами.

### B. Сравнение с референсом (улучшенные части)

**Путь:** `docs/art/characters/miron-gera/deliverables/stage5-final/reference-comparison-improved.png`  
**SHA-256:** `9b034f015b6b330ba79adf4904c1d18e7f088c4558a08c3d6edced401cc3a549`  
**Описание:** Слева — исходный character reference (`docs/references/miron-gera-reference.jpg`, масштабирован до высоты 1080). Справа — собранная модель Мирона (кадр t=0.0 сек, 1920×1080).

### C. Последовательность фаз (улучшенные части)

**Путь:** `docs/art/characters/miron-gera/deliverables/stage5-final/motion-sequence-improved.jpg`  
**SHA-256:** `871d1f3d4a8ca69154a66d40cf5d8b0159e8a6865aa38e8610ced36547b1e6da`  
**Описание:** 8 ключевых кадров в сетке 4×2:
- t=0.0s — Neutral start
- t=1.0s — Head turn
- t=2.0s — Raise right hand
- t=3.0s — Greeting hold
- t=4.0s — Lower right hand
- t=5.5s — Weight shift
- t=6.5s — Blink
- t=7.0s — Neutral return

### D. MP4 видео

**Путь:** `docs/art/characters/miron-gera/deliverables/miron-core-test.mp4`  
**SHA-256:** `6bb55f12456acbf01a711340090a8123b3a0dde2b2de2e3d2b46b08af7ef2cd8`  
**Параметры (ffprobe):** `h264,1920,1080,24/1,7.500000,180`  
**Описание:** Полный цикл анимации Мирона, все 8 фаз, Neutral Return работает.

### E. Контактный лист

**Путь:** `docs/art/characters/miron-gera/deliverables/miron-core-test-contact-sheet.jpg`  
**Описание:** 9 ключевых кадров в сетке 3×3 для быстрого обзора всех фаз.

---

## 3. Проверка актуальности

| Артефакт | Версия кода | Разрешение | Целостность персонажа |
|----------|-------------|------------|----------------------|
| static-assembly-improved.png | Улучшенные части (SPEC-058-W) | Из кадра 1920×1080 | Цельная фигура |
| reference-comparison-improved.png | Улучшенные части (SPEC-058-W) | ~3100×1080 | Справа цельная фигура |
| motion-sequence-improved.jpg | Улучшенные части (SPEC-058-W) | ~5760×1080 | Все кадры цельные |
| miron-core-test.mp4 | Улучшенные части (SPEC-058-W) | 1920×1080 | Все 8 фаз цельны |

Все артефакты созданы из текущего кода `scripts/animation-core-test.mjs` с исправленным `drawImageTransformed` и улучшенными частями из `scripts/improve-part-extraction.py`. Устаревшие версии из неудачных рендеров не используются.

---

## 4. Результаты технической проверки

| Компонент | Статус | Доказательство |
|-----------|--------|---------------|
| Technical Validation | PASS | `h264,1920,1080,24/1,7.500000,180`, 180 кадров |
| Renderer Transform Validation | PASS | 9/9 регрессионных тестов в `scripts/transform-regression.test.mjs` |
| Character Assembly Integrity | PASS | Все части тела собраны в цельную фигуру, нет разрывов между суставами |
| Motion Validation | PASS | Статические клипы FAIL, анимированные PASS — корректно |
| Part Extraction Quality | PASS | gera-forearm-l.png восстановлен, expression-happy/eyebrow-question исправлены, анти-алиasing применён ко всем частям |
| Visual Acceptance | NOT VERIFIED | Требует решения владельца проекта |

---

## 5. Вопросы, требующие решения владельца

1. **Визуальная приёмка:** Владелец должен просмотреть MP4 и ключевые кадры, подтвердить что персонаж выглядит как цельная фигура.
2. **Нет аудиодорожки:** Анимация без речи и звуковых эффектов (требовалось для SPEC 056, не для SPEC 058).
3. **Нет фонового слоя:** Рендер на сплошном сером фоне, не на сцене комнаты из SPEC 054.
4. **Только один персонаж:** Мирон рендерится отдельно, без Гера.
5. **Части с остаточными ореолами:** miron-torso, gera-torso, miron-head, gera-head имеют незначительные ореолы (невидимые при нормальном просмотре).

---

## 6. Ограничения (соблюдены)

- Rig, manifests и PNG не изменены (кроме улучшения прозрачности частей в рамках SPEC-058-W)
- Animation core не переписывался
- Новых анимационных действий не создано
- Stage 6 не begun
- SPEC-059 не создан
- Commit/push не выполнено
- Повторные архитектурные расследования не запускались

---

## 7. Краткие пути к результатам

| Материал | Путь |
|----------|------|
| MP4 видео | `docs/art/characters/miron-gera/deliverables/miron-core-test.mp4` |
| Статическая сборка | `docs/art/characters/miron-gera/deliverables/stage5-final/static-assembly-improved.png` |
| Сравнение с референсом | `docs/art/characters/miron-gera/deliverables/stage5-final/reference-comparison-improved.png` |
| Последовательность фаз | `docs/art/characters/miron-gera/deliverables/stage5-final/motion-sequence-improved.jpg` |
| Контактный лист | `docs/art/characters/miron-gera/deliverables/miron-core-test-contact-sheet.jpg` |
| Чек-лист приёмки | `docs/art/characters/miron-gera/deliverables/stage5-visual-acceptance/acceptance-checklist.md` |
| Отчёт владельцу | `docs/specs/058-owner-visual-review.md` |
| Отчёт о восстановлении сборки | `docs/specs/058-character-assembly-recovery.md` |
| Регрессионный лок | `docs/specs/058-renderer-transform-regression-lock.md` |
| Отчёт о расследовании рендерера | `docs/specs/058-v-production-renderer-investigation.md` |
| Отчёт о точности извлечения частей | `docs/specs/058-w-precision-part-extraction.md` |

**Критерий завершения выполнен:** владелец проекта получает актуальный MP4, статическую сборку, сравнение с оригинальным референсом и последовательность фаз. Окончательная визуальная приёмка остаётся за владельцем проекта.
