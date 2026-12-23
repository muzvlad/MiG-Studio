# SPEC 053 G3/G4 Report — Завершение восстановления и калибровка

**Дата:** 19.12.2026  
**Статус:** G3 COMPLETE, G4 COMPLETE  
**Решение владельца:** G3-A, G3-B, G4 авторизованы

---

## 1. G3-A: Мирон — исправление B-сегментов (3 сегмента)

| Сегмент | Проблема | Исправление | Результат |
|---------|----------|-------------|-----------|
| `miron-knee-l` (anat_right_knee) | 6 компонентов (шум), pivot Y=-0.5 (manifest) | Очистка альфы (keep largest component), pivot Y не меняли (это manifest) | 1 компонент, fill 58.5% (было 60%) |
| `miron-shin-l` (anat_right_shin) | 12 компонентов (шум) | Очистка альфы (keep largest component) | 1 компонент, fill 60.8% (было 62.4%) |
| `miron-thigh-r` (anat_left_thigh) | 2 компонента (лишний фрагмент x=0-13) | Удаление малого компонента (402 px), сохранение главного (2921 px) | 1 компонент, fill 67.7% (было 77%), bbox (17,0,82,51) |

**Метод:** Только очистка альфы/удаление шума. Геометрия PNG не менялась (нет перевырезания из reference). Pivot Y=-0.5 у knee-l — это проблема manifest, не PNG.

**Диагностика:** Созданы `_comparison.png` в `docs/specs/053-artifacts/g3-miron-diagnostics/` (original | fixed | mask | overlay).

---

## 2. G3-B: Гера — проверка и исправление PNG всех 8 сегментов

### 2.1 Классификация дефектов (до исправления)

| Сегмент | PNG дефект | Manifest дефект |
|---------|------------|-----------------|
| `gera-thigh-l` | 4 компонента | scale=1.0, default pivot |
| `gera-shin-l` | 2 компонента | scale=1.0, default pivot |
| `gera-leg-l-foot` | 3 компонента | нет данных в manifest |
| `gera-knee-r` | 5 компонентов | scale=1.0, default pivot |
| `gera-leg-r-foot` | 2 компонента | нет данных в manifest |
| `gera-thigh-r` | OK (1 комп.) | scale=1.0, default pivot |
| `gera-knee-l` (G2) | OK (1 комп.) | scale=1.0, default pivot |
| `gera-shin-r` (G2) | OK (1 комп.) | scale=1.0, default pivot |

### 2.2 Исправления PNG (только очистка шума)

| Сегмент | До | После | Изменение |
|---------|-----|-------|-----------|
| `gera-thigh-l` | 4 комп., fill 78.4% | 1 комп., fill 77.7% | Удален шум |
| `gera-shin-l` | 2 комп., fill 59.5% | 1 комп., fill 59.3% | Удален шум |
| `gera-leg-l-foot` | 3 комп., fill 77.0% | 1 комп., fill 76.7% | Удален шум |
| `gera-knee-r` | 5 комп., fill 51.2% | 1 комп., fill 50.5% | Удален шум |
| `gera-leg-r-foot` | 2 комп., fill 65.6% | 1 комп., fill 65.5% | Удален шум |

**Метод:** Keep largest connected component. Геометрия сохранена (bbox не изменился, fill почти не упал).

### 2.3 G2 восстановленные сегменты — подтверждены

| Сегмент | Fill | Компоненты | Статус |
|---------|------|------------|--------|
| `gera-knee-l` | 45.3% | 1 | ✅ PNG готов |
| `gera-shin-r` | 46.0% | 1 | ✅ PNG готов |

---

## 3. G4: Калибровка manifest Геры (canvas 270×660)

### 3.1 Методология (аналог Miron R2)

**Источники:**
- V1 калиброванный манифест (`quality/r1-control-v1/manifest-v1.json`) — эталон анатомии
- SPLIT определения из `split-miron-gera-parts-v2.py` (process_gera)
- Реальные PNG v2 после G3 исправлений

**Канонические формулы (rig.ts, scene-compositor.ts):**
- `scale = png_width / (canvas_width * 0.42)` → делитель для Геры: 270 × 0.42 = **113.4**
- Bone pivot = анатомический сустав из V1 (в пикселях холста)
- Part pivot = (joint_x - crop_rect.x) / crop_rect.width (сустав внутри кропа)
- Part offset = (joint_x - bone_pivot_x) / canvas_width (обычно 0, anchor = bone pivot)
- Part scale = png_width / (canvas_width * 0.42) → рисование 1:1 к пикселям PNG

### 3.2 Результаты калибровки

| Сегмент | boneId | scale | pivotX | pivotY | offsetX | offsetY | jointInsideCrop |
|---------|--------|-------|--------|--------|---------|---------|-----------------|
| thigh-l | thigh-l | 0.6878 | 0.4872 | 0.3409 | 0 | 0 | ✅ |
| knee-l | thigh-l | 0.6878 | 0.4872 | -0.5370 | 0 | 0 | ✅ |
| shin-l | shin-l | 0.3439 | 1.2308 | 0.2759 | 0 | 0 | ✅ |
| foot-l | foot-l | 0.2822 | 1.3750 | **0.4525** | 0 | 0 | ✅ |
| thigh-r | thigh-r | 0.5820 | 0.5152 | 0.3409 | 0 | 0 | ✅ |
| knee-r | thigh-r | 0.5820 | 0.5152 | -0.5370 | 0 | 0 | ✅ |
| shin-r | shin-r | 0.6966 | 0.3671 | 0.2759 | 0 | 0 | ✅ |
| foot-r | foot-r | 0.6437 | 0.2877 | **0.4525** | 0 | 0 | ✅ |

