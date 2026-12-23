# SPEC 054 — Pilot Production: «Кто первый заметил?»

**Статус:** IN PROGRESS — Stage 0 VERIFIED, Stage 1 PLANNING
**Дата:** 19.12.2026
**Основа:** SPEC 052, 053 (G1-G4 completed)
**Pipeline:** Canonical only (rig.ts, animation.ts, scene-compositor.ts, production API)

---

## Stage 0 — Verification (COMPLETED)

| Проверка | Результат | Основание |
|----------|-----------|-----------|
| Miron `knee-l` pivot Y=-0.5 | ✅ КОРРЕКТНО | Колено = нижняя часть бедра, anchor в центре сустава |
| Gera foot pivotY=0.4525 | ✅ КОРРЕКТНО | Tolerance 0.1px от canvas bottom |
| Keep largest component | ✅ ТОЛЬКО ШУМ | Сравнение original vs fixed: геометрия сохранена |

---

## Stage 1 — Pilot Preparation

### 1.1 Концепция: «Кто первый заметил?»

**Логлайн:** Мирон и Гера идут по комнате, замечают загадочную коробку. Мирон уверенно подходит, пытается открыть — коробка издаёт звук. Мирон испугается, но скрывает. Гера замечает испуг, сам открывает коробку — внутри безобидный предмет. Гера смотрит на Мирона с лёгкой иронией.

**Длительность:** 35 секунд (840 кадров @ 24 FPS)
**Разрешение:** 1920×1080, 24 FPS
**Соотношение:** 16:9

### 1.2 Таймкодный сценарий

| Время | Кадров | Сцена | Действие | Звук/Речь |
|-------|--------|-------|----------|-----------|
| 0.00–3.00 | 0–72 | ESTABLISH | Мирон и Гера входят в кадр слева, идут направо. Мирон ведёт беседу, жестикулирует. Гера идёт чуть позади, осматривается. | Steps Foley, Ambient room tone |
| 3.00–5.00 | 72–120 | NOTICE | Мирон останавливается резко — видит коробку посередине комнаты. Гера натыкается, тоже останавливается. Оба смотрят на коробку. | Steps stop, *clack* (остановка) |
| 5.00–8.00 | 120–192 | APPROACH | Мирон: «Ну смотри-ка!» — подходит к коробке, наклоняется, трогает крышку. Гера стоит рядом, скрестив руки, наблюдает. | Мирон: «Ну смотри-ка!» (confident) |
| 8.00–11.00 | 192–264 | INTERACTION | Мирон пытается открыть крышку — коробка издаёт резкий *скрип/щёлк*. Мирон дергаетсь, отпрыгивает назад, глаза расширяются. | *SCREECH/CLICK* (box), *gasp* (Мiron) |
| 11.00–13.00 | 264–312 | REACTION | Мирон сразу выпрямляется, кашляет, делает вид, что ничего не было: «Ну... это я так проверил». Гера приподнимает бровь, смотрит на Мирона, потом на коробку. | Мирон: «Ну... это я так проверил» (forced casual) |
| 13.00–16.00 | 312–384 | GERA ACTION | Гера: «А я просто открою» — спокойно подходит, открывает крышку двумя руками. Внутри — мягкий игрушечный кубик. Гера достаёт его, показывает Мирону. | Гера: «А я просто открою» (calm) |
| 16.00–19.00 | 384–456 | REVEAL | Мирон смотрит на кубик, потом на Геру. Пауза. Мирон: «Вот подстава!» — нервно смеётся, чесает за ухом. Гера улыбается, кладёт кубик обратно. | Мирон: «Вот подстава!» (nervous laugh) |
| 19.00–22.00 | 456–528 | RESOLUTION | Оба поворачиваются и уходят за правый край кадра. Мирон всё ещё говорит что-то, Гера кивает. Последний кадр — пустая комната с коробкой. | Steps Foley fading, Ambient |
| 22.00–24.00 | 528–576 | HOLD | Пустая комната, коробка на месте. Fade to black. | Silence → Fade out |

