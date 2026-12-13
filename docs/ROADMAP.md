# Roadmap M&G Studio

## 1. Назначение

Roadmap разделяет подтверждённую архитектуру, ближайшую реализацию и отложенные производственные модули. Документ не считает функциональность реализованной до появления кода и passing tests.

Текущее состояние:

- предварительный аудит окружения — завершён;
- архитектура и схема данных — спроектированы;
- версии и лицензии ключевых компонентов — проверены по первичным источникам;
- согласование архитектуры от 05.12.2026 — завершено, решения ADR-001…ADR-028 приняты;
- база данных, миграции и их тесты — созданы и проверены на этапе 2 (отчёт `docs/reports/STAGE_02_REPORT.md`);
- backend kernel (composition root, perimeter, health, version, audit, JSON-логирование) — создан и проверен на этапе 3 (отчёт `docs/reports/STAGE_03_REPORT.md`);
- доменные сервисы, бизнес-логика и UI студии — ещё не созданы.

## 2. Принципы этапности

1. Foundation должен запускаться на чистой машине без необязательных внешних программ.
2. Сначала создаются инварианты и тесты, затем UI; визуальная полировка не должна маскировать неполный workflow.
3. Тяжёлые процессы запускаются только по явной команде.
4. Canonical workflow реализуется до подключения генераторов изображений.
5. Remotion остаётся отдельным React-модулем и никогда не попадает в Vue bundle; до подтверждения лицензии он не является обязательной зависимостью.
6. Каждый этап заканчивается работающим build, миграциями, тестами и актуальной документацией.
7. Новый внешний инструмент подключается адаптером и не блокирует запуск студии.
8. Творческие данные Project Bible и технические Production Settings хранятся раздельно.
9. Крупные файлы импортируются потоково: в память файл целиком не загружается.
10. Физическое удаление проекта не реализуется: доступен только archive-only сценарий.

## 3. Версионный baseline

Проверено 2026-12-05. Значения служат baseline для следующего этапа, а не уже установленными зависимостями.

| Компонент | Baseline | Решение |
|---|---:|---|
| Node.js | `24.23.0` | последний подтверждённый patch ветки 24 LTS на дату проверки; обновление одобрено |
| npm | bundled with Node 24.23 | фактическая версия проверяется перед установкой зависимостей |
| Vue | `3.5.47` | exact pin в lockfile |
| Vite | `8.4.1` | exact pin в lockfile |
| TypeScript | `6.0.3` | последняя стабильная 6.x; TypeScript 7.x не используется до отдельного ADR |
| vue-tsc | `3.4.0` | peer `typescript >=5.0.0`, совместим с baseline 6.0.3 |
| React / React DOM | `19.3.1` | только в Remotion workspace |
| Remotion packages | `4.0.548` | optional: не обязательная зависимость до подтверждения лицензии |
| Drizzle ORM | `0.45.4` | exact pin |
| better-sqlite3 | `13.2.0` | exact pin; проверка установки и запуска под Node.js `24.23.0` на Windows пройдена 06.12.2026 (ADR-023), отчёт: `docs/reports/SETUP_GATE_DECISIONS_REPORT.md` |
| Fastify | `5.12.8` | выбран REST framework |
| SQLite | `3.54.x` | embedded в better-sqlite3; отдельно в Windows не устанавливается |

### 3.1. Блокирующее замечание к текущему Node.js

Установленный Node.js `24.11.0` не удовлетворяет текущему требованию Vue `^22.18.0 || >=24.12.0`. Обновление до `24.23.0` одобрено и выполняется пользователем вне автоматического setup-скрипта. Перед установкой зависимостей фактические версии `node --version` и `npm --version` проверяются и фиксируются в setup-отчёте; расхождение с baseline останавливает установку.

### 3.2. Требования к Windows toolchain для `better-sqlite3 13.2.0`

Проверено фактически 06.12.2026; подробности и логи — `docs/reports/SETUP_GATE_DECISIONS_REPORT.md`.

| Требование | Фактическое значение | Зачем |
|---|---|---|
| Node.js | `24.23.0` (portable, `D:\tools\node-v24.23.0-win-x64`) | совместимость с пакетом (`engines: >=22`) и Vue `>=24.12.0` |
| npm | `11.21.3` | exact pin в `packageManager`; поставляет node-gyp `12.4.0` |
| MSVC toolset | Visual Studio Build Tools 2026 (`18.12.12412.261`), `Microsoft.VisualStudio.Component.VC.Tools.x86.x64`, `cl.exe 14.52.37025` | node-gyp обязан дойти до стадии configure при установке пакета с `binding.gyp` |
| MSBuild | `Microsoft.VisualStudio.VC.MSBuild.Base`, `MSBuild\Current\Bin\MSBuild.exe` | сборка targets `binding.gyp` |
| Windows SDK | `10.0.26100.0` (`Microsoft.VisualStudio.Component.Windows11SDK.26100`) | заголовки и библиотеки для MSVC |
| Python | `3.14.0` в PATH | используется node-gyp |

Проверенная совместимость: `better-sqlite3 13.2.0` поставляет готовый аддон `prebuilds/win32-x64.node` (NAPI 10) и при `prebuild_exists=1` не компилирует targets (`type: none`), но node-gyp всё равно требует найти MSVC и SDK. Поэтому Visual Studio Build Tools — обязательный компонент окружения, а не опциональный fallback.

### 3.3. Результат чистой установки после решения владельца

`better-sqlite3@13.2.0` возвращён в зависимости `packages/database`; root `package.json` содержит одобренную npm политику `allowScripts: { "better-sqlite3@13.2.0": true }`, поэтому глобальный `npm ci --ignore-scripts` не используется. `npm ci --strict-allow-scripts` в корне проходит: 115 пакетов, 0 уязвимостей; `npm ls --all`, typecheck, build, `npm test` (13/13) и `npm run check:deps` (11/11) — PASS. После Stage 2 установка содержит 141 пакет, `npm test` — 95/95, `npm audit` — 0 уязвимостей; подробности — `docs/reports/STAGE_02_REPORT.md`.

## 4. Этап 0: аудит и проектирование

### Статус: завершён

### Результаты

- проверены Node.js, npm, Python, FFmpeg, Git, RAM и свободное место;
- проверена доступность npm registry;
- выбрана архитектура модульного монолита;
- зафиксированы границы Vue frontend, Node backend и React renderer;
- спроектирована SQLite schema;
- определены canonical workflow, Asset Manager, Job Manager и integration seams;
- проверены версии и лицензии Node, Vue, Vite, TypeScript, React, Remotion, Drizzle, better-sqlite3, Fastify, SQLite, FFmpeg, OpenToonz, ComfyUI и Piper;
- созданы документы архитектуры, схемы БД, решений и рисков.

### Критерии завершения

- аудит воспроизводим и содержит фактические значения;
- риски не скрывают обязательные или необязательные компоненты;
- документы не описывают planned functionality как готовую;
- ни одна зависимость не установлена без необходимости.

## 5. Этап 1: Foundation

### Цель

Рабочая локальная студия с REST backend, Vue UI, SQLite, управлением проектами/эпизодами/ассетами, защищёнными canonical materials, базовой очередью задач и диагностикой инструментов.

### 5.1. Подэтапы и порядок

| Порядок | Результат | Зависимости | Критерий |
|---:|---|---|---|
| 1.1 | Toolchain gate | обновлённый Node.js | `node --version` и `npm --version` соответствуют baseline, package manager работает, setup-отчёт создан |
| 1.2 | npm workspaces и TypeScript base | 1.1 | revalidate exact versions в registry (TypeScript `6.0.3`, `vue-tsc 3.4.0`), затем `npm ci`, typecheck и пустой build проходят |
| 1.3 | `shared`, `contracts`, `database` + проверка better-sqlite3 | 1.2 | отдельная проверка установки и запуска better-sqlite3 под Node.js 24.23.0 на Windows пройдена (06.12.2026, `docs/reports/SETUP_GATE_DECISIONS_REPORT.md`), Zod contracts собираются, migration test проходит |
| 1.4 | Backend composition root и health | 1.3 | backend поднимается на `127.0.0.1` |
| 1.5 | Project, Bible, Production Settings, Output Profiles, Character modules | 1.4 | CRUD проходит API test; production settings отделены от Bible; output profiles отделены от production settings |
| 1.6 | Episode и Scene modules | 1.5 | episode number unique, scene связи нормализованы; удаление сцены проверяет зависимые jobs. Доменное удаление сцены — этап 4 (TC-11-01…TC-11-07, TC-11-09…TC-11-11); перенос файлов сцены в карантин — этап 7 (TC-11-08) |
| 1.7 | Asset Manager | 1.4 | потоковый import, search, filter, duplicate, archive, delete работают; лимиты 1 GB / 5 GB настраиваемы; удаление файла идёт через quarantine |
| 1.8 | Canonical workflow | 1.5, 1.7 | обычная операция не может изменить approved файл; approval атомарен и идёт в порядке archive-old → approve-new |
| 1.9 | Job Manager | 1.4 | demo task проходит, restart recovery определён; Worker Protocol формализован |
| 1.10 | Integration registry | 1.4 | отсутствующие или ненастроенные tools дают status, не ломают startup; путь к executable настраивается |
| 1.11 | Vue shell и dashboard | 1.4 | все маршруты открываются на desktop viewport |
| 1.12 | Feature UI: projects, bible, characters, production settings, output profiles | 1.5, 1.11 | формы сохраняют данные без hardcoded content |
| 1.13 | Feature UI: episodes, assets, jobs, settings | 1.6–1.10, 1.11 | пользователь проходит основные workflows |
| 1.14 | Граница установки Remotion (opt-in, вне root workspaces) | 1.2 | root `npm ci` не устанавливает React/Remotion; renderer отсутствует в root lockfile и не мешает запуску студии |
| 1.15 | Tests, docs, offline и restart checks | все | acceptance matrix полностью passing |
| 1.16 | Archive-only project lifecycle | 1.5 | delete endpoint отсутствует, archive сохраняет данные, сцены и ассеты; политика при активных jobs соблюдается. Доменные проверки архива — этап 4 (TC-10-01…TC-10-04, TC-10-09); проверки, требующие Job Manager'а и worker'а, — этап 5 (TC-10-05, TC-10-08) |
| 1.17 | Import limits и tool diagnostics | 1.7, 1.10 | превышение лимитов даёт понятную ошибку; проверки места, MIME, размера и SHA-256 работают; FFmpeg/Piper статус и версия видны в Settings |
| 1.18 | Browser HTTP perimeter | 1.4 | bind только `127.0.0.1`; Host, Origin, `X-Mig-Request` и `Sec-Fetch-Site` проверяются; отказы дают зафиксированные коды |
| 1.19 | Межпроектная ссылочная целостность | 1.3, 1.5, 1.6 | composite foreign keys отклоняют связи между проектами на уровне БД (реализовано этапом 2: TC-05-01…TC-05-09, TC-05-11); доменный уровень — API не создаёт межпроектную связь (TC-05-10, этап 4); `foreign_key_check` пуст. Подтверждение полной матрицы в acceptance matrix — подэтап 1.15 |
| 1.20 | Реестр voice-моделей | 1.13 | глобальный и проектный scope разделены partial unique index; дубликаты отклоняются |
| 1.21 | Безопасное удаление и recovery | 1.7, 1.16 | удаление файла идёт через quarantine и журнал операций; startup recovery идемпотентен |
| 1.22 | Документированные test cases по ревью | 1.15 | для каждого из 11 замечаний ревью есть test case в `docs/TEST_SPECIFICATION.md`; negative-сценарии и rollback покрыты |
| 1.23 | Каноническая nullability-схема | 1.3 | каждая колонка имеет одно значение nullability; реестр nullable-полей в `docs/DATABASE_SCHEMA.md` 2.5.1 совпадает с фактической схемой; миграционный тест сверяет автоматически |
| 1.24 | Manifest-модель удаляемого содержимого | 1.21 | удаление одного файла и каталога идёт через `deletion_operations` + `deletion_manifest_entries`; посторонние и используемые другими сущностями файлы не удаляются |
| 1.25 | Fencing Worker и публикация результата | 1.9 | попытка хранится в `job_attempts` с монотонным `seq`; worker пишет только в temp-каталог своей попытки; публикует backend |
| 1.26 | Master 16:9 и адаптация кадра | 1.5, 1.9 | master-холст закреплён `1920×1080`/`16:9` и не настраивается; `9:16` существует только как `adapted`-профиль. Формат master и привязка ролей профилей — этап 4 (TC-15-01…TC-15-05); проверка композиции адаптации и render manifest — этап 5 (TC-15-06, TC-15-07) через fake render adapter, настоящий рендер — этап 4 Roadmap «Animation and Render» |
| 1.27 | Уточнение browser perimeter и browser-level тесты | 1.18 | таблица решений Host/Origin/Fetch Metadata/`X-Mig-Request` реализована полностью; `Origin: null` отклоняется; unit/integration и browser-level тесты разделены |
| 1.28 | Lifecycle карантина | 1.24 | восстановление возможно до физического удаления; очистку запускает backend; гонка restore/cleanup разрешается условным `UPDATE`; числовое значение срока хранения не назначено |

Порядок 1.14 может выполняться параллельно UI после 1.2, но renderer не запускается в общем процессе backend. Подэтапы 1.16 и 1.17 реализуются после соответствующих backend-модулей, но до закрытия этапа. Подэтапы 1.18–1.22 реализуются после соответствующих модулей; 1.18 обязателен до любого browser E2E, 1.22 — до закрытия этапа. Подэтап 1.19 разделён по уровням ответственности: ограничение на уровне БД реализуется этапом 2 (подэтап 1.3), доменный уровень — на подэтапах 1.5 и 1.6 (этап 4), подтверждение полной матрицы в acceptance matrix — на подэтапе 1.15; UI-подтверждение остаётся на подэтапе 1.13 и не является предусловием 1.19. Подэтапы 1.23–1.28 реализуются вторым корректирующим проходом: 1.23 — до первой миграции, 1.24 и 1.28 — после 1.21, 1.25 — после 1.9, 1.26 — вместе с 1.5 на уровне формата master и ролей профилей, а проверка композиции адаптации — после 1.9, 1.27 — после 1.18 и до browser E2E.

### 5.2. Foundation deliverables

#### Workspace

- `apps/frontend`;
- `apps/backend`;
- `packages/shared`, `contracts`, `database`, `media-core`, `integrations`;
- `optional/remotion-renderer` — отдельный opt-in каталог **вне** root npm workspaces, со своим `package.json` и lockfile; в Foundation не устанавливается;
- `workers/media-worker`, `workers/python-worker` как заготовки с проверяемыми контрактами, без обязательного запуска;
- `storage/` с `.gitkeep` и README, без пользовательских файлов в Git;
- root scripts для setup, dev, build, test, migrations, diagnostics и backup.

#### Backend

