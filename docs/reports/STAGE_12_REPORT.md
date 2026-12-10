# Stage 12 Report - First Episode Pipeline: реальный производственный срез

Дата: 2026-12-10

## Что реализовано

Этап 12 закрывает первый производственный срез: студия не только описывает сцену,
но и собирает из неё настоящий MP4 1920×1080 (16:9) с изображением, анимацией и
локальным звуком. Фиктивных и демонстрационных заглушек на выходе нет.

### Производственный домен (`apps/backend/src/modules/production`)

- **Композиция сцены** — структурированный документ (слои, реплики, тайминги,
  шаблоны анимации), который хранится в `scenes.metadata_json` под зарезервированным
  ключом `composition`. Доступ скрыт за портом `CompositionRepository`
  (`composition-repository.ts` — порт, `composition-repository.drizzle.ts` —
  реализация). Схема БД не менялась: 22 таблицы, миграция `0000_foundation`
  не редактировалась.
- **Доменные правила композиции** (`production-service.ts`): слой персонажа
  ссылается на персонажа сцены и ровно на один источник (утверждённая каноническая
  версия либо обычный ассет); фон и предмет ссылаются на ассет того же проекта;
  реплика ссылается на утверждённую голосовую модель и на аудио-ассет с
  `audio/*`-mime; файл материала обязан существовать в хранилище.
- **Локальный голос** (`voice-generation.ts`): Piper через Python-сборку
  (`python -m piper`), затем Piper CLI, затем системный SAPI (`System.Speech`).
  Доступность проверяется фактически (импорт пакета `piper`, `--help`, число
  системных голосов), а не по записи в базе. Процесс Piper запускается с
  `PYTHONUTF8=1`/`PYTHONIOENCODING=utf-8`, SAPI получает текст по stdin в UTF-8.
  Ненулевой код возврата, отсутствие файла и пустой WAV — отказ
  `TTS_GENERATION_FAILED`. Результат публикуется обычным ассетом категории `audio`
  через Asset Manager и пишется в композицию с измеренной длительностью.
- **Снимок рендера** (`render-snapshot.ts`): backend собирает иммутабельный
  документ в `jobs.input_json` — абсолютные пути материалов внутри storage root,
  размещение слоёв, шаблоны анимации, тайминги реплик, растр профиля выдачи,
  частоту кадров из `production_settings` и длительность сцены. Длительность
  реплики измеряется по самому файлу (заголовок WAV, иначе `ffprobe`), поэтому
  ручной импорт аудио не требует от клиента знать длительность.
- **Постановка рендера**: `POST /scenes/:sceneId/render` проверяет доступность
  FFmpeg (кэш 60 секунд) и ставит задачу `render_scene` со снимком. Клиент не
  может подменить снимок: публичный `POST /jobs` с типом `render_scene` и
  зарезервированными production-ключами отклоняется (`DOMAIN_VALIDATION_FAILED`);
  внутренний `enqueueProductionRender` доступен только модулю `production`.
- **Маршруты**: `GET/PUT /api/v1/scenes/:sceneId/composition`,
  `POST /api/v1/scenes/:sceneId/dialogue/:lineId/voice`,
  `POST /api/v1/scenes/:sceneId/render`, `GET /api/v1/production/engines`.

### Сборка кадра (`workers/media-worker/src/render-scene.ts`)

- FFmpeg собирает кадр из настоящих файлов: основа — фон либо сплошной цвет,
  слои — `overlay` с выражениями позиции по времени (`idle`, `talking`,
  `gesture_wave`, `gesture_point`, `gesture_nod` дают настоящее движение),
  окно показа слоя — `enable='between(t,start,end)'`, звук — `adelay` + `amix`
  из реплик (при отсутствии реплик — тишина).
- Кодек: H.264 (`libx264`), `yuv420p`, AAC 192 кбит/с, 48 кГц, `+faststart`.
- Номер входа FFmpeg считается по количеству `-i`, а не по длине массива
  аргументов: в массиве лежат и флаги, и они не увеличивают номер входа.
- Готовый файл проверяется `ffprobe` (разрешение, видеопоток, аудиопоток,
  длительность с допуском 750 мс) в файле `scene.partial.mp4` и только потом
  переименовывается в `scene.mp4`: оборванный или пустой кадр результатом не
  считается.
- Worker повторно проверяет, что каждый путь снимка абсолютен, существует и
  лежит внутри storage root (ADR-048), и останавливает активный процесс FFmpeg
  при отмене задачи.