**Резерв:** +10-15 секунд для пауз/реакций = ~35-40 сек итого.

### 1.3 План движений персонажей

#### Мирон (анатомическая RIGHT = code-l, LEFT = code-r)
| Сегмент | Движение | Ключевые позы |
|---------|----------|---------------|
| 0-72 | Ходьба (walk cycle) | 3 полных шага, руки в такте, голова слегка поворачивается к Гере при репликах |
| 72-120 | Резкая остановка | Weight shift на правую ногу (code-r), левая (code-l) выносится вперёд, корпус наклонён |
| 120-192 | Подход к коробке | 2 шага, наклон вниз (спина прямая, колени согнуты), рука тянется к крышке |
| 192-264 | Открывание / испуг | Рукa накрывает крышку → резкий отскок назад (weight на пятки), руки к груди, голова отбрасывается назад, глаза wide |
| 264-312 | Маскировка | Выпрямление, кашель, рука за головой (nervous gesture), смех |
| 312-456 | Наблюдение за Герой | Стоит, скрестил руки/рука на бедре, голова следит за действиями Геры, мигания, смена выражения (удивление → ирония) |
| 456-576 | Уход | Поворот корпуса, ходьба за кадр, жест рукой |

#### Гера (анатомическая RIGHT = code-l, LEFT = code-r)
| Сегмент | Движение | Ключевые позы |
|---------|----------|---------------|
| 0-72 | Ходьба (за Мироном) | 3 шага, чуть меньший темп, руки спокойнее, голова осматривает комнату |
| 72-120 | Остановка за Мироном | Weight shift на левую (code-l), правая (code-r) чуть сбоку, смотрит на коробку над плечом Мирона |
| 120-192 | Наблюдение | Стоит, руки скрещены/на бедрах, голова слегка набок (curious), мигание |
| 192-264 | Реакция на испуг Мирона | Легкий шаг вперёд, голова наклонена (concerned), бровь приподнята |
| 264-312 | Ирония | Смотрит на Мирона, лёгкая улыбка, голова набок |
| 312-384 | Действие | Подходит к коробке, спокойно открывает двумя руками (symmetrical), достаёт кубик |
| 384-456 | Демонстрация | Поворачивается к Мирону, протягивает кубик, улыбается |
| 456-576 | Уход | Поворот, ходьба за Мироном, кивает на его слова |

### 1.4 Звуковой план

| Трек | Содержимое | Источник |
|------|------------|----------|
| Dialogue Miron | 4 реплики | Piper TTS (temp) |
| Dialogue Gera | 2 реплики | Piper TTS (temp) |
| Foley Steps | Ходьба обоих (разные ритмы) | Local WAV library |
| Foley Stop | *Clack* остановка | Local |
| SFX Box | *Screech/click* при открывании | Local |
| SFX Reveal | *Soft thud* кубика | Local |
| Ambient | Room tone | Local |
| Reaction | *Gasp* Мирона | Local/Generated |

**Синхронизация:** Речь → измерение voice activity → mouth track (canonical lip-sync). Foley/SFX → точные таймкоды на timeline.

### 1.5 План композиции (кадры)

| Shot | Время | Камера | Композиция |
|------|-------|--------|------------|
| 1 | 0-3.00 | Wide, static | Оба входа слева, идут по нижней трети, коробка в центре фона |
| 2 | 3-5.00 | Medium, push in | Мирон в фокусе (left third), коробка за ним (center), Гера справа |
| 3 | 5-8.00 | Medium, static | Мирон у коробки (center), Гера за плечом (right) |
| 4 | 8-11.00 | Close-up / Medium | Мирон лицо/верх тела (reaction), коробка внизу кадра |
| 5 | 11-13.00 | Medium | Мирон выпрямляется, Гера в фокусе (reaction shot) |
| 6 | 13-16.00 | Medium / Over-shoulder | Гера открывает коробку (hands + box close-up) |
| 7 | 16-19.00 | Two-shot | Оба в кадре, кубик между ними |
| 8 | 19-22.00 | Wide | Уход за правый край, пустая комната |
| 9 | 22-24.00 | Static | Пустая комната, коробка, fade |