- Fastify REST API под `/api/v1`;
- Drizzle repositories и migrations;
- Project Bible CRUD с границей домена (правила, а не структурированные данные персонажей);
- Production Settings CRUD с отдельным audit trail;
- Output Profiles CRUD с ролями `master`/`adapted` и snapshot'ом в render job; роль жёстко связана с соотношением сторон (`master` — только 16:9, `adapted` — только 9:16);
- Character CRUD;
- Episode CRUD и draft-delete policy;
- Scene CRUD, нормализованные связи и delete policy с проверкой активных jobs;
- Asset import/list/search/filter/metadata/archive/delete; удаление содержимого — через quarantine, журнал `deletion_operations` и построчный манифест `deletion_manifest_entries`;
- потоковый import с настраиваемыми лимитами 1 GB на файл и 5 GB на пакет;
- Canonical import/version/submit/approve/archive workflow с атомарным approval;
- Job enqueue/list/get/cancel/attempts, demo handler и формальный Worker Protocol с attempt id и fencing token; публикация результата выполняется только backend'ом;
- Integration status с lazy probing;
- browser HTTP perimeter: проверки Host, Origin, `X-Mig-Request`, `Sec-Fetch-Site`, `Sec-Fetch-Mode` и loopback-адреса удалённого сокета;
- archive/unarchive проекта с политикой при активных jobs;
- structured logging, audit log, version/health endpoints;
- раздел карантина в UI: список операций, размер, возраст, действия «восстановить» и «очистить»;
- диагностика размера карантина и действующей политики хранения.

#### Frontend

- Тёмный адаптивный интерфейс на русском;
- маршруты: главная, проекты, Bible, production settings, output profiles, персонажи, ассеты, эпизоды, задачи, настройки;
- dashboard с текущим проектом, episode count, последними изменениями, jobs и tool status;
- подтверждение канонической замены, удаления draft episode и удаления сцены;
- понятные loading, empty, error и disabled states.

#### Remotion (не входит в Foundation acceptance)

- отдельный React-пакет в `optional/remotion-renderer`, вне root npm workspaces, со своим lockfile;
- versioned JSON input schema;
- demo composition без персонажей;
- width/height/fps/duration параметры;
- renderer CLI, запускаемый отдельным Node process;
- output в `storage/renders/<job-id>`;
- устанавливается отдельно и только после письменного подтверждения применимости Free License.

Render Adapter остаётся обязательным интерфейсом и тестируется fake-реализацией, поэтому отсутствие renderer не ломает Foundation. Настоящий Remotion render **не входит** в acceptance criteria Foundation: это отдельный opt-in smoke test.

### 5.3. Foundation acceptance criteria

1. `npm ci` воспроизводит установку по lockfile.
2. `npm run migrate` создаёт чистую SQLite schema.
3. `npm run db:seed` создаёт только проект «Мирон и Гера», defaults Bible и defaults Production Settings.
4. Backend и frontend запускаются одной документированной командой в development и одним production server в build.
5. Проект и эпизод создаются и переживают restart.
6. Обычный ассет импортируется, находится поиском и виден в metadata.
7. Дубликат SHA-256 обнаруживается без второго физического файла.
8. Удаление обычного ассета переносит файл в quarantine, удаляет metadata и фиксирует операцию в `deletion_operations` с одной записью манифеста; физическое удаление файла выполняется только по истечении срока хранения карантина (REQ-39).
9. Canonical approved file нельзя перезаписать обычным asset endpoint.
10. Новая canonical version не изменяет предыдущий файл.
11. Approval повторно проверяет checksum.
12. Job отображается в UI и имеет logs.
13. Отсутствие FFmpeg, ComfyUI, OpenToonz и Piper не ломает startup.
14. Принудительно отключённая сеть не мешает CRUD, поиску и demo job.
15. Root `npm ci` не устанавливает `remotion`, `@remotion/*`, `react` и `react-dom`: они отсутствуют в root lockfile и в `node_modules`; renderer находится в `optional/remotion-renderer` со своим lockfile. Настоящий Remotion render **не входит** в acceptance criteria Foundation — проверяется контракт `RenderAdapter` через `FakeRenderAdapter`.
16. Unit, API, migration, asset, canonical, project, episode и job tests passing.
17. UI соответствует desktop baseline и имеет keyboard focus states.
18. Пользовательский интерфейс не показывает stack trace и абсолютные path.
19. Offline source install воспроизводится через перенесённый npm `_cacache` и `npm ci --offline`; portable single-file поставка не реализуется.
20. Heavy concurrency ограничен единицей, resource check блокирует запуск при недостатке RAM/disk.
21. Фактические версии Node.js и npm проверены и зафиксированы в setup-отчёте до установки зависимостей.
22. `better-sqlite3` прошёл отдельную проверку установки и запуска под Node.js `24.23.0` на Windows; отчёт сохранён. Статус на 06.12.2026: пройдено, зафиксирована версия `13.2.0`, отчёт `docs/reports/SETUP_GATE_DECISIONS_REPORT.md`.
23. Typecheck проходит на TypeScript `6.0.3` с `vue-tsc 3.4.0`.
24. Import потоковый: файл 1 GB не загружается в память целиком, лимиты 1 GB на файл и 5 GB на пакет применяются и настраиваются.
25. Импорт отклоняет файл при нехватке места, неверном MIME или расширении и превышении размера; SHA-256 считается по потоку.
26. Production Settings хранятся отдельно от Project Bible и редактируются через собственный API resource.
27. Физическое удаление проекта недоступно; archive сохраняет данные, сцены и ассеты.
28. Для FFmpeg и Piper доступны проверка доступности, версии и понятное сообщение об отсутствии; путь к executable настраивается пользователем.
29. Remotion не входит в обязательный dependency set; Render Adapter работает с fake-реализацией.
30. Пользовательские данные хранятся вне каталога установки приложения.
31. Approval canonical version атомарен и выполняется в порядке archive-old → approve-new; partial unique index сохранён; при ошибке состояние не меняется (REQ-27).
32. Backend слушает только `127.0.0.1`; запрос с чужим `Host` отклоняется с `403 HOST_NOT_ALLOWED`, с чужим `Origin` или `Origin: null` — с `403 ORIGIN_NOT_ALLOWED`, без `X-Mig-Request` на изменяющем методе — с `403 CSRF_HEADER_MISSING`, с неверным значением заголовка — с `403 CSRF_HEADER_INVALID`, с `Sec-Fetch-Site: cross-site` — с `403 CROSS_SITE_REQUEST_BLOCKED`, с `Sec-Fetch-Mode: navigate` на изменяющем методе — с `403 CROSS_SITE_REQUEST_BLOCKED`, с не-loopback адресом удалённого сокета — с `403 REMOTE_ADDRESS_NOT_ALLOWED` (REQ-28, REQ-42).
33. CLI-запрос без `Origin` и без Fetch Metadata проходит, поэтому тестовый harness и локальные инструменты работают; отсутствие `Origin` само по себе не считается ни доказательством безопасности, ни признаком атаки (REQ-28, REQ-42).
34. API не принимает абсолютный путь, `..` или имя файла для чтения; нарушение — `400 PATH_OUTSIDE_STORAGE_ROOT` (REQ-28).
35. Связи между сущностями разных проектов отклоняются SQLite с `FOREIGN KEY constraint failed`; `PRAGMA foreign_key_check` пуст (REQ-31).
36. Worker Protocol формализован: handshake с версией протокола, типизированные сообщения, heartbeat timeout, graceful cancellation, retry policy и идемпотентность повторных попыток; worker не пишет в SQLite (REQ-32).
37. Project Bible хранит только правила и художественные договорённости; структурированные данные персонажей отсутствуют и отклоняются Zod-схемой (REQ-33).
38. Повторная регистрация той же voice-модели в том же scope отклоняется; одна модель в двух проектах допускается; глобальная и проектная записи с одинаковым именем сосуществуют (REQ-34).
39. Удаление содержимого проходит через quarantine, журнал `deletion_operations` и построчный манифест `deletion_manifest_entries`; авария на любой фазе не теряет файл и не оставляет невидимый orphan; startup recovery идемпотентен; файл, не перечисленный в манифесте, не удаляется никогда (REQ-35, REQ-39).
40. Архивирование проекта при `running` job отклоняется с `409 PROJECT_ARCHIVE_BLOCKED`, queued jobs отменяются в той же транзакции, после архивирования новые jobs и изменяющие операции запрещены (REQ-36).
41. Удаление сцены при `queued`/`running` job отклоняется с `409 SCENE_DELETE_BLOCKED`; завершённые jobs, их результаты и audit logs сохраняются; canonical materials не затрагиваются (REQ-37).
42. Output Profiles хранятся отдельно от Production Settings; при постановке render job в `jobs.input_json` фиксируется snapshot профиля; изменение профиля не влияет на существующие jobs (REQ-30).
43. Для каждого из 11 замечаний технического ревью существует документированный test case в `docs/TEST_SPECIFICATION.md`, включая negative-сценарии, rollback и восстановление после аварий (REQ-18).
44. Каждая колонка всех 22 таблиц имеет ровно одно каноническое значение nullability; `Null = no` означает SQL `NOT NULL`; 37 nullable-полей перечислены в реестре `docs/DATABASE_SCHEMA.md` 2.5.1 с объяснением смысла `NULL`; каждый пункт реестра выражает ровно один смысл `NULL`; миграционный тест сверяет реестр с фактической схемой (REQ-38).
45. Удаление одного файла и удаление каталога используют одну manifest-модель: `scope = 'file'` — ровно одна запись, `scope = 'tree'` — запись на каждый файл; для каждого файла зафиксированы индивидуальный SHA-256, размер и статус перемещения; файл, используемый другой живой сущностью, приводит к `409 DELETE_TARGET_IN_USE` (REQ-39).
46. Каждая попытка job'а хранится в `job_attempts` с глобально монотонным `seq`; worker пишет только в изолированный temp-каталог своей попытки; backend проверяет attempt id, fencing token, отмену, путь результата, checksum и предметные проверки, после чего публикует результат; позднее сообщение от старого worker'а отклоняется с `STALE_ATTEMPT_REJECTED` (REQ-40).
47. Master-холст закреплён на `1920×1080`/`16:9` и не настраивается: изменение — `409 MASTER_FORMAT_IMMUTABLE`, иное соотношение сторон — `409 MASTER_ASPECT_RATIO_NOT_ALLOWED`; `9:16` назначается только роли `adapted`, нарушение связи роли и соотношения — `409 OUTPUT_PROFILE_ASPECT_MISMATCH`; адаптация проверяется на safe area, читаемость и заполнение кадра (REQ-41).
48. Таблица решений browser perimeter реализована полностью и покрыта unit/integration тестами через `inject`; browser-level тесты (Playwright) подтверждают, что cross-site страница и sandboxed iframe не могут изменить состояние, а DNS rebinding подменой `Host` даёт `403 HOST_NOT_ALLOWED` (REQ-42).
49. Карантин поддерживает восстановление до физического удаления; очистку запускает backend при старте и по расписанию; гонка restore/cleanup разрешается ровно одним победителем, проигравший получает `409 QUARANTINE_STATE_CHANGED`; нехватка места даёт `409 INSUFFICIENT_SPACE_FOR_QUARANTINE`; частично удалённый payload не восстанавливается (`409 QUARANTINE_RESTORE_IMPOSSIBLE`); после удаления строки операции в `audit_logs` остаётся запись с digest'ом манифеста; числовое значение срока хранения не назначено и автоочистка выключена до подтверждения владельца (REQ-43).
50. Публикация результата захватывается атомарно: переход попытки в `publishing` даёт ровно одного победителя, пока попытка в `publishing`, новые попытки для job'а не выделяются и job не переочередивается; durable-манифест публикации сохраняется в `job_attempts.result_manifest_json` до любого `rename`, и reconciliation после рестарта опирается на него; финальный путь результата вычисляет backend из `job_id`; повторная доставка `completed` отклоняется с `ATTEMPT_NOT_PUBLISHABLE` (REQ-44).
51. Пути манифеста канонизированы: разделитель только `/`, запрещены `..`, `.`, абсолютные пути, drive letter, UNC-префикс и NUL; эквивалентные формы не создают двух записей; symlink/reparse point не попадают в манифест и не следуются, перед каждой файловой операцией выполняется no-follow; `original_path`/`quarantine_path` — производные значения; корень удаления проверяется по закрытому списку deletable roots (`DELETE_ROOT_NOT_ALLOWED`, `CANONICAL_DELETE_FORBIDDEN`) (REQ-45).
52. Каждое состояние операции удаления имеет владельца: несовпадение checksum и другие неповторяемые ошибки переводят операцию в `aborted` с откатом перемещённых файлов и следом в `audit_logs`; повторяемая ошибка перемещения повторяется ограниченное число раз; `FILE_IN_USE` оставляет файл в карантине и помечает операцию невосстановимой; восстановление не перезаписывает существующий файл (`QUARANTINE_RESTORE_TARGET_EXISTS`) и проверяет checksum до возврата (`QUARANTINE_CHECKSUM_MISMATCH`) (REQ-45).
53. Удаление проекта при живых jobs отклоняется ограничением внешнего ключа, а не падает с `CHECK constraint failed`: `jobs.project_id` использует `ON DELETE NO ACTION`, а порядок «открепить jobs (`project_id`, `episode_id`, `scene_id` → `NULL`) → удалить проект» в одной транзакции обязателен (REQ-46).
54. Внешние инструменты проверяются вне request path и вне транзакции: проверка идёт параллельно под общим дедлайном (15 с) и индивидуальным таймаутом (5 с), незавершённый инструмент получает `unavailable` с причиной `timeout`; чтение реестра и сводки не пишет в БД; доступность FFmpeg проверяется явно при старте и по команде «Обновить», а рендер использует последний известный результат (`RENDER_ENGINE_UNAVAILABLE`, `reason: 'not_checked'`); выбранная голосовая модель не подменяется системным голосом (`TTS_ENGINE_UNAVAILABLE`); длительность аудио измеряется один раз вне транзакции и хранится в `assets.metadata_json`; таймаут завершает дерево процесса (REQ-47).
55. Исчезнувший файл — доменный исход операции удаления, а не сбой сервера: путь фиксируется в `missingPaths` манифеста и в журнале действий (`deletion.files_missing`), удаление отвечает `409 FILE_ALREADY_MISSING`; манифест строится одним обходом дерева, состояние каждого пути читается ровно один раз; очистка временного файла импорта не маскирует исходную ошибку; имя файла в хранилище безопасно для Windows (зарезервированные имена получают префикс) и ограничено по длине целиком (REQ-48).
56. Стоимость чтения не растёт вместе с таблицами, а база не растёт бессрочно: пределы списков применяются в SQL (`jobs.list` — `LIMIT`, каталог ассетов — `limit`/`offset` с пределом 500 по умолчанию), связанные данные читаются пачками вместо N+1, диагностика storage асинхронна и кэшируется на 30 секунд, манифест операции удаления читается один раз, а состояния записей пишутся пачками; журналы имеют срок хранения `app_settings.log_retention_days` (по умолчанию 180 дней), при этом журнал операций удаления и карантина хранится бессрочно, а процедура ротации удаляет только журналы и никогда — содержимое пользователя (REQ-49).
57. Ответы backend API совпадают с сохранённым состоянием, а отказ называет свою причину: роль профиля выдачи проверяется только при фактическом назначении, архивирование используемого профиля отклоняется (`OUTPUT_PROFILE_IN_USE`), `PATCH /scenes/:id` отвечает сохранёнными метаданными вместе с зарезервированным ключом `composition`, `changedFields` считает только реально изменившиеся поля, архивный проект читается во всех модулях и не принимает запись (`PROJECT_ARCHIVED`), передача текущего master-растра вместе с новым FPS допустима, а фактическое изменение растра отклоняется (`MASTER_FORMAT_IMMUTABLE`), исчезнувший файл отдаётся как `404 NOT_FOUND`, а не как `500` (REQ-50).
58. Интерфейс управляет тяжёлыми операциями и честно называет причину отказа: импорт файлов отменяем и показывает прогресс отправки, каждый запрос имеет предел ожидания (30 с по умолчанию) и отказ с указанием времени ожидания, доменный отказ, отмена приложением, ошибка транспорта и ошибка кода интерфейса различаются (`REQUEST_ABORTED`, `BACKEND_UNAVAILABLE`, `CLIENT_ERROR`), журнал задачи читается постранично (`limit`, `before`, `hasMore`, `nextBefore`), а размер файла показывается единым форматом со знанием гигабайт (REQ-51).
59. Персонаж подготовлен к анимации: производственный профиль — отдельная сущность с версиями (`character_production_profiles`, `character_production_profile_versions`), документ версии описывает части тела со ссылками на материалы, кости рига, позы и голос, утверждённая версия неизменяема, не более одной утверждённой версии держит сама БД, версия, привязанная к сцене, не архивируется, а кинематика рига считается одним модулем для предпросмотра и рендера (REQ-52).
60. Движение — содержимое студии: анимационные клипы — библиотека проекта (`animation_clips`) с approval-циклом и иммутабельным документом, клип адресует семантические роли костей, движение слоя задаётся сегментами клипа с длительностью, скоростью и кроссфейдом, при отсутствии сегментов подставляются фоновой (`idle`) и разговорный (`talk`) клипы по интервалам реплик, математика клипа считается одним модулем для предпросмотра и рендера, а кадр сцены собирает сам worker — в кадре персонаж из частей по ригу, а не плоская картинка (REQ-53).
61. Производственный цикл начинается с текста: сцена — это кадр (тип кадра, движение камеры, локация и хронометраж живут в одной сущности), сценарий эпизода — ревизия с approval-циклом и иммутабельным утверждённым снимком, строки реплик и действий принадлежат сцене, локации — переиспользуемые места действия проекта с фоном из Asset Manager, раскадровка — производная модель листа кадров с общим модулем математики речи и тайминга, а перенос реплик сценария в постановку сохраняет уже сгенерированный голос (REQ-54).
62. Эпизод — файл, а не набор кадров: таймлайн — производная модель из сцен (хранятся только переходы и аудиодорожки), жёсткая склейка — отсутствие перехода, переход накладывает кадры, поэтому длительность эпизода равна сумме кадров минус переходы, а математика таймлайна считается одним модулем; длительность дорожки не хранится, а берётся из измеренной длительности ассета; эпизод собирается из уже отрендеренных сцен, снимок сборки кладёт backend, вертикальный выход 9:16 и превью 1280×720 получаются из того же master, safe area проверяется до постановки сборки (REQ-55).
63. Повторное производство стоит как первое, а дефекты видны до рендера: отпечаток кадра — SHA-256 от канонического JSON снимка рендера, поэтому актуальность готового кадра выводится, а не хранится; кэш рендеров и отчёт контроля качества — производные модели (новых таблиц нет); пакетный рендер переиспользует готовые кадры и ставит в очередь только изменившиеся сцены, упавшая сцена ставится заново; preflight проверяет кадр целиком и отвечает списком находок (16 кодов), ошибки блокируют сборку (`PREFLIGHT_FAILED`, 422), предупреждения — нет; сборка берёт только актуальные рендеры (`ASSEMBLY_SCENE_RENDER_MISSING`, 409) (REQ-56).
64. Окружение студии пополняется локально, без облака: ComfyUI подключён как необязательный вспомогательный источник фонов и предметов, его отсутствие не ломает остальные восемь этапов; адрес сервера обязан быть loopback (`GENERATION_ENDPOINT_NOT_LOCAL`, 422) и проверяется в трёх местах — при записи настроек, при постановке задачи и в worker'е; модель допускается к генерации только после подтверждения карточки и разрешения коммерческого использования (`GENERATION_MODEL_NOT_APPROVED`, `GENERATION_MODEL_LICENSE_RESTRICTED`, 422), а файл чекпойнта проверяется локально до постановки (`GENERATION_MODEL_FILE_MISSING`, 409); результат — настоящий PNG проверенного разрешения, он публикуется штатным механизмом и регистрируется в Asset Manager с происхождением (модель, промпт, seed, лицензия), а персонажи и канонические материалы этот путь не создаёт (REQ-57).

