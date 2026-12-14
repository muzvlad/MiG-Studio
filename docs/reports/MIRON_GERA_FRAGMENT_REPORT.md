# Отчёт о производстве мультфрагмента «Мирон и Гера»

Дата: 13.12.2026  
Спецификация: `docs/specs/archives/037-first-real-miron-gera-multifragment.md`  
Задача рендера: `70f4a47a-223d-4c47-b837-ddcec5867ff5`

## 1. Итог

| Что | Значение |
| --- | --- |
| Итоговый файл | `docs/art/characters/miron-gera/deliverables/miron-gera-fragment.mp4` |
| SHA-256 | `9BC826808490552747DFF8C4EC39055C01333ED0A183890EF378E86DC973FD22` |
| Размер | `1063061` байт |
| Длительность | `18.000` с (требование 15–30 с) |
| Видео | H.264, `yuv420p`, 1920×1080, 24 fps, 432 кадра |
| Аудио | AAC, 48 кГц, моно, синтез Piper (локально) |
| Образец анимации | `deliverables/miron-gera-animation-sample.mp4` (0–6 с, жест, моргание, две реплики) |
| Contact sheet | `deliverables/miron-gera-contact-sheet.jpg` (8 кадров, 1980×648) и копия в `keyframes/contact-sheet.jpg` |
| Отдельные голоса | `deliverables/voices/` — 4 WAV реплик, 2 трека персонажей в тайминге сцены, манифест `voices.json` |
| Контрольные кадры | `keyframes/` — 8 кадров и `contact-sheet.jpg` |
| Открытый лист поз | `pose-sheets/miron-poses.jpg`, `pose-sheets/gera-poses.jpg` (по 5 поз) |
| Проверка арта | `scripts/verify-miron-gera-art.py` — пройдена |
| Тесты | `npm test` — 594 passed / 0 failed / 1 skipped; frontend — 62 passed |

Все шаги выполняются локально: облачные и платные сервисы, тяжёлые одновременные модели и внешние сети не используются.

## 2. Исходник и производные материалы

Единственный утверждённый визуальный канон — `docs/references/miron-gera-reference.jpg`:

- SHA-256 `b0aca99f53864ae7d8046f5ec18984dd24fa0960fba2d0f4ef7eeaa9dc144a54`;
- размер `290406` байт;
- файл не изменялся и не участвует в автоматическом импорте (проверка хеша выполняется перед каждой подготовкой и в art QC).

Производные материалы лежат в `docs/art/characters/miron-gera/` и в MiG Studio импортируются как обычные ассеты с `canonical: false`, `sourceReferenceAssetId`, `sourceReferenceSha256` и `derivedFromPath`. Ни один производный файл не становится каноном автоматически.

Состав каталога:

- `manifest.json` — холсты, кости, части, pivots, шкалы, landmarks и связь с исходником;
- `parts/` — по 8 отдельных прозрачных частей тела и 4 прозрачные накладки мимики на персонажа;
- `pose-sheets/` — листы из 5 поз на персонажа;
- `scene/playroom-background.png` — локально нарисованный интерьер 1920×1080;
- `keyframes/` — контрольные кадры и contact sheet;
- `deliverables/` — итоговый MP4, образец анимации, обзорный лист;
- `production-state.json` — IDs профилей, голосов, клипов, реплик и задачи рендера.

## 3. Подготовка персонажей

Скрипт `scripts/prepare-miron-gera-characters.py` (Python 3.11, локальные venv) выполняет полный цикл:

1. проверяет SHA-256 исходника и режет крупные планы Мирона `(0,0,330,750)` и Геры `(680,70,950,730)`;
2. сегментирует локальной моделью `rembg` (`u2net`), одна тяжёлая модель за раз;
3. собирает отдельные части: голова, торс без рук, две части каждой руки, две ноги;
4. восстанавливает торс под руками локальным inpaint и убирает светлый фон;
5. готовит накладки мимики: `blink`, `mouth-open`, `expression-happy`, `eyebrow-question` (отдельный прозрачный слой брови, а не перерисованное лицо);
6. пишет landmarks, pivots и шкалы в `manifest.json` и строит листы поз.

Рост зафиксирован как 124 см у Мирона и 100 см у Геры, отношение `124:100` сохраняется и в манифесте, и в композиции сцены.

### 3.1. Исправление моргания

Первый вариант накладки моргания заливал область глаза через `cv2.inpaint` и расширял её на 8 пикселей. На лицах двух персонажей области соседних глаз сливались в один светлый блок `87×48` пикселей (Мирон) — в видео он читался как светлый прямоугольник вокруг глаз.

