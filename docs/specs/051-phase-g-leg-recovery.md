# SPEC 051 - Phase G: восстановление геометрии ног Мирона и Геры

## Статус
- Дата: 18.12.2026
- Этап: **G0 завершён (только карты/аудит). G1-G4 НЕ выполнялись.**
- Ограничение соблюдено: PNG/manifest/rig/production-profile/scene-compositor не менялись. R4/Gate 2/рендеры не запускались.

## 0. Источники истины (зафиксировано)
- Референс (pixel truth): `docs/references/miron-gera-reference.jpg` (SHA-256 в manifest: `b0aca99f53864ae7d8046f5ec18984dd24fa0960fba2d0f4ef7eeaa9dc144a54`).
- Manifest v2: `docs/art/characters/miron-gera/manifest.json` (version 2). Мирон калиброван в R2; Гера не калибрована (scale 1.0, pivot 0.5/0.1 для ног).
- V1 origin (SPEC 045): `scripts/prepare-miron-gera-characters.py` (полигоны ног, `split_part_region`, границы knee+8 / knee-16 / ankle+18 / ankle-18).
- V2 split (SPEC 045 v2): `scripts/split-miron-gera-parts-v2.py` (фиксированные доли: thigh/knee = 45/55% от v1 leg; shin = 65% от v1 leg-lower; foot = v1 foot без изменений).
- R3 backup: `docs/art/characters/miron-gera/quality/r3-repair/backup/` (есть только `miron-shin-r.png` + др. не-ноги). Для остальных 15 ноговых сегментов отдельного backup нет (текущие = post-SPEC045/v2 состояние).
- SPEC 050 аудит: `docs/art/characters/miron-gera/quality/legs-audit/` (технический анализ + листы).

## 1. Система сторон (важно)
- Идентификаторы `-l` / `-r` используются **как в коде/manifest/именах файлов** (character side id).
- По координатам полигона в source-crop: Miron `leg_l` x≈18..159 (левая половина crop), `leg_r` x≈148..271 (правая половина crop). Gera `leg_l` x≈38..125, `leg_r` x≈116..214.
- Визуально на фронтальном референсе это соответствует сторонам персонажа на изображении; окончательное подтверждение стороны — по картам G0 (подписи HIP-L/KNEE-L/ANKLE-L и HIP-R/KNEE-R/ANKLE-R нанесены на референс).
- До G1 владелец должен подтвердить: считать ли `l/r` = левая/правая нога персонажа в игровом смысле именно так, как подписано на картах.

## 2. G0 — карты (сделано)

Выход: `docs/art/characters/miron-gera/quality/phase-g/g0-anatomy-maps/`

| Файл | Содержание |
|---|---|
| `miron-g0-anatomy-map.png` | Мирон: референс + все 8 сегментов (current-on-ref / V1 / V2 / alpha) |
| `gera-g0-anatomy-map.png` | Гера: то же для 8 сегментов |
| `miron-g0-source-windows.png` | Мирон: source-crop с полигонами ног, HIP/KNEE/ANKLE, окна v1 (knee±16/+8, ankle±18), линии v2 split (45%/65%) |
| `gera-g0-source-windows.png` | Гера: то же |
| `miron-g0-segments-pivots.png` | Мирон: 8 текущих v2 сегментов с pivot/alpha bbox |
| `gera-g0-segments-pivots.png` | Гера: 8 текущих v2 сегментов с pivot/alpha bbox |
| `problem-segments-v1-v2-ref.png` | Проблемные сегменты: ref/V1/V2/alpha/overlay (Miron knee-r,shin-r,thigh-r,knee-l; Gera thigh-l,knee-l,shin-r) |
| `g0-segment-inventory.png` | Таблица размеров/правил split/manifest |
| `g0-segment-inventory.json` | Машинная инвентаризация |
| `miron-g0-joint-map.png` | Суставы + v1 окна (линии) |
| `gera-g0-joint-map.png` | Суставы + v1 окна (линии) |

