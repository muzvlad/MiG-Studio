# Спецификация 052 — Readiness-аудит и пилотный мультфильм "Кто первый заметил?"

**Статус:** READINESS AUDIT COMPLETE / BLOCKED (ожидает решения владельца по G0)
**Дата:** 18.12.2026
**Основание:** SPEC 045-051, запрос владельца на пилотный мультфильм 30-45 с после аудита
**Режим:** только аудит и план. Код/PNG/manifest/rig/production не менялись.

## 1. Цель

Провести readiness-аудит после SPEC 045-051 и подготовить контролируемый план пилотного мультфильма 30-45 с "Кто первый заметил?" (Мирон и Гера) через реальный canonical pipeline MiG-Studio. Не считать технический PASS художественным PASS.

## 2. Аудит готовности (045-051)

### 2.1. Что подтверждено

| Область | Статус | Доказательство |
|---|---|---|
| SPEC 045 декомпозиция | COMPLETED (худ. приёмка владельца ожидается) | `docs/specs/045-character-asset-decomposition.md`, `docs/art/characters/miron-gera/manifest.json` v2, `parts/` (62 PNG) |
| SPEC 046/Gate 1 | сценарий/разбивка/контактный лист готовы | `episodes/episode-001/script/*`, `episodes/episode-001/REPORT.md` |
| SPEC 047 Gate 2 | отклонён художественно (предыдущий рендер) | `docs/specs/047-gate-2-animated-vertical-slice.md` |
| SPEC 048 | root cause зафиксирован | отдельная математика Gate 2 + дефекты manifest/PNG |
| SPEC 049 R1/R2 | канонический контур подтверждён технически; Мирон manifest v2 откалиброван | `packages/shared/src/rig.ts`, `packages/shared/src/animation.ts`, `workers/media-worker/src/scene-compositor.ts`; `scripts/calibrate-miron-manifest-v2.py`; `quality/r2-*` |
| SPEC 049 R3 | точечный ремонт Мирона (torso/shoulder-l/upper-arm-l/hand-r/shin-r alpha) выполнен, художественно не принят владельцем | `quality/r3-repair/`, backup только `miron-shin-r.png`; геометрия shin-r не восстановлена |
| SPEC 050 | полный read-only аудит 16 ноговых сегментов | `docs/specs/050-full-leg-assets-investigation.md`, `quality/legs-audit/technical-analysis.json` |
| SPEC 051 G0 | карты/инвентаризация/стоп-точки подготовлены, изменений нет | `docs/specs/051-phase-g-leg-recovery.md`, `quality/phase-g/g0-anatomy-maps/` |
| Canonical production path | существует API/worker путь с клипами, диалогом, voice, render | `scripts/produce-miron-gera-fragment.mjs` (POST /animation-clips, /production-profile, /scenes/:id/composition, /dialogue/:id/voice, /render) |
| QC path | канонический QC-рендер через shared+scene-compositor | `scripts/render-miron-gera-animation-qc.mjs` |
| Локальные инструменты | FFmpeg/Piper/voices есть в `tools/` | `tools/ffmpeg-dist/`, `tools/piper/`, `tools/piper-voices/` |

### 2.2. Блокирующие дефекты (готовность к пилоту: НЕТ)

#### Ноги (критично для ходьбы/сгибания/переноса веса)

Источник: `quality/legs-audit/technical-analysis.json`, SPEC 050/051.

| Сегмент | Класс | Факт | Влияние на пилот |
|---|---|---|---|
| miron-knee-r | C | 83x64, alpha bbox [3,0,69,63], fill 20.3%, 1079 opaque px, 1 comp; v2 ширина 83 при v1 lower source 47px | сломанное колено на правой опоре/шаге, видимые пустоты/обрыв формы |
| miron-shin-r | C | 47x72, alpha bbox [0,0,33,72], fill 18.8%, 636 opaque px, 2 comp (15px шум); R3 менял только alpha, не геометрию | правая голень неполная, щель/оторванный контур при сгибе и переносе веса |
| miron-thigh-r | B | 2 компоненты (2733 + 256px слева) | лишний фрагмент/грязь контура |
| miron-knee-l | B | pivotY=-0.5 (вне PNG), привязка к thigh-l bone; геометрия условно целая | риск некорректного вращения/стыка при анимации колена |
| gera-thigh-l | B | 2 компоненты (2116 + 363px справа), scale 1.0 не калиброван | лишний фрагмент и неверный размер/сборка |
| gera-knee-l | B | fill 29.4%, 2 comp (1220 + 18px), ширина 78 при v1 lower source 39px | риск дыр/неестественной формы при сгибе |
| gera-shin-r | B | bbox 44px при ширине PNG 79px, fill 26.5% | узкая/обрезанная голень, заметно при шаге |