Текущая реализация:

- заливка ограничена формой глаза (`fillPoly` + дилатация 1 пиксель), мягкий переход по alpha — 1.5 пикселя;
- цвет кожи внутри глаза не заливается плоскостью, а интерполируется по вертикали между локальными пикселями выше и ниже века, с лёгким сглаживанием, поэтому сохраняется местное затенение лица;
- линия закрытого века рисуется отдельно тёмно-коричневым цветом персонажа.

Результат по накладкам после перегенерации:

| Персонаж | Компоненты непрозрачной части | Остаточные «холодные» пиксели в зоне глаза |
| --- | --- | --- |
| Мирон | `41×21` и `41×23` (вместо одного блока `87×48`) | 0 |
| Гера | `45×21` и `35×22` | 0 (в исходнике было 7) |

Хеши накладок после исправления:

- `miron-blink.png` — `511C43F74843B3F535CDE5A9954F601EF87CA2DB0E00A066EFC2F2432F6FBF58`;
- `gera-blink.png` — `8BE887A2984199253C509DE9C0C172E83E2522CEB84E2AAB129C016ACACCF724`.

### 3.2. Проверка арта

`scripts/verify-miron-gera-art.py` проверяет: побайтовую неизменность исходника, alpha и размеры всех частей, отсутствие белого и зелёного фона, корректность pivot и пропорций, наличие отдельных частей вместо целолистного body-layer, координаты центров накладок мимики, отсутствие остаточных холодных пикселей под закрытыми глазами и зелёной хроматической заливки.

Результат: `Проверка подготовленных материалов пройдена.`

## 4. Мимика, клипы и профили

Клипы переиспользуемые и адресуют семантические роли костей и частей:

| Клип | Назначение |
| --- | --- |
| `idle` | дыхание, покачивание головы и корпуса |
| `wave` | приподнимание и покачивание руки |
| `headTurn` | поворот головы |
| `blink` | закрытие и открытие глаз, отдельный клип 2400 мс, `loop=false` |
| `talkMironGreeting`, `talkGeraGreeting`, `talkQuestion`, `talkHappy` | отдельный talk-клип на каждую реплику |

Каждый talk-клип строится по измеренному PCM16 WAV: длительность речи, движение тела и головы и границы рта считаются по реальным границам звука, а не по константе.

Чтобы мимика могла появляться и исчезать во времени, добавлена минимальная поддержка непрозрачности части:

- `packages/contracts/src/animation.ts` и `character-production.ts` — поле `opacity` с диапазоном `0…1` и значением по умолчанию `1`;
- `packages/shared/src/animation.ts` — общая математика `evaluateAnimationClip`, `applyPartAnimationOpacity`;
- `apps/backend/src/modules/production/animation-resolution.ts` — централизованная проверка `assertAnimationClipFitsProfile`: клип не должен обращаться к частям, которых нет в профиле;
- `workers/media-worker/src/frame-buffer.ts` и `scene-compositor.ts` — применение непрозрачности при прямом рисовании и при билинейной выборке с поворотом;
- `apps/frontend/src/modules/animations/AnimationClipsPage.vue` — предпросмотр использует ту же математику (`globalAlpha`), поэтому preview и worker дают одинаковую картину.

Профили персонажей: Мирон `acd20053-88c6-4180-909f-044c4354ea18`, Гера `eb71aaaf-5e1c-4e7b-a283-7ddc904c2c70`.

## 5. Голоса и диалог

Диалог сцены и фактические границы речи (из измеренных WAV):

| Роль | Текст | Начало | Границы речи внутри WAV |
| --- | --- | --- | --- |
| Мирон | «Привет, Гера!» | 3000 мс | 310–1060 мс |
| Гера | «Привет, Мирон!» | 4923 мс | 300–1650 мс |
| Мирон | «Как дела?» | 7719 мс | 290–900 мс |
| Гера | «У меня всё хорошо!» | 9503 мс | 320–1590 мс |

Голоса разные и локальные:

- Мирон — Piper `ru_RU-dmitri-medium`, файл `ru_RU-dmitri-medium.onnx`, SHA-256 `9ED9941BAC7373F2EC1BE36627E0E71A349A59CA5522D4363FD50701DB05193A`;
- Гера — Piper `ru_RU-irina-medium`, файл `ru_RU-irina-medium.onnx`, SHA-256 `4B728CB782E535C3042DF35A7F29C08A720E72CEB3AD681D5BC786DB4011FADD`;
- ID голосов в каталоге: Мирон `faf727ec-d6cd-4ef4-821c-54fd91eba5d2`, Гера `965d8d78-f0d5-4f86-a50e-9eef029cb267`.

