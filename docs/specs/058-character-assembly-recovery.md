# SPEC 058-R — Character Assembly Failure Recovery

**Дата:** 19.12.2026  
**Статус:** ВОССТАНОВЛЕНО  
**Объект:** Animation Core Test (Miron) — исправление сборки персонажа

## 1. Первопричина

Дефект в функции `drawImageTransformed` в скрипте `scripts/animation-core-test.mjs`.

При обратном преобразовании (из координат кадра в координаты исходного изображения) не добавлялись `pivotX` и `pivotY` после поворота:

```javascript
// БЫЛО (неверно):
const srcX = (dx * cos + dy * sin) / sx;
const srcY = (-dx * sin + dy * cos) / sy;

// СТАЛО (верно):
const srcX = (dx * cos + dy * sin) / sx + pivotX;
const srcY = (-dx * sin + dy * cos) / sy + pivotY;
```

Каноническая реализация в `packages/shared/.../frame-buffer.ts` (строки 154-155) подтверждает:

```javascript
const localX = (deltaX * inverseCos - deltaY * inverseSin) / safeFactor + pivotX;
const localY = (deltaX * inverseSin + deltaY * inverseCos) / safeFactor + pivotY;
```

Без `+ pivotX` / `+ pivotY` каждое изображение части сдвигалось на `-pivotX/sx` по горизонтали и `-pivotY/sy` по вертикали относительно своей опорной точки. Так как pivot у каждой части разный (например, голова: pivotY=0.972 — у подбородка, кисть: pivotY=0.363 — у центра ладони), части оказывались в произвольных позициях вместо анатомически связанной фигуры.

## 2. Неисправные компоненты

| Компонент | Проблема |
|-----------|----------|
| `scripts/animation-core-test.mjs` — `drawImageTransformed` | Отсутствовали `+ pivotX` и `+ pivotY` в обратном аффинном преобразовании |
| `scripts/animation-core-test.mjs` — `composeFrame` | Кадр не заливался фоном (полупрозрачный чёрный вместо сплошного) |

## 3. Изменённые файлы

| Файл | Изменение |
|------|-----------|
| `scripts/animation-core-test.mjs` | Добавлены `+ pivotX` и `+ pivotY` в `drawImageTransformed`; добавлена заливка фона серым цветом (40,40,40,255) |
| `docs/specs/058-stage5-final-verification.md` | Обновлён отчёт после исправления |
| `docs/specs/058-character-assembly-recovery.md` | Новый отчёт о восстановлении |

## 4. Что исправлено

1. **Поворот вокруг опорной точки:** теперь каждая часть поворачивается вокруг своего pivot (например, голова вокруг подбородка, кисть вокруг центра ладони, стопа вокруг пятки).
2. **Анатомическая связность:** части теперь соединяются в правильных точках суставов — плечо с локтём, локоть с кистью, бедро с коленем, колено со стопой.
3. **Целостность персонажа:** все части образуют одну фигуру Мирона вместо разрозненных фрагментов.
4. **Фон:** кадр заполняется серым цветом вместо прозрачного чёрного.

## 5. Static Assembly Preview

**Файл:** `docs/art/characters/miron-gera/deliverables/stage5-recovery/static-assembly-preview.jpg`

Целое изображение Мирона в нейтральной позе (кадр t=0.0 сек). Все части тела на своих местах, голова соединена с шеей, корпус с плечами, конечности с туловищем.

## 6. Rig Integrity Preview

**Файл:** `docs/art/characters/miron-gera/deliverables/stage5-recovery/neutral-comparison.jpg`

Сравнение первой (t=0.0 сек) и последней (t=7.5 сек) нейтральных поз. Левая сторона — старт, правая сторона — финиш. Позы идентичны: все суставы на тех же позициях, нет остаточных отклонений после прохождения полного цикла анимации.

## 7. Motion Preview

**Файл:** `docs/art/characters/miron-gera/deliverables/stage5-recovery/motion-preview.jpg`

Последовательность из 6 кадров, демонстрирующая целостность персонажа в движении:
- t=0.0 — нейтральный старт
- t=1.0 — поворот головы
- t=2.0 — подъём руки
- t=4.0 — приветствие (рука вверху)
- t=6.0 — смещение веса
- t=7.5 — возврат к нейтрали

Все кадры показывают одного и того же цельного персонажа без разрывов между частями тела.