Статус критериев: все 64 критерия закрыты и имеют проверяемую проверку. Матрица
«критерий → реализация → проверка → статус» приведена в
`docs/reports/STAGE_11_REPORT.md`; этап 11 (10.12.2026) закрыл последние два —
offline-установку (критерий 19) и приёмочную проверку resource guard'а и heavy
concurrency (критерий 20). Критерий 59 (REQ-52) закрыт этапом 14 «Character
Production Profile» (12.12.2026); спецификация:
`docs/specs/archives/031-character-production-profile.md`, решение: ADR-060.
Критерий 60 (REQ-53) закрыт этапом 15 «Animation Library and Multi-Layer Render»
(12.12.2026); спецификация:
`docs/specs/archives/032-animation-library-and-multi-layer-render.md`, решение:
ADR-061.
Критерий 61 (REQ-54) закрыт этапом 16 «Script and Storyboard» (12.12.2026);
спецификация: `docs/specs/archives/033-script-and-storyboard.md`, решение:
ADR-062.
Критерий 62 (REQ-55) закрыт этапом 17 «Episode Assembly and Timeline»
(12.12.2026); спецификация:
`docs/specs/archives/034-episode-assembly-and-timeline.md`, решение: ADR-063.
Критерий 63 (REQ-56) закрыт этапом 18 «QC and Incremental Render»
(12.12.2026); спецификация:
`docs/specs/archives/035-qc-and-incremental-render.md`, решение: ADR-064.
Критерий 64 (REQ-57) закрыт этапом 19 «ComfyUI Local Image Generation»
(12.12.2026); спецификация:
`docs/specs/archives/036-comfyui-local-image-generation.md`, решение: ADR-065.

### 5.4. Статус Stage 2: Data foundation (07.12.2026)

Подэтапы 1.3 и 1.23 закрыты в части инфраструктуры хранения: реализованы схема 22 таблиц, миграция `0000_foundation`, lifecycle подключения с документированными PRAGMA, transaction helpers, диагностика и тестовый набор на реальных временных SQLite-файлах. Доменные CRUD-сервисы, HTTP-слой и Worker Protocol остаются на последующих этапах.

Проверки этапа: `npm ci`, typecheck/build девяти workspace, `npm test` 95/95, `npm run check:deps`, `npm run check:sqlite` 17/17, миграции на чистой БД и повторный запуск, `integrity_check = ok`, `foreign_key_check` без нарушений, `npm audit` — 0 уязвимостей. Отчёт: `docs/reports/STAGE_02_REPORT.md`; спецификация: `docs/specs/archives/010-stage-2-database-foundation.md`.

### 5.5. Статус Stage 3: Backend kernel (07.12.2026)

Подэтап 1.4 закрыт полностью, подэтапы 1.18 и 1.27 — в части уровня 1 (unit/integration через `inject`). Реализованы: единая точка сборки зависимостей (`bootstrap`, `shutdown`, `buildApp`), HTTP-слой с perimeter'ом по таблице решений §14.1.1, единый формат ошибок §6.3 с единственным машинным реестром кодов, server-side `requestId`, JSON-логирование, `GET /api/v1/health` с реальным состоянием БД, `GET /api/v1/version`, audit-модуль с транзакционной записью в `audit_logs`, инфраструктурные порты clock и process runner.

Проверки этапа: `npm test` 130/130 (48 root + 82 database), `npm run typecheck` 9/9, `npm run build` 9/9, `npm run check:deps` 11/11, `npm run check:sqlite` 17/17, `npm audit` — 0 уязвимостей, runtime-прогон на реальном listener: bind `127.0.0.1`, health/version, отказы perimeter'а с зафиксированными кодами, идемпотентный shutdown, повторный запуск с сохранностью БД, `integrity_check = ok`.

Что осталось за рамками этапа: browser-level проверки TC-16-10…TC-16-13 (подэтап 1.27, уровень 2) выполняются на этапах 6, 10 и 11; доменные части TC-02 — по кейсам: TC-02-06 на этапе 4, TC-02-09 на этапе 5, TC-02-08 на этапе 7; production backup/restore (R-80) не реализуется. Открытые вопросы для владельца, оставшиеся после этапа (version-контракт и транспортные коды ошибок — R-81; расхождение TC-02-04 с ADR-045 — R-82; размещение repositories — R-79), закрыты 07.12.2026; см. §5.6.

Отчёт: `docs/reports/STAGE_03_REPORT.md`; спецификация: `docs/specs/archives/011-stage-3-backend-kernel.md`. Статус: **READY FOR STAGE 4**.

### 5.6. Статус подготовки к Stage 4: закрытие открытых вопросов (07.12.2026)

Перед Stage 4 закрыты три открытых вопроса Stage 3 и обязательный вопрос по размещению repositories. Решения приняты в формате ADR, рабочий код Stage 2 и Stage 3 не изменялся.

| Вопрос | Решение | ADR |
|---|---|---|
| R-81, version-контракт | `GET /api/v1/version` отвечает `{ service, version, schemaVersion, build.nodeVersion }`; контракт закрытый, `schemaVersion` nullable и равен `null` при недоступной БД; endpoint всегда отвечает HTTP 200 при доступности; единственный источник истины — `packages/contracts/src/version.ts` | ADR-050 |
| R-81, транспортные коды | `VALIDATION_FAILED` (400), `NOT_FOUND` (404), `METHOD_NOT_ALLOWED` (405), `PAYLOAD_TOO_LARGE` (413), `INTERNAL_ERROR` (500); единственный машинный реестр — `packages/contracts/src/errors.ts`, второй реестр не создаётся | ADR-051 |
| R-82, TC-02-04 и ADR-045 | нормативно ADR-045: `cross-site` без разрешённого Origin отклоняется (`403 CROSS_SITE_REQUEST_BLOCKED`), с разрешённым dev-origin допускается; TC-02-04 переписан, реализация perimeter не менялась | ADR-045 |
| R-79, размещение repositories | `packages/database` — инфраструктура хранения; доменные repositories — в `apps/backend/src/modules/<domain>/` (порт и Drizzle-реализация), сборка — в composition root, транзакцию открывает доменный сервис | ADR-052 |

Синхронизированные документы: `docs/ARCHITECTURE.md` (§4, §4.1, §6.1, §6.2.1, §6.3, §14.2, §15), `docs/IMPLEMENTATION_PLAN.md` (§1.3, §2.3, §3.2, §4.3, §4.8, §5.2, §5.3, §7.6), `docs/TEST_SPECIFICATION.md` (TC-02-04, §28.1, §28.2, §28), `docs/RISKS.md` (R-79, R-81, R-82), `docs/TECHNICAL_DECISIONS.md` (ADR-050…ADR-052, раздел 60.5).

Проверки: `npm test` 130/130, `npm run typecheck` 9/9, `npm run build` 9/9, `npm run check:deps` 11/11, `npm run check:sqlite` 17/17, `npm audit` — 0 уязвимостей; реестры непрерывны (R-01…R-82, ADR-001…ADR-052). Отчёт: `docs/reports/PRE_STAGE_04_DECISIONS_REPORT.md`; спецификация: `docs/specs/archives/012-pre-stage-04-decisions.md`. Статус: **READY FOR STAGE 4**.

### 5.7. Синхронизация распределения тест-кейсов по этапам (07.12.2026)

Независимый аудит актуальности документации выявил шесть противоречий в распределении тест-кейсов между этапами. Устранены без изменения требований кейсов и без переписывания нормативных ADR: тест-кейс распределён по уровню ответственности — ограничения схемы (этап 2), доменные правила и их отказ в HTTP-конверте (этап 4), постановка задачи и публикация результата (этап 5), файловые операции и карантин (этап 7), поведение настоящего браузера (этапы 6, 10, 11).

| ID | Противоречие | Разрешение |
|---|---|---|
| D-1 | TC-05-01…TC-05-11 отнесены к этапам 2 и 4 одновременно | этап 2: TC-05-01…TC-05-09, TC-05-11 (уровень БД); этап 4: TC-05-10 (уровень домена/API) |
| D-2 | подэтап 1.19 зависел от 1.13 и 1.15, но входит в этап 4 | обязанности разделены: уровень БД — этап 2 (1.3), доменный уровень — этап 4 (1.5, 1.6), подтверждение полной матрицы — 1.15 (этап 11) |
| D-3 | TC-04-xx привязаны к 1.5 и 1.8, TC-15-xx — к 1.26 | этап 4: TC-04-01…TC-04-04, TC-04-09, TC-04-10, TC-15-01…TC-15-05; этап 5: TC-04-05…TC-04-08, TC-15-06, TC-15-07; 1.26 разделён по уровням |
| D-4 | TC-16-10…TC-16-12 не отнесены ни к одному этапу | этап 6: TC-16-10…TC-16-12 (browser-level); этап 10: TC-16-13; этап 11: закрытие полного browser-level набора |
| D-5 | §10.1 плана ссылался на §10.3 вместо §10.6 | ссылка исправлена на §10.6 |
| D-6 | TC-10-xx и TC-11-xx отнесены к этапу 4 целиком, хотя часть кейсов требует jobs, worker'а, карантина, canonical approve и экспорта проекта | этап 4: TC-10-01…TC-10-04, TC-10-09, TC-11-01…TC-11-07, TC-11-09…TC-11-11; этап 5: TC-10-05, TC-10-08; этап 7: TC-11-08, файловая часть TC-11-07, части TC-10-06 (import assets) и TC-10-07 (чтение assets); этап 8: часть TC-10-06 (canonical approve), файловая часть TC-11-06; экспорт проекта из TC-10-07 — вне Foundation |

Матрица по кейсам — `docs/TEST_SPECIFICATION.md` §26.3. Отчёт: `docs/reports/STAGE_04_DOCUMENTATION_CONSISTENCY_REPORT.md`; спецификация: `docs/specs/archives/013-stage-04-documentation-consistency.md`.

### 5.8. Статус Stage 4: Доменное ядро backend (08.12.2026)

Подэтапы 1.5, 1.6 и 1.19 закрыты в части доменного уровня, подэтап 1.16 — в части политики архивирования, подэтап 1.26 — в части master-формата и ролей профилей. Реализованы: модули `projects` (проект, Project Bible, Production Settings, Output Profiles), `episodes` (эпизоды и сцены), `characters` (CRUD персонажей); узкий порт зависимостей домена от задач в `modules/jobs` (Job Manager появляется на этапе 5); файловая раскладка каталогов проекта и эпизода; доменный разбор входа и маппинг доменных отказов в конверт §6.3; сборка доменного ядра в `bootstrap/composition.ts` с подключением доменных маршрутов в `build-app.ts`.