Параметры профиля голоса расширены в `apps/backend/src/modules/production/voice-generation.ts`: `speed`, `pitch`, `pauseMs`.

- `speed` применяется к Piper через обратный `length_scale` (`length_scale = 1 / speed`);
- `pauseMs` добавляется тишиной в начало WAV, и общая длительность реплики включает паузу;
- `pitch` в Piper не поддерживается (нет SSML и управления высотой тона) — значение хранится в профиле и передаётся в движок, но не имитируется; это ограничение зафиксировано, а не замаскировано.

Видимость рта управляется интервалом речи, поэтому lip-sync следует за реальным звуком, а не за фиксированной сеткой.

Звук в сцене нормализуется `alimiter` (`limit=0.75`, `level=false`, `latency=true`): пики ограничены без поднятия общей громкости и без задержки.

## 6. Сцена и рендер

- Проект `6d9b0f1e-0000-4000-8000-000000000001`, сцена `b8eb2937-3f27-4b29-8fa0-aa4293bfd706`, профиль вывода `cba58d5a-6362-412b-9327-f0f7d7b4afca`;
- задача `70f4a47a-223d-4c47-b837-ddcec5867ff5`, файл рендера `renders/70f4a47a-223d-4c47-b837-ddcec5867ff5/scene.mp4`;
- клипы: `idle` `905ffd76-39fd-4190-8d6b-377f9ab14394`, `wave` `27ebcff8-a872-4f7a-867a-261ba2d4c633`, `headTurn` `f2ab78ae-db00-4a83-8818-1980e316a07a`, `blink` `ba06076d-584b-4ac5-b093-134189bb3ad3`, talk-клипы `e860c844…`, `050594bd…`, `fb42097f…`, `d4c7b934…`;
- моргание Мирона — сегмент 4800–7200 мс, Геры — 12000–14400 мс, по 180 мс кроссфейда;
- фон — `scene/playroom-background.png`, 1920×1080, зелёной хроматической заливки нет.

## 7. Проверка итогового MP4

### 7.1. Команды

```powershell
$ffprobe = "tools\ffmpeg-dist\ffmpeg-9.1-essentials_build\bin\ffprobe.exe"
$ffmpeg  = "tools\ffmpeg-dist\ffmpeg-9.1-essentials_build\bin\ffmpeg.exe"
$input   = "docs\art\characters\miron-gera\deliverables\miron-gera-fragment.mp4"

& $ffprobe -v error -count_frames -show_entries format=duration,size,bit_rate:stream=codec_name,codec_type,width,height,r_frame_rate,pix_fmt,sample_rate,channels,nb_read_frames -of json $input
Get-FileHash $input -Algorithm SHA256
& $ffmpeg -hide_banner -nostats -i $input -map 0:a:0 -af "ebur128=peak=true" -f null -
& $ffmpeg -hide_banner -nostats -i $input -map 0:a:0 -af "astats=metadata=0:reset=0" -f null -
& $ffmpeg -hide_banner -nostats -i $input -map 0:a:0 -af "silencedetect=noise=-45dB:d=0.10" -f null -
& $ffmpeg -hide_banner -nostats -i $input -an -vf "blackdetect=d=0.10:pix_th=0.10" -f null -
& $ffmpeg -v error -i $input -map 0:v:0 -f framemd5 tmp\framemd5.txt
```

### 7.2. Результаты

Контейнер и потоки:

- `duration=18.000000`, `size=1063061`, `bit_rate=472471`;
- видео: `h264`, `1920x1080`, `24/1` fps, `yuv420p`, `nb_read_frames=432`;
- аудио: `aac`, 48000 Гц, mono, 844 сэмпл-пакета.

Кадры:

- 432 кадра, 432 уникальных хешей `framemd5` — повторяющихся и пустых кадров нет;
- средняя межкадровая разница 0.0572 при минимуме 0.0163 (нет статичных «замороженных» вставок);
- средняя яркость кадра 180.6 при разбросе 180.56…180.69 — кадры не чёрные и не пересвечены;
- `blackdetect` не нашёл ни одной чёрной последовательности;
- зелёные пиксели в кадре присутствуют только в статичной декоративной полосе фона (0.36 % площади фонового PNG, `y = 240…340`), то есть это элемент интерьера, а не хроматический фон.

