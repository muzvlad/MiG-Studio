# Спецификация 053 — Анатомическая разметка ног Мирона и Геры (Ground Truth)

**Статус:** COMPLETED (read-only investigation)  
**Дата:** 19.12.2026  
**Основание:** SPEC 045, 048, 049, 050, 051, 052  
**Режим:** ТОЛЬКО АУДИТ. PNG/manifest/rig/animation/production не менялись.  
**Визуальные артефакты:** `docs/specs/053-artifacts/`

---

## 1. Цель

Создать достоверную анатомическую карту всех 16 сегментов ног (8 на персонажа) перед любым восстановлением ассетов. Предыдущие SPEC 050/051 выявили ошибки декомпозиции, но их карты не считались источником истины.

---

## 2. Источники (с SHA256)

| Файл | SHA256 | Размер | Роль |
|------|--------|--------|------|
| `docs/references/miron-gera-reference.jpg` | `b0aca99f53864ae7d8046f5ec18984dd24fa0960fba2d0f4ef7eeaa9dc144a54` | 290406 байт | Визуальный канон (pixel truth) |
| `scripts/prepare-miron-gera-characters.py` | — | 66498 байт | V1 декомпозиция (полигоны, pivot, кости) |
| `scripts/split-miron-gera-parts-v2.py` | — | — | V2 split логика (фиксированные 45%/65%) |
| `docs/art/characters/miron-gera/manifest.json` v2 | — | — | Текущие pivot/scale/boneId |
| `docs/art/characters/miron-gera/parts/` | — | 62 PNG | V1 и V2 сегменты |

---

## 3. Система координат и стороны (КРИТИЧЕСКИЙ ВЫВОД)

### 3.1. Ориентация персонажей
- Оба персонажа на референсе: **строго спереди (front view)**.
- Мирон: кроп `(0, 0, 330, 750)` — левая часть изображения.
- Гера: кроп `(680, 70, 950, 730)` — правая часть изображения.

### 3.2. Соответствие сторон

| Код (prepare.py) | Сторона изображения (viewer) | Анатомическая сторона персонажа | Описание |
|------------------|------------------------------|----------------------------------|----------|
| `leg-l` | LEFT (x ≈ 18–159 у Мирона) | **RIGHT** (анатомически правая нога) | Нога ближе к центру кадра |
| `leg-r` | RIGHT (x ≈ 148–271 у Мирона) | **LEFT** (анатомически левая нога) | Нога дальше от центра кадра |

**То же самое для Геры:** `leg-l` = анатомическая правая, `leg-r` = анатомическая левая.

> **Вывод:** Именование в коде (`leg-l`, `leg-r`, `thigh-l`, `knee-l` и т.д.) использует **viewer-relative** координаты, а не анатомические. Это источник путаницы во всех последующих спецификациях.

### 3.3. На схеме (anatomy-ground-truth.png)
- Красный = Viewer LEFT = **Анатомическая ПРАВАЯ** нога (code: `leg-l`)
- Синий = Viewer RIGHT = **Анатомическая ЛЕВАЯ** нога (code: `leg-r`)

---

## 4. Анатомическая разметка сегментов

### 4.1. Таблица соответствия V1 → V2 (мирон)

| Анатомия | V2 файл | V1 источник | Доля | Бон (manifest) | Размер PNG | Fill % | Компоненты | Проблемы |
|----------|---------|-------------|------|----------------|------------|--------|------------|----------|
| **Правая нога** (code: l) |
| Thigh | `miron-thigh-l.png` | `miron-leg-l.png` | top 45% | `thigh-l` | 101×52 | 80.4% | 1 | OK |
| Knee | `miron-knee-l.png` | `miron-leg-l.png` | bottom 55% | `thigh-l` | 101×64 | 60.0% | **6** | **PIVOT Y=-0.5 (вне PNG), фрагменты** |
| Shin | `miron-shin-l.png` | `miron-leg-l-lower.png` | top 65% | `shin-l` | 85×72 | 62.4% | **12** | Много шума/фрагментов |
| Foot | `miron-leg-l-foot.png` | `miron-leg-l-foot.png` | unchanged | `foot-l` | 79×86 | 69.7% | 2 | OK |
| **Левая нога** (code: r) |
| Thigh | `miron-thigh-r.png` | `miron-leg-r.png` | top 45% | `thigh-r` | 83×52 | 77.0% | 2 | Есть лишний фрагмент |
| **Knee** | `miron-knee-r.png` | `miron-leg-r.png` | bottom 55% | `thigh-r` | 83×64 | **25.1%** | 1 | **КЛАСС C — критически мало геометрии** |
| **Shin** | `miron-shin-r.png` | `miron-leg-r-lower.png` | top 65% | `shin-r` | 47×72 | **18.8%** | 2 | **КЛАСС C — обрезанная/пустая голень** |
| Foot | `miron-leg-r-foot.png` | `miron-leg-r-foot.png` | unchanged | `foot-r` | 74×86 | 52.3% | 1 | OK |

