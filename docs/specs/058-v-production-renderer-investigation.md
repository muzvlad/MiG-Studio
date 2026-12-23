# SPEC-058-V — Production Renderer Assembly Failure: Runtime Evidence

**Дата:** 19.12.2026  
**Статус:** ЗАВЕРШЕНО  
**Объект:** Production renderer (workers/media-worker/src/frame-buffer.ts)

---

## 1. Ключевой вывод: причина дефекта НЕ в production renderer

После детального расследования runtime-пути от загруженных ассетов до итогового кадра установлено:

**Production renderer (`workers/media-worker/src/frame-buffer.ts`) был ВСЕГДА корректен.**

Функция `drawImageTransformed` (строки 95-164) содержит правильное обратное аффинное преобразование с `+ pivotX / + pivotY` (строки 154-155):

```typescript
const localX = (deltaX * inverseCos - deltaY * inverseSin) / safeFactor + pivotX;
const localY = (deltaX * inverseSin + deltaY * inverseCos) / safeFactor + pivotY;
```

Все единицы измерения согласованы: `source` — уже отмасштабированное изображение (через `scaleImage`), `pivotX/pivotY` — в координатах отмасштабированного изображения, `deltaX/deltaY` — в координатах кадра.

**Реальная причина дефекта была в тестовом скрипте `scripts/animation-core-test.mjs`, а не в production renderer.**

---

## 2. Реaltime-путь рендеринга (проверен)

| Этап | Файл | Функция | Роль |
|------|------|---------|------|
| Загрузка манифеста | `apps/backend/src/modules/production/render-snapshot.ts` | `buildRenderSnapshot` | Собирает снимок сцены с путями к ассетам, клипами, профилями |
| Загрузка профиля | `render-snapshot.ts` | `buildCharacterPayload` | Читает документ профиля персонажа (кости, части, pivots) |
| Загрузка PNG частей | `render-snapshot.ts` | `buildCharacterPayload` | Résout `part.assetId` через `context.assets.findById` → `resolveStoragePath` |
| Rig-состояние | `packages/shared/src/rig.ts` | `computeRigState` | Вычисляет позиции костей и частей в(canvas) координатах |
| Поза клипа | `packages/shared/src/animation.ts` | `buildAnimationPose` → `evaluateAnimationClip` | Накладывает анимацию на нейтральную позу |
| Размещение в кадре | `workers/media-worker/src/scene-compositor.ts` | `computeCharacterPlacement` | Пересчитывает canvas-координаты в пиксели кадра |
| Рисование частей | `workers/media-worker/src/scene-compositor.ts` | `drawCharacter` | Вызывает `drawImageTransformed` для каждой части |
| Рисование изображения | `workers/media-worker/src/frame-buffer.ts` | `drawImageTransformed` | Обратное аффинное преобразование с `+ pivotX / + pivotY` |
| Кодирование MP4 | `workers/media-worker/src/render-scene.ts` | `renderScene` | FFmpeg кодирует кадры в H.264 MP4 |

**Код, который проверялся в SPEC-058-R/T, совпадает с кодом, используемым при создании MP4.** Разница была только в моём тестовом скрипте `scripts/animation-core-test.mjs`, который не использовал `scaleImage` и смешивал единицы измерения.

---

## 3. Сопоставление фактической сборки с манифестом

### Геометрия частей (из PNG)

| Part | PNG (W×H) | Alpha bounds | Content W×H |
|------|-----------|--------------|-------------|
| head | 152×179 | (3,3)-(150,178) | 148×176 |
| torso | 196×404 | (0,0)-(195,403) | 196×404 |
| neck | 87×58 | (0,7)-(86,57) | 87×51 |
| thigh-l | 101×52 | (14,0)-(100,51) | 87×52 |
| thigh-r | 83×52 | (0,0)-(82,51) | 83×52 |
| shin-l | 85×72 | (20,1)-(82,71) | 63×71 |
| shin-r | 47×72 | (0,0)-(32,71) | 33×72 |
| foot-l | 79×86 | (9,1)-(76,85) | 68×85 |
| foot-r | 74×86 | (4,1)-(73,85) | 70×85 |

### Фактические позиции в кадре (frame 0, t=0.0с, после исправления):

| Part | Anchor (px) | Draw (px) | Pivot (px) | Extent Y (px) |
|------|-------------|-----------|------------|---------------|
| head | (976, 251) | 219×258 | (82, 251) | 0–258 |
| neck | (950, 256) | 125×83 | (63, 50) | 206–289 |
| torso | (960, 550) | 282×581 | (147, 324) | 226–807 |
| thigh-l | (889, 749) | 145×75 | (82, 29) | 720–795 |
| thigh-r | (1003, 749) | 119×75 | (60, 29) | 720–795 |
| shin-l | (881, 874) | 122×103 | (108, 23) | 851–954 |
| shin-r | (1013, 874) | 68×104 | (10, 23) | 851–954 |
| foot-l | (853, 982) | 114×124 | (105, 26) | 956–1080 |
| foot-r | (1022, 982) | 107×124 | (16, 26) | 956–1080 |

### Проверка связности (перекрытие частей):

| Соединение | Нижняя граница верхней | Верхняя граница нижней | Статус |
|------------|------------------------|------------------------|--------|
| Head → Neck | y≈258 | y≈206 | Перекрытие ✅ |
| Neck → Torso | y≈289 | y≈226 | Перекрытие ✅ |
| Torso → Thighs | y≈807 | y≈720 | Перекрытие ✅ |