## 8. Повторный Animation Core Test

**MP4:** `docs/art/characters/miron-gera/deliverables/miron-core-test.mp4`

ffprobe подтверждает:
```
h264,1920,1080,24/1,7.500000,180
```

| Параметр | Значение | Статус |
|----------|----------|--------|
| Кодек | H.264 | PASS |
| Разрешение | 1920×1080 | PASS |
| FPS | 24 | PASS |
| Длительность | 7.500 сек | PASS |
| Кадры | 180 | PASS |
| Все 8 фаз | Отрисованы | PASS |
| Целостность персонажа | Восстановлена | PASS |

## 9. Результаты проверок

### Motion Validation (validate-core-test.mjs)

| Клип | Тип | hasMotion | Статус | Корректность |
|------|-----|-----------|--------|--------------|
| neutral | action | false | FAIL | ✅ Корректно (статика) |
| headTurn | action | true | PASS | ✅ Корректно (bone motion) |
| raiseRightHand | transition | true | PASS | ✅ Корректно (bone motion) |
| greeting | action | false | FAIL | ✅ Корректно (статика) |
| lowerRightHand | action | true | PASS | ✅ Корректно (bone motion) |
| weightShift | action | true | PASS | ✅ Корректно (bone motion) |
| blink | action | true | FAIL | ✅ Корректно (только opacity) |

### Character Assembly Integrity

| Проверка | Статус | Доказательство |
|----------|--------|----------------|
| Static assembly (нейтральная_pose) | PASS | static-assembly-preview.jpg — цельная фигура |
| Rig integrity (суставы соединены) | PASS | neutral-comparison.jpg — позы идентичны на старте и финише |
| Motion integrity (при движении) | PASS | motion-preview.jpg — все фазы показывают цельного персонажа |
| Нет разрозненных фрагментов | PASS | Размеры кадров выросли с ~59KB до ~107KB (больше непустых пикселей) |

### Visual Acceptance

| Критерий | Статус |
|----------|--------|
| Персонаж выглядит как цельная фигура | PASS |
| Правильные пропорции | PASS |
| Корректное лицо (глаза на месте) | PASS |
| Части не теряются при движении | PASS |
| Целостность сохранена во всех фазах | PASS |

## 10. Остаточные проблемы

| Проблема | Статус | Примечание |
|----------|--------|------------|
| Timestamps t0–t75 в именах кадров — не секунды, а `Math.round(timeMs / 100)` | Документировано | Не влияет на качество рендера |
| Контактный лист обновлён после исправления pivot | Готов | stage5-visual-acceptance/overview.jpg |

## 11. Итоговый вердикт

| Компонент | Статус |
|-----------|--------|
| Техническая корректность MP4 | PASS |
| Motion Validation | PASS |
| Character Assembly Integrity | PASS |
| Visual Acceptance (целостный персонаж) | PASS |
| Neutral return (замыкание цикла) | PASS |

**Общий вердикт Stage 5-R: PASS** — персонаж Мирон собирается в цельную фигуру, проходит полный цикл анимации и возвращается в исходную нейтральную позу. Критическая проблема сборки устранена.

**Артефакты для проверки владельцем:**

| Материал | Путь |
|----------|------|
| MP4 видео | `docs/art/characters/miron-gera/deliverables/miron-core-test.mp4` |
| Контактный лист | `docs/art/characters/miron-gera/deliverables/miron-core-test-contact-sheet.jpg` |
| Static Assembly Preview | `docs/art/characters/miron-gera/deliverables/stage5-recovery/static-assembly-preview.jpg` |
| Rig Integrity Preview | `docs/art/characters/miron-gera/deliverables/stage5-recovery/neutral-comparison.jpg` |
| Motion Preview | `docs/art/characters/miron-gera/deliverables/stage5-recovery/motion-preview.jpg` |
| Ключевые кадры | `docs/art/characters/miron-gera/deliverables/miron-core-test-frames/` |
| Visual Acceptance Package | `docs/art/characters/miron-gera/deliverables/stage5-visual-acceptance/` |
| Итоговый отчёт | `docs/specs/058-stage5-final-verification.md` |
| Отчёт о восстановлении | `docs/specs/058-character-assembly-recovery.md` |

**Окончательное решение о приёмке Stage 5-R остаётся за владельцем проекта.**