| Правило | Реализация | Код отказа |
|---|---|---|
| Создание проекта — одна транзакция (`projects`, `project_bible`, `production_settings`, два `output_profiles`, `audit_logs`), при ошибке commit удаляется созданный пустой каталог | `modules/projects/project-service.ts`, `infrastructure/storage-layout.ts` | — |
| Technical параметры производства не принимаются в Bible; правила работы с персонажами разрешены | `packages/contracts/src/bible.ts`, `modules/projects/bible-service.ts` | `422 DOMAIN_VALIDATION_FAILED` |
| Master-холст `1920×1080`/`16:9` неизменяем | `modules/projects/production-settings-service.ts` | `409 MASTER_FORMAT_IMMUTABLE`, `409 MASTER_ASPECT_RATIO_NOT_ALLOWED` |
| Роль профиля жёстко связана с соотношением сторон, растр master-профиля сверяется с Production Settings, одна активная роль | `modules/projects/output-profile-service.ts` | `409 OUTPUT_PROFILE_ASPECT_MISMATCH`, `409 OUTPUT_PROFILE_MASTER_MISMATCH`, `409 OUTPUT_PROFILE_ROLE_CONFLICT`, `409 OUTPUT_PROFILE_NAME_CONFLICT`, `500 OUTPUT_PROFILE_WRITE_FAILED` |
| `episode_number` уникален внутри проекта и повторяем в другом проекте | `modules/episodes/episode-service.ts` | `409 EPISODE_NUMBER_CONFLICT` |
| Удаление эпизода разрешено только для статуса `idea`; при активных job блокируется | `modules/episodes/episode-service.ts` | `409 EPISODE_DELETE_NOT_ALLOWED`, `409 EPISODE_DELETE_BLOCKED`, `500 EPISODE_DELETE_FAILED` |
| Удаление сцены не затрагивает завершённые jobs, audit logs и canonical materials; `queued`/`running` job блокирует удаление | `modules/episodes/scene-service.ts` | `409 SCENE_DELETE_BLOCKED`, `500 SCENE_DELETE_FAILED`, `409 SCENE_ORDER_CONFLICT` |
| Межпроектная ссылка через API отклоняется | `modules/episodes/scene-service.ts` | `409 CROSS_PROJECT_REFERENCE` |
| Архивирование идемпотентно; `running` job блокирует, `queued` отменяется в той же транзакции; в архивном проекте изменяющие операции запрещены, чтение разрешено; `unarchive` возвращает `active` без потери данных | `modules/projects/project-service.ts`, `modules/projects/project-access.ts` | `409 PROJECT_ARCHIVE_BLOCKED`, `409 PROJECT_ARCHIVED` |

Все 19 доменных кодов добавлены в единый машинный реестр `packages/contracts/src/errors.ts` (ADR-051); таблица §6.3 `docs/ARCHITECTURE.md` и список маршрутов §6.2 синхронизированы в одном изменении.

Проверки этапа: `npm test` 181/181 (99 root + 82 database; 51 новый тест в пяти файлах), `npm run typecheck` 9/9, `npm run build` 9/9, `npm run check:deps` 11/11, `npm run check:sqlite` 17/17, `npm audit` — 0 уязвимостей. Инъекция отказов транзакции выполнена настоящими SQLite-триггерами на `audit_logs`; сценарии с активными задачами используют фикстуры строк `jobs`/`job_logs` напрямую в тестовой БД.

Что осталось за рамками этапа: Job Manager и Worker Protocol (TC-04-05…TC-04-08, TC-10-05, TC-10-08, TC-15-06, TC-15-07) — этап 5; Asset Manager, карантин и файловые части TC-11-06, TC-11-07, TC-10-06, TC-10-07 — этапы 7 и 8; canonical workflow — этап 8; browser-level TC-16-10…TC-16-12 — этап 6; экспорт проекта — вне Foundation.

Открытые вопросы для владельца: этап TC-15-06/TC-15-07 (fake render adapter на этапе 5 или этап Roadmap «Animation and Render»); этап Roadmap для экспорта проекта (часть TC-10-07); подтверждение закрытия browser-level TC-16-10…TC-16-12 на этапе 6.

Отчёт: `docs/reports/STAGE_04_REPORT.md`; спецификация: `docs/specs/archives/014-stage-4-backend-domain.md`. Статус: **READY FOR STAGE 5**.

### 5.9. Статус Stage 11: Offline, backup, license gates и release gates (10.12.2026)

Foundation закрыт целиком. Этап 11 не менял доменную модель и не редактировал
применённые миграции: production backup/restore, offline-установка, диагностика и
release-гейты реализованы как отдельные процедуры вокруг уже существующего ядра.

| Подэтап | Реализация | Проверка |
|---|---|---|
| 1.15 Offline source install | `scripts/setup.mjs`, `scripts/check-offline-install.mjs`, `npm run check:offline` | `tests/stage11-scripts.test.mjs`, `npm run check:offline` (6/6) |
| 1.22 Backup и restore | `scripts/backup.mjs`, `scripts/restore.mjs`, `scripts/verify-backup.mjs`, `scripts/lib/backup-utils.mjs` | `tests/stage11-backup-restore.test.mjs` |
| 1.14 Release gates и документация | `docs/reports/STAGE_11_REPORT.md`, `docs/specs/archives/021-stage-11-offline-backup-release.md`, `README.md` | полный прогон гейтов (таблица ниже) |

Ключевые решения этапа:

1. **Production backup** — согласованная копия SQLite через SQLite backup API
   (`packages/database/src/connection/backup-database.ts`) с `integrity_check`,
   каталоги `storage/projects`, `storage/assets`, `storage/renders` и
   `manifest.json` формата `mig-studio-backup-v1` (SHA-256, размер, версия схемы).
   Каталог backup обязан находиться вне рабочего storage root. Это отдельный
   механизм: pre-migration копия `scripts/migrate.mjs` осталась своей задачей.
2. **Restore** — только в новый или пустой каталог, с проверкой SHA-256 каждого
   файла до и после копирования; рабочая студия не перезаписывается никогда.
3. **Offline-установка** — source + заранее подготовленный npm `_cacache` +
   `npm ci --offline`; portable single-file поставка не реализуется. Root
   `npm ci` не ставит Remotion/React, renderer изолирован в
   `optional/remotion-renderer` со своим lockfile.
4. **Диагностика** — `scripts/diagnostics.mjs` (отчёт по storage и БД, без
   изменений состояния) и `scripts/setup.mjs` (факты окружения). Семантика
   `GET /api/v1/diagnostics/storage` не менялась: canonical и manifests не считаются
   orphan-файлами (закреплено тестом Stage 8).
5. **Приёмка resource guard'а** — `tests/stage11-resource-guard.test.mjs`: heavy
   concurrency равен 1, запуск при недостатке RAM/disk блокируется с
   `RESOURCE_GUARD_FAILED`.

Проверки этапа: `npm test` — 311 pass / 0 fail / 1 skipped (312),
`npm test --workspace @mig-studio/frontend` — 17/17, `npm run typecheck` — 9/9,
`npm run build` — 9/9, `npm run check:deps` — 11/11, `npm run check:sqlite` — 17/17,
`npm run check:offline` — 6/6, `npm audit` — 0 уязвимостей,
`npm run test:e2e` (свободные порты 3231/4341) — 14/14.

Отчёт: `docs/reports/STAGE_11_REPORT.md`; спецификация:
`docs/specs/archives/021-stage-11-offline-backup-release.md`. Статус:
**FOUNDATION CLOSED**.

### 5.10. Статус Stage 12: First Episode Pipeline (10.12.2026)

Foundation закрыт на этапе 11; этап 12 закрывает первый производственный срез
внутри Roadmap «Animation and Render»: студия не только описывает сцену, но и
собирает из неё настоящий MP4 1920×1080 (16:9) с изображением, анимацией и
локальным звуком.

| Подэтап | Реализация | Проверка |
|---|---|---|
| Композиция сцены | `apps/backend/src/modules/production` (`composition-repository.ts`, `production-service.ts`), `packages/contracts/src/production.ts` | `tests/stage12-composition.test.mjs` |
| Локальный голос | `apps/backend/src/modules/production/voice-generation.ts` (Piper Python → Piper CLI → SAPI) | `tests/stage12-production-pipeline.test.mjs` |
| Сборка кадра | `workers/media-worker/src/render-scene.ts` (FFmpeg), `apps/backend/src/modules/production/render-snapshot.ts` | `tests/stage12-production-pipeline.test.mjs` (ffprobe) |
| Интерфейс постановки | `apps/frontend/src/modules/episodes/SceneComposer.vue` | `tests/e2e/production.spec.ts` |

Ключевые решения этапа:

1. **Композиция — структурированный документ** в `scenes.metadata_json` под
   зарезервированным ключом `composition`; схема БД не менялась (22 таблицы),
   доступ скрыт за портом `CompositionRepository`. Общий `PATCH /scenes/:sceneId`
   этот ключ не принимает.
2. **Снимок рендера** собирает backend: клиент задаёт только состав сцены,
   а пути материалов, растр, частоту кадров и тайминги определяет сервер.
   Публичный `POST /jobs` не может подменить production payload.
3. **Настоящий MP4**: H.264 (`libx264`), `yuv420p`, AAC, `+faststart`,
   1920×1080; анимация — выражения позиции по времени в `overlay`, звук —
   `adelay` + `amix`. Готовый файл проверяется `ffprobe` до переименования:
   пустой или обрезанный кадр результатом не считается.
4. **Локальный голос**: Piper (Python-сборка), Piper CLI, системный SAPI;
   при недоступности движков — честный отказ, альтернатива — ручной импорт
   аудио через Asset Manager. Фиктивных аудиофайлов не создаётся.
5. **Реальные материалы**: только Asset Manager и Canonical Workflow по точным
   `approved`-версиям; слой персонажа требует ровно один источник.
6. **Отсутствие инструмента не ломает студию**: без FFmpeg постановка рендера
   отклоняется с `RENDER_ENGINE_UNAVAILABLE`, Integration Registry показывает
   фактическую доступность движков.

Проверки этапа: `npm test` — 322 pass / 0 fail / 1 skipped (323),
`npm test --workspace @mig-studio/frontend` — 17/17, `npm run typecheck` — 9/9,
`npm run build` — 9/9, `npm run check:deps` — 11/11, `npm run check:sqlite` — 17/17,
`npm run check:offline` — 6/6, `npm audit` — 0 уязвимостей,
`npm run test:e2e` — 15/15 (включая browser E2E производства).

Отчёт: `docs/reports/STAGE_12_REPORT.md`; спецификация:
`docs/specs/archives/022-stage-12-first-episode-pipeline.md`. Статус:
**PRODUCTION SLICE READY**.

### 5.11. Корректирующий проход по код-ревью (10.12.2026)

Код-ревью от 10.12.2026 (`docs/reports/CODE_REVIEW_2026-12-10.md`) зафиксировало P0-дефекты и смежные P2-находки. Находки превращаются в спецификации `docs/specs/025…030` и закрываются реализацией, а не только отчётом.

| Спецификация | Находка | Решение | ADR |
|---|---|---|---|
| `docs/specs/archives/024-deletion-quarantine-safety.md` | P0-1: откат удаления уничтожал байты | карантин и строка операции сохраняются, решение по содержимому принимает пользователь; прерванные операции продолжаются по команде | ADR-053 |
| `docs/specs/archives/025-job-publication-robustness.md` | P0-2: необработанный reject при публикации останавливал backend; P2: общий `catch` тика, избыточные `ping`, подстановка типа задачи | сбой публикации — исход задачи (`kind: 'error'`, retry policy); тик изолирует подзадачи; `ping` ограничен интервалом heartbeat; handshake отклоняет удалённую задачу и тип вне протокола | ADR-054 |
| `docs/specs/archives/026-external-tools-integrations.md` | P1: `ffprobe`/`ffmpeg` через `spawnSync` внутри транзакции; проверка интеграций блокирует сервер; P2: кэш движков без инвалидации, тихий откат на SAPI, чтение пишет в БД, чтение WAV целиком, таймаут убивает только прямой процесс | проверки асинхронные и параллельные с дедлайном; FFmpeg проверяется явно; кэш сбрасывается по команде; выбранная модель не подменяется; чтение реестра не пишет в БД; длительность измеряется один раз и хранится в метаданных ассета; процессы завершаются вместе с деревом | ADR-055 |
| `docs/specs/archives/027-asset-import-manifest-integrity.md` | P1: исчезнувший файл превращался в `INTERNAL_ERROR`; P2: двойной обход дерева, очистка temp-файла маскировала исходную ошибку, зарезервированные имена Windows не проверялись с расширением, длина расширения не ограничена | исчезновение — доменный исход (`missingPaths`, `409 FILE_ALREADY_MISSING`, запись в журнале действий); один обход дерева; очистка не маскирует ошибку; имя в хранилище безопасно для Windows и ограничено целиком | ADR-056 |
| `docs/specs/archives/028-query-performance-data-growth.md` | P2: `GET /jobs?limit=N` читал всю таблицу; синхронный обход дерева в диагностике storage; N+1 при чтении канонических материалов; `moveAndVerify` перечитывал манифест на каждой строке; журналы росли без ротации; список ассетов читался целиком | пределы применяются в SQL; связанные данные читаются пачками; диагностика асинхронна и кэшируется на 30 с; манифест читается один раз, состояния пишутся пачками; журналы имеют срок хранения 180 дней, журнал карантина хранится бессрочно | ADR-057 |
| `docs/specs/archives/029-backend-api-correctness.md` | P2: правка эпизода требовала живого профиля роли; профиль архивировался под живыми эпизодами; `PATCH /scenes/:id` отвечал переданным запросом; `changedFields` перечислял все переданные поля; архивный проект читался не во всех модулях; передача текущего растра отклонялась; исчезнувший файл отдавался как 500; в реестре ошибок две записи в одной строке; worker-реестр бросал обычный `Error` | роль проверяется при назначении; используемый профиль не архивируется (`OUTPUT_PROFILE_IN_USE`); ответ собирается из сохранённого значения, `changedFields` — по факту изменения; архивный проект читается во всех модулях; текущий растр идемпотентен; отсутствующий файл — `404 NOT_FOUND`; реестр по одной записи на строку; worker-реестр бросает `DomainError` | ADR-058 |
| `docs/specs/archives/030-frontend-resilience.md` | P2: импорт файлов нельзя отменить и не видно прогресса; у запросов нет таймаута; любая не-`ApiError` маскируется под «Backend недоступен»; карточка задачи опрашивает журнал целиком; формат размера без гигабайт | импорт отменяем и сообщает прогресс отправки; предел ожидания запроса 30 с с отдельным сообщением; доменный отказ, отмена, ошибка транспорта и ошибка кода интерфейса различаются; журнал читается постранично (`limit`, `before`); формат размера общий и знает гигабайты | ADR-059 |

### 5.12. Этап 14: производственный профиль персонажа (12.12.2026)

Карта производственных пробелов (`docs/reports/PRODUCTION_GAP_MAP_2026-12-12.md`)
зафиксировала первый блок производства «Мирон и Гера»: персонаж нельзя
подготовить к анимации — у него нет частей тела, костей, опорных точек, поз и
голоса, а сцена помнит только один утверждённый каноничный материал.

| Спецификация | Находка | Решение | ADR |
|---|---|---|---|
| `docs/specs/archives/031-character-production-profile.md` | персонаж нельзя подготовить к анимации: нет частей тела, рига, поз и голоса; повторное производство невозможно | производственный профиль — отдельная сущность с версиями (`character_production_profiles`, `character_production_profile_versions`); документ версии описывает части тела со ссылками на материалы, кости, позы и голос; утверждённая версия неизменяема, не более одной утверждённой версии держит partial unique index; версия, привязанная к сцене, не архивируется; кинематика рига считается одним модулем для предпросмотра и рендера | ADR-060 |

Проверки прохода: `npm test` — 371 pass / 0 fail / 1 skipped (372), `npm run typecheck` — 9/9, `npm run build` — 9/9, `npm run check:deps` — 11/11. Новые сценарии закрыты тестами `tests/job-publication-failure.test.mjs`, `tests/job-scheduler-isolation.test.mjs`, `tests/job-heartbeat-ping-rate.test.mjs`, `tests/job-handshake-type.test.mjs`, `tests/integration-probe-async.test.mjs`, `tests/integration-read-only.test.mjs`, `tests/production-render-probe.test.mjs`, `tests/voice-engine-refresh.test.mjs`, `tests/voice-provider-selection.test.mjs`, `tests/deletion-manifest-missing-file.test.mjs`, `tests/deletion-manifest-single-walk.test.mjs`, `tests/asset-import-cleanup.test.mjs`, `tests/asset-import-file-name.test.mjs`.