Остальные 9 сегментов: класс A по текущему аудиту, но для Геры manifest ног не калиброван (scale 1.0, pivots 0.5/0.1, foot-l pivotX=1.375) — перед production нужен проход R2-калибровки/проверки после любого геометрического восстановления.

#### Причина дефектов (не код рига)

- `scripts/prepare-miron-gera-characters.py`: ручные полигоны/границы v1 (источник узкого правого leg-r окна Мирона).
- `scripts/split-miron-gera-parts-v2.py`: фиксированные доли 45%/65%; `knee-*` берётся из нижней части v1 thigh (`leg-*.png`), `shin-*` из верхней части v1 lower (`leg-*-lower.png`). Это расходится с реальной анатомией на проблемных сегментах.
- Канонический риг/композитор (`packages/shared/src/rig.ts`, `packages/shared/src/animation.ts`, `workers/media-worker/src/scene-compositor.ts`) менять не требуется для исправления геометрии PNG.

### 2.3. Готовность pipeline под требования SPEC 052

| Требование SPEC 052 | Текущее состояние | Готовность |
|---|---|---|
| Только canonical rig/animation/scene compositor | Есть (`shared` + `scene-compositor.ts` + worker render-scene) | Да, технически |
| Реальный production path (не Pillow-only) | `scripts/produce-miron-gera-fragment.mjs` использует backend API, voice generation, scene render | Да, но сценарий фиксированный под старый фрагмент |
| Ходьба/остановка/перенос веса/поворот/руки | В текущем production-скрипте только idle/wave/headTurn/blink/talk; walk/step/prop нет | Нет (нужен новый клип-набор/сегменты) |
| Два персонажа двигаются | Есть поддержка двух character layers и независимых clip segments | Да |
| Взаимодействие с коробкой | Нет prop asset/слоя/анимации в текущем скрипте | Нет |
| Липсинк + временные голоса | Есть: `/scenes/:id/dialogue/:id/voice`, `measureVoiceActivity`, mouth track | Да (временный TTS) |
| SFX окружения/коробка/реакции + опциональный фон | Контракт поддерживает audio tracks; текущий pilot-скрипт их не создаёт | Частично (нужно собрать/подключить) |
| Итоговый MP4 + отчёт + contact sheet + leg closeups | Рендер MP4 через worker есть; deliverables/отчётные артефакты для нового эпизода не собраны | Частично |

## 3. Решение по production

**Production-блокер активен.** Пилот 30-45 с с требуемыми движениями (ходьба, сгибание, перенос веса) нельзя честно выпускать до решения по дефектам ног класса C (минимум `miron-knee-r`, `miron-shin-r`) и ревизии B-сегментов, влияющих на силуэт/стыки. Маскировать композицией/ракурсами/статичными позами запрещено условием SPEC 052.

## 4. Список работ до изменений (обязательный pre-change)

### Этап A — решения владельца (без изменений файлов)
1. Подтвердить G0 side mapping (`l/r` = сторона персонажа) по `quality/phase-g/g0-anatomy-maps/miron-g0-anatomy-map.png` и `gera-g0-anatomy-map.png`.
2. Подтвердить целевые границы/стратегию для C/B: `miron knee-r/shin-r/thigh-r/knee-l`, `gera thigh-l/knee-l/shin-r`.
3. Решить схему имён/ролей v2 (`knee` = нижняя часть thigh-source) vs только геометрия в существующих файлах/ролях.
4. Дать явное разрешение на G1 (изменение PNG).

### Этап B — контролируемое восстановление ног (только после разрешения)
1. Создать backup оригиналов для всех 16 v2 leg PNG + manifest snapshot + provenance в `quality/phase-g/g1-backup/`.
2. Подготовить G1 extraction/review-листы (без runtime) по согласованным границам.
3. Сохранить исправленные PNG (G2), не трогая канонический риг.
4. Пересчитать manifest/pivots/scale для затронутых сегментов (G3), для Геры ноги калибровать по правилу 1:1 как в R2.
5. Прогнать канонический QC (G4): neutral, walk-cycle, knee-bend, weight-shift, крупные планы суставов/ног.

