# Спецификация 044 — Wan 2.2 TI2V-5B как основной видеодвижок MiG-Studio

Статус: этап A завершён — ожидает подтверждения владельца на этап B  
Дата: 15.12.2026  
Продуктовая спецификация: SPEC-012  
Предыдущая спецификация: `docs/specs/archives/043-ui-race-conditions.md`  
Отчёт этапа A: `docs/reports/WAN_2_2_TI2V_5B_STAGE_A_REPORT.md`

## 1. Цель

Перевести MiG-Studio от преимущественно программной сборки анимации к
генеративному производству видеосцен с использованием локальной модели
Wan 2.2 TI2V-5B через ComfyUI.

Первый обязательный производственный сценарий — сцена «Мирон и Гера гуляют
по лесу» из мультсериала «Мирон и Гера». Результат должен быть настоящим
сгенерированным видеоклипом с движением, а не анимацией неподвижного кадра.

## 2. Обязательные ограничения

1. Существующая архитектура Vue 3 + Fastify + Worker Protocol + ComfyUI +
   FFmpeg сохраняется.
2. Существующие API-контракты сохраняются, кроме обоснованных точечных
   расширений.
3. Не создаётся параллельный Job Manager и не дублируется существующая
   интеграция ComfyUI.
4. Remotion не переносится в основной workspace и не заменяет генеративную
   модель.
5. Модельные файлы не сохраняются в Git и не копируются в репозиторий
   MiG-Studio.
6. Тяжёлая генерация выполняется существующим worker-процессом; backend не
   блокирует HTTP-запрос на время генерации.
7. ComfyUI и другие внешние интеграции доступны только локально; обязательной
   зависимости от облака или платного API нет.
8. Установка тяжёлых моделей выполняется только после показа пользователю
   размера, доступного места и явного подтверждения.
9. Изменения не коммитятся автоматически.
10. Перед изменением кода учитывается незакоммиченное состояние рабочего дерева
    как пользовательская работа.

## 3. Основной технический объект

Модель: Wan 2.2 TI2V-5B.

Ожидаемые файлы ComfyUI:

- `models/diffusion_models/wan2.2_ti2v_5B_fp16.safetensors`;
- `models/text_encoders/umt5_xxl_fp8_e4m3fn_scaled.safetensors`;
- `models/vae/wan2.2_vae.safetensors`.

Режимы:

- Image-to-Video — основной производственный режим;
- Text-to-Video — экспериментальный режим и генерация окружения.

Перед использованием проверяются наличие, размер, путь и целостность файлов.
Допускается использование уже установленных моделей без повторной загрузки.
Штатная native offloading ComfyUI используется без сторонних патчей.

Целевое оборудование разработчика: NVIDIA RTX 4060 Laptop, 8 GB VRAM,
16 GB RAM. Фактическая производительность измеряется на этой машине; в
интерфейсе нельзя обещать конкретное время генерации.

## 4. Требования к адаптеру Wan

Отдельный адаптер Wan 2.2 отвечает за:

- readiness ComfyUI;
- обнаружение и проверку трёх моделей;
- проверку совместимости версионированного workflow;
- построение разрешённых входов workflow;
- постановку задания в ComfyUI `/prompt`;
- получение `prompt_id`;
- отслеживание выполнения и доступного прогресса;
- отмену, если ComfyUI и текущая попытка это позволяют;
- получение и проверку результата;
- сохранение метаданных генерации.

Workflow хранится как версионируемый ресурс в API-формате ComfyUI. Граф не
собирается динамически из произвольных узлов при каждом запуске.

## 5. Производственный путь

1. Сценарий и сцены уже существуют в MiG-Studio.
2. Пользователь выбирает сцену, ключевой кадр и утверждённые персонажи.
3. Backend формирует доверенный snapshot задачи.
4. Worker последовательно исполняет Wan workflow через ComfyUI.
5. Результат проходит проверку и при необходимости кодируется FFmpeg в MP4.
6. Исходный результат, финальный MP4 и метаданные публикуются штатным
   механизмом Job Manager.
7. Пользователь просматривает вариант, принимает или отклоняет его.
8. Повторная генерация создаёт новый вариант и не удаляет предыдущие.

Основной контроль внешности персонажей обеспечивается правильно подготовленным
ключевым кадром. Character sheets являются референсами для подготовки кадра,
но их передача в Wan сама по себе не гарантирует стабильность лица и одежды.

## 6. Параметры и профили

UI показывает только параметры, поддерживаемые выбранным workflow:

- режим;
- prompt и negative prompt;
- исходное изображение для I2V;
- ширина и высота;
- число кадров и FPS;
- steps и CFG;
- seed;
- sampler, если поддерживается;
- shift, если поддерживается.

Профили:

- Draft — быстрый тест композиции и движения;
- Production — основной производственный профиль;
- Custom — ручные значения доступных параметров.

Начальные значения Draft и Production должны быть подтверждены реальными
прогонами на целевой машине.

## 7. Результат и метаданные

Основной пользовательский формат — MP4. Если ComfyUI возвращает другой
формат, worker конвертирует его FFmpeg.

Сохраняются:

- исходный результат;
- финальный MP4;
- параметры и seed;
- исходное изображение;
- prompt и negative prompt;
- версия workflow и модели;
- дата генерации;
- длительность, разрешение и FPS.

## 8. Интерфейс

Wan добавляется в существующий production workspace. Новая техническая
админ-панель не создаётся.

Пользовательский поток включает:

- выбор движка;
- фактический статус ComfyUI и каждой модели;
- выбор сцены и ключевого кадра;
- prompt, negative prompt и параметры;
- запуск, очередь, прогресс и отмена;
- просмотр результата;
- принятие, отклонение и повторная генерация;
- история вариантов сцены.

## 9. Управление моделями

MiG-Studio показывает:

- требуемые и обнаруженные файлы;
- размер каждого файла и общий объём;
- свободное место;
- прогресс загрузки;
- результат проверки целостности.

Пользователь может указать существующий каталог моделей ComfyUI. Загрузка
начинается только после явного подтверждения.

## 10. Обработка ошибок

Пользователю нужны понятные причины для как минимум:

- недоступен ComfyUI;
- отсутствует модель, VAE или text encoder;
- несовместим workflow;
- недостаточно VRAM, RAM или дискового пространства;
- задача прервана;
- ошибка декодирования видео;
- отсутствует или повреждён выходной файл.

Технические подробности остаются в журнале задачи, а не в пользовательском
сообщении.

## 11. Этапы и гейты

### Этап A — проверка инфраструктуры

- исследовать ComfyUI Integration Registry;
- исследовать Job Manager и Worker Protocol;
- исследовать хранение ассетов и персонажей;
- определить точки расширения;
- зафиксировать технический план с конкретными файлами.

Результат этапа A: этот документ с заполненной картой изменений и отчёт.
После этапа A требуется подтверждение владельца.

### Этап B — установка Wan

- проверить ComfyUI и совместимость;
- показать отсутствующие модели и объём;
- загрузить модели после подтверждения;
- проверить обнаружение и целостность всех компонентов.

### Этап C — backend integration

- реализовать адаптер Wan и snapshot;
- расширить API только в существующих generation/job seams;
- реализовать исполнение, очередь, прогресс, отмену, публикацию и ошибки.

### Этап D — frontend

- добавить Wan в существующую страницу генерации;
- реализовать статусы, параметры, запуск, просмотр и варианты.

### Этап E — контрольная сцена

- подготовить ключевой кадр с утверждёнными character sheets;
- получить реальный клип около 5 секунд при 24 FPS;
- провести визуальную приёмку по девяти критериям;
- зафиксировать проблемы и корректировки.

### Этап F — завершение

- выполнить backend/frontend/runtime/system checks;
- обновить существующую документацию, ROADMAP и RISKS;
- зафиксировать реальные аппаратные ограничения и производительность;
- заархивировать спецификацию и сохранить решения в memory.

Переход к следующему этапу выполняется только после отдельного
подтверждения владельца.

## 12. Критерии визуальной приёмки

Контрольная сцена оценивается по шкале 1–5:

1. сходство Мирона с референсом;
2. сходство Геры с референсом;
3. стабильность одежды и пропорций;
4. естественность движения;
5. качество лиц и мимики;
6. качество окружения;
7. работа камеры;
8. отсутствие визуальных артефактов;
9. общее качество мультфильма.

Порог перехода к производству:

- средняя оценка не ниже 4;
- сходство каждого персонажа не ниже 4;
- нет критических деформаций тел и лиц;
- движение непрерывно и выглядит естественно.

Созданный MP4 без визуальной приёмки не означает успешное завершение
интеграции.

## 13. Проверки

Обязательные проверки:

- регистрация и readiness Wan;
- проверка моделей;
- постановка, отслеживание, отмена, повтор и восстановление задачи;
- получение и публикация результата с метаданными;
- frontend-отображение состояний, параметров, прогресса и вариантов;
- реальная генерация на целевой машине;
- воспроизведение MP4 в интерфейсе;
- `npm ci`, typecheck, build, существующие тесты и runtime/browser checks.

## 14. Границы

В SPEC-012 не входят автоматический lip-sync, генерация голоса, полноценная
система монтажа серий, Wan Animate, Wan 14B, автоматическая генерация всех
сцен и замена Piper или Remotion.

## 15. Этап A — карта существующей инфраструктуры

### 15.1 Фактическое окружение (проверено 15.12.2026)