Звук:

- `ebur128`: integrated `-18.0 LUFS`, LRA `6.3 LU`, true peak `-2.2 dBFS`;
- `astats`: peak `-2.18 dBFS`, RMS `-24.18 dB`, DC offset `-0.000008`, NaN/Inf нет;
- `silencedetect` (`-45 dB`, 0.10 с): тишина `0…3.362`, `4.012…5.274`, `5.821…6.058`, `6.606…8.061`, `8.573…9.874`, `11.034…18.000` — речь и паузы совпадают с репликами, обрезки и лишних шумов нет.

### 7.3. Визуальная приёмка
Проверены контрольные кадры и zoom-кадры моргания (`05.65…05.85` для Мирона и `12.85…13.05` для Геры), а также contact sheet. Светлые прямоугольные патчи вокруг глаз устранены: накладка теперь ограничена формой глаза и залита локальным градиентом кожи, слитых плоских блоков в кадре нет.

Остаточная рекомендация: финальный просмотр MP4 глазами владельца остаётся обязательным шагом приёмки (проверка «на глаз» не заменяется числами).

### 7.4. Отдельные голосовые файлы

`scripts/export-miron-gera-voices.mjs` выгружает локально синтезированную речь из ассетов реплик: исходные WAV копируются без перекодирования, а треки персонажей собираются в моно PCM16 22 050 Гц с теми же таймингами, что и реплики в итоговом MP4.

Реплики (`docs/art/characters/miron-gera/deliverables/voices/`):

| Файл | Персонаж | Текст | Длительность | SHA-256 |
| --- | --- | --- | --- | --- |
| `miron-line-01-hello-gera.wav` | Мирон | «Привет, Гера!» | 1.223 с | `e06c20de56f45b738d4a061239e7edb6836618dbd07785ca90774fcb7d8a0077` |
| `miron-line-02-how-are-you.wav` | Мирон | «Как дела?» | 1.084 с | `7a8ef8e4b3e53d440e692e5ab4a44e24a27c018a85c717e39774067d964c4edb` |
| `gera-line-01-hello-miron.wav` | Гера | «Привет, Мирон!» | 1.896 с | `007c73177648c2c53cf1568af58d47282cdb4cc9c79a66e0dab37bfaeb4cb414` |
| `gera-line-02-all-good.wav` | Гера | «У меня всё хорошо!» | 1.792 с | `f45c6f56811c71748b33d7d1a14c393423b517e4bfa4923ed8fe62e8d9e2760a` |

Треки персонажей с таймингом сцены:

| Файл | Персонаж | Длительность | Речь в треке | SHA-256 |
| --- | --- | --- | --- | --- |
| `miron-voice-track.wav` | Мирон | 9.053 с | 3.357…4.007 и 8.056…8.568 | `4e62d3bb7be48ef2fd8a966384d8af3a8dbe6890d9f4ad051cd9206870226c8b` |
| `gera-voice-track.wav` | Гера | 11.545 с | 5.270…5.816, 6.053…6.601 и 9.869…11.029 | `173c8e56d5924ff143f3e2c8b595dda46be58425c39a8290d9953870f45e02f9` |

Проверка `silencedetect` подтверждает: окна речи в треках совпадают с окнами речи в итоговом MP4 (Мирон 3.357…4.007 и 8.056…8.568; Гера 5.270…5.816, 6.053…6.601 и 9.869…11.029). Манифест с таймингами и хешами — `deliverables/voices/voices.json`.

## 8. Изменения платформы

| Файл | Что сделано |
| --- | --- |
| `packages/contracts/src/animation.ts` | `opacity` в ключевых кадрах, трек видимости части |
| `packages/contracts/src/character-production.ts` | `opacity` у частей профиля |
| `packages/shared/src/animation.ts`, `rig.ts` | общая оценка клипа, применение прозрачности частей, вычисление состояния частей |
| `apps/backend/src/modules/animations/animation-clip-document.ts` | разбор и нормализация документов клипов с прозрачностью |
| `apps/backend/src/modules/production/animation-resolution.ts` | `assertAnimationClipFitsProfile` — единая проверка совместимости клипа и профиля |
| `apps/backend/src/modules/production/render-state.ts` | preflight-проверка клипов перед рендером |
| `apps/backend/src/modules/production/voice-generation.ts` | скорость, пауза, pitch профиля, параметры Piper |
| `apps/backend/src/modules/production/render-snapshot.ts`, `production-service.ts` | проброс голоса и параметров в снимок рендера |
| `workers/media-worker/src/frame-buffer.ts` | прозрачность при прямом рисовании и при билинейной выборке с поворотом |
| `workers/media-worker/src/scene-compositor.ts` | применение прозрачности частей в композиции |
| `workers/media-worker/src/render-scene.ts` | `alimiter`, безопасная очистка stderr FFmpeg/ffprobe |
| `workers/media-worker/src/assemble-episode.ts` | единообразная сборка сцен в эпизод |
| `apps/frontend/src/modules/animations/AnimationClipsPage.vue` | предпросмотр с прозрачностью |
| `apps/frontend/src/modules/characters/CharacterProductionPage.vue` | явная `opacity` у новых частей |