### Этап C — подготовка пилота (после художественного подтверждения ног владельцем)
1. Создать сценарий/таймкоды/storyboard для эпизода "Кто первый заметил?" (30-45 с) в `episodes/episode-002-pilot/` (или согласованной папке).
2. Добавить production-скрипт пилота на базе `scripts/produce-miron-gera-fragment.mjs` (не заменяя его): новый сценарий, walk/stop/turn/weight-shift/prop interaction/SFX/ambient.
3. Подготовить/импортировать prop-коробку и SFX (локально) и зарегистрировать в сцене.
4. Собрать клипы walk/idle/turn/react/box-pick/lip-sync через API/animation system; использовать существующие blink/talk механики.
5. Прогнать рендер, извлечь ключевые кадры и крупные планы ног из итогового MP4.

### Этап D — приёмка
1. Собрать deliverables: MP4, таймкоды, storyboard, списки ассетов/клипов/голосов/звуков, контактный лист, leg closeups, tech report, defect/limits.
2. Остановиться на ревью владельца. Без commit/push.

## 5. Файлы, которые будут затронуты (если владелец разрешит)

### Документация/артефакты
- `docs/specs/052-readiness-and-pilot-cartoon.md` (этот аудит; обновлять по факту выполнения)
- `docs/specs/051-phase-g-leg-recovery.md` (статусы G1-G4 только после факта)
- `memory/18.12.2026.md` (краткая запись решения/блокера)
- `episodes/episode-002-pilot/*` (script/storyboard/report/contact sheets/renders) — новая папка пилота

### При восстановлении ног (только по разрешению)
- `docs/art/characters/miron-gera/parts/miron-*.png` (проблемные leg segments)
- `docs/art/characters/miron-gera/parts/gera-*.png` (проблемные leg segments)
- `docs/art/characters/miron-gera/manifest.json` (pivot/scale/boneId/offset только обоснованно)
- `docs/art/characters/miron-gera/quality/phase-g/g1-backup/*`, `g1-extraction/*`, `g2-segments/*`, `g3-manifest/*`, `g4-qc/*`
- возможно временный Python-скрипт калибровки/сборки отчёта в `scripts/` (только если нужен воспроизводимый G3/G4) — отдельно согласовать

### При подготовке пилота (после G4 PASS владельца)
- `scripts/produce-miron-gera-pilot-episode.mjs` (новый; не ломать `produce-miron-gera-fragment.mjs`)
- возможно `scripts/render-miron-gera-animation-qc.mjs` (только если потребуется новый режим/кадры; иначе не трогать)
- `docs/art/characters/miron-gera/scene/*` или `episodes/episode-002-pilot/assets/*` (prop/SFX/фон)

### Не трогать без отдельного обоснования
- `packages/shared/src/rig.ts`
- `packages/shared/src/animation.ts`
- `workers/media-worker/src/scene-compositor.ts`
- `scripts/produce-gate2-vertical-slice.py` (legacy, не канонический контур)

## 6. Риски

- Ошибка в side-mapping/границах приведёт к повторной порче силуэта ног.
- Gera ноги не калиброваны в manifest: после замены PNG без пересчёта pivot/scale возможны разрывы.
- Текущий `produce-miron-gera-fragment.mjs` создаёт новые клипы/профили через API; повторные прогоны засорят проект тестовыми сущностями (нужна контролируемая стратегия ID/cleanup, но без разрушения существующих данных).
- Временные голоса (Piper) достаточны для тайминга, но не являются финальным качеством.
- Художественный PASS не выводится из тестов/рендера.

## 7. Нужное решение владельца (STOP)

1. Подтвердить/скорректировать `l/r` side mapping по G0 картам.
2. Подтвердить границы/стратегию восстановления для `miron knee-r/shin-r` (и остальных B/C).
3. Подтвердить: сохранять текущую схему имён/ролей v2 или вводить явную семантическую правку (с отдельным решением по контракту).
4. Дать разрешение на G1 (PNG backup + controlled extraction). Без этого код/ассеты не меняются.

**Статус:** READY FOR OWNER DECISION.