## 3. Инвентаризация 16 сегментов (факт)

### Мирон
| Сегмент | V2 (текущий) | V1 источник | bbox alpha (v2) | Split rule | Pivot manifest | Scale | Bone | Примечание |
|---|---:|---:|---|---|---|---:|---|---|
| thigh-l | 101x52 | leg-l.png 101x116 | [14,0,101,52] | 45% top of v1 leg | (0.5644,0.3846) | 0.7287 | thigh-l | A |
| knee-l | 101x64 | leg-l-lower.png 85x110 | [0,0,98,63] | 55% bottom of v1 leg | (0.5644,-0.5) | 0.7287 | thigh-l | B: pivotY вне PNG; имя knee но источник = нижняя часть v1 thigh (см. G1 план) |
| shin-l | 85x72 | leg-l-lower.png 85x110 | [17,1,85,72] | 65% top of v1 lower | (0.8824,0.2222) | 0.6133 | shin-l | A |
| foot-l | 79x86 | leg-l-foot.png 79x86 | [0,1,79,86] | unchanged | (0.9241,0.2093) | 0.57 | foot-l | A (но имя файла `leg-l-foot.png`, id `foot-l`) |
| thigh-r | 83x52 | leg-r.png 83x116 | [0,0,83,52] | 45% top of v1 leg | (0.506,0.3846) | 0.5988 | thigh-r | B: лишний фрагмент 256px |
| knee-r | 83x64 | leg-r-lower.png 47x110 | [3,0,69,63] | 55% bottom of v1 leg | (0.506,-0.5) | 0.5988 | thigh-r | **C: критически разрежен (20.3%), ширина 83 при v1 lower 47** |
| shin-r | 47x72 | leg-r-lower.png 47x110 | [0,0,33,72] | 65% top of v1 lower | (0.1489,0.2222) | 0.3391 | shin-r | **C: критически узкий (33px alpha bbox), геометрия не восстановлена R3** |
| foot-r | 74x86 | leg-r-foot.png 74x86 | [0,1,74,86] | unchanged | (0.1486,0.2093) | 0.5339 | foot-r | A |

### Гера
| Сегмент | V2 (текущий) | V1 источник | bbox alpha (v2) | Split rule | Pivot manifest | Scale | Bone | Примечание |
|---|---:|---:|---|---|---:|---:|---|---|
| thigh-l | 78x44 | leg-l.png 78x98 | [6,0,78,44] | 45% top of v1 leg | (0.5,0.1) | 1.0 | thigh-l | B: лишний фрагмент 363px справа; scale не калиброван |
| knee-l | 78x54 | leg-l-lower.png 39x89 | [0,0,76,53] | 55% bottom of v1 leg | (0.5,0.1) | 1.0 | knee-l | B: low fill 29.4%, ширина удвоилась vs v1 lower 39px |
| shin-l | 39x58 | leg-l-lower.png 39x89 | [0,1,39,58] | 65% top of v1 lower | (0.5,0.1) | 1.0 | shin-l | A по форме, но manifest не калиброван |
| foot-l | 32x40 | leg-l-foot.png 32x40 | [0,1,32,40] | unchanged | (1.375,0.45) | 0.282 | foot-l | A геометрия; pivotX вне PNG; manifest не калиброван |
| thigh-r | 66x44 | leg-r.png 66x98 | [0,0,66,44] | 45% top of v1 leg | (0.5,0.1) | 1.0 | thigh-r | A |
| knee-r | 66x54 | leg-r-lower.png 79x89 | [4,0,58,53] | 55% bottom of v1 leg | (0.5,0.1) | 1.0 | knee-r | A/граница |
| shin-r | 79x58 | leg-r-lower.png 79x89 | [0,1,44,58] | 65% top of v1 lower | (0.5,0.1) | 1.0 | shin-r | B: узкий bbox 44/79px (26.5%) |
| foot-r | 73x40 | leg-r-foot.png 73x40 | [0,1,73,40] | unchanged | (0.288,0.45) | 0.644 | foot-r | A |