### 4.2. Таблица соответствия V1 → V2 (гера)

| Анатомия | V2 файл | V1 источник | Доля | Бон (manifest) | Размер PNG | Fill % | Компоненты | Проблемы |
|----------|---------|-------------|------|----------------|------------|--------|------------|----------|
| **Правая нога** (code: l) |
| Thigh | `gera-thigh-l.png` | `gera-leg-l.png` | top 45% | `thigh-l` | 78×44 | 78.4% | 4 | **Некалибрирован (scale=1.0)** |
| **Knee** | `gera-knee-l.png` | `gera-leg-l.png` | bottom 55% | `knee-l` | 78×54 | **35.2%** | **8** | **LOW FILL, некалибрирован** |
| Shin | `gera-shin-l.png` | `gera-leg-l-lower.png` | top 65% | `shin-l` | 39×58 | 59.5% | 2 | Некалибрирован |
| Foot | `gera-leg-l-foot.png` | `gera-leg-l-foot.png` | unchanged | `foot-l` | 32×40 | 77.0% | 3 | pivotX=1.375 (аномально) |
| **Левая нога** (code: r) |
| Thigh | `gera-thigh-r.png` | `gera-leg-r.png` | top 45% | `thigh-r` | 66×44 | 90.5% | 1 | Некалибрирован |
| Knee | `gera-knee-r.png` | `gera-leg-r.png` | bottom 55% | `knee-r` | 66×54 | 51.2% | 5 | Некалибрирован |
| **Shin** | `gera-shin-r.png` | `gera-leg-r-lower.png` | top 65% | `shin-r` | 79×58 | **30.5%** | **8** | **LOW FILL, узкий bbox (44px из 79), некалибрирован** |
| Foot | `gera-leg-r-foot.png` | `gera-leg-r-foot.png` | unchanged | `foot-r` | 73×40 | 65.6% | 2 | Некалибрирован |

---

## 5. Причина дефектов (не код рига)

1. **`prepare-miron-gera-characters.py`** — ручные полигоны V1:
   - Мирон `leg-r` (анатомическая левая): узкий полигон (83px vs 101 у правой), خاصة в нижней части.
   - Мирон `leg-r-lower`: крайне узкий (47px ширины), малая площадь → при split 65% даёт `shin-r` 47×72 с 18.8% fill.
   - Гера `leg-r-lower`: 79px ширины, но форма нестандартная → `shin-r` 79×58 с bbox только 44px.

2. **`split-miron-gera-parts-v2.py`** — фиксированные доли без анатомической проверки:
   - `thigh/knee` split = 45% высоты `leg-*.png` (всегда).
   - `shin` split = 65% высоты `leg-*-lower.png` (всегда).
   - Не учитывается реальная позиция коленного сустава (`leg_l_knee`, `leg_r_knee` из prepare.py).

3. **Manifest v2**:
   - Мирон: откалиброван в R2 (scale = png_width / 138.6), pivot пересчитаны.
   - Гера: **не калиброван** — все scale=1.0, pivot=(0.5, 0.1) дефолтные, `foot-l` pivotX=1.375.

4. **Канонический риг** (`packages/shared/src/rig.ts`, `animation.ts`, `scene-compositor.ts`) — **не требует изменений** для исправления геометрии PNG.

---

## 6. Обязательные визуальные доказательства

Все файлы в `docs/specs/053-artifacts/`:

| Файл | Описание |
|------|----------|
| `miron-anatomy-ground-truth.png` | Мирон целиком с обозначением сторон (красный=анат.правая, синий=анат.левая), колени/лодыжки/пивоты |
| `gera-anatomy-ground-truth.png` | Тоже для Геры |
| `miron-segment-boundaries.png` | Мирон кроп с линиями 45%/65% split на V1 полигонах |
| `gera-segment-boundaries.png` | Тоже для Геры |
| `miron-joint-pivots.png` | Суставные центры и линии соединения (hip→knee→ankle) для обеих ног |
| `gera-joint-pivots.png` | Тоже для Геры |
| `miron-source-overlay.png` | V1 источники (leg-l, leg-r, leg-l-lower, leg-r-lower, feet) с линиями split 45%/65% |
| `gera-source-overlay.png` | Тоже для Геры |
| `miron-leg-closeups/` (8 файлов) | Увеличенные ×4 каждого V2 сегмента с координатной сеткой, bbox, метками |
| `gera-leg-closeups/` (8 файлов) | Тоже для Геры |
| `miron-virtual-assembly-neutral.png` | Диагностическая сборка в нейтральной позе (без rig) |
| `gera-virtual-assembly-neutral.png` | Тоже для Геры |
| `leg-segment-mapping.json` | Машиночитаемая разметка всех 16 сегментов |