### Интерфейс (`apps/frontend/src/modules/episodes/SceneComposer.vue`)

Блок «Постановка сцены» на существующей странице эпизода: слои (фон, персонаж,
предмет) с позицией, масштабом, порядком наложения и шаблоном анимации; реплики
с персонажем, текстом, голосом, кнопкой «Озвучить» и ручной привязкой
импортированного аудио; панель рендера с длительностью, запуском, прогрессом
задачи, просмотром MP4 в `<video>` и скачиванием файла. Навигация не менялась.

Правила, которые интерфейс не даёт обойти: слой персонажа требует ровно один
источник, в списках только `approved`-версии выбранного персонажа и только
`approved` + `available` голосовые модели, композиция сохраняется перед рендером,
блок показывает фактическую доступность движков.

### Прочее

- **Защита зарезервированного ключа**: общий `PATCH /scenes/:sceneId` не принимает
  `composition`; обычные метаданные сцены композицию не стирают.
- **HTTP Range** (`apps/backend/src/http/file-response.ts`): результат задачи и
  содержимое ассетов отдаются с поддержкой `206 Partial Content`, чтобы браузер
  мог начать воспроизведение до полной загрузки файла.
- **Поиск инструментов** (`packages/media-core/src/external-tools.ts`):
  `MIG_FFMPEG_PATH` → `MIG_PIPER_PATH` → локальный `tools/` (вложенные
  дистрибутивы, глубина поиска 4) → `PATH`; каталог с именем инструмента
  (`tools/piper`) исполняемым файлом не считается. Тот же резолвер
  (`resolveVoiceModelPath`) используют Integration Registry, каталог voice-моделей
  и синтез: UI показывает фактическую доступность того же инструмента, которым
  пользуется рендер.
- **Resource guard**: пороги настраиваются окружением
  (`MIG_MIN_FREE_DISK_BYTES`, `MIG_MIN_FREE_MEMORY_BYTES`), тяжёлые задачи
  выполняются последовательно (concurrency = 1).

Механизмы Stage 1—11 не дублируются: Asset Manager и Canonical Workflow остаются
единственным источником материалов, Job Manager и Worker Protocol — единственным
способом исполнения тяжёлой работы, карантин, manifest и checksum — единственным
способом удаления и проверки файлов.

## Новые коды ошибок

| Код | HTTP | Когда |
|---|---:|---|
| `SCENE_COMPOSITION_INVALID` | 422 | композиция нарушает доменные правила или неполна для рендера |
| `TTS_ENGINE_UNAVAILABLE` | 409 | ни один локальный синтезатор речи не доступен |
| `TTS_GENERATION_FAILED` | 500 | синтезатор завершился с ошибкой или создал пустой звук |
| `RENDER_ENGINE_UNAVAILABLE` | 409 | FFmpeg не найден или не запускается |
| `RENDER_SCENE_EMPTY` | 422 | в сцене нет слоёв |
| `RENDER_SCENE_FAILED` | 500 | сборка кадра не удалась или результат не прошёл проверку |

Реестр — `packages/contracts/src/errors.ts`; таблица `docs/ARCHITECTURE.md` §6.3
синхронизирована в одном изменении.

## Приёмка этапа