Спецификация `docs/specs/archives/030-frontend-resilience.md` закрыта 11.12.2026: `npm test` — 415 pass / 0 fail / 1 skipped (416), `npm run test --workspace @mig-studio/frontend` — 33/33, `npm run typecheck` — 9/9, `npm run build` — 9/9, `npm run check:deps` — 11/11. Новые сценарии закрыты тестами `apps/frontend/src/shared/api/client.test.ts`, `apps/frontend/src/shared/api/errors.test.ts`, `apps/frontend/src/shared/format-bytes.test.ts`, `apps/frontend/src/modules/jobs/JobPage.test.ts`, `tests/job-log-pagination.test.mjs`.

Спецификация `docs/specs/archives/031-character-production-profile.md` закрыта 12.12.2026: `npm test` — 437 pass / 0 fail / 1 skipped (438), `npm run test --workspace @mig-studio/frontend` — 36/36, `node scripts/workspace-tasks.mjs typecheck` — 9/9, `node scripts/workspace-tasks.mjs build` — 9/9, `npm run check:deps` — 11/11. Новые сценарии закрыты тестами `tests/character-production-profile.test.mjs`, `packages/database/tests/character-production-invariants.test.mjs`, `packages/shared/tests/rig.test.mjs`, `apps/frontend/src/modules/characters/CharacterProductionPage.test.ts`. Схема БД: миграция `0001_character_production_profile` (+3 таблицы, +21 колонка) → 25 таблиц, 257 колонок, 66 индексов, 41 FK, 9 триггеров; `0000_foundation.sql` не редактировалась.

### 5.13. Этап 15: анимационная библиотека и многослойный рендер (12.12.2026)

Карта производственных пробелов (`docs/reports/PRODUCTION_GAP_MAP_2026-12-12.md`)
зафиксировала второй блок производства «Мирон и Гера»: персонажа уже можно
подготовить, но двигаться ему нечем — в кадре нет библиотеки повторно
используемых клипов, нет длительности, скорости, переходов и комбинирования
движений, а персонаж в кадре остаётся плоской картинкой.

| Спецификация | Находка | Решение | ADR |
|---|---|---|---|
| `docs/specs/archives/032-animation-library-and-multi-layer-render.md` | движение персонажа не существует: нет библиотеки клипов, нет переходов, нет управления скоростью и длительностью, нет комбинирования движений, нет синхронизации с репликой; в кадре персонаж — одна плоская картинка | анимационные клипы — библиотека проекта (`animation_clips`) с approval-циклом и иммутабельным документом; клип адресует семантические роли костей, поэтому переносим между персонажами, а совместимость с профилем проверяется при постановке; движение слоя задаётся сегментами клипа (длительность, скорость, кроссфейд), при их отсутствии подставляются `idle` и `talk` по интервалам реплик; математика клипа считается одним модулем; кадр сцены собирает worker: FFmpeg декодирует слои в raw RGBA, worker складывает части персонажа по ригу и клипу и отдаёт кадры в FFmpeg через stdin | ADR-061 |

Проверки прохода: `npm test` — 462 pass / 0 fail / 1 skipped (463), `npm run test --workspace @mig-studio/frontend` — 39/39, `node scripts/workspace-tasks.mjs typecheck` — 9/9, `node scripts/workspace-tasks.mjs build` — 9/9, `npm run check:deps` — 11/11. Новые сценарии закрыты тестами `tests/animation-clips.test.mjs`, `packages/database/tests/animation-clip-invariants.test.mjs`, `packages/shared/tests/animation.test.mjs`, `tests/stage15-multi-layer-render.test.mjs`, `apps/frontend/src/modules/animations/AnimationClipsPage.test.ts`. Схема БД: миграция `0002_animation_clips` (+1 таблица, +14 колонок, пересборка `audit_logs` под `entity_type = 'animation_clip'`) → 26 таблиц, 271 колонка, 70 индексов, 42 FK, 9 триггеров; ранее применённые миграции не редактировались.

### 5.14. Этап 16: сценарий и раскадровка (12.12.2026)

Карта производственных пробелов (`docs/reports/PRODUCTION_GAP_MAP_2026-12-12.md`)
зафиксировала третий блок производства «Мирон и Гера»: персонаж готов и
двигается, но производственный цикл не начинается с текста — у эпизода нет
сценария, у сцены нет типа кадра, движения камеры и места действия, а
постановщику нечего показать как лист кадров.

| Спецификация | Находка | Решение | ADR |
|---|---|---|---|
| `docs/specs/archives/033-script-and-storyboard.md` | производственный цикл не начинается с текста: сценарий — свободный текст без ревизий и approval-цикла, у кадра нет типа, движения камеры и локации, раскадровки нет, локации не переиспользуются между эпизодами | сцена — это кадр (пять новых колонок `scenes`, длительность остаётся существующей); сценарий эпизода — ревизия (`episode_scripts`) с lifecycle `draft → pending_approval → approved → archived` и ограничениями, которые держит сама БД; строки реплик и действий принадлежат сцене (`script_lines`) с непрерывным порядком и отдельной операцией перестановки; локации — переиспользуемые места действия проекта (`locations`) с фоном из Asset Manager; раскадровка — производная модель, собирается из сцен при каждом чтении, а математика речи и тайминга живёт в `@mig-studio/shared`; `POST /scenes/:sceneId/script/sync` переносит реплики в постановку, сохраняя уже сгенерированный голос | ADR-062 |

Проверки прохода: `npm test` — 498 pass / 0 fail / 1 skipped (499), `npm run test --workspace @mig-studio/frontend` — 46/46, `node scripts/workspace-tasks.mjs typecheck` — 9/9, `node scripts/workspace-tasks.mjs build` — 9/9, `npm run check:deps` — 11/11. Новые сценарии закрыты тестами `tests/script-storyboard.test.mjs`, `packages/database/tests/script-storyboard-invariants.test.mjs`, `packages/shared/tests/storyboard.test.mjs`, `tests/stage16-script-to-render.test.mjs`, `apps/frontend/src/modules/storyboard/StoryboardPage.test.ts`, `apps/frontend/src/modules/storyboard/LocationsPage.test.ts`. Схема БД: миграция `0003_script_storyboard` (+3 таблицы, +5 колонок `scenes`, пересборка `audit_logs` под `entity_type = 'location' | 'episode_script'`) → 29 таблиц, 305 колонок, 82 индекса, 49 FK, 9 триггеров; ранее применённые миграции не редактировались.

### 5.15. Этап 17: монтаж и сборка эпизода (12.12.2026)

Карта производственных пробелов (`docs/reports/PRODUCTION_GAP_MAP_2026-12-12.md`)
зафиксировала четвёртый блок производства «Мирон и Гера»: кадры уже
рендерятся в настоящий MP4, но эпизода из них не получается — нет порядка
кадров с переходами, нет музыки и звуков поверх речи, нет вертикального
выпуска и превью, нет самого файла эпизода.

| Спецификация | Находка | Решение | ADR |
|---|---|---|---|
| `docs/specs/archives/034-episode-assembly-and-timeline.md` | между «кадр готов» и «эпизод готов» нет ни монтажа, ни единого файла: переход между кадрами и музыку поверх речи сказать нечем; тип задачи `assemble_episode` объявлен, но исполнителя у него нет; вертикальный профиль 9:16 и превью 720p существуют как намерение, но ни один из них не получается из готовых кадров | таймлайн — производная модель из сцен: хранятся только переходы (`episode_transitions`) и аудиодорожки (`episode_audio_tracks`); жёсткая склейка — отсутствие перехода; переход накладывает кадры, поэтому длительность эпизода равна сумме кадров минус переходы, а математика живёт в `@mig-studio/shared`; длительность дорожки не хранится, а берётся из измеренной длительности ассета; эпизод собирается из уже отрендеренных сцен, снимок сборки кладёт backend; worker выполняет три прохода FFmpeg — master (`concat`/`xfade`+`acrossfade` с нормализацией timebase), адаптированный 9:16 и превью 1280×720 — и проверяет каждый результат `ffprobe`; safe area проверяется до постановки сборки | ADR-063 |

Проверки прохода: `npm test` — 524 pass / 0 fail / 1 skipped (525), `npm run test --workspace @mig-studio/frontend` — 51/51, `node scripts/workspace-tasks.mjs typecheck` — 9/9, `node scripts/workspace-tasks.mjs build` — 9/9, `npm run check:deps` — 11/11. Новые сценарии закрыты тестами `tests/episode-assembly.test.mjs`, `packages/database/tests/assembly-invariants.test.mjs`, `packages/shared/tests/timeline.test.mjs`, `tests/stage17-assembly.test.mjs`, `apps/frontend/src/modules/assembly/AssemblyPage.test.ts`. Схема БД: миграция `0004_episode_assembly` (+2 таблицы, +18 колонок) → 31 таблица, 323 колонки, 88 индексов, 52 FK, 9 триггеров; ранее применённые миграции не редактировались.

### 5.16. Этап 18: QC и инкрементальный рендер (план)

Карта производственных пробелов зафиксировала следующий блок: собранный
эпизод не проверяется автоматически, пересборка требует полного повторения,
а отчёт о качестве не отделён от самого файла. Этап добавляет проверку
целостности, длительности, разрешения, FPS и аудиопотока готового MP4,
инкрементальную пересборку только изменившейся части и превью с
водяными знаками для быстрого контроля. Спецификация будет создана перед
началом работ.

### 5.17. Этап 19: опциональная локальная генерация изображений (12.12.2026)

Карта производственных пробелов зафиксировала последний блок: фон локации и
детали кадра приходилось приносить вручную — нарисовать в сторонней программе
и импортировать в Asset Manager. Студия не умела предложить изображение, когда
локация ещё не придумана, а «комната Геры» в третьем эпизоде не должна быть
тем же файлом, что и во втором.

| Спецификация | Находка | Решение | ADR |
|---|---|---|---|
| `docs/specs/archives/036-comfyui-local-image-generation.md` | единственный незакрытый блок карты: фоны и предметы можно только импортировать вручную; тип задачи `generate_image` объявлен с этапа 1, но исполнителя у него нет; «локальная генерация изображений — ComfyUI не подключён, генерация необязательна, но ручной путь не обогащён»; риск наивного подключения: облачный сервис нарушает требование локальности, неподтверждённая лицензия модели делает картинку непригодной, а сгенерированный персонаж незаметно подменяет канонический материал | ComfyUI — **необязательный** вспомогательный источник фонов (`backgrounds`) и предметов (`props`): отсутствие сервера не ломает startup и остальные восемь этапов; адрес обязан быть **loopback** и проверяется в трёх местах (запись настроек, постановка задачи, worker перед сетью) — «ни одного облачного запроса» гарантирована кодом; **модель — запись с лицензионной цепочкой** (`generation_models`, устроена как `voice_models`), генерация разрешена только при подтверждённой карточке и разрешённом коммерческом использовании, а сводка лицензии копируется в метаданные материала; **файл чекпойнта проверяется локально до постановки**, чтобы не тратить минуты на заведомо падающий workflow; **тяжёлая работа — в worker'е** с `concurrency = 1`, встроенным workflow `txt2img` поверх `CheckpointLoaderSimple` и обязательным освобождением VRAM (`POST /free`); произвольные workflow-графы (ControlNet, Flux, img2img) не исполняются; **снимок кладёт backend**, клиент не может подменить workflow, модель, промпт, seed и адрес; **результат — материал каталога**: штатная публикация переносит файл в `renders/<job-id>/`, затем узкий порт `JobMaterializer` регистрирует его в Asset Manager идемпотентно по checksum, а сбой регистрации переводит задачу в `failed`; **персонажи этот путь не создают** — канон меняется только через Canonical Workflow | ADR-065 |

Проверки прохода: `npm test` — 571 pass / 0 fail / 1 skipped (572), `npm run test --workspace @mig-studio/frontend` — 61/61, `node scripts/workspace-tasks.mjs typecheck` — 9/9, `node scripts/workspace-tasks.mjs build` — 9/9, `npm run check:deps` — 11/11. Новые сценарии закрыты тестами `tests/generation-models.test.mjs`, `tests/generation-request.test.mjs`, `packages/media-core/tests/image-generation-workflow.test.mjs`, `workers/media-worker/tests/generate-image.test.mjs`, `tests/stage19-image-generation.test.mjs`, `apps/frontend/src/modules/generation/GenerationPage.test.ts`. Схема БД: миграция `0005_generation_models` (+1 таблица, +12 колонок) → 32 таблицы, 336 колонок, 92 индекса, 53 внешних ключа; ранее применённые миграции не редактировались.

Честность проверок: в окружении студии ComfyUI не установлен, поэтому сценарии выполняются против локального сервера-эмулятора ComfyUI (`/prompt`, `/history`, `/view`, `/free`). Это проверка протокола, публикации и каталога, а не заявление о работе на GPU; настоящий прогон на модели пользователя — ручная проверка владельца.

## 6. Стратегия тестирования

### 6.1. Уровни

| Уровень | Инструмент | Область |
|---|---|---|
| Unit | Vitest | value objects, path validation, state transitions, checksum, serializers |
| Repository | Vitest + temp SQLite | queries, constraints, migrations, cascades |
| API | Fastify `inject` + Vitest | validation, status codes, error format, permissions/policies |
| Module | Vitest | project, episode, asset, canonical, job workflows |
| Frontend unit/component | Vitest + Vue Test Utils | composables, forms, states, route rendering |
| Contract | TypeScript + Zod | frontend/backend DTO compatibility |
| Integration | Node test runner/Vitest | real temp filesystem + SQLite + renderer process |
| Browser E2E | Playwright | critical user journeys в Chromium |
| Offline smoke | скрипт test harness | блокировка внешней сети и проверка основных операций |
| Performance | custom benchmark | SQLite query, asset search, startup memory |

E2E не является единственным источником проверки business rules: критические canonical и filesystem инварианты тестируются быстрыми unit/module tests.

### 6.2. Обязательные test cases

Документированные test cases по замечаниям технического и независимого аудита вынесены в отдельный документ `docs/TEST_SPECIFICATION.md`: для каждого из 26 ISSUE указаны ID, исходное состояние, действие, ожидаемый результат, ожидаемое состояние БД и проверяемый инвариант, включая negative-сценарии, rollback и восстановление после аварий.

Всего задокументировано 296 test cases. Группы по замечаниям:

| ISSUE | Test cases | Ключевые группы |
|---|---|---|
| ISSUE-01 | TC-01-01…TC-01-08 | порядок archive-old → approve-new, отказ прежнего порядка, rollback, checksum mismatch, restore superseded |
| ISSUE-02 | TC-02-01…TC-02-11 | Host/Origin/`X-Mig-Request`/`Sec-Fetch-Site`, CORS, path traversal, откат отклонённого запроса |
| ISSUE-03 | TC-03-01…TC-03-06 | root lockfile без Remotion, отдельный lockfile renderer'а, работа без renderer'а, `RENDER_ADAPTER_UNAVAILABLE` |
| ISSUE-04 | TC-04-01…TC-04-10 | дефолтные профили, одна активная роль, сверка с Production Settings, snapshot, откат записи, recovery |
| ISSUE-05 | TC-05-01…TC-05-11 | запрет межпроектных ссылок, `foreign_key_check`, легитимные связи, откат транзакции |
| ISSUE-06 | TC-06-01…TC-06-12 | handshake, несовместимая версия, heartbeat timeout, retry, cancel, идемпотентность, рестарт backend, запрет записи в SQLite |
| ISSUE-07 | TC-07-01…TC-07-07 | запрет структурированных персонажей и технических параметров в Bible, разрешённые правила, откат невалидной правки |
| ISSUE-08 | TC-08-01…TC-08-10 | дубликаты в global/project scope, сосуществование scope, регистронезависимость, откат регистрации, recovery |
| ISSUE-09 | TC-09-01…TC-09-10 | quarantine, запрет удаления canonical, авария на каждой фазе, идемпотентный recovery, orphan-диагностика |
| ISSUE-10 | TC-10-01…TC-10-09 | blocking running job, отмена queued в транзакции, идемпотентность, запрет изменений после archive, unarchive |
| ISSUE-11 | TC-11-01…TC-11-11 | blocking jobs, сохранение jobs/audit/canonical, перенос файлов в quarantine, откат и recovery |
| ISSUE-12 | TC-12-01…TC-12-11 | каноническое значение nullability каждого поля, реестр nullable-полей, смысл `NULL`, сверка реестра с фактической схемой, согласованность `jobs.project_id` с CHECK |
| ISSUE-13 | TC-13-01…TC-13-19 | manifest для файла и дерева, пофайловые checksum, частичный сбой перемещения, посторонние файлы, `DELETE_TARGET_IN_USE`, recovery, канонизация путей, symlink, терминальные состояния |
| ISSUE-14 | TC-14-01…TC-14-18 | attempt id и fencing token, изоляция temp-каталогов, отклонение позднего сообщения, отмена, повторный запуск, падение backend, атомарный захват публикации, durable-манифест |
| ISSUE-15 | TC-15-01…TC-15-07 | неизменяемый master 16:9, запрет 9:16 в роли master, привязка роли к соотношению, safe area, читаемость, заполнение кадра |
| ISSUE-16 | TC-16-01…TC-16-14 | Host, Origin, `Origin: null`, Fetch Metadata, `X-Mig-Request`, non-browser клиент, DNS rebinding, cross-site, sandboxed iframe, границы гарантий |
| ISSUE-17 | TC-17-01…TC-17-12 | срок хранения, восстановление, очистка, гонка restore/cleanup, нехватка диска, сбой удаления, состав `audit_logs`, политика восстановления |
| ISSUE-18 | TC-18-01…TC-18-07 | проверка внешних инструментов вне request path и вне транзакции, дедлайн, явная инвалидация, probe async, render-probe, voice |
| ISSUE-19 | TC-19-01…TC-19-06 | исчезнувший файл как доменный исход, `missingPaths`, один обход дерева, безопасное имя файла в хранилище, очистка временного импорта |
| ISSUE-20 | TC-20-01…TC-20-06 | пределы списков в SQL, пакетное чтение вместо N+1, асинхронная диагностика storage, срок хранения журналов, ротация только журналов |
| ISSUE-21 | TC-21-01…TC-21-06 | роль профиля выдачи при назначении, `OUTPUT_PROFILE_IN_USE`, ответ сцены из сохранённых метаданных, `changedFields`, архивный проект только на чтение, `MASTER_FORMAT_IMMUTABLE` |
| ISSUE-22 | TC-22-01…TC-22-07 | отменяемый импорт с прогрессом, предел ожидания запроса, различение причин отказа, постраничный журнал задачи, единый формат размера |
| ISSUE-23 | TC-23-01…TC-23-19 | профиль персонажа: версии, части тела, кости, позы, голос, approval-цикл, привязка к сцене, кинематика рига, страница профиля |
| ISSUE-24 | TC-24-01…TC-24-14 | клипы: lifecycle, роли костей, сегменты движения в слое сцены, совместимость с профилем, авто-подстановка `idle`/`talk`, многослойный кадр, страница клипов |
| ISSUE-25 | TC-25-01…TC-25-16 | сценарий эпизода: ревизия, approval-цикл, строки сценария и порядок, локации с фоном из Asset Manager, раскадровка как производная модель, синхронизация с постановкой и сохранение голоса |
| ISSUE-26 | TC-26-01…TC-26-17 | монтаж: таймлайн как производная модель, переходы с наложением кадров, аудиодорожки, пакетный рендер, сборка эпизода в три MP4, safe area, страница монтажа |

Ниже — перечень обязательных групп test cases. Он не заменяет `docs/TEST_SPECIFICATION.md`, а задаёт минимальный охват.

#### Projects и episodes

- project create/read/update;
- unique episode number внутри project;
- episode number может повторяться в другом project;
- draft episode удаляется с cascade scenes;
- non-draft episode не удаляется обычным delete endpoint;
- archive сохраняет данные;
- restart сохраняет project, episode и scene;
- archive при `running` job отклоняется с `PROJECT_ARCHIVE_BLOCKED`;
- archive отменяет `queued` job в той же транзакции и пишет audit;
- повторный archive идемпотентен;
- после archive новый job и изменяющие операции отклоняются;
- unarchive возвращает проект в `active` без потери данных;
- удаление сцены при `queued`/`running` job отклоняется с `SCENE_DELETE_BLOCKED`;
- удаление сцены сохраняет завершённые jobs, результаты и audit logs.

#### Asset Manager

- импорт одного и нескольких файлов;
- потоковый импорт: файл не загружается в память целиком;
- лимит файла 1 GB и лимит пакета 5 GB применяются; оба значения настраиваются;
- превышение лимита прерывает импорт, удаляет temp-файл и возвращает понятную ошибку с фактическим значением;
- нехватка свободного места, неверный MIME или расширение останавливают импорт до записи metadata;
- поиск по имени и description;
- фильтр по category, status, episode;
- metadata возвращается без абсолютного path;
- файл отсутствует на диске — metadata показывается как missing;
- повторный SHA-256 не создаёт второй file row;
- архивирование не удаляет bytes;
- delete ordinary asset переносит файл в quarantine и удаляет row; операция фиксируется в `deletion_operations` с одной записью манифеста; физическое удаление файла — после истечения срока хранения;
- удаление каталога создаёт манифест с записью на каждый файл, индивидуальным SHA-256 и размером;
- файл, не перечисленный в манифесте, не перемещается и не удаляется;
- файл, используемый другой живой сущностью, приводит к `DELETE_TARGET_IN_USE`;
- частичный сбой перемещения оставляет операцию в `moving` и пишет `QUARANTINE_MOVE_FAILED`;
- авария между перемещением файла и коммитом metadata оставляет операцию в `prepared`, startup recovery её завершает;
- startup recovery идемпотентен: повторный запуск не меняет уже обработанную операцию;
- path traversal, absolute path, UNC path и double extension отклоняются;
- executable MIME/extension отклоняются;
- atomic import оставляет temp cleanup при ошибке.

#### Production Settings

- production settings создаются вместе с проектом и имеют значения по умолчанию;
- project bible не содержит технических полей FPS, разрешения и экспорта;
- обновление settings проходит отдельный validation и пишет отдельный audit action;
- неверный FPS, неподдерживаемое соотношение сторон или недопустимое разрешение отклоняются;
- master-холст закреплён на `1920×1080`/`16:9`: изменение отклоняется с `MASTER_FORMAT_IMMUTABLE`, иное соотношение — с `MASTER_ASPECT_RATIO_NOT_ALLOWED`;
- профиль с ролью `master` обязан иметь `16:9` и растр master'а, профиль с ролью `adapted` — `9:16`; нарушение — `OUTPUT_PROFILE_ASPECT_MISMATCH`;
- изменение settings не меняет творческие разделы Bible и наоборот.

#### External tools

- отсутствующий FFmpeg даёт статус `unavailable` и понятное сообщение без stack trace;
- версия и build configuration FFmpeg читаются и показываются в Settings;
- путь к executable настраивается пользователем и проверяется на существование;
- Piper определяется как отдельный локальный инструмент; код движка не импортируется в приложение;
- voice-модель без MODEL_CARD или без подтверждённой цепочки не может быть выбрана для production job;
- `ru_RU-denis-medium` проходит проверку только при подтверждённой цепочке CC0 → `nl_BE-rdh-medium` (CC0, trained from scratch).

#### Canonical protection

- обычный asset endpoint не может создать canonical row;
- ordinary import не может выбрать canonical path;
- approved version получает content-immutable trigger;
- checksum mismatch блокирует approval;
- новая version не изменяет bytes предыдущей;
- canonical projection нельзя удалить прямым SQL или обычным API;
- archive сохраняет старую version;
- сцена фиксирует exact approved canonical version;
- canonical reference нельзя создать без соответствующего `scene_characters` link;
- approval новой version не переключает сцену неявно;
- archived canonical version требует явного rebind перед новым production render;
- удаление canonical version блокируется;
- обычный delete canonical projection блокируется;
- audit log содержит actor, action, entity, reason и checksums;
- generator adapter не имеет write target в canonical storage;
- approval выполняется в порядке archive-old → approve-new; прежний порядок отклоняется unique index;
- rollback approval возвращает прежнюю approved version;
- повторный approval уже утверждённой версии отклоняется;
- restore архивированной версии при наличии другой approved version отклоняется с `CANONICAL_VERSION_SUPERSEDED`.

#### Job Manager

- queued → running → completed;
- handler error → failed с safe error code/message;
- cancel queued и running job;
- restart не создаёт duplicate execution;
- orphaned running job получает timeout policy;
- progress ограничен `0..100`;
- job log сохраняет ordered entries;
- heavy job type не исполняется в-process demo executor;
- worker handshake с несовпадающей версией протокола отклоняется;
- heartbeat timeout переводит job в `failed` или возвращает в `queued` согласно retry policy;
- graceful cancellation подтверждается worker'ом, force termination переводит job в `cancelled`;
- повторная попытка не создаёт дублирующий файл и не перезаписывает готовый результат;
- worker не может записать в SQLite;
- каждая попытка хранится в `job_attempts` с монотонным `seq`, который не переиспользуется после удаления строки;
- worker пишет только в temp-каталог своей попытки; финальный путь результата worker'у неизвестен;
- backend отклоняет сообщение с несовпадающим `attemptId` или `fencingToken`; позднее сообщение от старой попытки даёт `STALE_ATTEMPT_REJECTED` и не меняет состояние job'а;
- результат вне temp-каталога попытки или с несовпадающим checksum не публикуется;
- отмена запрошена — результат не публикуется, job переводится в `cancelled`;
- падение backend между проверкой и публикацией приводит к новой попытке с большим токеном, а не к двойной публикации;
- падение backend после rename, но до commit, восстанавливается сверкой checksum;
- право на публикацию захватывается атомарно: переход в `publishing` даёт ровно одного победителя, пока попытка в `publishing`, новые попытки для job'а не выделяются;
- durable-манифест публикации сохраняется в `job_attempts.result_manifest_json` до любого `rename`, и reconciliation после рестарта опирается именно на него;
- финальный путь результата вычисляет backend из `job_id`; worker не может его задать;
- повторная доставка того же `completed` отклоняется с `ATTEMPT_NOT_PUBLISHABLE` и не публикует результат повторно;
- попытка без выделенного temp-каталога не публикует результат (`ATTEMPT_NOT_STARTED`).

#### Integrations

- отсутствующий executable даёт `unavailable`;
- неверный configured path даёт `misconfigured`;
- startup не запускает probe commands;
- status cache имеет TTL;
- network adapter не вызывается без явного configured endpoint;
- details не содержат secrets или абсолютных path.

#### Browser perimeter

- чужим `Host` на любом методе — `HOST_NOT_ALLOWED`; `Host` с неверным портом — `HOST_NOT_ALLOWED`;
- `Origin: null` — `ORIGIN_NOT_ALLOWED`; `Origin` вне allowlist — `ORIGIN_NOT_ALLOWED`;
- `Sec-Fetch-Site: cross-site` без разрешённого `Origin` — `CROSS_SITE_REQUEST_BLOCKED`; с разрешённым dev-origin — допускается;
- `Sec-Fetch-Mode: navigate` на изменяющем методе — `CROSS_SITE_REQUEST_BLOCKED`;
- изменяющий метод без `X-Mig-Request` — `CSRF_HEADER_MISSING`; с неверным значением — `CSRF_HEADER_INVALID`;
- запрос без `Origin` и без Fetch Metadata допускается: CLI и тестовый harness работают;
- preflight от недоверенного origin не подтверждается: `Access-Control-Allow-Origin` отсутствует;
- отклонённый запрос не меняет состояние БД и не пишет `audit_logs`;
- browser-level: cross-site страница и sandboxed iframe не могут изменить состояние; DNS rebinding подменой `Host` даёт 403;
- same-origin form POST, отправленный навигацией, отклоняется с `CROSS_SITE_REQUEST_BLOCKED` (сознательный размен, UI навигационные form POST не использует);
- границы гарантий зафиксированы: `X-Mig-Request` не является самостоятельной защитой, посторонний локальный процесс perimeter'ом не блокируется.

#### Quarantine

- удалённая сущность восстанавливается до физического удаления: файлы возвращаются на исходные места, metadata восстанавливается;
- очистка запускается backend при старте и по расписанию; незавершённые операции очисткой не затрагиваются;
- гонка restore/cleanup: ровно один победитель, проигравший получает `QUARANTINE_STATE_CHANGED` и файлы не трогает;
- нехватка места при удалении даёт `INSUFFICIENT_SPACE_FOR_QUARANTINE`, операция не создаётся;
- сбой во время физического удаления оставляет операцию в `deleting` с `error_code`, recovery повторяет удаление;
- частично удалённый payload не восстанавливается — `QUARANTINE_RESTORE_IMPOSSIBLE`;
- после удаления строки `deletion_operations` в `audit_logs` остаётся запись с `manifestDigest`, `entryCount`, `totalBytes` и `outcome`;
- пока срок хранения не подтверждён, автоочистка не выполняется;
- пути манифеста канонизированы: эквивалентные формы не создают двух записей, symlink не попадает в манифест и не следует;
- корень удаления проверяется по закрытому списку deletable roots: посторонний корень — `DELETE_ROOT_NOT_ALLOWED`, canonical — `CANONICAL_DELETE_FORBIDDEN`;
- несовпадение checksum приводит к откату перемещения и состоянию `aborted`, а не к бесконечному retry;
- состояние `aborted` возвращает перемещённые файлы на исходные места, удаляет строку операции и оставляет след в `audit_logs`;
- восстановление не перезаписывает существующий файл (`QUARANTINE_RESTORE_TARGET_EXISTS`) и проверяет checksum до возврата (`QUARANTINE_CHECKSUM_MISMATCH`);
- посторонний файл, появившийся в исходном каталоге после манифеста, не удаляется и не мешает завершению операции.

#### Migrations

- clean install;
- all migrations applied;
- `foreign_key_check` пуст;
- `integrity_check` = `ok`;
- seed idempotent;
- fixture upgrade сохраняет данные;
- rollback на test fixture работает;
- nullability фактической схемы совпадает с реестром 2.5.1;
- `job_attempts.seq` монотонно возрастает и не переиспользуется после удаления строки;
- манифест операции удаления содержит ровно одну запись при `scope = 'file'` и непустой набор при `scope = 'tree'`;
- удаление проекта при живых jobs отклоняется ограничением внешнего ключа, а не падает с `CHECK constraint failed`; порядок «открепить jobs → удалить проект» соблюдён.

### 6.3. Browser E2E journeys