Новые тесты: `packages/shared/tests/animation.test.mjs`, `packages/shared/tests/rig.test.mjs`, `tests/animation-clips.test.mjs`, `tests/character-production-profile.test.mjs`, `tests/voice-provider-selection.test.mjs`, `workers/media-worker/tests/frame-buffer.test.mjs`, `workers/media-worker/tests/render-scene.test.mjs`, `apps/frontend/src/modules/animations/AnimationClipsPage.test.ts`.

## 9. Лицензии и ограничения

| Компонент | Версия | Лицензия / ограничение |
| --- | --- | --- |
| Piper (`piper-tts`) | 1.9.0 | GPL-3.0-or-later, локальный инструмент, в репозиторий не поставляется (`tools/` в `.gitignore`) |
| `ru_RU-dmitri-medium` | — | обучающие данные CC0 (OHF-Voice/voice-datasets), распространение разрешено |
| `ru_RU-irina-medium` | — | лицензия обучающих данных `Unknown` (RHVoice), коммерческое распространение не подтверждено; модель зарегистрирована в проекте как `review_required` |
| `rembg` + `u2net` | 2.0.91 | MIT (движок), модель U-2-Net — Apache-2.0, работает локально |
| ONNX Runtime | 1.32.0 | MIT |
| OpenCV (`opencv-python-headless`) | 5.1.0 | Apache-2.0 |
| Pillow | 13.0.0 | MIT-CMU |
| NumPy | 2.4.6 | BSD-3-Clause |
| FFmpeg (gyan.dev essentials) | 9.1 | сборка GPL (`--enable-gpl --enable-version3`), локальный инструмент, не поставляется |
| Node.js | 24.11.0 | MIT (собранные модули) |

Риски, которые остаются открытыми:

1. Права на перераспределение `ru_RU-irina-medium` не подтверждены — до выяснения условий голос Геры нельзя считать пригодным для коммерческого выпуска. Нужна либо замена голоса, либо юридическое подтверждение лицензии данных RHVoice.
2. `pitch` профиля не поддерживается движком Piper; выразительные варианты интонации сейчас недоступны.
3. Внешние инструменты (FFmpeg, Piper, модели) не хранятся в репозитории: на другой машине их нужно установить по инструкции в `docs/art/characters/miron-gera/README.md`.

## 10. Воспроизведение

```powershell
& "tools\character-prep-venv\Scripts\python.exe" "scripts\prepare-miron-gera-characters.py" --repo-root "." --session u2net
& "tools\character-prep-venv\Scripts\python.exe" "scripts\verify-miron-gera-art.py"
npm run build --workspace @mig-studio/media-worker
node "scripts\produce-miron-gera-fragment.mjs"
node "scripts\export-miron-gera-voices.mjs"
```

Контрольные кадры, contact sheet и образец анимации пересобираются из итогового MP4 скриптом подготовки (`keyframes/`, `deliverables/`).

## 11. Тесты и сборка

| Проверка | Результат |
| --- | --- |
| `npm test` | 594 passed, 0 failed, 1 skipped (595 tests) |
| `npm run test --workspace @mig-studio/frontend` | 12 файлов, 62 теста — пройдены |
| `npm run typecheck` | 9 workspace — пройдено |
| `npm run build` | 9 workspace — пройдено |
| `npm run check:deps` | 11 проверок, 0 провалов |
| `scripts/verify-miron-gera-art.py` | пройдена |

Отдельно зафиксирован один нестабильный тест `tests/integration-probe-async.test.mjs` («refresh интеграций идёт параллельно»): при полной нагрузке он один раз упал по таймауту 163 мс, в изолированном запуске и при повторном полном прогоне проходит. Тест не связан с изменениями этого цикла.