---

## 7. Машиночитаемая разметка (`leg-segment-mapping.json`)

Содержит для каждого из 16 сегментов:
- `v2_file`, `v1_source`, `split_fraction`
- `anatomical_role` (thigh/knee/shin/foot), `anatomical_side` (left/right), `code_side` (l/r)
- `manifest_bone_id`, `png_size`, `alpha_analysis` (bbox, fill%, components)
- `manifest_pivot`, `manifest_scale`
- `anatomical_joints` (proximal/distal в координатах source crop)
- `overlap_requirement` (требуемое перекрытие для cutout)
- `neighbor_segments`, `boundary_justification`, `issues[]`

---

## 8. Проверка достоверности (по каждому сегменту)

### Критические (Класс C — блокируют ходьбу/сгибание):

| Сегмент | Вопрос | Ответ |
|---------|--------|-------|
| **Miron anat_left_knee** (`miron-knee-r`) | Откуда взята область? | Bottom 55% `miron-leg-r.png` (x≈148–271, узкий полигон) |
| | Совпадает с анатомией? | **НЕТ** — коленная область в источнике очень узкая/слабая |
| | Есть ли части соседа? | Нет, но потеряна большая часть своей геометрии |
| | Хватит ли для сгибания? | **НЕТ** — 25% fill, 1332 px, 83×64 при ожидаемой ширине ~100px |
| | Щель при вращении? | **ДА** — недостаточно перекрытия с thigh/shin |
| **Miron anat_left_shin** (`miron-shin-r`) | Откуда? | Top 65% `miron-leg-r-lower.png` (47px ширины!) |
| | Совпадает? | **НЕТ** — источник не содержит полной голени |
| | Хватит ли? | **НЕТ** — 18.8% fill, 636 px, bbox 33px из 47px |
| | Щель? | **ДА** — при сгибании будет дыра/обрыв |

### Проблемные (Класс B — риск дыр/артефактов):

| Сегмент | Основная проблема |
|---------|-------------------|
| Miron anat_right_knee (`miron-knee-l`) | Pivot Y = -0.5 (вне PNG), 6 компонентов (шум) |
| Miron anat_right_shin (`miron-shin-l`) | 12 компонентов (много шума) |
| Miron anat_left_thigh (`miron-thigh-r`) | 2 компонента (лишний фрагмент слева) |
| Gera anat_right_thigh (`gera-thigh-l`) | 4 компонента, scale=1.0 (некалибрирован) |
| **Gera anat_right_knee** (`gera-knee-l`) | **35.2% fill, 8 компонентов, некалибрирован** |
| Gera anat_right_shin (`gera-shin-l`) | 2 компонента, scale=1.0 |
| Gera anat_right_foot (`gera-foot-l`) | pivotX=1.375 (аномально), 3 компонента |
| Gera anat_left_knee (`gera-knee-r`) | 5 компонентов, scale=1.0 |
| **Gera anat_left_shin** (`gera-shin-r`) | **30.5% fill, bbox 44/79px, 8 компонентов, scale=1.0** |

### AMBIGUOUS (неоднозначно в источнике):
- Граница thigh/knee на 45% высоты — **не совпадает** с анатомическим коленным суставом (`leg_l_knee`=(110,607), `leg_r_knee`=(202,607) у Мирона). Split проходит выше/ниже реального сустава.
- Граница knee/shin на 65% высоты lower — не привязана к лодыжке (`leg_l_ankle`=(91,682)).

---

## 9. Виртуальная сборка (диагностика)

Созданы `*-virtual-assembly-neutral.png` — грубая сборка сегментов без rig.

**Наблюдаемые проблемы:**
- **Мирон левая нога:** Колено (`knee-r`) почти невидимо, голень (`shin-r`) обрывается — при сгибании будет дыра между thigh и shin.
- **Гера левая нога:** Голень (`shin-r`) узкая (bbox 44px), при повороте будет щель с knee и foot.
- **Обе Геры ноги:** Без калибровки manifest (scale=1.0) масштаб сегментов не соответствует каноническому холсту 330×750 → при рендере через `scene-compositor.ts` будут неверного размера.

---

## 10. Рекомендуемые границы для восстановления (G1+)

### Принцип: семантика ролей v2 сохраняется, меняется только геометрия/manifest