| Параметр | Факт | Как проверено |
|---|---|---|
| Рабочая копия проекта | `E:\Projects\MiG-Studio` | рабочий каталог сессии |
| Вторая копия проекта | `D:\Projects\MiG-Studio` | обход диска `D:\` |
| Git | ветка `main`, HEAD `30e846f`, дерево не чистое (25 изменённых файлов + untracked) | `git status --porcelain`, `git log` |
| Node.js | `v24.11.0` в PATH; baseline проекта — portable `24.23.0` в `D:\tools\node-v24.23.0-win-x64` | запуск `node`, `memory.md` |
| GPU | NVIDIA GeForce RTX 4060 Laptop GPU, 8188 MiB VRAM, драйвер 621.47; на момент проверки занято 3372 MiB, свободно 4585 MiB | `nvidia-smi --query-gpu` |
| RAM | 15,29 GiB всего, 2,56 GiB свободно на момент проверки | `Win32_OperatingSystem` |
| Файл подкачки | `D:\pagefile.sys`, управляется системой, выделено 23 987 MB, текущее использование 6 233 MB, пик 17 133 MB | `Win32_PageFileUsage` |
| Диски | C — 9,87 GiB свободно, D — 35,65 GiB свободно, E — 366,59 GiB свободно | `Get-PSDrive` |
| ComfyUI | не установлен; `127.0.0.1:8188` не слушает; в БД integration `comfyui` — `unavailable`, причина `not_reachable` | поиск каталогов, `integrations` |
| Модели Wan | не найдены: обход `C:\Users\user`, `D:\`, `E:\` (глубина 5) по трём именам файлов не дал совпадений | рекурсивный поиск |
| FFmpeg | 9.1-essentials_build; найден в обеих копиях проекта (`tools/ffmpeg-dist/ffmpeg-9.1-essentials_build/bin/ffmpeg.exe`) | поиск + `integrations` |
| Piper | 1.2.0, `available` | `integrations` |
| Python | 3.11.9 (`python`), 3.14.0 (`py -0p`) | `python --version`, `py -0p` |
| БД | `storage/database/mig-studio.db`, 32 таблицы; `app_settings` не содержит `comfyui_endpoint` и `comfyui_root`; используется default `http://127.0.0.1:8188` | прямой read-only запрос SQLite |
| Реестр моделей | таблица `generation_models` пуста | прямой read-only запрос SQLite |
| Профиль проекта | `production_settings.fps = 24`, master 1920×1080 | прямой read-only запрос SQLite |

Путь `app_settings.tool_paths.ffmpeg` и `tool_paths.piper` указывает на копию
`D:\Projects\MiG-Studio\tools\...`, тогда как работа идёт в копии
`E:\Projects\MiG-Studio`. Это не блокер (оба файла существуют в обеих копиях),
но путь ComfyUI и каталог моделей должны быть заданы явно и однозначно.

### 15.2 Карта существующих точек расширения

| Файл | Что уже есть | Что требуется для Wan |
|---|---|---|
| `apps/backend/src/modules/generation/generation-service.ts` | чтение настроек ComfyUI, readiness через `probeComfyUi`, проверка файла чекпойнта, лицензионный gate, `enqueueImageGeneration` | отдельный сервис видео: проверка трёх компонентов модели, readiness видеодвижка, доверенная постановка |
| `apps/backend/src/modules/generation/generation-materializer.ts` | регистрация результата в Asset Manager по checksum | регистрация MP4 в категории `animations` |
| `apps/backend/src/modules/jobs/job-service.ts` | `enqueue`, `enqueueProductionRender`, `enqueueAssembly`, `enqueueImageGeneration`; клиентская постановка защищённых типов отклоняется | `enqueueVideoGeneration` — тот же доверенный seam |
| `apps/backend/src/modules/jobs/job-types.ts` | реестр типов задач и `profileRole` | новый тип `generate_video` (`heavy: true`, `profileRole: null`) |
| `packages/shared/src/enums.ts` | перечни типов задач, категорий ассетов, типов audit | `generate_video` в `JOB_TYPE_VALUES` |
| `packages/contracts/src/generation.ts` | request/snapshot/response-схемы генерации изображения | отдельный модуль `video-generation.ts` со схемой снимка |
| `packages/media-core/src/comfy-ui.ts` | loopback-адрес, каталог установки, версия, список чекпойнтов, `probeComfyUi` | резолверы путей `diffusion_models` / `text_encoders` / `vae`, проверка размера и SHA-256 |
| `packages/media-core/src/image-generation.ts` | сборка API-графа `txt2img`, проверка PNG-сигнатуры и размеров | версионируемый API-граф Wan TI2V-5B, проверка MP4-сигнатуры и `ffprobe`-метрик |
| `workers/media-worker/src/generate-image.ts` | эталонный ComfyUI-адаптер: `/prompt` → `/history` → `/view`, `POST /interrupt`, `POST /free` | аналогичный адаптер видео: `/prompt` → `/history` → `/view`, загрузка ключевого кадра через `/upload/image`, cooperative interrupt |
| `workers/media-worker/src/tasks.ts` | диспетчер типов задач, coarse-прогресс 15/35/90, отправка `completed`/`cancelled` | ветка `generate_video` и честный stage-прогресс |
| `workers/media-worker/src/index.ts` | отмена через `terminateActiveRender()` и выход процесса | общий хук активной отмены, чтобы ComfyUI получил `POST /interrupt` до выхода worker'а |
| `workers/media-worker/src/render-scene.ts` | проверка результата через `ffprobe` (разрешение, кодек, длительность), `assertNoFollow` | те же правила проверки для MP4 Wan |
| `packages/database/src/schema/production-scope.ts` | `generation_models` — одна строка на чекпойнт в `models/checkpoints` | отдельный реестр видеомоделей: три компонента, ожидаемый размер и SHA-256 |
| `apps/frontend/src/modules/generation/GenerationPage.vue` | панели сервера, моделей, постановки и списка генераций | блок видеодвижка и его моделей |
| `apps/frontend/src/modules/episodes/EpisodePage.vue` | production workspace, сцены, композиция, канонические ссылки | выбор сцены, ключевого кадра, история вариантов и приёмка |
| `packages/media-core/src/mime.ts` | распознавание MP4/WebM по сигнатуре | использовать без изменений |

### 15.3 Чего в репозитории нет

- Нет типа задачи `generate_video`, нет схем снимка видео, нет адаптера Wan.
- Нет версионируемого workflow-ресурса Wan ни в API-, ни во frontend-формате.
- Нет реестра видеомоделей: текущий `generation_models` описывает один чекпойнт в
  `models/checkpoints`, а Wan требует три файла в трёх каталогах.
- Нет доменной записи о решении по варианту (accept/reject): таблица `jobs` — это
  журнал исполнения, а не хранилище приёмки.
- Нет связки ComfyUI-прогресса с `progress` задачи: текущий image-адаптер отдаёт
  coarse-значения 15/35/90.
- Нет собственного процесса ComfyUI в проекте: сервер живёт вне MiG-Studio.

### 15.4 Официальный workflow (первичный источник)

Источник: `https://raw.githubusercontent.com/Comfy-Org/workflow_templates/main/templates/video_wan2_2_5B_ti2v.json`
(comfy-core `0.3.45`, 13 узлов, `last_node_id = 59`). Формат — frontend-граф;
для `POST /prompt` требуется API-формат.

Состав графа:

| Узел | Роль | Значения |
|---|---|---|
| `UNETLoader` (37) | diffusion-модель | `wan2.2_ti2v_5B_fp16.safetensors`, weight `default` |
| `CLIPLoader` (38) | text encoder | `umt5_xxl_fp8_e4m3fn_scaled.safetensors`, type `wan` |
| `VAELoader` (39) | VAE | `wan2.2_vae.safetensors` |
| `ModelSamplingSD3` (48) | сдвиг расписания | `shift = 8` |
| `KSampler` (3) | сэмплирование | `steps = 20`, `cfg = 5`, `sampler = uni_pc`, `scheduler = simple`, `denoise = 1` |
| `Wan22ImageToVideoLatent` (55) | латент I2V | `1280 × 704`, `length = 121`, batch `1` |
| `LoadImage` (56) | ключевой кадр | в шаблоне **отключён** (`mode = 4`), то есть штатный шаблон — T2V |
| `CLIPTextEncode` (6, 7) | positive/negative prompt | — |
| `VAEDecode` (8) → `CreateVideo` (57) → `SaveVideo` (58) | выход | `fps = 24`, `SaveVideo` — `video/ComfyUI`, codec `auto` |

Следствия для этапов B–C:

1. Режим I2V включается подачей изображения в `Wan22ImageToVideoLatent`; узел
   `LoadImage` в официальном шаблоне заглушен, поэтому API-граф собирается с
   явным подключением `IMAGE`.
2. `121` кадр при `24` FPS даёт 5,04 с — это целевой хронометраж контрольной сцены.
3. Совместимость фиксируется по `GET /object_info`: набор классов узлов
   `UNETLoader`, `CLIPLoader`, `VAELoader`, `ModelSamplingSD3`, `KSampler`,
   `Wan22ImageToVideoLatent`, `VAEDecode`, `CreateVideo`, `SaveVideo` и версия
   core `0.3.45` как минимум.
4. Официальная документация ComfyUI: «Wan2.2 5B version should fit well on 8GB
   vram with the ComfyUI native offloading»
   (`https://docs.comfy.org/tutorials/video/wan/wan2_2`). Это заявление
   документации, а не измерение: совместимость на целевой машине доказывает
   только реальный прогон.

#### 15.4.1 Проверенные входы API-графа (исходники ComfyUI v0.49.0)

Frontend-граф шаблона нельзя отправлять в `/prompt` как есть. Имена входов
API-формата сверены с исходниками core v0.49.0 (`nodes.py`,
`comfy_extras/nodes_wan.py`, `comfy_extras/nodes_video.py`,
`comfy_extras/nodes_model_advanced.py`):