1. Запустить студию, создать project, создать episode.
2. Импортировать обычный asset, найти его поиском, открыть metadata.
3. Создать canonical draft, отправить на approval, подтвердить.
4. Попытаться заменить approved canonical file через обычный UI и убедиться, что доступен только явный replacement workflow.
5. Запустить demo job и увидеть итоговый status/log.
6. Перезапустить backend и проверить сохранность данных.
7. Удалить ассет, открыть раздел карантина и восстановить его до истечения срока хранения.
8. Проверить, что страница с чужого origin не может изменить состояние через UI-эндпоинт.
9. Проверить, что запрос с подменённым `Host` отклоняется с `HOST_NOT_ALLOWED`.
10. Проверить, что sandboxed iframe не может выполнить изменяющий запрос.

### 6.4. Security release gate

Перед release выполняются обязательные negative tests:

- traversal через `..`, absolute path, UNC path, NTFS ADS, symlink/reparse point и double extension;
- shell injection в name, path, job input и tool arguments;
- oversized multipart body и file count;
- превышение лимита файла и лимита пакетного импорта;
- запись production settings с невалидным FPS, разрешением или соотношением сторон;
- executable MIME и запрещённые расширения;
- попытка выбрать canonical storage path из обычного API;
- прямой SQL delete canonical projection/version;
- попытка изменить checksum/path утверждённой version;
- unscoped project ID в URL и query;
- error response не содержит stack trace, absolute path, SQL и credentials;
- user-provided value не попадает в shell command;
- foreign key check и integrity check после destructive fixture;
- запрос с подменённым `Host` отклоняется с `HOST_NOT_ALLOWED`;
- запрос с чужим `Origin` на изменяющем методе отклоняется с `ORIGIN_NOT_ALLOWED`;
- запрос с `Origin: null` отклоняется с `ORIGIN_NOT_ALLOWED`;
- запрос с неверным значением `X-Mig-Request` отклоняется с `CSRF_HEADER_INVALID`;
- запрос с `Sec-Fetch-Mode: navigate` на изменяющем методе отклоняется с `CROSS_SITE_REQUEST_BLOCKED`;
- запрос с не-loopback адресом удалённого сокета отклоняется с `REMOTE_ADDRESS_NOT_ALLOWED`;
- preflight от недоверенного origin не подтверждается: `Access-Control-Allow-Origin` отсутствует;
- browser-level: cross-site страница и sandboxed iframe (`Origin: null`) не могут изменить состояние;
- browser-level: DNS rebinding подменой `Host` даёт `403 HOST_NOT_ALLOWED`;
- изменяющий запрос без `X-Mig-Request` отклоняется с `CSRF_HEADER_MISSING`;
- запрос с `Sec-Fetch-Site: cross-site` отклоняется с `CROSS_SITE_REQUEST_BLOCKED`;
- безопасный GET без `Origin` и `Sec-Fetch-Site` проходит (CLI и тесты работают);
- изменяющий запрос без `Origin` и `Sec-Fetch-Site` проходит (CLI работает);
- попытка указать абсолютный путь или `..` в API отклоняется с `PATH_OUTSIDE_STORAGE_ROOT`;
- worker-процесс, обращающийся к HTTP API, получает 403 и не обходит проверку внутренним маршрутом.

Ни один security gate не откладывается до интеграционных этапов.

### 6.5. Test data

- UUID генерируется детерминированно в unit tests.
- Integration tests используют отдельный temp directory на test.
- Пользовательские бинарные fixtures создаются в test и малы по размеру.
- Seed не используется как источник fake character data.
- Тесты не пишут в реальный `storage/`.

## 7. Этап 2: Production Content

### Цель

Превратить foundation в рабочий инструмент подготовки содержания.

### Deliverables

- полноценный редактируемый Project Bible;
- character sheet manager с workflow approval;
- сценарный редактор и импорт сценария;
- scene/shot structure и подготовка раскадровки;
- asset tagging, collections и usage graph;
- episode production checklist;
- versioned export/import project package;
- backup/restore UI;
- расширенные audit history и search.

### Критерии выхода

- пользователь может пройти путь от Bible до утверждённой сцены без ручного редактирования JSON;
- каждый использованный asset виден в сцене;
- backup восстанавливается в отдельный каталог и проходит checksum verification;
- versioned project package содержит manifest и понятную схему.

## 8. Этап 3: Automation Adapters

### Цель

Подключить реальные локальные инструменты без нарушения автономности основного приложения.

### Deliverables

- `FfmpegMediaProcessingAdapter` с проверкой доступности, версии, capabilities и operation manifest; используется отдельно установленная сборка, состав и лицензия которой документированы;
- `ComfyUiProviderAdapter` для локального endpoint;
- `PiperTtsProviderAdapter` с реестром voice-моделей и явной проверкой MODEL_CARD chain;
- `OpenToonzAnimationAdapter` после прототипа headless workflow;
- Python worker с versioned JSON protocol;
- retry, timeout и cancellation policy;
- resource limits для GPU/CPU/disk;
- установка и проверка лицензий голосовых моделей.

### Критерии выхода

- каждый adapter имеет отдельные unit/contract tests;
- отсутствие tool не ломает studio startup;
- generated output сохраняется как обычный asset с provenance;
- generator никогда не пишет в canonical storage;
- тяжёлые операции запускаются только вручную;
- для каждой подключённой voice-модели зафиксированы MODEL_CARD, лицензия датасета, базовая модель и цепочка обучения;
- FFmpeg поставляется пользователем: приложение не встраивает и не распространяет binary.

### Что уже сделано этапом 19 (12.12.2026)

Локальный адаптер генерации подключён: ComfyUI обслуживает локальный
loopback-endpoint, версия читается из `comfyui_version.py`, адрес и каталог
установки задаются пользователем (`app_settings.tool_paths` или переменные
окружения). Генератор выдаёт фоны и предметы, результат становится обычным
материалом каталога с происхождением, а персонажи и канонические материалы
этим путём не создаются. Отсутствие ComfyUI не ломает studio startup: остальные
адаптеры и задачи работают как работали. Подробности — §5.17, ADR-065.

## 9. Этап 4: Animation and Render

### Цель

Собрать независимую сцену и эпизод в видео.

### Deliverables

- production-ready Remotion scene composition — подключается только после письменного подтверждения применимости Free License;
- episode assembly composition;
- 16:9 production и 9:16 secondary output;
- scene cache и dependency manifest;
- preview render на 1280×720;
- OpenToonz round-trip для animation assets;
- FFmpeg post-processing и audio mix;
- render provenance с input checksums.

### Критерии выхода

- сцена рендерится повторно без ручного копирования файлов;
- изменение одной сцены не требует повторного render остальных;
- interrupted render можно безопасно повторить;
- output manifest воспроизводим.

### Что уже сделано этапом 12 (10.12.2026)

Первый производственный срез внутри этого этапа закрыт: сцена описывается
композицией, локальный голос синтезируется на машине, FFmpeg собирает кадр
1920×1080 (16:9) со звуком, результат проверяется `ffprobe` и воспроизводится
повторно. Не закрыты этим этапом: Remotion-композиции и episode assembly,
OpenToonz round-trip, 9:16 secondary output, preview render 1280×720, scene cache
и render provenance. Ограничения текущего конвейера: 2D-слои из загруженных
изображений с шаблонной анимацией, ручной тайминг реплик, один профиль выдачи
на рендер.

### Что уже сделано этапами 17—18 (12.12.2026)

Сборка эпизода закрыта этапом 17: таймлайн — производная модель из сцен,
монтаж склеивает готовые кадры в master 1920×1080, делает вторичный выход
9:16 и превью 1280×720, safe area проверяется до постановки сборки. Контроль
качества и повторное производство закрыты этапом 18: preflight отвечает
списком находок и ничего не сохраняет, кэш сцен существует как производная
модель (отпечаток кадра — SHA-256 от канонического JSON снимка рендера), пакетный
рендер переиспользует готовые кадры и перерисовывает только изменившиеся
сцены, упавшая сцена ставится заново.

Остаются незакрытыми в этом этапе: Remotion-композиции, OpenToonz round-trip и
render provenance с input checksums (отпечаток кадра покрывает актуальность
кадра, но не хранит checksum входных материалов).

## 10. Этап 5: Quality, Archive and Scale

### Цель

Подготовить студию к регулярной коммерческой производственной работе.

### Deliverables

- QC checklist: image, audio, timing, captions, formats;
- автоматические технические probes;
- human approval checkpoints;
- archive/export presets;
- multi-project switcher;
- storage usage dashboard;
- performance profiling на реальной библиотеке;
- backup retention и disaster recovery drill;
- письменное подтверждение применимости Remotion Free License для сценария студии и решение по codec patents;
- решение по формату поставки студии и проекта.

### Критерии выхода

- episode можно передать из production в archive без потери provenance;
- restore проверен на отдельной машине;
- startup, import и render укладываются в согласованные performance budgets;
- юридически значимые optional tools имеют зафиксированную лицензию и model card.

## 11. Отложенные решения

| Решение | Когда принимается | Почему не сейчас |
|---|---|---|
| FTS5 для глобального asset search | после измерения размера библиотеки | обычный индекс достаточен для foundation |
| Desktop wrapper/Electron | после подтверждения desktop use case | browser-first проще и легче переносится |
| отдельный daemon queue | при нескольких concurrent workers | SQLite queue достаточна для одного backend |
| distributed object storage | не планируется для local edition | противоречит локальной модели |
| online collaboration | не планируется для первого этапа | отсутствует потребность и усложняет security |
| multi-version Bible snapshots | вместе с audit timeline | JSON-секции не заменяют полноценную историю |
| GPU scheduling | в этапе automation | требует реального ComfyUI профиля |
| автоматическое распознавание duplicate | после hash + perceptual hash prototype | perceptual hash может давать ложные совпадения |
| переход на TypeScript 7.x | после стабильной поддержки в Vue/Volar | отдельный ADR-040; baseline 6.0.3 покрывает текущий toolchain |
| полное удаление проекта | после export/backup policy | archive-only достаточно для Foundation; canonical history не должна теряться |
| portable single-file поставка | не планируется | решение 05.12.2026: обычная структура установки |
| история Production Settings snapshots | вместе с audit timeline | section-level audit не заменяет полноценную историю |

## 12. Гейты перед следующим этапом

Этап не закрывается, если:

- есть критический failing test;
- build/typecheck не проходит;
- startup требует сети или optional tool;
- изменение canonical file возможно через обычный API;
- абсолютный path или stack trace попадает в UI;
- тяжёлый процесс стартует вместе с backend;
- документация заявляет функциональность, которой нет;
- lockfile не воспроизводит установку;
- backup не проходит проверку checksum;
- решение требует платной лицензии и не отмечено как явное продуктовое ограничение;
- Remotion стал обязательной зависимостью без подтверждения применимости Free License;
- технические параметры производства вернулись в Project Bible или дублируются в двух местах;
- импорт перестал быть потоковым или перестал применять настраиваемые лимиты;
- root `npm ci` начал устанавливать Remotion/React-зависимости;
- backend перестал проверять `Host`/`Origin`/custom header или начал слушать не только `127.0.0.1`;
- в БД появилась связь между сущностями разных проектов;
- approval canonical version перестал быть атомарным или порядок archive/approve изменён;
- удаление содержимого перестало проходить через quarantine, журнал операций и манифест;
- файл, не перечисленный в манифесте удаления, удаляется;
- worker публикует результат сам или сообщение устаревшей попытки меняет состояние job'а;
- master-холст стал настраиваемым или профилю с ролью `master` назначено `9:16`;
- browser perimeter перестал проверять `Origin: null`, `Sec-Fetch-Mode` или адрес удалённого сокета;
- карантин стал безвозвратной корзиной: восстановление до физического удаления недоступно;
- архивирование проекта начало отменять `running` job или пропускать отмену `queued` job;
- удаление сцены начало терять результаты завершённых render job или audit logs;
- устаревшая попытка получила возможность опубликовать результат в файловую систему: право на публикацию перестало захватываться атомарно, либо durable-манифест публикации не сохраняется до `rename`;
- пути манифеста перестали канонизироваться, symlink начали попадать в манифест или корень удаления перестал проверяться по allowlist;
- операция удаления перестала иметь терминальное состояние: несовпадение checksum больше не приводит к `aborted`, а строка операции застревает в `moving`;
- восстановление начало перезаписывать существующий файл или возвращать файл без сверки checksum;
- удаление проекта начало падать с `CHECK constraint failed` вместо отказа по внешнему ключу;
- для нового замечания ревью нет test case в `docs/TEST_SPECIFICATION.md`;
- рендер вернул фиктивный или пустой файл: результат не проходит проверку `ffprobe` до публикации;
- клиент может подменить снимок production render через публичный `POST /jobs`;
- общий `PATCH /scenes/:sceneId` принимает зарезервированный ключ `composition`.

Статус гейтов на 10.12.2026 (этап 11): нарушенных гейтов нет. Разбор «гейт →
проверка → результат» приведён в `docs/reports/STAGE_11_REPORT.md`; полный прогон:
`npm test`, `npm run typecheck`, `npm run build`, `npm run check:deps`,
`npm run check:sqlite`, `npm run check:offline`, `npm audit`, `npm run test:e2e`.

Статус гейтов на 10.12.2026 (этап 12): нарушенных гейтов нет. Разбор «гейт →
проверка → результат» приведён в `docs/reports/STAGE_12_REPORT.md`; полный прогон —
тот же список команд плюс browser E2E производства (`tests/e2e/production.spec.ts`).

## 13. Ближайшие решения для согласования

Решения, закрытые согласованием 05.12.2026, вынесены в `docs/TECHNICAL_DECISIONS.md`, раздел 60.2; решения корректирующего прохода ревью — в разделе 60.1; решения второго корректирующего прохода аудита — в разделе 60.3; решения третьего корректирующего прохода аудита — в разделе 60.4; решения, закрытые 07.12.2026 при подготовке к Stage 4 (ADR-050, ADR-051, ADR-052), — в разделе 60.5. Открыты следующие вопросы:

1. Выбрать конкретную сборку FFmpeg (LGPL-compatible вариант) и принять решение по codec patents и форматам H.264/HEVC/AAC.
2. Направить письменный запрос в Remotion и дождаться подтверждения применимости Free License к сценарию локального single-user automation tool.
3. Определить fallback persistence-драйвера на случай, если нативная установка `better-sqlite3` под Node.js `24.23.0` не пройдёт проверку; решение принимается по отчёту о неуспехе.
4. Утвердить перечень Piper voice-моделей кроме `ru_RU-denis-medium` и проверить их MODEL_CARD chain.
5. Зафиксировать значения по умолчанию для пользовательского хранилища и направление backup вне рабочего диска.
6. Определить формат истории Production Settings (snapshot или section-level audit) на этапе Production Content.
7. Определить момент и условия перехода на TypeScript 7.x (отдельный ADR-040).
8. Определить формат распространения студии и проекта (installer, export-архив) на этапе Quality and Scale.
9. **Подтвердить срок хранения и квоту карантина.** Механизм зафиксирован в ADR-046: `app_settings.quarantine_policy` (`retention_days`, `quota_bytes`, `cleanup_interval_minutes`), очистку запускает backend, восстановление возможно до физического удаления. Числовое значение не назначается произвольно, ни один вариант не выбран документацией. Варианты: A — 7 дней и 10 GB; B — 30 дней и 25 GB; C — автоматический TTL выключен, только ручная очистка. До выбора варианта автоочистка не выполняется, UI предупреждает о неограниченном росте карантина.
10. Определить allowlist ролей Output Profile за пределами `master` и `adapted` (ADR-044).
11. Определить, нужен ли `Sec-Fetch-Dest` как сигнал допуска; сейчас он не используется (ADR-045).
12. Определить поведение восстановления при конфликте по исходному пути: сейчас перезапись запрещена и операция отклоняется с `409 QUARANTINE_RESTORE_TARGET_EXISTS`. Альтернатива — «восстановить под другим именем» с уведомлением пользователя — требует продуктового решения (ADR-048).
13. Определить, должен ли непустой исходный каталог после удаления быть удалён принудительно или оставаться с диагностикой; сейчас он остаётся, а факт фиксируется как `DELETE_SOURCE_NOT_EMPTY` (ADR-048).