| Сегмент | Стратегия восстановления |
|---------|--------------------------|
| **Miron anat_left_knee** | Перевырезать из `miron-leg-r.png` по реальной коленной области (вокруг y=607), расширить до ~100px ширины, обеспечить перекрытие с thigh (верх) и shin (низ) по 20px. Pivot Y ≈ 0.0 (верх колена). |
| **Miron anat_left_shin** | Перевырезать из `miron-leg-r-lower.png` + дополнить из reference (область x≈200–270, y≈600–750). Целевая ширина ~80–90px, высота ~70px. Pivot ≈ (0.5, 0.2). |
| **Miron anat_right_knee** | Очистить шум (6→1 компонент), исправить pivot Y на ~0.0. |
| **Miron anat_right_shin** | Очистить шум (12→1-2 компонента). |
| **Gera anat_right_knee** | Перевырезать из `gera-leg-l.png` по коленной области (y≈584), расширить геометрию. Калибровать manifest (scale/pivot). |
| **Gera anat_left_shin** | Перевырезать из `gera-leg-r-lower.png` + reference (x≈150–210, y≈580–660). Целевая ширина ~60–70px. Калибровать manifest. |
| **Все сегменты Геры** | После восстановления PNG — полная R2-калибровка manifest (scale = png_width / canvas_width_ratio, pivot в долях холста). |

---

## 11. Список вопросов, требующих решения владельца

1. **Подтвердить side mapping:** `code_l` = anatomical right, `code_r` = anatomical left для обоих персонажей (см. anatomy-ground-truth.png).
2. **Целевые границы для C-сегментов:** Согласовать стратегию восстановления `miron-knee-r`/`shin-r` и `gera-knee-l`/`shin-r` (п.10).
3. **Схема имён/ролей v2:** Оставить текущую (`knee` = bottom 55% thigh-source, `shin` = top 65% lower-source) и чинить только геометрию/manifest, ИЛИ вводить семантическую правку ролей (отдельное решение по контракту).
4. **Разрешение на G1:** Явное согласие на изменение PNG (с backup в `quality/phase-g/g1-backup/`).
5. **Калибровка Геры:** После G2 — подтвердить R2-калибровку manifest для всех ног Геры (аналогично Мирону в R2).

---

## 12. Готовность к восстановлению

| Сегмент | Готовность | Комментарий |
|---------|------------|-------------|
| Miron anat_right_thigh | ✅ Готов | Хорошая геометрия, manifest OK |
| Miron anat_right_knee | ⚠️ Требует очистки шума + pivot fix | Не менять границы, только альфа/пивот |
| Miron anat_right_shin | ⚠️ Требует очистки шума | Не менять границы |
| Miron anat_right_foot | ✅ Готов | |
| Miron anat_left_thigh | ⚠️ Удалить лишний фрагмент | Минимальная правка альфы |
| **Miron anat_left_knee** | ❌ **Полное перевырезание** | Нужен новый полигон из reference |
| **Miron anat_left_shin** | ❌ **Полное перевырезание** | Нужен новый полигон из reference |
| Miron anat_left_foot | ✅ Готов | |
| Gera anat_right_thigh | ⚠️ Очистка + калибровка | После G1 — R2 калибровка |
| **Gera anat_right_knee** | ❌ **Перевырезание + калибровка** | Новый полигон + R2 |
| Gera anat_right_shin | ⚠️ Очистка + калибровка | После G1 — R2 |
| Gera anat_right_foot | ⚠️ Исправить pivotX + калибровка | pivotX=1.375 → ~0.5 |
| Gera anat_left_thigh | ⚠️ Калибровка | После G1 — R2 |
| Gera anat_left_knee | ⚠️ Очистка + калибровка | После G1 — R2 |
| **Gera anat_left_shin** | ❌ **Перевырезание + калибровка** | Новый полигон + R2 |
| Gera anat_left_foot | ⚠️ Калибровка | После G1 — R2 |

---

## 13. Запреты (соответствие SPEC 053)

На этом этапе **НЕ ВЫПОЛНЯЛОСЬ**:
- ✅ Не меняли PNG
- ✅ Не меняли manifest
- ✅ Не меняли `rig.ts`, `animation.ts`, `scene-compositor.ts`
- ✅ Не запускали R4 или Gate 2
- ✅ Не запускали производство пилота
- ✅ Не удаляли/перезаписывали исходники
- ✅ Не делали commit/push

---

## 14. Следующий шаг

**ОЖИДАНИЕ РЕШЕНИЯ ВЛАДЕЛЬЦА** по 5 вопросам в п.11. После подтверждения — переход к контролируемому G1 (backup + extraction review) → G2 (исправленные PNG) → G3 (manifest recalc) → G4 (QC через canonical pipeline).

---

**Артефакты:** `docs/specs/053-artifacts/` (27 файлов: 10 PNG обзорных, 16 closeups, 2 virtual assembly, 1 JSON)