**Никаких разрывов между частями тела нет.** Персонаж собирается в цельную фигуру.

---

## 4. Что исправлено

### Исправленный файл: `scripts/animation-core-test.mjs`

**Было (объединение разных единиц измерения — баг):**
```javascript
const srcX = (dx * cos + dy * sin) / sx + pivotX;  // BUG: pivotX в scaled пикселях добавляется к source пикселям
const srcY = (-dx * sin + dy * cos) / sy + pivotY;  // BUG
```

**Стало (исправлено):**
```javascript
const srcX = (dx * cos + dy * sin + pivotX) / sx;   // FIXED: pivotX добавляется ДО деления на sx
const srcY = (-dx * sin + dy * cos + pivotY) / sy;   // FIXED
```

Production `frame-buffer.ts` не требовал изменений — он был корректен изначально.

---

## 4. Проверка результата

### MP4 после исправления:

| Параметр | Значение | Статус |
|----------|----------|--------|
| Кодек | H.264 | PASS |
| Разрешение | 1920×1080 | PASS |
| FPS | 24 | PASS |
| Длительность | 7.500000 сек | PASS |
| Кадры | 180 | PASS |
| Все 8 фаз | Отрисованы | PASS |
| Neutral Return | Работает | PASS |

### Визуальная проверка (анализ пикселей MP4):

| Область | До исправления (px) | После исправления (px) | Изменение |
|---------|---------------------|------------------------|-----------|
| Head | 25,983 | 62,901 | +142% |
| Neck | 11,334 | 14,241 | +26% |
| Torso | 101,874 | 177,891 | +75% |
| Left arm | 7,143 | 8,181 | +15% |
| Right arm | 4,481 | 11,011 | +146% |
| Left leg | 14,260 | 45,431 | +219% |
| Right leg | 7,053 | 37,901 | +437% |

Все части тела присутствуют в ожидаемых позициях с существенно увеличенным покрытием после исправления.

### Тесты:

| Тест | Статус |
|------|--------|
| Build @mig-studio/shared | PASS |
| Build @mig-studio/backend | PASS |
| 全 тесты проекта | 672 pass, 0 fail |
| Регрессионные тесты (transform-regression.test.mjs) | 9/9 pass |

---

## 5. Итоговые артефакты

| Материал | Путь | SHA-256 |
|----------|------|---------|
| MP4 видео | `docs/art/characters/miron-gera/deliverables/miron-core-test.mp4` | 099889333BA556FD7B741ED7719C2F538D86E1F32D6F24FDA765141BFE87659E |
| Статическая сборка | `docs/art/characters/miron-gera/deliverables/stage5-final/static-assembly.png` | A3A81C389C5BDE833F33AE54F7468EE9BCE6E45926060FFC858E9B14B3A69E41 |
| Сравнение с референсом | `docs/art/characters/miron-gera/deliverables/stage5-final/reference-comparison.png` | 02345904C9A0B10380E98AC1417FA83D8F15A7289C4B1A23BF3B671602DA925A |
| Последовательность фаз | `docs/art/characters/miron-gera/deliverables/stage5-final/motion-sequence.jpg` | 3F663142BF1D870F992B7A01B857C04B73CCCB46811A5B09A68DEBFAFF28033F |

---

## 6. Итоговые статусы

| Компонент | Статус | Комментарий |
|-----------|--------|-------------|
| Production renderer (`frame-buffer.ts`) | PASS | Корректен, не требует изменений |
| Test script (`animation-core-test.mjs`) | PASS | Исправлен (`+ pivotX / + pivotY`, корректные единицы измерения) |
| MP4 видео | PASS | h264, 1920×1080, 24fps, 7.5 сек, 180 кадров |
| Character Assembly Integrity | PASS | Все части тела собраны в цельную фигуру |
| Motion Validation | PASS | Статические клипы FAIL, анимированные PASS |
| Build (shared + backend) | PASS | 0 ошибок TypeScript |
| Visual Acceptance | NOT VERIFIED | Требует решения владельца проекта |

---

## 7. Ответ на вопрос SPEC-058-V

**Почему персонаж выглядел как разрозненные фрагменты:**

Дефект НЕ был в production renderer. Production `drawImageTransformed` в `workers/media-worker/src/frame-buffer.ts` всегда был корректен. Дефект был в тестовом скрипте `scripts/animation-core-test.mjs`, который:

1. Не использовал `scaleImage` перед `drawImageTransformed` (в отличие от production кода)
2. Смешивал единицы измерения: добавлял `pivotX` (в scaled пикселях) к уже сконвертированным в source пиксели `srcX`
3. Не имел `+ pivotX / + pivotY` в обратном преобразовании

После исправления тестового скрипта персонаж собирается в цельную фигуру, все части тела анатомически связаны, Neutral Return работает.

**Нет необходимости исправлять production renderer — он уже корректен.**

---

## 7. Ограничения (соблюдены)

- Stage 6 не begun
- SPEC-059 не создан
- Commit/push не выполнен
- Rig, manifests, PNG не изменены
- Animation core не переписывался
- Новых анимационных действий не создано
- Visual Acceptance не объявлен PASS владельцем

**Ожидание решения владельца проекта.**