| # | Критерий | Реализация | Проверка | Статус |
|---:|---|---|---|---|
| 1 | На выходе рендера настоящий MP4 1920×1080, 16:9 | `workers/media-worker/src/render-scene.ts` | `tests/stage12-production-pipeline.test.mjs` (`ffprobe`: разрешение, `h264`, `aac`) | закрыт |
| 2 | В кадре есть изображение и анимация | `overlay` с выражениями по времени | тот же тест (сравнение извлечённых кадров) | закрыт |
| 3 | В кадре есть звук | `adelay` + `amix` | тот же тест (аудиопоток `ffprobe`) | закрыт |
| 4 | Голос локальный, фиктивного звука нет | `voice-generation.ts` | `tests/stage12-production-pipeline.test.mjs` (Piper WAV + измеренная длительность) | закрыт |
| 5 | Ручной импорт аудио работает без TTS | `render-snapshot.ts` (измерение по файлу) | `tests/stage12-composition.test.mjs`, `tests/e2e/production.spec.ts` | закрыт |
| 6 | Материалы только из Asset Manager и Canonical Workflow | `production-service.ts` | `tests/stage12-composition.test.mjs` (чужой проект, неутверждённая версия) | закрыт |
| 7 | Клиент не может подменить снимок рендера | `job-service.enqueue` / `enqueueProductionRender` | `tests/stage12-composition.test.mjs` | закрыт |
| 8 | Ключ `composition` защищён от общего PATCH | `scene-service.ts` | `tests/stage12-composition.test.mjs` | закрыт |
| 9 | Пути материалов внутри storage root | `render-snapshot.ts` + `assertPathsAreInsideStorage` | `tests/stage12-composition.test.mjs`, код worker'а | закрыт |
| 10 | Повторный рендер не портит предыдущий результат | штатная публикация по `job_id` | `tests/stage12-production-pipeline.test.mjs` | закрыт |
| 11 | Результат отдаётся с HTTP Range | `apps/backend/src/http/file-response.ts` | `tests/stage12-production-pipeline.test.mjs` (206) | закрыт |
| 12 | Registry показывает фактическую доступность | `GET /api/v1/production/engines` | `tests/stage12-composition.test.mjs` | закрыт |
| 13 | Отсутствие FFmpeg не ломает студию | `isFfmpegAvailable` + `RENDER_ENGINE_UNAVAILABLE` | `tests/stage12-composition.test.mjs`, `tests/backend-lifecycle.test.mjs` | закрыт |
| 14 | Интерфейс ведёт постановку до готового MP4 | `SceneComposer.vue` | `tests/e2e/production.spec.ts` | закрыт |

Итого: 14 из 14 критериев имеют реализацию и проверяемую проверку.

## Результаты проверок

| Команда | Результат |
|---|---|
| `npm test` | 322 pass / 0 fail / 1 skipped (323; пропущено создание символической ссылки — запрещено политикой Windows) |
| `npm test --workspace @mig-studio/frontend` | 17/17 |
| `npm run typecheck` | 9/9 workspace |
| `npm run build` | 9/9 workspace |
| `npm run check:deps` | 11/11 |
| `npm run check:sqlite` | 17/17 |
| `npm run check:offline` | 6/6 |
| `npm audit` | 0 уязвимостей |
| `npm run test:e2e` | 15/15 (включая browser E2E производства) |

Новые тесты: `tests/stage12-composition.test.mjs` (8 сценариев),
`tests/stage12-production-pipeline.test.mjs` (3 сценария),
`tests/e2e/production.spec.ts` (1 браузерный сценарий),
`tests/lib/png.mjs` и `tests/lib/production-harness.mjs` (настоящие PNG/WAV и
проверка медиа через `ffprobe`).

## Release-гейты `docs/ROADMAP.md` §12

| Гейт | Результат |
|---|---|
| нет критических failing test | `npm test` — 322 pass / 0 fail / 1 skipped |
| build/typecheck проходит | `npm run typecheck` 9/9, `npm run build` 9/9 |
| startup не требует сети или optional tool | `tests/backend-lifecycle.test.mjs`, `tests/stage12-composition.test.mjs` |
| canonical file не изменяется обычным API | `tests/backend-canonical.test.mjs`, `tests/stage12-composition.test.mjs` |
| абсолютный path/stack trace не попадают в UI | `tests/backend-error-and-logging.test.mjs` |
| тяжёлый процесс не стартует вместе с backend | `modules/jobs`, `tests/stage11-resource-guard.test.mjs` |
| документация соответствует реализации | этот отчёт, `docs/specs/archives/022-stage-12-first-episode-pipeline.md`, `README.md` |
| lockfile воспроизводит установку | `npm run check:offline` — 6/6, `npm run check:deps` — 11/11 |
| платная лицензия не требуется | Remotion не в root dependency set; локальные инструменты не встраиваются |
| Remotion не стал обязательной зависимостью | `npm run check:deps` (TC-03-05/06) |
| технические параметры не вернулись в Bible | `tests/backend-bible.test.mjs` |
| импорт потоковый и с лимитами | `tests/backend-assets.test.mjs` |
| root `npm ci` не ставит Remotion/React | `npm run check:offline` |
| perimeter проверяет Host/Origin/custom header, слушает только `127.0.0.1` | `tests/backend-perimeter.test.mjs`, `tests/e2e/perimeter.spec.ts` |
| межпроектные связи запрещены | `packages/database/tests/referential-integrity.test.mjs` |
| approval атомарен, порядок archive/approve сохранён | `tests/backend-canonical.test.mjs` |
| удаление идёт через карантин, журнал и манифест | `tests/backend-quarantine.test.mjs` |
| публикация принадлежит backend, устаревшая попытка отклоняется | `tests/backend-job-fencing.test.mjs`, `tests/backend-job-publication.test.mjs` |
| master-холст не настраивается, роли связаны с соотношением | `tests/backend-projects.test.mjs` |
| карантин не безвозвратная корзина | `tests/backend-quarantine.test.mjs` |
| удаление сцены не теряет результаты и audit logs | `tests/backend-episodes-scenes.test.mjs` |
| рендер вернул фиктивный или пустой файл | `tests/stage12-production-pipeline.test.mjs` (проверка `ffprobe` до публикации) |
| клиент может подменить снимок production render | `tests/stage12-composition.test.mjs` |
| общий PATCH сцены принимает зарезервированный ключ `composition` | `tests/stage12-composition.test.mjs` |