---

## Stage 2 — Production Plan (Canonical Pipeline)

### 2.1 Assets needed
- **Characters:** Miron, Gera (manifest.json — current calibrated)
- **Prop:** Box (new asset — simple cube PNG, manifest entry)
- **Background:** Room interior (existing `playroom-background.png` или новый)
- **Audio:** Voice (Piper), Foley, SFX (local files)

### 2.2 Animation clips (canonical animation system)
Создать через API `/animation-clips`:
| Clip ID | Character | Frames | Description |
|---------|-----------|--------|-------------|
| miron_walk | Miron | 0-72 | Walk cycle (loop 3x) |
| miron_stop | Miron | 72-120 | Weight shift, stop |
| miron_approach | Miron | 120-192 | Walk 2 steps, lean |
| miron_reach | Miron | 192-264 | Reach, recoil, fear |
| miron_mask | Miron | 264-312 | Cough, nervous gesture |
| miron_watch | Miron | 312-456 | Watch Gera, expressions |
| miron_leave | Miron | 456-576 | Turn, walk off |
| gera_walk | Gera | 0-72 | Walk cycle (loop 3x) |
| gera_stop | Gera | 72-120 | Stop behind Miron |
| gera_watch | Gera | 120-312 | Observe, react |
| gera_open | Gera | 312-384 | Approach, open box |
| gera_show | Gera | 384-456 | Turn, show cube |
| gera_leave | Gera | 456-576 | Turn, walk off |
| box_react | Box | 192-384 | Lid open, cube reveal |

### 2.3 Scene composition
- **Scene 1** (0-576): Main timeline
- **Layers (z-order):** Background → Box → Gera → Miron → UI/FX
- **Camera:** Static wide, occasional push-in (positionX/positionY animation on scene layer)

### 2.4 Audio pipeline
1. Generate voices via `/dialogue/:id/voice` (Piper, measureVoiceActivity)
2. Import Foley/SFX as audio tracks
3. Compose timeline with audio tracks
4. Render via worker → MP4

---

## Stage 3 — Artistic Quality Checklist

- [ ] Пропорции/внешний вид: проверка на reference.jpg
- [ ] Ноги: thigh→knee→shin→foot бесшовны при любых углах
- [ ] Нет дыр/скачков: прогонка всех 840 кадров визуально
- [ ] Пластика: Мирон — резкий, энергичный; Гера — плавный, осмотрительный
- [ ] Коробка: физически обоснованное взаимодействие (руки накрывают крышку)
- [ ] Композиция: depth, focus pulls, не "техническая демка"
- [ ] Липсинк: рот открывается/закрывается в такт фонемам (measureVoiceActivity)
- [ ] Моргание: natural blink cycle (не механическое)
- [ ] Мимика: surprise → fear → nervous → curious → ironic

---

## Stage 4 — Deliverables

1. **MP4** — `episodes/pilot-001/pilot-001.mp4` (1920×1080, 24fps, H.264)
2. **Script** — `episodes/pilot-001/script.md` (таймкоды, реплики)
3. **Storyboard** — `episodes/pilot-001/storyboard.md` (описание кадров)
4. **Contact sheet** — `episodes/pilot-001/contact-sheet.jpg` (каждый 12-й кадр)
5. **Walk/Bend/Box clips** — извлечённые фрагменты MP4
6. **Audio report** — sync log, voice activity timestamps
7. **Tech report** — canonical pipeline versions, render time, issues
8. **Defects log** — известные ограничения

---

## Next Action

Создать production script на базе `scripts/produce-miron-gera-fragment.mjs` с новым сценарием, запустить через canonical API. Начать с генерации animation clips и voice.

**Не делать commit/push. Остановиться после рендера для ревью владельца.**