## 4. Ключевые наблюдения G0 (факты для G1)

1. **Имена v2 вводят путаницу:** `knee-*` в v2 — это НИЖНЯЯ ЧАСТЬ v1 THIGH (`leg-*.png`, split bottom 55%), а не часть v1 lower. `shin-*` — верхняя часть v1 LOWER (`leg-*-lower.png`, top 65%). Это объясняет почему knee-r у Мирона стал 83px широким (унаследовал ширину thigh v1), а shin-r стал 47px (унаследовал ширину lower v1) — т.е. геометрия перепутана на уровне смысловых имён/границ.
2. **Фиксированные доли 45%/65%** не соответствуют анатомическим суставам на референсе (видно на `*-g0-source-windows.png`): реальный сустав колена/лодыжки не совпадает с процентом высоты PNG.
3. **Правые (по id) ноги пострадали сильнее**: Miron knee-r/shin-r — каскад (C). У Геры хуже левая цепочка thigh-l/knee-l и shin-r.
4. **R3 не трогал геометрию** (кроме альфы shin-r). Backup есть только для miron-shin-r.
5. **Gera manifest не калиброван** (scale 1.0, pivots 0.5/0.1) — до G3 нельзя судить о runtime-позиционировании по manifest; текущие G0 overlay используют manifest как есть.
6. **Pivot вне PNG**: Miron knee-l/knee-r pivotY=-0.5 (сустав выше сегмента — может быть намеренно при текущей схеме, но требует подтверждения в G2/G3); Gera foot-l pivotX=1.375 (явно вне).
7. **Ноги/стопы в manifest:** foot-l/foot-r присутствуют в manifest (id foot-l/foot-r, файлы `*-leg-*-foot.png`) — переименовывать нельзя без проверки потребителей; G1/G3 должны сохранить совместимость.

## 5. Границы, которые нельзя принимать без решения владельца (STOP points)

Перед G1 нужно подтвердить:
- Подтверждение соответствия `l/r` в именах = левая/правая нога персонажа.
- Для Miron `knee-r`/`shin-r`: целевая геометрия — перевырезка из референса по анатомическим границам (предпочтительно) или иное решение. Ориентиры SPEC 050 (knee ~45px, shin ~55px) использовать только как sanity-check после наложения на референс.
- Для Gera `knee-l`/`shin-r`: аналогично, по референсу.
- Нужно ли переосмыслить саму схему v2 (knee как нижняя часть thigh) или сохранить имена/роли и исправить только геометрию/границы.
- Разрешение на G1 (изменение PNG) после просмотра карт.

## 6. Предлагаемый план G1 (НЕ ВЫПОЛНЯТЬ без подтверждения)

1. Зафиксировать эталонные окна в source-crop координатах на карте (владельцем): для каждой ноги — hip line, knee line, ankle line, foot bottom.
2. Пересобрать проблемные V1-источники (leg-r / leg-r-lower для Miron; leg-l/leg-l-lower/leg-r-lower для Gera) из референса тем же pipeline (`prepare-miron-gera-characters.py` логика), но с исправленными полигонами/границами — только после согласования границ.
3. Переразрезать v2 из исправленных V1 по анатомическим границам (не фиксированный %), либо пересчитать % по согласованным границам.
4. Очистить alpha-артефакты (miron thigh-r 256px, gera thigh-l 363px, мелкие компоненты).
5. Не трогать сегменты категории A без доказанной регрессии.

## 7. Что НЕ делалось
- Не менялись PNG, manifest, rig.ts, animation.ts, scene-compositor.ts.
- Не запускались R4/Gate 2/рендеры/production.
- Не делался commit/push.

## 8. Статус
**G0 COMPLETE / WAITING FOR OWNER REVIEW.** Переход к G1 запрещён до явного подтверждения владельца по картам и границам.