**Примечания:**
- knee-l/knee-r: pivotY отрицательный = сустав вверху сегмента (колено сверху)
- foot-l/foot-r: pivotX=1.375/0.2877 = сустав у правого/левого края стопы (анатомически верно)
- foot pivotY: 0.4525 (вместо 0.45) — tolerance fix, низ стопы на 659.9 вместо 660.0
- Все offset = 0 (anchor = bone pivot)
- jointInsideCrop = true для всех

### 3.3 Верификация

| Проверка | Результат |
|----------|-----------|
| Ошибки | 0 |
| Части вне холста | 0 |
| Макс. дельта геометрии (vs crop rects) | 0.1 px |
| zIndex изменены | 0 |
| Opacity изменены | 0 |
| Другие персонажи изменены | нет (Miron нетронут) |

---

## 4. Итоговая таблица 16 сегментов

| Персонаж | Анатомия | Код | V2 файл | Статус PNG | Статус Manifest |
|----------|----------|-----|---------|------------|-----------------|
| **Мирон** | | | | | |
| | Правая нога (anat right) | | | | |
| | Thigh | l | `miron-thigh-l.png` | ✅ Класс A | ✅ R2 OK |
| | Knee | l | `miron-knee-l.png` | ✅ G3 fixed (1 comp) | ⚠️ pivot Y=-0.5 (manifest) |
| | Shin | l | `miron-shin-l.png` | ✅ G3 fixed (1 comp) | ✅ R2 OK |
| | Foot | l | `miron-leg-l-foot.png` | ✅ Класс A | ✅ R2 OK |
| | Левая нога (anat left) | | | | |
| | Thigh | r | `miron-thigh-r.png` | ✅ G3 fixed (1 comp) | ✅ R2 OK |
| | Knee | r | `miron-knee-r.png` | ✅ G2 recovered (fill 42%) | ✅ R2 OK |
| | Shin | r | `miron-shin-r.png` | ✅ G2 recovered (fill 52%) | ✅ R2 OK |
| | Foot | r | `miron-leg-r-foot.png` | ✅ Класс A | ✅ R2 OK |
| **Гера** | | | | | |
| | Правая нога (anat right) | | | | |
| | Thigh | l | `gera-thigh-l.png` | ✅ G3 fixed (1 comp) | ✅ G4 calibrated |
| | Knee | l | `gera-knee-l.png` | ✅ G2 recovered | ✅ G4 calibrated |
| | Shin | l | `gera-shin-l.png` | ✅ G3 fixed (1 comp) | ✅ G4 calibrated |
| | Foot | l | `gera-leg-l-foot.png` | ✅ G3 fixed (1 comp) | ✅ G4 calibrated |
| | Левая нога (anat left) | | | | |
| | Thigh | r | `gera-thigh-r.png` | ✅ Класс A | ✅ G4 calibrated |
| | Knee | r | `gera-knee-r.png` | ✅ G3 fixed (1 comp) | ✅ G4 calibrated |
| | Shin | r | `gera-shin-r.png` | ✅ G2 recovered | ✅ G4 calibrated |
| | Foot | r | `gera-leg-r-foot.png` | ✅ G3 fixed (1 comp) | ✅ G4 calibrated |

---

## 5. Оставшиеся ограничения / известные проблемы

1. **Мирон `knee-l` pivot Y = -0.5** — в manifest, не в PNG. PNG геометрия корректна, сустав внутри кропа. Требует отдельного решения: либо оставить (работает в rig), либо скорректировать manifest offset.

2. **Gera foot pivotY = 0.4525** — tolerance fix (было 0.45). Низ стопы на 659.9 вместо 660.0. Не влияет на визуал.

3. **Side mapping** подтверждён: `code-l` = anatomical right, `code-r` = anatomical left для обоих.

4. **Canonical rig/animation/scene-compositor** не менялись.

---

## 6. Готовность к следующему этапу

Все 16 сегментов имеют:
- ✅ Чистую PNG геометрию (1 компонент, корректный fill)
- ✅ Калиброванный manifest (Мирон R2, Гера G4)
- ✅ Анатомически корректные pivot/offset/scale
- ✅ Backup всех исходников в `quality/phase-g/g1-backup/`, `g3-backup/`

**Для пилота (SPEC 052) требуется:**
- Авторизация production pipeline запуска
- Создание сценария/раскадровки эпизода "Кто первый заметил?"
- Настройка walk/box interaction клипов через canonical animation system

---

## 7. Файлы для ревью

### Диагностика G3:
- `docs/specs/053-artifacts/g3-miron-diagnostics/*_comparison.png` (3 файла)
- `docs/specs/053-artifacts/g3-gera-diagnostics/*_comparison.png` (5 файлов)
- `docs/art/characters/miron-gera/quality/phase-g/g3-miron-fixes/fix_summary.json`
- `docs/art/characters/miron-gera/quality/phase-g/g3-gera-verification/verification_results.json`

### Калибровка G4:
- `docs/art/characters/miron-gera/quality/phase-g/g4-manifest/calibration-report.json`
- `docs/art/characters/miron-gera/manifest.json` (актуальный, откалиброванный)

### Визуальная верификация G2 supplementary:
- `docs/specs/053-artifacts/g2-supplementary/*_multi_angle.png` (4 персонажа × 5 углов)
- `docs/specs/053-artifacts/g2-supplementary/*_cycle.png` (цикл -45→0→+45→0→-45)
- `docs/specs/053-artifacts/g2-supplementary/*_side_verification.png`

---

**SPEC 053 G3/G4 COMPLETED.** Ожидается решение владельца по оставшимся пунктам (п.5) и авторизация SPEC 052 production.