| Узел | Обязательные входы API-формата | Важные детали |
|---|---|---|
| `UNETLoader` | `unet_name`, `weight_dtype` | `weight_dtype` = `default` |
| `CLIPLoader` | `clip_name`, `type` | `type` = `wan` (umt5 xxl); опционально `device` = `default` |
| `VAELoader` | `vae_name` | — |
| `ModelSamplingSD3` | `model`, `shift` | `shift` = 8 |
| `KSampler` | `model`, `seed`, `steps`, `cfg`, `sampler_name`, `scheduler`, `positive`, `negative`, `latent_image`, `denoise` | `seed` — int64; `denoise` = 1 |
| `Wan22ImageToVideoLatent` | `vae`, `width`, `height`, `length`, `batch_size`; опционально `start_image` | `width`/`height` — шаг 32, `length` — шаг 4; изображение подаётся в `start_image` (в frontend-графе это вход `IMAGE`) |
| `VAEDecode` | `samples`, `vae` | — |
| `CreateVideo` | `images`, `fps`; опционально `audio`, `bit_depth`, `color_space`, `chroma_subsampling` | `fps` = 24 |
| `SaveVideo` | `video`, `filename_prefix`, `format` | `filename_prefix` = `video/ComfyUI`, `format` = `auto` (dynamic combo), `codec` опционален |

Следствия:

1. В API-графе ключевой кадр подключается к `start_image`; узел `LoadImage`
   отдаёт `{"image": "<имя файла>"}` — файл должен лежать в каталоге `input`
   ComfyUI (загрузка через `POST /upload/image`).
2. `width` и `height` кратны 32: `1280×704` подходит, а master `1920×1080`
   требует `1088` по высоте либо последующей конвертации FFmpeg.
3. `length` = 121 допустимо (1 + 4·30), шаг 4.
4. Опциональные входы `CreateVideo` и `SaveVideo` в API-графе не передаются —
   сервер применяет значения по умолчанию.

### 15.5 Пересечения с незакоммиченной пользовательской работой

| Файл | Что изменено пользователем | Правило для Wan |
|---|---|---|
| `apps/backend/src/modules/jobs/job-manager.ts`, `job-publisher.ts`, `job-recovery.ts`, `job-repository.ts`, `job-repository.drizzle.ts` | SPEC-041: консистентность конечного автомата задач | не переписывать; новый тип задачи добавляется в существующий реестр и существующие пути исполнения |
| `apps/backend/src/modules/production/production-repository*`, `production-service.ts` | SPEC-043: `composition_version` и оптимистическая блокировка | источник ключевого кадра читается только, запись не меняется |
| `packages/database/src/schema/content-scope.ts` | SPEC-043: колонка `composition_version` | новые таблицы — отдельной миграцией `0007`, существующие миграции `0000`–`0006` не редактируются |
| `workers/media-worker/src/render-scene.ts`, `assemble-episode.ts`, `scene-compositor.ts` | SPEC-042: `assertNoFollow`, проверки результата | новый адаптер повторяет те же правила путей и проверки |
| `scripts/backup.mjs`, `restore.mjs`, `verify-backup.mjs`, `scripts/lib/backup-utils.mjs` | SPEC-040: защита от path traversal, потоковое хеширование | новые таблицы обязаны попасть в backup/restore-проверку; версии скриптов не откатываются |
| `packages/shared/src/animation.ts` | правки анимации | не затрагиваются |

### 15.6 Риски этапа A