Нарушенных гейтов нет.

## API и UI

Новые маршруты: `GET/PUT /api/v1/scenes/:sceneId/composition`,
`POST /api/v1/scenes/:sceneId/dialogue/:lineId/voice`,
`POST /api/v1/scenes/:sceneId/render`, `GET /api/v1/production/engines`.
Существующие маршруты не меняли семантику, кроме защиты ключа `composition` в
`PATCH /scenes/:sceneId` и отдачи файлов с поддержкой HTTP Range.

Новый блок интерфейса «Постановка сцены» живёт на существующей странице эпизода:
навигация студии не менялась.

## Ограничения

- Кадр собирается из статичных изображений и шаблонных анимаций: это 2D-конвейер
  первого эпизода, а не профессиональный видеоредактор.
- Тайминг реплик задаётся пользователем; автоматической расстановки по длительности
  речи нет.
- Piper для русского языка требует Python-сборку `piper-tts`: CLI-сборка
  `piper.exe` не понимает многосимвольные фонемы русских моделей и падает.
  Студия показывает это фактически, а не делает вид, что голос готов.
- SAPI зависит от установленных системных голосов Windows; на машине без русского
  системного голоса озвучка доступна только через Piper или ручной импорт.
- FFmpeg не встраивается в приложение: без него студия работает, но постановка
  рендера отклоняется с `RENDER_ENGINE_UNAVAILABLE`.
- Частота кадров берётся из `production_settings` проекта (по умолчанию `24`);
  в черновике спецификации было `25` — расхождение исправлено.
- Remotion остаётся неподключённым опциональным адаптером; episode assembly,
  OpenToonz round-trip, 9:16 secondary output, preview render 1280×720 и render
  provenance остаются в Roadmap «Animation and Render».

## Открытые вопросы владельцу

1. Штатное размещение локальных инструментов (FFmpeg, Piper, voice-модели) в
   поставке студии: сейчас они лежат в `tools/` вне репозитория и устанавливаются
   владельцем вручную.
2. Политика распространения голосовых моделей и их лицензий для готовых эпизодов.
3. Нужен ли адаптер `assemble_episode` на текущем стеке FFmpeg или сборка эпизода
   остаётся в Roadmap «Animation and Render» вместе с Remotion-композициями.
4. Перенесённые с этапа 7: срок хранения и квота карантина (ADR-046); этап
   Roadmap для экспорта проекта (часть TC-10-07).

## Артефакты

- `apps/backend/src/modules/production/`: `production-service.ts`,
  `production-routes.ts`, `composition-repository.ts`,
  `composition-repository.drizzle.ts`, `voice-generation.ts`, `render-snapshot.ts`,
  `index.ts`.
- `apps/backend/src/http/file-response.ts`; `packages/contracts/src/production.ts`;
  `packages/media-core/src/external-tools.ts`;
  `workers/media-worker/src/render-scene.ts`;
  `apps/frontend/src/modules/episodes/SceneComposer.vue`.
- `tests/stage12-composition.test.mjs`, `tests/stage12-production-pipeline.test.mjs`,
  `tests/e2e/production.spec.ts`, `tests/lib/png.mjs`,
  `tests/lib/production-harness.mjs`.
- `docs/specs/archives/022-stage-12-first-episode-pipeline.md`,
  `docs/ARCHITECTURE.md` §6.2/§6.3/§10.6/§11.3/§17,
  `docs/IMPLEMENTATION_PLAN.md` §7.14, `docs/ROADMAP.md` §5.10/§9/§12,
  `docs/RISKS.md` (R-84…R-88), `README.md`.