Закрыто решением владельца от 06.12.2026: вопрос 3 (fallback persistence-драйвера на случай неуспешной проверки `better-sqlite3` под Node.js `24.23.0`). Проверка пройдена, зафиксирован драйвер `better-sqlite3 13.2.0`, fallback (`node:sqlite`) не применяется; требования к MSVC Build Tools зафиксированы в §3.2, отчёт — `docs/reports/SETUP_GATE_DECISIONS_REPORT.md`.

Закрыто решением владельца от 07.12.2026 при подготовке к Stage 4: version-контракт и транспортные коды ошибок (R-81 — ADR-050, ADR-051), расхождение TC-02-04 с ADR-045 (R-82 — нормативно ADR-045), размещение доменных repositories (R-79 — ADR-052). Решения вынесены в `docs/TECHNICAL_DECISIONS.md`, раздел 60.5; сводка — `docs/ROADMAP.md` §5.6; отчёт — `docs/reports/PRE_STAGE_04_DECISIONS_REPORT.md`.

## 14. Матрица трассировки требований

| ID | Требование | Основной документ | Проверка в Foundation |
|---|---|---|---|
| REQ-01 | Локальный запуск без auth/облака | ARCHITECTURE 3, 13–16 | health/startup/offline smoke |
| REQ-02 | Projects и Project Bible | ARCHITECTURE 7.1–7.2; DATABASE_SCHEMA 4.1–4.2 | project/Bible API и UI tests |
| REQ-03 | Characters без выдуманных данных | DATABASE_SCHEMA 4.3; ROADMAP 6.5 | seed fixture и character CRUD |
| REQ-04 | Episode lifecycle и отдельная структура | ARCHITECTURE 7.4–7.5; DATABASE_SCHEMA 4.7 | episode/scene API и restart test |
| REQ-05 | Asset import/search/filter/duplicate/delete | ARCHITECTURE 8; DATABASE_SCHEMA 4.6 | Asset Manager suite |
| REQ-06 | Canonical immutability и history | ARCHITECTURE 9; DATABASE_SCHEMA 4.4–4.5 | canonical protection suite |
| REQ-07 | Scene как независимая единица | ARCHITECTURE 7.5; DATABASE_SCHEMA 4.8–4.11 | scene link/rebind tests |
| REQ-08 | Persistent Job Manager | ARCHITECTURE 10; DATABASE_SCHEMA 4.12–4.13 | job lifecycle/restart suite |
| REQ-09 | Заменяемые адаптеры | ARCHITECTURE 11; packages/integrations plan | adapter contract/status tests |
| REQ-10 | Отдельный Remotion renderer (optional) | ARCHITECTURE 12; package plan | isolated demo render test |
| REQ-11 | SQLite/Drizzle/migrations | DATABASE_SCHEMA целиком | migration/integrity suite |
| REQ-12 | Logging/audit/version | ARCHITECTURE 14–15 | safe error и audit tests |
| REQ-13 | Filesystem security | ARCHITECTURE 8.3, 14 | security release gate |
| REQ-14 | Offline-first/optional tools | ARCHITECTURE 12.3–12.4, 16.1–16.2; RISKS 5.6 | offline CRUD/install smoke |
| REQ-15 | 16 GB resource budget | ARCHITECTURE 10.4; RISKS 5.4 | resource guard test |
| REQ-16 | Актуальные версии и лицензии | RISKS 3–5; research report | revalidation/license gate |
| REQ-17 | Полный русский desktop-first UI | ARCHITECTURE 5; ROADMAP 5.1 (1.11–1.13), 5.2 | component/browser tests |
| REQ-18 | Документация соответствует реализации | ROADMAP gates | docs review на каждом этапе |
| REQ-19 | Production Settings как отдельная сущность проекта | ARCHITECTURE 7.3; DATABASE_SCHEMA 4.17 | settings API/UI tests |
| REQ-20 | TypeScript 6.x baseline, TypeScript 7.x отдельным ADR | TECHNICAL_DECISIONS ADR-021; ROADMAP 3 | typecheck/build smoke |
| REQ-21 | Remotion не обязателен до подтверждения лицензии | TECHNICAL_DECISIONS ADR-024; research REMOTION_LICENSE_ANALYSIS | Render Adapter contract test и license gate |
| REQ-22 | FFmpeg как внешний инструмент с detection | ARCHITECTURE 11.3; TECHNICAL_DECISIONS ADR-025 | status/version/capability tests |
| REQ-23 | Piper TTS adapter и реестр voice-моделей | ARCHITECTURE 11.3; DATABASE_SCHEMA 4.18; ADR-026 | voice eligibility tests |
| REQ-24 | Потоковый импорт с настраиваемыми лимитами | ARCHITECTURE 8.2; DATABASE_SCHEMA 4.16; ADR-027 | import limit и streaming tests |
| REQ-25 | Archive-only project lifecycle | ARCHITECTURE 6.2, 7.1; DATABASE_SCHEMA 4.1; ADR-020 | archive сохраняет данные test |
| REQ-26 | Обычная структура установки, user data отдельно | ARCHITECTURE 16.2; TECHNICAL_DECISIONS ADR-028 | install layout и storage root checks |
| REQ-27 | Атомарный approval canonical version: archive-old → approve-new | ARCHITECTURE 9.2; DATABASE_SCHEMA 4.5.1, 6.4; ADR-029 | canonical approval order и rollback tests |
| REQ-28 | Browser HTTP perimeter: Host, Origin, CSRF, DNS rebinding | ARCHITECTURE 14; ADR-030 | security release gate, TC-02-01…TC-02-11 |
| REQ-29 | Remotion как opt-in install вне root npm workspaces | ARCHITECTURE 12.5; ADR-031 | root lockfile и `npm ls` check, TC-03-01…TC-03-06 |
| REQ-30 | Output Profiles как отдельная проектная сущность | ARCHITECTURE 7.6; DATABASE_SCHEMA 4.19, 6.8; ADR-032 | profile CRUD и snapshot tests, TC-04-01…TC-04-10 |
| REQ-31 | Межпроектная ссылочная целостность через composite foreign keys | ARCHITECTURE 7.5; DATABASE_SCHEMA 2.4; ADR-033 | cross-project negative matrix, TC-05-01…TC-05-11 |
| REQ-32 | Формальный Worker Protocol с идемпотентностью | ARCHITECTURE 10.5; ADR-034 | worker contract и retry tests, TC-06-01…TC-06-12 |
| REQ-33 | Граница домена Project Bible | ARCHITECTURE 7.2; DATABASE_SCHEMA 4.2; ADR-035 | Bible Zod schema tests, TC-07-01…TC-07-07 |
| REQ-34 | Уникальность `voice_models` в глобальном и проектном scope | ARCHITECTURE 11.3; DATABASE_SCHEMA 4.18; ADR-036 | voice scope tests, TC-08-01…TC-08-10 |
| REQ-35 | Безопасное удаление файла: quarantine, журнал, recovery | ARCHITECTURE 8.4; DATABASE_SCHEMA 4.20, 6.5; ADR-037 | deletion phase и recovery tests, TC-09-01…TC-09-10 |
| REQ-36 | Политика архивирования проекта при активных jobs | ARCHITECTURE 7.1; DATABASE_SCHEMA 4.1, 6.6; ADR-038 | archive policy tests, TC-10-01…TC-10-09 |
| REQ-37 | Политика удаления сцены при зависимых jobs | ARCHITECTURE 7.5; DATABASE_SCHEMA 5.1, 6.7; ADR-039 | scene delete tests, TC-11-01…TC-11-11 |
| REQ-38 | Каноническая nullability-схема: одно значение на поле, смысл `NULL` объяснён | DATABASE_SCHEMA 2.5, 2.5.1; ADR-041 | nullability reconciliation test, TC-12-01…TC-12-08 |
| REQ-39 | Manifest-модель удаляемого содержимого для файла и дерева | ARCHITECTURE 8.4; DATABASE_SCHEMA 4.20, 4.22, 6.5; ADR-042 | manifest и recovery tests, TC-13-01…TC-13-09 |
| REQ-40 | Fencing-модель Worker: attempt id, fencing token, публикация только backend'ом | ARCHITECTURE 10.5.8; DATABASE_SCHEMA 4.21, 6.9; ADR-043 | fencing и publication tests, TC-14-01…TC-14-09 |
| REQ-41 | Единственный master-формат 16:9; 9:16 — адаптированный профиль | ARCHITECTURE 7.3, 7.6.1; DATABASE_SCHEMA 4.17, 4.19, 6.10; ADR-044 | master и adaptation tests, TC-15-01…TC-15-07 |
| REQ-42 | Границы browser security perimeter и два уровня тестов | ARCHITECTURE 14.1–14.3; ADR-045 | perimeter matrix и browser E2E, TC-16-01…TC-16-14 |
| REQ-43 | Lifecycle карантина: хранение, восстановление, очистка | ARCHITECTURE 8.4.4; DATABASE_SCHEMA 4.20, 6.11; ADR-046 | quarantine lifecycle tests, TC-17-01…TC-17-10 |
| REQ-44 | Атомарная публикация результата: захват права в БД, durable-манифест, финальный путь вычисляет backend | ARCHITECTURE 10.5.8; DATABASE_SCHEMA 4.21, 4.21.1, 6.9; ADR-047 | publication capture и reconciliation tests, TC-14-10…TC-14-18 |
| REQ-45 | Безопасность путей манифеста, терминальные состояния операции удаления и политика восстановления | ARCHITECTURE 8.3, 8.4.2–8.4.4; DATABASE_SCHEMA 4.20.2, 4.22.1, 4.22.2, 6.11; ADR-048 | path canonicalization, terminal state и restore policy tests, TC-13-10…TC-13-19, TC-17-11, TC-17-12 |
| REQ-46 | Согласованность `jobs.project_id` с составными scope-FK | DATABASE_SCHEMA 4.12, 7.2; ARCHITECTURE 7.5; ADR-049 | project detach/delete order test, TC-12-09…TC-12-11 |
| REQ-47 | Честная проверка внешних инструментов: вне request path и вне транзакции, с дедлайном и явной инвалидацией | ARCHITECTURE 10.6, 11.2, 11.4; DATABASE_SCHEMA 4.6; ADR-055 | probe async/read-only/render-probe/voice tests, TC-18-01…TC-18-07 |
| REQ-48 | Исчезнувший файл — доменный исход: `missingPaths`, один обход дерева, безопасное имя файла в хранилище | ARCHITECTURE 8.2, 8.4.2; DATABASE_SCHEMA 4.22; ADR-056 | manifest missing/single-walk, import cleanup/file-name tests, TC-19-01…TC-19-06 |
| REQ-49 | Производительность чтения и управляемый рост данных: пределы в SQL, пакетное чтение, асинхронная диагностика, срок хранения журналов | ARCHITECTURE 8.2.1, 8.4.2, 15.1, 15.2; DATABASE_SCHEMA 4.13, 4.15, 4.16; ADR-057 | job limit, asset pagination, storage diagnostics, canonical query count, manifest queries и log retention tests, TC-20-01…TC-20-06 |
| REQ-50 | Корректность доменных ответов backend API: роль проверяется при назначении, используемый профиль не архивируется, ответ из сохранённого значения, архивный проект читается | ARCHITECTURE 6.3, 7.6; ADR-058 | episode profile validation, scene update response, project archive read policy, production settings idempotent patch и file response missing tests, TC-21-01…TC-21-06 |
| REQ-51 | Устойчивость интерфейса: отменяемый импорт с прогрессом, предел ожидания запроса, различение причин отказа, постраничный журнал задачи, единый формат размера | ARCHITECTURE 5, 6.3, 14.1; ADR-059 | client, errors, format bytes и job page tests, job log pagination test, TC-22-01…TC-22-07 |
| REQ-52 | Производственный профиль персонажа: части тела, кости рига, позы, голос, версионирование и привязка утверждённой версии к сцене | ARCHITECTURE 6.2, 6.3, 9.4, 14.1; DATABASE_SCHEMA 4.23–4.25, 6.12; ADR-060 | profile lifecycle и binding tests, rig math test, profile page test, TC-23-01…TC-23-19 |
| REQ-53 | Анимационная библиотека и многослойный рендер: клипы по семантическим ролям костей, сегменты движения в слое сцены, авто-подстановка `idle`/`talk` по репликам, сборка кадра worker'ом из частей персонажа | ARCHITECTURE 6.2, 6.3, 9.7, 10.6.1, 10.6.3, 14.1; DATABASE_SCHEMA 4.26, 6.13, 7.1; ADR-061 | clip lifecycle и composition tests, animation math test, multi-layer render test, clip page test, TC-24-01…TC-24-14 |
| REQ-54 | Сценарий и раскадровка: сцена — это кадр, сценарий эпизода — ревизия с approval-циклом, строки сценария принадлежат сцене, локации — переиспользуемые места действия, раскадровка — производная модель, синхронизация с постановкой сохраняет голос | ARCHITECTURE 6.2, 6.3, 9.8, 10.6.1, 14.1; DATABASE_SCHEMA 4.27–4.29, 6.14, 7.1; ADR-062 | script lifecycle и line tests, location tests, storyboard math test, script-to-render test, storyboard и locations page tests, TC-25-01…TC-25-16 |
| REQ-55 | Монтаж и сборка эпизода: таймлайн — производная модель из сцен, переходы и аудиодорожки хранятся, жёсткая склейка — отсутствие перехода, переход накладывает кадры, длительность дорожки не хранится, эпизод собирается из отрендеренных сцен, снимок кладёт backend, вертикальный выход и превью получаются из master, safe area проверяется до постановки | ARCHITECTURE 6.2, 6.3, 9.9, 10.6.1, 10.6.3, 14.1; DATABASE_SCHEMA 4.30–4.31, 6.14, 7.1; ADR-063 | timeline math test, assembly invariants test, episode assembly API tests, stage17 real-assembly test, assembly page test, TC-26-01…TC-26-17 |
| REQ-56 | Контроль качества и инкрементальный рендер: отпечаток кадра — производная величина, кэш рендеров и отчёт QC не хранятся, preflight отвечает списком находок, пакетный рендер переиспользует готовые кадры, сборка берёт только актуальные рендеры и проходит контроль качества | ARCHITECTURE 6.2, 6.3, 9.10, 10.6.1, 14.1; ADR-064 | render fingerprint test, episode preflight API tests, stage18 incremental render test, assembly page test, TC-27-01…TC-27-16 |
| REQ-57 | Локальная генерация изображений: ComfyUI как необязательный loopback-источник фонов и предметов, лицензионный gate до постановки, результат — материал каталога с происхождением, персонажи не генерируются | ARCHITECTURE 6.3, 9.11, 11.3; DATABASE_SCHEMA 4.32; ADR-065 | generation model lifecycle tests, generation request tests, image generation workflow test, media worker generate-image test, stage19 image generation test, generation page test, TC-28-01…TC-28-16 |