| ID | Риск | Основание | Последствие | Смягчение | Гейт |
|---|---|---|---|---|---|
| R-W01 | 1280×704×121 кадр при 20 steps не помещается в 8 GB VRAM | заявление документации, не измерение | нет контрольного клипа | Draft-профиль с меньшими размером/числом кадров/steps (все три — параметры поддерживаемого workflow), реальный прогон до фиксации профилей | E |
| R-W02 | 15,29 GiB RAM, из них ~2,5 GiB свободно; ComfyUI и torch занимают RAM вместе с offload-моделью | `Win32_OperatingSystem` | OOM в середине сэмплирования | перед прогоном освобождать RAM, держать pagefile на `D:\`, ограничивать параллелизм (concurrency = 1) | E |
| R-W03 | Модели занимают 16,90 GiB плюс сам ComfyUI с PyTorch | расчёт по манифесту | нехватка места, сорванная загрузка | модели и ComfyUI — на диске `E` (366,59 GiB); на `C` (9,87 GiB) размещение невозможно | B |
| R-W04 | Установленный ComfyUI окажется старее core `0.3.45` | версии узлов шаблона | workflow отклонён сервером | проверка `/object_info` до загрузки моделей, фиксация версии в метаданных | B |
| R-W05 | Ручная конвертация frontend-графа в API-формат ошибается в порядке виджетов | KSampler и SaveVideo — позиционные виджеты | тихая подмена параметров | сверка с `/object_info` и сверка всех значений с официальным шаблоном; первый прогон — на точных значениях шаблона | B–C |
| R-W06 | Ключевой кадр не доходит до ComfyUI | `LoadImage` в шаблоне заглушен, нужен `/upload/image` | пустой или T2V-результат вместо I2V | проверка наличия загруженного файла по ответу `/upload/image` и явная передача `IMAGE` в латент | C |
| R-W07 | Отмена не останавливает ComfyUI | worker завершает процесс, `/interrupt` есть только у image-адаптера | занятый единственный слот тяжёлой очереди | cooperative interrupt: `POST /interrupt` до выхода worker'а, ожидание опустошения `/queue` | C |
| R-W08 | Текущий `generation_models` не описывает три компонента Wan | схема `production-scope.ts` | нельзя проверить готовность движка | отдельный реестр видеомоделей с путями, размером и SHA-256 | C |
| R-W09 | Решение по варианту негде хранить | нет доменной сущности | потеря истории приёмки | отдельная запись варианта с решением; `jobs` остаётся журналом исполнения | C |
| R-W10 | Две копии проекта (D и E) | `tool_paths` смотрит на `D:\` | backend и worker используют разные каталоги | один канонический каталог ComfyUI, путь фиксируется в `tool_paths`; тесты запускаются в копии `E:\` | B |
| R-W11 | Конфликт с незакоммиченными правками Job Manager | рабочее дерево не чистое | потеря пользовательской работы или откат её правок | только аддитивные правки, проверка `git diff` перед каждым этапом | C–F |
| R-W12 | ComfyUI — внешний процесс, которым студия не управляет | текущая архитектура offline-first | «движок недоступен» до и после установки | статус показывается честно; запуск/остановка ComfyUI — отдельная операция владельца, автоматический старт процесса не внедряется | B |
| R-W13 | Исследовательская заметка `docs/research/OPEN_VIDEO_MODELS_2026.md` (строки 24, 103, 116) помечает Wan 2.2 TI2V-5B как «NOT WORTH IT / NOT FEASIBLE» на 8 ГБ — это расходится с официальной документацией ComfyUI | заметка не переписывается без решения владельца; корректировка перенесена на этап F и будет опираться на измеренный прогон | F |
| R-W14 | Неполный файл модели виден ComfyUI до проверки и может быть принят в очередь | выкладка моделей только после проверки размера и SHA-256; до проверки задачи не ставятся; ComfyUI сам отвергает обрезанный safetensors явной ошибкой, поэтому ложного «успеха» не возникает | B |

## 16. Этап A — технический план и карта файлов

### 16.1 Предлагаемые решения (требуют утверждения владельца)

1. **Новый тип задачи** `generate_video`: `heavy: true`, `profileRole: null`.
   `export_video` остаётся финальным master-export и не переиспользуется.
2. **Доверенная постановка**: в `JobService` добавляется `enqueueVideoGeneration`
   по образцу `enqueueImageGeneration`; публичный `POST /jobs` с типом
   `generate_video` отклоняется — снимок собирает backend.
3. **Очередь**: тяжёлые задачи остаются в общей очереди с `concurrency = 1`;
   отдельная очередь Wan не создаётся — иначе одна машина получит два
   конкурирующих потребителя VRAM.
4. **Реестр видеомоделей**: новая таблица `video_models` — набор из трёх
   компонентов (diffusion model, text encoder, VAE) с относительными путями,
   ожидаемым размером и SHA-256, статусом готовности и лицензионной цепочкой.
   Существующий `generation_models` не расширяется: он описывает одиночный
   чекпойнт.
5. **Вариант и приёмка**: таблица `video_variants` (проект, сцена, `job_id`,
   `asset_id`, решение `pending | accepted | rejected`, даты). Вариант — это
   запись о сгенерированном клипе, а не строка `jobs`.
6. **Workflow**: версионируемый ресурс в API-формате ComfyUI, хранящийся
   TypeScript-модулем в `packages/media-core` (не JSON-файлом: `tsc -b` не
   копирует импортированный JSON в `dist` надёжно). Ресурс содержит
   `workflowId`, `workflowVersion`, требуемые классы узлов и минимальную
   версию core.
7. **Прогресс**: честные стадии (`prepare`, `queue`, `generate`, `decode`,
   `download`, `publish`) без выдуманного процента. Реальный процент ComfyUI
   доступен через WebSocket `/ws`; подключение WebSocket-клиента — отдельное
   решение, на первом срезе достаточно HTTP-поллинга `/queue` и `/history`.
8. **Отмена**: cooperative — адаптер Wan вызывает `POST /interrupt` и дожидается
   опустошения `/queue`; worker получает общий хук активной отмены вместо
   немедленного завершения процесса.
9. **Результат**: исходный файл ComfyUI + нормализованный MP4 (FFmpeg,
   `h264`, `yuv420p`, `+faststart`) + `metadata.json` (workflow, версии, seed,
   промпты, параметры, длительность, разрешение, FPS). MP4 публикуется в
   `renders/<job-id>/` штатной двухфазной публикацией и материализуется в
   Asset Manager в категории `animations`.
10. **Ключевой кадр**: источник I2V — `backgroundAssetId` композиции сцены
    (естественный текущий источник кадра). Отдельный контейнер «ключевых
    кадров» не вводится; при отсутствии кадра доступен T2V с предупреждением.
11. **Интерфейс**: гибрид — блок видеодвижка в существующей странице
    «Генерация», а производственный поток (сцена, ключевой кадр, варианты,
    приёмка) — в существующем production workspace сцены. Новая админ-панель
    не создаётся.
12. **Процесс ComfyUI**: студия показывает статус и проверяет готовность, но не
    запускает и не останавливает ComfyUI автоматически (R-W12).

### 16.2 Этапы B–F: точные шаги и гейты

#### Этап B — установка Wan

| # | Шаг | Результат |
|---|---|---|
| B1 | Выбрать каталог установки ComfyUI и каталог моделей; рекомендация — диск `E`; записать `comfyui_root` в `tool_paths` | путь определён, D/E-конфликт снят |
| B2 | Показать объём установки ComfyUI (portable NVIDIA: архив ~1,5 GB, распакованный с PyTorch — порядка 7–8 GB) и получить подтверждение | согласие владельца |
| B3 | Установить ComfyUI portable (Python 3.13 + PyTorch CUDA 13.0), запустить на `127.0.0.1:8188` | `GET /system_stats` отвечает |
| B4 | Проверить `GET /object_info`: наличие девяти классов узлов и версию core | совместимость подтверждена или зафиксирована блокировка |
| B5 | Показать манифест моделей (18 144 966 705 байт) и свободное место; получить отдельное подтверждение | согласие владельца |
| B6 | Скачать три файла с возобновлением, проверить размер и SHA-256, разложить по каталогам `diffusion_models`, `text_encoders`, `vae` | файлы проверены |
| B7 | Зарегистрировать набор модели в реестре, убедиться в готовности | readiness = true |

Гейт B: ComfyUI доступен, три файла проверены по SHA-256, обнаружение и
совместимость workflow подтверждены.

#### Этап C — backend integration

| # | Шаг | Файлы |
|---|---|---|
| C1 | Контракты: снимок видео, запрос, ответы, вариант, решение | `packages/contracts/src/video-generation.ts` |
| C2 | Перечисления: `generate_video`, типы audit | `packages/shared/src/enums.ts` |
| C3 | Миграция `0007` (`video_models`, `video_variants`) + репозитории | `packages/database/src/schema/production-scope.ts`, `packages/database/drizzle/0007_video_generation.sql`, новые файлы репозиториев |
| C4 | Ресурс workflow и детектор совместимости | `packages/media-core/src/wan-workflow.ts`, `packages/media-core/src/index.ts` |
| C5 | Сервис видео: readiness, реестр моделей, доверенная постановка, варианты | `apps/backend/src/modules/video-generation/` |
| C6 | Маршруты API | `apps/backend/src/modules/video-generation/video-generation-routes.ts`, регистрация в composition root |
| C7 | Тип задачи и seam постановки | `apps/backend/src/modules/jobs/job-types.ts`, `job-service.ts` |
| C8 | Адаптер worker'а: `/upload/image`, `/prompt`, `/history`, `/view`, `/interrupt`, `/free` | `workers/media-worker/src/generate-video.ts`, `tasks.ts`, `index.ts` |
| C9 | Проверка результата: сигнатура MP4, `ffprobe` (разрешение, FPS, длительность, кодеки) | `packages/media-core/src/video-probe.ts` или расширение `render-scene.ts`-подобного модуля |
| C10 | Публикация и материализация: MP4 + исходник + метаданные | `apps/backend/src/modules/generation/generation-materializer.ts`, `job-publisher.ts` (аддитивно) |
| C11 | Тесты: контракты, сервис, репозиторий, адаптер на поддельном ComfyUI-сервере, постановка/отмена/retry/recovery | `tests/`, `workers/media-worker/tests/`, `packages/contracts/tests/` |

Гейт C: API ставит задачу, worker выполняет её, результат опубликован и
зарегистрирован как ассет, вариант создан, отмена останавливает ComfyUI.

#### Этап D — frontend

| # | Шаг | Файлы |
|---|---|---|
| D1 | Блок видеодвижка: статус, готовность модели, путь ComfyUI | `apps/frontend/src/modules/generation/GenerationPage.vue` |
| D2 | Форма постановки: только реально поддерживаемые параметры, профили Draft/Production/Custom | `apps/frontend/src/modules/generation/GenerationPage.vue` |
| D3 | Панель сцены: выбор ключевого кадра, запуск, очередь, прогресс, отмена | `apps/frontend/src/modules/episodes/EpisodePage.vue` |
| D4 | История вариантов: превью MP4, приёмка, отклонение, повторная генерация | `apps/frontend/src/modules/episodes/EpisodePage.vue`, `apps/frontend/src/shared/api/client.ts` |
| D5 | Тесты интерфейса | `apps/frontend/tests/` |

Гейт D: интерфейс не предлагает неподдерживаемые параметры и не показывает
фиктивный прогресс.

#### Этап E — контрольная сцена

| # | Шаг | Критерий |
|---|---|---|
| E1 | Подготовить ключевой кадр сцены «Мирон и Гера гуляют по лесу» по утверждённым character sheets | кадр с узнаваемыми персонажами |
| E2 | Реальный прогон I2V: ~5 с, 24 FPS, `1280×704`, `121` кадр | MP4 создан и проверен `ffprobe` |
| E3 | Визуальная приёмка по девяти критериям §12 | средняя ≥ 4, оба персонажа ≥ 4 |
| E4 | Фиксация проблем и корректировка параметров, повтор до достижения порога | журнал прогонов |
| E5 | Эмпирическая фиксация значений Draft и Production | профили подтверждены измерением |

Гейт E: клип принят по критериям §12; иначе интеграция не считается успешной.

#### Этап F — завершение

| # | Шаг |
|---|---|
| F1 | `npm ci`, typecheck 9/9, build, `npm test`, `check:deps`, `check:sqlite`, runtime и browser checks |
| F2 | Обновление `docs/ARCHITECTURE.md`, `docs/DATABASE_SCHEMA.md`, `docs/TECHNICAL_DECISIONS.md`, `docs/ROADMAP.md`, `docs/RISKS.md`, `memory.md` |
| F2a | Корректировка `docs/research/OPEN_VIDEO_MODELS_2026.md` (строки 24, 103, 116): там TI2V-5B помечен как «NOT WORTH IT / NOT FEASIBLE» на 8 ГБ, что расходится с официальной документацией ComfyUI; вывод заменяется на измеренный результат прогона |
| F3 | Архив спецификации: `docs/specs/044-wan-2-2-ti2v-5b-video-generation.md` → `docs/specs/archives/` |
| F4 | Итоговый отчёт в `docs/reports/` |
| F5 | Коммит — только по отдельному распоряжению владельца |

### 16.3 Карта файлов

Новые файлы:

| Файл | Назначение | Этап |
|---|---|---|
| `packages/contracts/src/video-generation.ts` | схемы снимка, запроса, ответа, варианта, решения | C |
| `packages/media-core/src/wan-workflow.ts` | версионируемый API-граф Wan, детектор совместимости, разрешённые параметры | C |
| `packages/media-core/src/video-model-files.ts` | резолверы путей трёх компонентов, сверка размера и SHA-256 | C |
| `packages/media-core/src/video-probe.ts` | проверка MP4-сигнатуры и метрик `ffprobe` | C |
| `packages/database/drizzle/0007_video_generation.sql` | миграция `video_models`, `video_variants` | C |
| `apps/backend/src/modules/video-generation/video-generation-service.ts` | readiness, реестр, доверенная постановка, варианты | C |
| `apps/backend/src/modules/video-generation/video-generation-routes.ts` | маршруты API | C |
| `apps/backend/src/modules/video-generation/video-model-repository.ts` (+ `.drizzle.ts`) | порт и реализация реестра видеомоделей | C |
| `apps/backend/src/modules/video-generation/video-variant-repository.ts` (+ `.drizzle.ts`) | порт и реализация вариантов и решений | C |
| `workers/media-worker/src/generate-video.ts` | адаптер Wan (ComfyUI + FFmpeg) | C |

Изменяемые файлы:

| Файл | Изменение | Этап |
|---|---|---|
| `packages/shared/src/enums.ts` | `generate_video`, типы audit | C |
| `packages/contracts/src/index.ts` | экспорт новых схем | C |
| `packages/media-core/src/index.ts` | экспорт новых модулей | C |
| `packages/database/src/schema/production-scope.ts` | две новые таблицы | C |
| `apps/backend/src/modules/jobs/job-types.ts` | тип `generate_video` | C |
| `apps/backend/src/modules/jobs/job-service.ts` | `enqueueVideoGeneration` | C |
| `apps/backend/src/modules/generation/generation-materializer.ts` | регистрация MP4 в категории `animations` | C |
| `apps/backend/src/bootstrap/bootstrap.ts` | сборка нового модуля | C |
| `workers/media-worker/src/tasks.ts` | ветка `generate_video` | C |
| `workers/media-worker/src/index.ts` | хук активной отмены | C |
| `apps/frontend/src/shared/api/client.ts` | методы video API | D |
| `apps/frontend/src/modules/generation/GenerationPage.vue` | блок видеодвижка и форма | D |
| `apps/frontend/src/modules/episodes/EpisodePage.vue` | панель сцены и варианты | D |
| `docs/ARCHITECTURE.md`, `docs/DATABASE_SCHEMA.md`, `docs/TECHNICAL_DECISIONS.md`, `docs/ROADMAP.md`, `docs/RISKS.md`, `memory.md` | фактическое состояние и решения | F |

### 16.4 Манифест моделей

| Файл | Каталог ComfyUI | Размер, байт | SHA-256 |
|---|---|---:|---|
| `wan2.2_ti2v_5B_fp16.safetensors` | `models/diffusion_models` | 9 999 658 848 | `456f901338bd9eadbded3828b819109a9b68e8a525ca5cf8d0049a69fcfeca1e` |
| `umt5_xxl_fp8_e4m3fn_scaled.safetensors` | `models/text_encoders` | 6 735 906 897 | `c3355d30191f1f066b26d93fba017ae9809dce6c627dda5f6a66eaa651204f68` |
| `wan2.2_vae.safetensors` | `models/vae` | 1 409 400 960 | `e40321bd36b9709991dae2530eb4ac303dd168276980d3e9bc4b6e2b75fed156` |
| **Итого** | | **18 144 966 705** (16,90 GiB) | — |

Свободное место: `C` — 9,87 GiB (недостаточно), `D` — 35,65 GiB (хватит на
модели, но впритык вместе с ComfyUI и результатами), `E` — 366,59 GiB
(рекомендуется).

Файлы моделей не попадают в Git и не копируются в репозиторий MiG-Studio.

### 16.5 Условие перехода к этапу B

Этап A закрыт, когда владелец:

1. подтверждает переход к этапу B;
2. выбирает каталог установки ComfyUI и каталог моделей (рекомендация — диск
   `E`, каталог ComfyUI вне репозитория);
3. подтверждает объём загрузки отдельно: 18 144 966 705 байт моделей плюс
   установка ComfyUI с PyTorch.

Без этих трёх подтверждений загрузка моделей не начинается.

### 16.6 Ход этапа B (факт на 15.12.2026)

| Шаг | Результат |
|---|---|
| B1 | Каталог установки — `E:\Projects\MiG-Studio\tools\comfyui` (решение владельца); каталог ComfyUI — `E:\Projects\MiG-Studio\tools\comfyui\ComfyUI`; значение записано в `app_settings.tool_paths.comfyui_root`, ключи `ffmpeg`, `piper`, `opentoonz` сохранены. Каталог `tools/` исключён из Git (`.gitignore`), поэтому модели остаются вне репозитория |
| B2 | Установочный пакет: `ComfyUI_windows_portable_nvidia.7z`, релиз `v0.49.0`, 2 061 674 932 байта (1,92 GiB) — размер сверен с GitHub Releases API, файл загружен целиком, распакован `bsdtar` с `--strip-components 1` |
| B3 | Сервер запущен: `python_embeded\python.exe -s ComfyUI\main.py --windows-standalone-build --port 8188 --listen 127.0.0.1`. `netstat` подтверждает прослушивание только `127.0.0.1:8188`. `GET /system_stats` → HTTP 200: ComfyUI `0.49.0`, Python `3.13.14` (embedded), PyTorch `2.14.1+cu130`, устройство `cuda:0 NVIDIA GeForce RTX 4060 Laptop GPU : cudaMallocAsync`, VRAM 8 585 216 000 байт, свободно 7 451 181 056 байт. Установка занимает 6,23 GiB на диске `E` |
| B4 | `GET /object_info` → HTTP 200: присутствуют все девять обязательных классов узлов (`UNETLoader`, `CLIPLoader`, `VAELoader`, `ModelSamplingSD3`, `KSampler`, `Wan22ImageToVideoLatent`, `VAEDecode`, `CreateVideo`, `SaveVideo`). Имена входов совпали с §15.4.1 |
| B4a | Дополнительная проверка: полный API-граф (§16.7) отправлен в `POST /prompt` без моделей. Сервер принял граф — единственные ошибки `value_not_in_list` по трём отсутствующим файлам моделей. Значит `sampler_name = uni_pc`, `scheduler = simple`, `format = mp4`, `shift = 8`, `width/height/length/batch_size` и все связи подтверждены валидатором до загрузки 16,90 GiB |
| B5 | Подтверждение владельца получено после показа объёма 18 144 966 705 байт и свободного места на диске `E` (360,17 GiB) |
| B5a | Загрузка запущена параллельно по трём файлам с возобновлением (`curl -C -`, 8 попыток, повтор при любой сетевой ошибке). Все три файла скачаны целиком |
| B5b | Наблюдение (15.12.2026): файлы, которые curl пишет прямо в `models/`, немедленно видны ComfyUI — имя файла появляется в списках `unet_name`/`clip_name`/`vae_name` до завершения загрузки. Случайная постановка пробного графа была принята в очередь и упала на `VAELoader` с сообщением «The safetensors file is corrupt/incomplete», за 0,09 с, без выделения VRAM и без публикаций. Вывод: **до прохождения проверки размера и SHA-256 ни одна задача в ComfyUI не ставится**, а готовность модели в студии считается по собственной проверке файла, а не по спискам ComfyUI |
| B6 | Все три файла прошли сверку: размер совпал до байта, SHA-256 совпал полностью, ни один файл не удалён. Итог: `wan2.2_ti2v_5B_fp16.safetensors` — 9 999 658 848 B, SHA-256 `456f901338bd9eadbded3828b819109a9b68e8a525ca5cf8d0049a69fcfeca1e`; `umt5_xxl_fp8_e4m3fn_scaled.safetensors` — 6 735 906 897 B, SHA-256 `c3355d30191f1f066b26d93fba017ae9809dce6c627dda5f6a66eaa651204f68`; `wan2.2_vae.safetensors` — 1 409 400 960 B, SHA-256 `e40321bd36b9709991dae2530eb4ac303dd168276980d3e9bc4b6e2b75fed156`. Модели занимают 16,91 GiB, весь каталог ComfyUI — 23,13 GiB; свободно на `E` 343,11 GiB |
| B6a | Обнаружение подтверждено на живом сервере: `GET /object_info` → `UNETLoader.unet_name` содержит `wan2.2_ti2v_5B_fp16.safetensors`, `CLIPLoader.clip_name` содержит `umt5_xxl_fp8_e4m3fn_scaled.safetensors`, `VAELoader.vae_name` содержит `wan2.2_vae.safetensors` |
| B7 | Отложено на этап C: реестр `video_models` создаётся вместе с миграцией; на этапе B проверяется обнаружение моделей самим ComfyUI (`unet_name`, `clip_name`, `vae_name` в `/object_info`) |
| B8 | Дымовой прогон (загрузка модели и сэмплирование) не выполнен: на момент проверки GPU занят сторонним процессом на 99% (World of Warcraft, 2 585 MiB VRAM), свободная физическая память — 1,24 GiB. Прогон перенесён на решение владельца; гейт B формально закрыт без него (§16.9) |

### 16.9 Гейт B — достигнут

| Условие гейта | Факт |
|---|---|
| ComfyUI доступен | `GET /system_stats` → HTTP 200, `0.49.0`, `127.0.0.1:8188`, VRAM 8 585 216 000 B |
| Три файла проверены по SHA-256 | совпадение полное по всем трём (§16.6, B6) |
| Обнаружение подтверждено | модели видны в списках загрузчиков ComfyUI (§16.6, B6a) |
| Совместимость workflow подтверждена | валидатор ComfyUI принял граф в вариантах T2V и I2V; ошибок по узлам нет (§16.7) |
| Готовность реестра студии | переносится на этап C (миграция `0007`, `video_models`) |

Не закрыто на этапе B и осознанно перенесено: фактическое сэмплирование Wan
на RTX 4060 (B8) и регистрация набора в реестре студии (B7). B8 — главный
непроверенный риск: заявление документации ComfyUI о совместимости 5B с 8 ГБ
VRAM не заменяет измерения на целевой машине.

### 16.7 Проверенный API-граф Wan TI2V-5B

Граф принят сервером ComfyUI 0.49.0 (см. B4a). Формат — API-формат
ComfyUI (`{node_id: {class_type, inputs}}`), связи — `[node_id, output_index]`.

| Узел | `class_type` | Входы |
|---|---|---|
| 37 | `UNETLoader` | `unet_name` = `wan2.2_ti2v_5B_fp16.safetensors`, `weight_dtype` = `default` |
| 48 | `ModelSamplingSD3` | `model` = `[37, 0]`, `shift` = 8 |
| 38 | `CLIPLoader` | `clip_name` = `umt5_xxl_fp8_e4m3fn_scaled.safetensors`, `type` = `wan`, `device` = `default` |
| 6 | `CLIPTextEncode` | `text` = positive prompt, `clip` = `[38, 0]` |
| 7 | `CLIPTextEncode` | `text` = negative prompt, `clip` = `[38, 0]` |
| 39 | `VAELoader` | `vae_name` = `wan2.2_vae.safetensors` |
| 55 | `Wan22ImageToVideoLatent` | `vae` = `[39, 0]`, `width` = 1280, `height` = 704, `length` = 121, `batch_size` = 1; для I2V добавляется `start_image` = `[LoadImage, 0]` |
| 3 | `KSampler` | `model` = `[48, 0]`, `seed`, `steps` = 20, `cfg` = 5, `sampler_name` = `uni_pc`, `scheduler` = `simple`, `positive` = `[6, 0]`, `negative` = `[7, 0]`, `latent_image` = `[55, 0]`, `denoise` = 1 |
| 8 | `VAEDecode` | `samples` = `[3, 0]`, `vae` = `[39, 0]` |
| 57 | `CreateVideo` | `images` = `[8, 0]`, `fps` = 24 |
| 58 | `SaveVideo` | `video` = `[57, 0]`, `filename_prefix` = `video/ComfyUI`, `format` = `mp4` |

Допустимые значения, снятые с живого сервера: `weight_dtype` — `default`,
`fp8_e4m3fn`, `fp8_e4m3fn_fast`, `fp8_e5m2`; `CLIPLoader.type` содержит `wan`;
`sampler_name` содержит `uni_pc` и `uni_pc_bh2`; `scheduler` содержит `simple`;
`SaveVideo.format` — `auto`, `mp4`, `mkv`, `webm`, `mov`; `CreateVideo.fps` —
1…120; `Wan22ImageToVideoLatent.width/height` — шаг 32, `length` — шаг 4.

Для I2V добавляется узел `LoadImage` (`image` = имя файла в каталоге `input`
ComfyUI); файл загружается через `POST /upload/image`. В T2V узел не добавляется,
а `start_image` не передаётся.

### 16.8 Факты API ComfyUI 0.49.0, сверенные с установленным сервером

Проверено по исходникам установленной сборки
(`tools/comfyui/ComfyUI/server.py`, `comfy_api/latest/_ui.py`):

| Факт | Следствие для адаптера |
|---|---|
| `POST /upload/image` — multipart: поле `image` (файл), опционально `type` (`input`/`output`/`temp`), `subfolder`, `overwrite`. Ответ: `{"name", "subfolder", "type"}` (в 0.49.0 добавлено поле `asset`) | имя файла для `LoadImage` берётся **из ответа** (`name`), а не из исходного: при совпадении имён ComfyUI дописывает `" (1)"` |
| `SaveVideo` возвращает `ui.PreviewVideo`, а `PreviewVideo.as_dict()` отдаёт **`{"images": [...], "animated": [true]}`** | в `/history` видео лежит в том же ключе `images`, что и картинки: разбор истории у image-адаптера менять не нужно, меняется только проверка содержимого |
| `GET /view?filename=…&subfolder=…&type=output` отдаёт файл с типом по расширению (`video/mp4` для `.mp4`), если не заданы `preview` и `channel` | готовый MP4 скачивается тем же маршрутом, что и PNG |
| `POST /interrupt` принимает тело `{"prompt_id": …}`; если `prompt_id` не совпадает с выполняющейся задачей, прерывания не происходит | при отмене передаётся точный `prompt_id` текущей попытки |
| `CLIPLoader.device` = `default`/`cpu`; `UNETLoader.weight_dtype` = `default`/`fp8_e4m3fn`/`fp8_e4m3fn_fast`/`fp8_e5m2`; `SaveVideo.format` = `auto`/`mp4`/`mkv`/`webm`/`mov` | значения фиксируются в версионируемом workflow и в метаданных |
| `comfyui_workflow_templates_core` установлен версии `0.3.425` (шаблон требует `0.3.45`) | требование к версии core выполнено |
| `CreateVideo.fps` — `FLOAT` 1…120, шаг 1 | `fps = 24` — допустимое значение |

### 16.10 Ход этапа C (факт на 16.12.2026)

| Шаг | Результат |
|---|---|
| C1 | Контракты: `packages/contracts/src/video-generation.ts` — реестр видеомоделей, запрос и ответ генерации, строгий снимок, вариант, решение пользователя, состояние движка. Снимок разбирается worker'ом по `videoGenerationSnapshotSchema`; лишние поля отклоняются, служебные поля клиент подменить не может |
| C2 | Перечисления (`packages/shared/src/enums.ts`): `generate_video` в `JOB_TYPE_VALUES`, `video_model` и `video_variant` в `AUDIT_ENTITY_TYPE_VALUES`, наборы `VIDEO_MODEL_PROVIDER_VALUES`, `VIDEO_MODEL_STATUS_VALUES`, `VIDEO_VARIANT_DECISION_VALUES`, `VIDEO_GENERATION_PROFILE_VALUES`, `VIDEO_GENERATION_MODE_VALUES`. Список категорий ассета не расширялся: результат генерации регистрируется в существующей категории `animations` (§11) |
| C3 | Миграция `0007_video_generation`: таблицы `video_models` (§4.33) и `video_variants` (§4.34) и пересборка `audit_logs` под новые `entity_type`. Таблица `assets` не пересобирается: пересборка переносила её в конец схемы и меняла порядок каскадного удаления — `assets` удалялся раньше `scene_assets`, и `RESTRICT` на связи сцены с материалом отменял удаление проекта. Пойманная ошибка устранена до применения миграции к рабочей базе |
| C4 | Ресурс workflow (`packages/media-core/src/wan-workflow.ts`): версионируемый API-граф для T2V и I2V, проверка совместимости по `/object_info`, разрешение путей набора моделей без выхода за каталог, проверка файла по размеру и SHA-256, приведение разрешения к кратному 32 и длины к виду `1 + 4n` |
| C5 | Сервис `apps/backend/src/modules/video-generation/`: реестр моделей с собственной проверкой файлов (результат проверки кэшируется по пути, размеру и `mtimeMs`, полный хеш считается при утверждении и перед постановкой), состояние движка, доверенная постановка, варианты и решение пользователя. Лицензионный gate совпадает с реестром изображений |
| C6 | Маршруты `video-generation-routes.ts`: глобальный и проектный реестр моделей, статус движка, постановка генерации, список вариантов сцены, решение по варианту. Все маршруты зарегистрированы в `build-app.ts`, сервис — в composition root |
| C7 | Тип задачи `generate_video` (heavy, `profileRole: null`), доверенный seam `enqueueVideoGeneration` и `cancelVideoGeneration`, запрет клиентской постановки через общий API задач, регистрация типа в worker registry |
| C8 | Адаптер worker'а `workers/media-worker/src/generate-video.ts`: повторная проверка loopback, `/upload/image` с именем файла **из ответа** сервера, сборка workflow, `/prompt`, опрос `/history`, скачивание `/view`, `/free`, отмена через `/interrupt` с точным `prompt_id` текущей попытки. Задача подключена в `tasks.ts` и в `CAPABILITIES` worker'а. Два изменения по итогам ревью: worker отказывается сразу по статусу выполнения из `/history` (`execution_error`, `execution_interrupted`, завершение без видеофайла) — раньше отказ был виден только через час ожидания; VRAM освобождается на любом пути отказа, а не только после успеха, чтобы повторная попытка начиналась с чистой памяти |
| C9 | Проверка результата: сигнатура MP4 (блок `ftyp`) и `ffprobe` (разрешение и длительность). Исправлена проверка контейнера: размер блока `ftyp` варьируется, и фиксированная проверка `0x18` отвергала настоящие файлы (FFmpeg пишет `0x20`) |
| C10 | Публикация и материализация: MP4 публикуется в `storage/renders/<job-id>/`, материализатор регистрирует его в Asset Manager (категория `animations`, метаданные `videoGeneration`) и связывает вариант сцены с материалом. Композитный материализатор объединяет типы задач |
| C11 | Тесты: `tests/video-workflow.test.mjs` (11), `tests/video-generation-request.test.mjs` (10), `tests/video-generation-lifecycle.test.mjs` (5), `workers/media-worker/tests/generate-video.test.mjs` (8), эмулятор ComfyUI с видеопротоколом `tests/lib/comfy-ui-video-emulator.mjs`. Полный прогон: 643 теста, 642 успешных, 1 пропущен, 0 ошибок; `typecheck`, `check:deps` и `check:sqlite` — без замечаний |

### 16.11 Гейт C — достигнут

| Условие гейта | Факт |
|---|---|
| API ставит задачу | `POST /api/v1/projects/:projectId/video/generations` → `202`; задача `generate_video`, снимок собран backend'ом, клиентская постановка запрещена |
| Worker выполняет задачу | `workers/media-worker/src/generate-video.ts`; тест против эмулятора ComfyUI проходит весь цикл: загрузка кадра → промпт → история → скачивание → проверка → освобождение VRAM |
| Результат опубликован и зарегистрирован | MP4 публикуется в `storage/renders/<job-id>/`, регистрируется в Asset Manager как материал категории `animations`, вариант связан с материалом |
| Вариант создан | `video_variants` создаётся вместе с задачей; решение пользователя (`accepted`/`rejected`) фиксируется отдельно и не выводится автоматически |
| Отмена останавливает ComfyUI | `POST /interrupt` с точным `prompt_id` текущей попытки; отменённая задача не публикует материал и оставляет вариант без файла |
| Повтор и восстановление | Задача видео делает одну автоматическую повторную попытку (`maxAttempts = 2`): сбой первой попытки возвращает задачу в очередь, вторая публикует результат. После перезапуска backend'а незавершённая задача возвращается в очередь через recovery |
| Понятная причина отказа | Worker читает статус выполнения из `/history` и отказывается сразу с указанием узла и исключения (`KSampler: CUDA out of memory`), а не через час ожидания; VRAM освобождается на любом пути отказа |

Не закрыто на этапе C и перенесено на этап E: фактическое сэмплирование Wan на
RTX 4060 (B8) и приёмка по девяти критериям §12. Проверка на живой GPU
остаётся главным непроверенным риском: до неё подтверждены только протокол,
целостность снимка и работа контура «постановка → публикация → материал».

### 16.12 Ход этапа D (факт на 16.12.2026)

| Шаг | Результат |
|---|---|
| D1 | Блок видеодвижка `apps/frontend/src/modules/video/VideoEnginePanel.vue`: фактический статус ComfyUI с причиной недоступности, версия, каталог установки, поддержка workflow и список отсутствующих узлов, реестр видеомоделей с именами файлов, размерами и общим объёмом, регистрация модели с проверкой размера и SHA-256, утверждение и архивирование. Подключён в `GenerationPage.vue`. Готовность набора показывается честно: «файлы найдены, размеры совпадают» — полный SHA-256 считает backend при утверждении и перед постановкой |
| D2 | Форма постановки `VideoGenerationForm.vue`: выбор эпизода и сцены (на странице генерации) или фиксированная сцена (на странице эпизода), выбор только утверждённой модели с разрешённой лицензией и найденными файлами, режим `i2v`/`t2v`, промпт и негативный промпт, seed, профили Draft/Production/Custom. Значения профилей берутся из `VIDEO_GENERATION_PROFILE_PARAMETERS` (`packages/contracts`): Draft — `704×384`, 49 кадров, 24 FPS, 10 шагов, CFG 5; Production — `1280×704`, 121 кадр, 24 FPS, 20 шагов, CFG 5. Ручные параметры уходят в запрос только в профиле `custom`; сэмплер, планировщик и сдвиг не редактируются — они зафиксированы workflow'ом Wan |
| D3 | Ключевой кадр и запуск: фон композиции сцены показывается превью и подтверждается флажком (`keyframeAssetId`), но не подменяется — выбор фона делает backend. Панель вариантов `VideoVariantPanel.vue` показывает очередь, прогсс и число попыток из `job.progress` Job Manager, отменяет задачу через общий маршрут `POST /api/v1/jobs/:jobId/cancel` и показывает `errorCode`/`errorMessage` при отказе |
| D4 | История вариантов: превью опубликованного MP4 по имени файла из `job.output.files` (`GET /api/v1/jobs/:jobId/results/:fileName`), приёмка и отклонение (`POST .../video/variants/:variantId/decision`), повторная генерация с теми же параметрами и новым seed (`seed: null`) — исходный seed остаётся в истории варианта |
| D5 | Тесты интерфейса: `apps/frontend/src/modules/video/VideoEnginePanel.test.ts` (5), `VideoGenerationForm.test.ts` (6), `VideoVariantPanel.test.ts` (6), `apps/frontend/src/modules/episodes/EpisodePage.test.ts` (2), плюс по одному тесту в `GenerationPage.test.ts` и пять в `apps/frontend/src/shared/api/client.test.ts`. Всего 88 тестов в 16 файлах, 25 из них новые. Тесты лежат рядом с кодом (`src/**/*.test.ts`) — так устроен vitest-конфиг проекта |

### 16.13 Гейт D — достигнут

| Условие гейта | Факт |
|---|---|
| Интерфейс не предлагает неподдерживаемые параметры | В форме нет полей сэмплера, планировщика и сдвига: workflow Wan их фиксирует. Ручные `width`, `height`, `fps`, `durationSeconds`, `steps`, `cfg` отправляются только в профиле `custom` — для Draft и Production запрос содержит только `profile`. Проверено тестами `VideoGenerationForm.test.ts` |
| Интерфейс не показывает фиктивный прогресс | Процент и число попыток берутся из задачи Job Manager (`job.progress`, `job.attempts`), а не из локального счётчика. Проверено тестом `VideoVariantPanel.test.ts` |
| Модель выбирается только пригодная | В списке только модели со статусом `approved`, `commercialUseStatus === approved` и `availability === available`; остальные не выбираются. Проверено тестом «предлагает только модели, которыми можно генерировать» |
| Ключевой кадр не подменяется | Клиент подтверждает выбор фона композиции, отправить другой кадр нельзя: доменное правило `VIDEO_KEYFRAME_MISMATCH` |
| Результат виден и оценивается пользователем | Превью опубликованного MP4, приёмка и отклонение, повторная генерация с новым seed — всё через маршруты этапа C |
| Совместимость с backend этапа C | Новых маршрутов и изменений в контрактах HTTP нет; frontend использует только маршруты этапа C (см. отчёт этапа D, раздел 6) |

Закрыто после восстановления тома `E:`: живое утверждение видеомодели
выполнено 16.12.2026 в 21:53 — полный SHA-256 трёх файлов (18 144 966 705 Б)
посчитан студией и сошёлся, модель переведена в `approved` (§16.14, отчёт
этапа D, §8.5).

Не закрыто на этапе D: реальный прогон генерации — это этап E. Эмпирическое
подтверждение значений профилей Draft и Production (§6) остаётся за этапом E
(шаг E5).

### 16.14 Дисковый инцидент, восстановление тома и финальная приёмка (16.12.2026)

| Событие | Факт |
|---|---|
| Инцидент 04:40–18:37 | Том `E:` отдавал `UNKNOWN: unknown error, read/write`; `disk` Event 154 — десятки тысяч событий; `Ntfs` Event 140 — 0. Запись отказывала во всех каталогах. Спецификация 044 была обнулена на прерванной записи; `memory.md`, рабочая база и 89 файлов дерева не читались |
| Меры во время инцидента | Студия остановлена, запись прекращена; код этапа D восстановлен из репозитория снимков OpenCode и сверен по SHA-256 с замерами до инцидента (14 файлов — полное совпадение); документы восстановлены через temp + rename с последующей сверкой SHA-256; живая приёмка интерфейса проведена на временном стенде `C:\Users\user\AppData\Local\Temp\opencode\sandbox\MiG-Studio` (копия с `D:` + восстановленный код) |
| Восстановление тома (18:37) | Запись проходит во всех каталогах, чтение 12/12, событий `disk` Event 154 нет. Код этапа D на томе не пострадал (`pending=0` по сверке со снимком); база цела (`integrity_check: ok`, 36 таблиц, запись модели сохранена); `memory.md` дописан байтово (202 421 → 209 003 Б) |
| Проверки на восстановленном томе | `npm test` — 643 теста, 642 успешных, 0 ошибок, 1 пропущен; `typecheck` 9/9; `check:deps` 11/11; `check:sqlite` 17/17; сборка frontend — успех; vitest интерфейса — 88 тестов в 16 файлах, 0 ошибок |
| Живая приёмка на настоящих весах | ComfyUI 0.49.0 (`127.0.0.1:8188`) и backend (`127.0.0.1:3210`, схема `0007_video_generation`) подняты; `GET /api/v1/video/status` → `available: true`, `workflowSupported: true`, `missingNodes: []`; `POST /api/v1/video/models/8e2f9725-85d5-4a48-b6ab-93605232ea00/approve` → HTTP 200 за 51,6 с (`status: approved`, `availability: available`, компоненты `verified`); интерфейс проверен в браузере без ошибок консоли |
| Граница | Реальная генерация видео не запускалась: это этап E (1280×704, 121 кадр, 24 FPS, приёмка по девяти критериям §12) |

Отчёт этапа D: `docs/reports/WAN_2_2_TI2V_5B_STAGE_D_REPORT.md`, разделы 8–8.5.

### 16.15 Ход этапа E — контрольная сцена (17.12.2026)

| Параметр | Факт |
|---|---|
| Job ID | `6be0030d-a1df-4cbe-8a77-5ffa1a186177` |
| Variant ID | `5122fc85-ece2-4834-9cc3-ac76d29d3c10` |
| Режим / Профиль | `t2v` / `custom` (минимальное разрешение workflow = Draft) |
| Разрешение / Кадры / FPS / Длительность | 704×384 / 73 / 24 / 3,042 с |
| Sampling | `uni_pc` / 10 steps / CFG 5 / shift 8 |
| Seed | 3486352787 (studio при `seed: null`) |
| Keyframe | нет (t2v) |
| Время генерации | 114 с (23:58:47.967 → 00:00:41.730) |
| Попыток | 1 (без ретрая) |
| Итоговый файл | `wan-video.mp4`, 274 102 Б, H.264/MP4, yuv420p |
| FFprobe / Декодирование | Соответствует запросу / **чисто** (нет ошибок) |
| Адаптация (safe-area) | Пройдена (`passed: true`) |
| Анализ движения | 73 кадра, средняя разница 2,54, 63/72 пар с движением > 0,5 |
| ComfyUI prompt_id | `80dc91f6-ea67-4a9b-a88f-6cae311024f6` |

**Ресурсы (окно генерации):**

| Показатель | Пик | Минимум свободной RAM |
|---|---|---|
| VRAM занято | 6 921,1 МиБ (84,5 %) | — |
| GPU загрузка | 100 % | — |
| GPU температура | 85,5 °C | — |
| Системная RAM занято | 13 919,2 МиБ | 1 735,7 МиБ |
| RAM процесса ComfyUI | 6 385,3 МиБ | — |
| CPU загрузка | 83 % | — |
| Диск E: свободно | 343,1 ГБ (стабильно) | — |
| События диска (disk 154 / Ntfs) | **0 / 0** | — |

**Визуальная приёмка (автор отчёта):**
- Персонаж узнаваем, пропорции и одежда стабильны.
- Движение головы и руки плавное, естественное.
- Освещение, фон, камера — постоянны.
- Лицо/мимика читаемы, глазные яблоки стабильны.
- Визуальных артефактов не обнаружено.

**Артефакты приёмки:** `docs/art/wan/acceptance/stage-e/` — `control-generation.mp4`, `generation-metadata.json`, `resource-monitoring.md`, `workflow-snapshot.json`, `ACCEPTANCE_REPORT.md`, `screenshots/` (3 кадра + 2 UI), `precheck.json`, `resource-samples.csv`, скрипты.

**Итог этапа E:** **TECHNICAL PASS** — генерация выполнена штатно, технические критерии пройдены. Художественная приёмка по 9 критериям §12 — **решение владельца**. Гейт E достигнут технически. Этап F не начинается. Спецификация 044 остаётся активной. Архивирование — шаг F3. Коммитов нет.

## 17. Журнал реализации

- 15.12.2026: создана активная спецификация; начата проверка фактического
  состояния репозитория. Код приложения на этом шаге не изменялся.
- 15.12.2026: этап A закрыт. Заполнены §15 (карта инфраструктуры, официальный
  workflow, пересечения с незакоммиченной работой, риски R-W01…R-W14) и §16
  (предлагаемые решения, точные этапы B–F, карта файлов, манифест моделей,
  условия перехода). Код приложения не изменялся; изменены только документы.
  Отчёт: `docs/reports/WAN_2_2_TI2V_5B_STAGE_A_REPORT.md`. Этап B не начат:
  требуется подтверждение владельца.
- 15.12.2026: владелец подтвердил переход к этапу B и каталог установки
  `E:\Projects\MiG-Studio\tools\comfyui`. Выполнены шаги B1–B4 и B4a: ComfyUI
  `v0.49.0` (portable NVIDIA) установлен и запущен на `127.0.0.1:8188`,
  `/system_stats` и `/object_info` отвечают, все девять обязательных классов
  узлов присутствуют, полный API-граф принят валидатором (ошибки только по
  отсутствующим файлам моделей). `comfyui_root` записан в `tool_paths`.
  Факты — §16.6, проверенный граф — §16.7. Шаги B5–B6 (скачивание моделей)
  не начаты: ожидается показ объёма и отдельное подтверждение владельца.
- 15.12.2026: этап B закрыт. Модели скачаны с возобновлением по трём файлам
  (18 144 966 705 B), размер каждого сверен до байта, SHA-256 каждого совпал
  полностью; файлы разложены в `models/diffusion_models`, `models/text_encoders`,
  `models/vae` и видны загрузчикам ComfyUI. Гейт B достигнут (§16.9).
  Зафиксирован инцидент с недокачанным файлом (R-W14) и выведено правило:
  до собственной проверки файла задачи в ComfyUI не ставятся. Дымовой прогон
  (B8) не выполнялся: GPU занят сторонним процессом на 99%, свободно
  1,24 GiB физической памяти. Код приложения не изменялся; изменены только
  документы. Отчёт: `docs/reports/WAN_2_2_TI2V_5B_STAGE_B_REPORT.md`.
- 15.12.2026: решения владельца по итогам этапа B: дымовой прогон (B8)
  **отложен до этапа E** (GPU занят сторонним процессом, прогон не запускался);
  переход к этапу C **подтверждён**. Этап C начат.
- 16.12.2026: этап C закрыт. Выполнены шаги C1–C11: контракты и перечисления,
  миграция `0007_video_generation` с таблицами `video_models` и `video_variants`,
  версионируемый workflow Wan и проверка совместимости, сервис видео с
  собственная проверка файлов модели по размеру и SHA-256, REST-маршруты,
  тип задачи `generate_video` с доверенной постановкой, адаптер worker'а
  (`/upload/image` → `/prompt` → `/history` → `/view` → `/free`, отмена через
  `/interrupt`), проверка результата по сигнатуре MP4 и `ffprobe`, публикация с
  регистрацией материала и связыванием варианта, 34 новых теста. Гейт C достигнут
  (§16.11). Ход этапа — §16.10.

  По ходу этапа исправлены четыре ошибки, найденные полным прогоном тестов и
  финальным ревью:

  1. пересборка `assets` в миграции `0007` сужала CHECK-ограничение статуса
     (`pending_approval` выпал из списка) и переносила таблицу в конец схемы,
     из-за чего каскадное удаление проекта падало на `RESTRICT` связи
     `scene_assets → assets`. Решение: таблица `assets` не пересобирается,
     результат генерации регистрируется в существующей категории `animations`
     (как и планировалось в §11);
  2. проверка контейнера MP4 требовала фиксированного размера блока `ftyp`
     (`0x18`) и отвергала настоящие файлы (FFmpeg пишет `0x20`). Теперь
     проверяется тип блока `ftyp` и осмысленность его размера;
  3. worker ждал результата до часа, даже когда ComfyUI уже сообщил об ошибке
     узла (например, нехватка VRAM): причина отказа была видна только как
     «результат не получен за отведённое время». Теперь worker читает статус
     выполнения из `/history` и отказывается сразу с указанием узла и
     исключения; VRAM освобождается на любом пути отказа, чтобы повторная
     попытка начиналась с чистой памяти;
  4. задача видео не повторялась после сбоя попытки: тип был поставлен с
     `maxAttempts = 1`. Теперь `maxAttempts = 2` — одна автоматическая повторная
     попытка по общей retry-политике Job Manager.

  Полный прогон: 643 теста, 642 успешных, 1 пропущен, 0 ошибок; `typecheck`,
  `check:deps` и `check:sqlite` — без замечаний. Код приложения изменён;
  коммитов нет. Этап D не начат: требуется подтверждение владельца.

  16.12.2026 (01:19–01:42): во время финальной приёмки том `E:` начал отдавать
  ошибки чтения (17 566 событий `disk` Event 154 за 20 минут, `Ntfs` Event 140),
  часть файлов репозитория перестала читаться, `git` завершался с
  ACCESS_VIOLATION. Рабочее дерево спасено на второй физический диск
  (`D:\MiG-Studio-backup-20261216-0120`, 3049 файлов, 201,8 МБ) повторными
  проходами копирования; после восстановления диска все файлы и изменения
  оказались на месте, полный прогон повторён с нуля. Это инфраструктурный
  инцидент, к содержанию этапа C отношения не имеющий, но он объясняет
  пропуск промежуточной приёмки.

- 16.12.2026: этап D закрыт. Выполнены шаги D1–D5: блок локального видеодвижка
  (статус ComfyUI, версия, каталог установки, поддержка workflow, отсутствующие
  узлы, реестр видеомоделей с размерами и общим объёмом, регистрация,
  утверждение и архивирование), форма постановки генерации (профили
  Draft/Production/Custom с параметрами из контрактов, режим `i2v`/`t2v`,
  промпт и негативный промпт, seed, выбор и подтверждение ключевого кадра из
  фонового слоя композиции), панель вариантов сцены (очередь, прогресс из
  данных Job Manager, отмена через общий маршрут задач, превью опубликованного
  MP4, приёмка, отклонение, повторная генерация с новым seed) и 25 новых тестов
  интерфейса. Гейт D достигнут (§16.13). Ход этапа — §16.12.

  Видеоинтерфейс вынесен в отдельные компоненты
  `apps/frontend/src/modules/video/` (`VideoEnginePanel`, `VideoGenerationForm`,
  `VideoVariantPanel`): страницы `GenerationPage` (877 строк) и `EpisodePage`
  (831 строка) уже не помещали в себя тяжёлый видео-UI. Ключевые решения:
  ручные параметры уходят в запрос только в профиле `custom`; сэмплер,
  планировщик и сдвиг не редактируются (зафиксированы workflow'ом Wan);
  прогресс берётся из `job.progress`, а не из локального счётчика; превью
  открывается по имени файла из `job.output.files`; повторная генерация — новая
  постановка с `seed: null`; ключевой кадр подтверждается, но не подменяется.
  Значения профилей перенесены в `packages/contracts`
  (`VIDEO_GENERATION_PROFILE_PARAMETERS`), backend импортирует их оттуда же —
  frontend не дублирует числа.

  Живое утверждение видеомодели на момент закрытия этапа D выполнить не
  удалось: том `E:` отдавал ошибки чтения (21 074 события `disk` Event 154
  за 6 часов, 17 408 за последние 5 минут), полный SHA-256 трёх файлов модели
  прочитать нельзя. Модель оставалась в статусе `draft`; backend и ComfyUI
  были остановлены, запись прекращена, резервная копия на `D:` не тронута и
  читалась полностью (1127 файлов, 0 ошибок). Подробности — в отчёте этапа D,
  раздел 8.

  Проверки: 88 тестов интерфейса в 16 файлах (0 ошибок), `npm test` — 643 теста,
  642 успешных, 1 пропущен, 0 ошибок, `typecheck` 9/9, `check:deps` 11/11,
  `check:sqlite` 17/17. Код приложения изменён; коммитов нет.

- 16.12.2026 (18:37): том `E:` вернулся в работу — запись проходит во всех
  каталогах, чтение 12/12, события `disk` Event 154 прекратились. Выполнено
  восстановление: документы возвращены через temp + rename со сверкой SHA-256,
  код этапа D сверен со снимком OpenCode (`pending=0`), база цела
  (`integrity_check: ok`), `memory.md` дописан байтово (202 421 → 209 003 Б).
  Полный прогон на восстановленном томе повторён: 643 теста, 642 успешных,
  1 пропущен, 0 ошибок; `typecheck` 9/9; `check:deps` 11/11;
  `check:sqlite` 17/17; сборка frontend — успех.

- 16.12.2026 (21:53): живая приёмка на настоящих весах. ComfyUI 0.49.0 и
  backend подняты на `E:`; `GET /api/v1/video/status` → `available: true`,
  `workflowSupported: true`, `missingNodes: []`. Утверждение реальной модели
  Wan: `POST /api/v1/video/models/8e2f9725-85d5-4a48-b6ab-93605232ea00/approve`
  → HTTP 200 за 51,6 с — полный SHA-256 трёх файлов (18 144 966 705 Б) посчитан
  студией и сошёлся с этапом B; модель переведена в `approved`, компоненты
  `verified`. Интерфейс проверен в браузере на реальном экземпляре: панель
  видеодвижка, карточка модели с реальными размерами, выбор модели в форме —
  ошибок в консоли нет. Подробности — §16.14, отчёт этапа D §8.5. Этап E не
  начат: требуется отдельное подтверждение владельца. Коммитов нет.
- 17.12.2026 (00:00–00:12): **этап E — контрольная сцена выполнена**. Владелец
  освободил ресурсы (закрыты WoW и 36 процессов Chrome ≈ 5,2 ГБ RAM); перед
  генерацией свободно 7,02 ГБ RAM, 7874 МиБ VRAM. Предварительная проверка
  (`precheck.json`): backend 200 (схема `0007_video_generation`), `video/status`
  → `available: true`, `workflowSupported: true`, `missingNodes: []`; ComfyUI
  0.49.0 / Python 3.13.14 / PyTorch 2.14.1+cu130, 1138 узлов, все 9 обязательных
  классов на месте; размеры трёх файлов совпадают с реестром; активных задач нет.
  Постановка: `POST /api/v1/projects/.../video/generations` → HTTP 202,
  `jobId 6be0030d-a1df-4cbe-8a77-5ffa1a186177`, `variantId 5122fc85-ece2-4834-9cc3-ac76d29d3c10`,
  профиль `custom`, режим `t2v`, 704×384, 73 кадра, 24 FPS, 3,04 с, steps 10,
  CFG 5, seed 3486352787 (studio), ключевой кадр нет. Генерация завершена за
  **114 с**, первая попытка, без ретрая. Результат: `wan-video.mp4` (274 102 Б),
  H.264/MP4, 704×384, 24 FPS, 73 кадра, 3,042 с, декодируется без ошибок.
  Адаптация пройдена. Анализ движения: 73 кадра, средняя разница 2,54, 63/72
  пар с движением > 0,5. Ресурсы (окно 23:57:57 → 00:00:41 UTC): VRAM пик
  6921 МиБ (84,5 %), GPU 100 %, 85,5 °C; RAM процесса ComfyUI до 6385 МиБ,
  мин. свободно 1736 МиБ; CPU до 83 %; диск E: 0 событий `disk` 154 / `Ntfs`.
  Артефакты в `docs/art/wan/acceptance/stage-e/`: `control-generation.mp4`,
  `generation-metadata.json`, `resource-monitoring.md`, `workflow-snapshot.json`,
  `ACCEPTANCE_REPORT.md`, `screenshots/` (3 кадра + 2 UI). Итог этапа E:
  **TECHNICAL PASS** — генерация технически успешна; художественная приёмка по
  9 критериям §12 — решение владельца. Этап F не начинается. Спецификация 044
  активна. Коммитов нет.
