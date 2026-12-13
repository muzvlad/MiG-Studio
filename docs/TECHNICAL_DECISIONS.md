# Технические решения M&G Studio

## 1. Назначение и статус

Документ фиксирует решения в формате ADR. Решения ADR-001…ADR-020 согласованы 05.12.2026 и имеют статус «принято»; ADR-021…ADR-028 фиксируют решения, принятые при согласовании после предварительного аудита. ADR-029…ADR-039 — корректирующий проход по замечаниям технического ревью от 05.12.2026 (спецификация `docs/specs/archives/003-architecture-review-corrections.md`); ADR-040 фиксирует отложенное решение о переходе на TypeScript 7.x и резервирует соответствующий номер. ADR-041…ADR-046 — второй корректирующий проход по замечаниям независимого аудита от 05.12.2026 (спецификация `docs/specs/archives/004-second-audit-corrections.md`): ADR-041, ADR-042, ADR-043, ADR-044, ADR-045 приняты; ADR-046 принят по механизму lifecycle карантина, а числовое значение срока хранения помечено как `PROPOSED` и требует подтверждения владельца. ADR-047…ADR-049 — третий корректирующий проход по результатам независимого аудита от 06.12.2026 (спецификация `docs/specs/archives/005-third-audit-corrections.md`): ADR-047 уточняет ADR-043 двухфазной публикацией результата, ADR-048 уточняет ADR-042 и ADR-046 правилами путей, терминальными состояниями и политикой восстановления, ADR-049 уточняет ADR-033 согласованностью `jobs.project_id` с составными scope-FK. ADR-050…ADR-052 приняты 07.12.2026 при закрытии открытых вопросов Stage 3 перед Stage 4 (спецификация `docs/specs/archives/012-pre-stage-04-decisions.md`): ADR-050 фиксирует контракт version-endpoint'а, ADR-051 — транспортные коды ошибок и единый машинный реестр, ADR-052 — размещение доменных repositories. ADR-053 принят 10.12.2026 по результатам код-ревью (спецификация `docs/specs/archives/024-deletion-quarantine-safety.md`): откат удаления не уничтожает байты, прерванная операция продолжается по команде пользователя, свободное место проверяется по типу переноса. ADR-054 принят 10.12.2026 по тому же код-ревью (спецификация `docs/specs/archives/025-job-publication-robustness.md`): технический сбой публикации — исход задачи, а не авария процесса; тик планировщика изолирует подзадачи; `ping` ограничен интервалом heartbeat; тип задачи в handshake не подставляется по умолчанию. ADR-055 принят 10.12.2026 по тому же код-ревью (спецификация `docs/specs/archives/026-external-tools-integrations.md`): внешние процессы не выполняются в пути HTTP-запроса и при открытой транзакции; проверка инструментов идёт параллельно под дедлайном; чтение реестра не пишет в БД; доступность FFmpeg проверяется явно; выбранная голосовая модель не подменяется системным голосом; длительность аудио измеряется один раз; таймаут завершает дерево процесса. ADR-056 принят 10.12.2026 по тому же код-ревью (спецификация `docs/specs/archives/027-asset-import-manifest-integrity.md`): исчезнувший файл — доменный исход операции удаления (`FILE_ALREADY_MISSING`, путь в `missingPaths` и в журнале действий), манифест строится одним обходом дерева, очистка временного файла импорта не маскирует исходную ошибку, имя файла в хранилище безопасно для Windows и ограничено по длине. ADR-057 принят 11.12.2026 по тому же код-ревью (спецификация `docs/specs/archives/028-query-performance-data-growth.md`): пределы выборки применяются в SQL, связанные данные читаются пачками, диагностика storage асинхронна и кэшируется, манифест операции удаления читается один раз, журналы имеют срок хранения. ADR-058 принят 11.12.2026 по тому же код-ревью (спецификация `docs/specs/archives/029-backend-api-correctness.md`): роль профиля выдачи проверяется только при назначении, используемый профиль не архивируется, ответ API собирается из сохранённого значения, архивный проект читается во всех модулях, исчезнувший файл отдаётся как 404. ADR-059 принят 11.12.2026 по тому же код-ревью (спецификация `docs/specs/archives/030-frontend-resilience.md`): импорт файлов отменяем и показывает прогресс, запросы имеют предел ожидания, причины отказа различаются (доменный отказ, отмена, ошибка транспорта, ошибка кода интерфейса), журнал задачи читается постранично, формат размера общий и знает гигабайты. ADR-060 принят 12.12.2026 по карте производственных пробелов (спецификация `docs/specs/archives/031-character-production-profile.md`): производственный профиль персонажа — отдельная сущность с версиями и своим approval-циклом, ограничение «не более одной утверждённой версии» держит сама БД, математика рига считается в одном модуле `@mig-studio/shared`, сцена фиксирует точную версию профиля, а используемая версия не архивируется. ADR-061 принят 12.12.2026 по карте производственных пробелов (спецификация `docs/specs/archives/032-animation-library-and-multi-layer-render.md`): анимационные клипы — библиотека проекта с approval-циклом и иммутабельным документом, клип адресует семантические роли костей, движение слоя задаётся сегментами клипа, а при отсутствии сегментов подставляются фоновой и разговорный клипы по репликам; математика клипа считается в одном модуле `@mig-studio/shared`, кадр сцены собирает сам worker, поэтому в кадре персонаж из частей по ригу, а не плоская картинка. ADR-062 принят 12.12.2026 по той же карте (спецификация `docs/specs/archives/033-script-and-storyboard.md`): сцена — это кадр, сценарий эпизода — ревизия с approval-циклом, строки реплик принадлежат сцене, локации — переиспользуемые места действия проекта, раскадровка — производная модель, а синхронизация переносит реплики сценария в постановку сцены без потери уже сгенерированного голоса. ADR-063 принят 12.12.2026 по той же карте (спецификация `docs/specs/archives/034-episode-assembly-and-timeline.md`): таймлайн — производная модель из сцен, хранятся только переходы и аудиодорожки, переход накладывает кадры, математика таймлайна живёт в одном модуле, эпизод собирается из уже отрендеренных сцен, а снимок сборки кладёт backend. ADR-064 принят 12.12.2026 по той же карте (спецификация `docs/specs/archives/035-qc-and-incremental-render.md`): отпечаток кадра — производная величина от канонического JSON снимка, кэш рендеров и отчёт контроля качества не хранятся, пакетный рендер переиспользует готовые кадры, а сборка берёт только актуальные рендеры и проходит preflight. Реализация Foundation выполняется по этапам: этапы 1–3 закрыты, отчёт Stage 3 — `docs/reports/STAGE_03_REPORT.md`.

Дата проверки версий и лицензий: **2026-12-05**.

История не переписывается: если решение уточняется, исходный ADR сохраняется, а изменение оформляется новым ADR со ссылкой на уточняемый.

Источники по версиям, compatibility и лицензиям собраны в `docs/research/TOOLING_COMPATIBILITY.md`. Ниже зафиксированы только решения, влияющие на реализацию.

## 2. Сводка решений

| ID | Решение | Статус |
|---|---|---|
| ADR-001 | Модульный монолит вместо микросервисов | принято |
| ADR-002 | npm workspaces с независимыми Vue/React приложениями | принято; уточнён ADR-031 (renderer вынесен из root workspaces) |
| ADR-003 | Node.js 24.23.0 LTS baseline | принято; блокирует установку на текущем Node 24.11 |
| ADR-004 | Fastify как REST framework | принято |
| ADR-005 | SQLite + better-sqlite3 + Drizzle ORM | принято; версия better-sqlite3 `13.2.0` зафиксирована 06.12.2026 по результатам проверки ADR-023 |
| ADR-006 | Бинарные файлы отдельно от SQLite | принято |
| ADR-007 | Project Bible: творческие JSON-секции, персонажи нормализованы | принято; уточнён ADR-022 (production settings вынесены) и ADR-035 (граница домена) |
| ADR-008 | Canonical materials как неизменяемые версии | принято; порядок approval уточнён ADR-029 |
| ADR-009 | DB-backed Job Manager и отдельные worker processes | принято; формальный протокол уточнён ADR-034 |
| ADR-010 | Lazy Integration Registry с заменяемыми адаптерами | принято |
| ADR-011 | Remotion в отдельном React package/process | принято; обязательность отложена до ADR-024, install boundary уточнён ADR-031 |
| ADR-012 | Offline-first и optional tools | принято |
| ADR-013 | Локальная security perimeter | принято; Host/Origin/CSRF уточнены ADR-030 |
| ADR-014 | Раздельные structured logs, job logs и audit logs | принято |
| ADR-015 | Многоуровневая test strategy с отдельными contract tests | принято; test cases по ревью вынесены в `docs/TEST_SPECIFICATION.md` |
| ADR-016 | Vue frontend: Composition API, typed contracts, ограниченный Pinia | принято; TypeScript baseline по ADR-021 |
| ADR-017 | Exact version pins и воспроизводимый `npm ci` | принято |
| ADR-018 | Storage layout, atomic writes и checksum backup | принято; уточнён ADR-028 |
| ADR-019 | License gate для optional tools | принято |
| ADR-020 | Project deletion: archive-only в Foundation | принято; политика archive при активных jobs уточнена ADR-038 |
| ADR-021 | TypeScript 6.0.3 как baseline; TypeScript 7.x — отдельный будущий ADR | принято; номер будущего ADR — ADR-040 |
| ADR-022 | Production Settings как самостоятельная проектная сущность | принято; граница с Output Profiles уточнена ADR-032 |
| ADR-023 | Обязательная проверка better-sqlite3 под Node.js 24.23.0 до фиксации версий | принято; проверка пройдена 06.12.2026, зафиксирована версия `13.2.0` |
| ADR-024 | Remotion не является обязательной зависимостью до подтверждения лицензии | принято; install boundary уточнён ADR-031 |
| ADR-025 | FFmpeg — отдельно установленная программа с detection и capability check | принято |
| ADR-026 | Piper TTS через TTS Adapter и реестр voice-моделей | принято; правила уникальности уточнены ADR-036 |
| ADR-027 | Потоковый импорт файлов с настраиваемыми лимитами 1 ГБ / 5 ГБ | принято |
| ADR-028 | Обычная структура установки без portable single-file | принято |
| ADR-029 | Атомарный approval canonical version: archive-old → approve-new | принято |
| ADR-030 | Browser HTTP perimeter: Host, Origin, CSRF, DNS rebinding | принято; уточнён ADR-045 |
| ADR-031 | Remotion как opt-in install вне root npm workspaces | принято |
| ADR-032 | Output Profiles как отдельная проектная сущность | принято; уточнён ADR-044 |
| ADR-033 | Межпроектная ссылочная целостность через composite foreign keys | принято |
| ADR-034 | Формальный Worker Protocol: JSON Lines, версионирование, идемпотентность | принято; уточнён ADR-043 |
| ADR-035 | Граница домена Project Bible: правила, а не структурированные данные | принято |
| ADR-036 | Уникальность `voice_models` через два partial unique index | принято |
| ADR-037 | Безопасное удаление файла: quarantine, журнал операций, startup recovery | принято; уточнён ADR-042 и ADR-046 |
| ADR-038 | Политика архивирования проекта при активных jobs | принято |
| ADR-039 | Политика удаления сцены при зависимых jobs и render outputs | принято |
| ADR-040 | Переход на TypeScript 7.x — отложенное решение, номер зарезервирован | принято (решение о переходе отложено) |
| ADR-041 | Каноническая nullability-схема: одно значение на поле, смысл `NULL` объяснён | принято |
| ADR-042 | Manifest-модель удаляемого содержимого для одного файла и для дерева | принято; уточняет ADR-037 |
| ADR-043 | Fencing-модель Worker: attempt id, fencing token, публикация только backend'ом | принято; уточняет ADR-034 |
| ADR-044 | Единственный master-формат 16:9; 9:16 — адаптированный Output Profile | принято; уточняет ADR-032 |
| ADR-045 | Границы browser security perimeter: таблица решений и два уровня тестов | принято; уточняет ADR-030 |
| ADR-046 | Lifecycle карантина: хранение, восстановление, очистка, срок хранения | принято (механизм); значение срока — PROPOSED, требует подтверждения владельца |
| ADR-047 | Атомарная публикация результата: состояние `publishing`, durable-манифест публикации, финальный путь вычисляет backend | принято; уточняет ADR-043 |
| ADR-048 | Безопасность путей манифеста, терминальные состояния операции удаления и политика восстановления | принято; уточняет ADR-042 и ADR-046 |
| ADR-049 | Согласованность `jobs.project_id` с составными scope-FK: `ON DELETE NO ACTION` и порядок открепления | принято; уточняет ADR-033 и ADR-039 |
| ADR-050 | Контракт version-endpoint'а `GET /api/v1/version` | принято 07.12.2026; закрывает R-81 |
| ADR-051 | Транспортные коды ошибок API и единый машинный реестр кодов | принято 07.12.2026; закрывает R-81 |
| ADR-052 | Размещение доменных repositories: в backend-модулях, а не в `packages/database` | принято 07.12.2026; закрывает R-79, соответствует ADR-002 |
| ADR-053 | Безопасность карантина при откате удаления: байты не уничтожаются, прерванная операция продолжается | принято 10.12.2026; уточняет ADR-046 и ADR-048 |
| ADR-054 | Надёжность планировщика и публикации результатов задач: сбой публикации — исход задачи, тик изолирует подзадачи | принято 10.12.2026; уточняет ADR-034, ADR-043 и ADR-047 |
| ADR-055 | Честная проверка внешних инструментов: вне request path и вне транзакции, с дедлайном и явной инвалидацией | принято 10.12.2026; уточняет ADR-023, ADR-031 и ADR-036; закрывает R-90 |
| ADR-056 | Исчезнувший файл — доменный исход: `missingPaths`, один обход дерева, безопасное имя файла в хранилище | принято 10.12.2026; уточняет ADR-042 и ADR-048; закрывает R-91 |
| ADR-057 | Производительность чтения и управляемый рост данных: пределы в SQL, пакетное чтение, асинхронная диагностика, срок хранения журналов | принято 11.12.2026; уточняет ADR-052 и ADR-055; закрывает R-92 |
| ADR-058 | Корректность доменных ответов backend API: роль проверяется при назначении, используемый профиль не архивируется, ответ из сохранённого значения, архивный проект читается | принято 11.12.2026; уточняет ADR-032, ADR-038 и ADR-044; закрывает R-93 |
| ADR-059 | Устойчивость интерфейса: отменяемый импорт с прогрессом, предел ожидания запроса, различение причин отказа, постраничный журнал задачи | принято 11.12.2026; уточняет ADR-015, ADR-038 и ADR-043; закрывает R-94 |
| ADR-060 | Производственный профиль персонажа: отдельная сущность с версиями, общая математика рига, привязка утверждённой версии к сцене | принято 12.12.2026; уточняет ADR-008, ADR-033 и ADR-052; закрывает R-95 |
| ADR-061 | Анимационная библиотека и многослойный рендер: клипы по семантическим ролям костей, общая математика клипа, сборка кадра worker'ом | принято 12.12.2026; уточняет ADR-008, ADR-033, ADR-052 и ADR-060; закрывает R-96 |
| ADR-062 | Сценарий и раскадровка: сцена — это кадр, сценарий — ревизия, локация — место действия проекта, раскадровка — производная модель | принято 12.12.2026; уточняет ADR-008, ADR-033, ADR-041, ADR-052 и ADR-061; закрывает R-97 |
| ADR-063 | Монтаж эпизода и сборка по таймлайну: таймлайн — производная модель, хранятся только переходы и аудиодорожки, сборка — из готовых кадров | принято 12.12.2026; уточняет ADR-043, ADR-044, ADR-048, ADR-052 и ADR-062; закрывает R-98 |
| ADR-064 | Контроль качества и инкрементальный рендер: отпечаток кадра — производная величина, кэш рендеров и отчёт QC не хранятся, пакетный рендер переиспользует готовые кадры | принято 12.12.2026; уточняет ADR-043, ADR-052, ADR-055 и ADR-063; закрывает R-99 |
| ADR-065 | Локальная генерация изображений: ComfyUI как необязательный loopback-источник фонов и предметов, лицензионный gate до постановки, результат — материал каталога | принято 12.12.2026; уточняет ADR-026, ADR-034, ADR-036, ADR-047, ADR-052 и ADR-055; закрывает R-100 |

## 3. ADR-001: Модульный монолит

### Контекст

M&G Studio работает на одном компьютере. Backend, SQLite и filesystem образуют один consistency domain. Микросервисы добавили бы network failure modes, отдельные deployment units и сложные локальные порты без выигрыша в масштабировании.

### Решение

Использовать один Node.js backend как модульный монолит:

- domain modules: projects, characters, assets, episodes, jobs, integrations, audit;
- один process владеет SQLite write connection;
- тяжёлые операции вынесены в отдельные процессы workers, но координируются тем же backend;
- REST является единственной границей между browser UI и business logic.

### Альтернативы

- Electron wrapper с embedded backend — отложен; browser-first проще для переноса и отладки.
- Отдельный API server и desktop shell — отложен до подтверждения необходимости desktop packaging.
- Микросервисы — отклонены для local-first продукта.

### Последствия

- простой запуск и backup;
- business rules остаются локальными;
- тяжёлые процессы всё равно требуют process isolation;
- при росте нагрузки backend можно разделить позже, не меняя domain interfaces.

## 4. ADR-002: npm workspaces и границы приложений

### Контекст

Vue и React должны оставаться раздельными. При этом DTO, enum-значения, database schema и renderer contracts должны быть согласованы.

### Решение

Структура:

```text
apps/frontend             Vue 3
apps/backend              Node.js/Fastify
packages/shared           runtime-independent types/enums
packages/contracts        Zod DTO и REST contracts
packages/database         Drizzle schema, migrations, DB client
packages/media-core       safe paths, hashing, MIME и media manifests
packages/integrations     adapter interfaces
workers/media-worker      тяжёлые Node.js процессы
workers/python-worker     Python automation
optional/remotion-renderer React/Remotion (opt-in, вне root workspaces)
```

`apps/desktop-web/frontend` из первоначального предложения переименовывается в `apps/frontend`: отдельного desktop приложения на первом этапе нет.

Уточнение ADR-031: `optional/remotion-renderer` не входит в root npm workspaces. Root `package.json` не объявляет его в `workspaces`, поэтому root `npm ci` не строит его dependency graph и не устанавливает React/Remotion. У renderer собственный `package.json` и lockfile; установка выполняется отдельно и только после подтверждения лицензии (ADR-024).

### Правила зависимостей

```text
frontend → contracts, shared
backend → contracts, shared, database, media-core, integrations
media-worker → contracts, shared, media-core, integrations
python-worker → versioned JSON protocol
remotion-renderer → contracts renderer subset, React, Remotion (отдельный install)
```

Запрещено:

- импортировать Vue package в React renderer;
- импортировать React/Remotion в Vue frontend;
- импортировать database package во frontend;
- использовать backend repository из worker напрямую.

### Последствия

- единый lockfile упрощает supply chain, но renderer всё равно запускается отдельным process;
- package count оправдан разными dependency graphs, а не общей абстракцией;
- `packages/database` не содержит generic repository framework: schema/migrations/client находятся там, а domain repositories — рядом с backend module;
- у renderer отдельный lockfile: обновление Remotion не изменяет root lockfile и не требует переустановки основного приложения.

## 5. ADR-003: Node.js baseline

### Контекст

На машине установлен Node.js `24.11.0`. Актуальный Vue Quick Start требует `^22.18.0 || >=24.12.0`. Vite 8 требует `^20.19.0 || >=22.12.0`. Remotion 4 требует Node.js `>=16`, better-sqlite3 13 — `>=22`.

### Решение

- development baseline: Node.js `24.23.0` LTS;
- `.nvmrc` и CI используют exact `24.23.0`; `engines.node: >=24.12.0 <27` — только compatibility guard, а не разрешение выбирать Node 26;
- Node `26.14.0` является более новым upstream LTS, но остаётся кандидатом следующего toolchain upgrade и не входит в baseline текущего этапа;
- текущий Node `24.11.0` обновить до начала `npm install`;
- Node 26.14.0 LTS технически подходит, но Node 24 выбран как более консервативная проверенная ветка;
- npm обновляется только вместе с Node.js или после проверки `engines`;
- перед установкой зависимостей фактические версии проверяются командами `node --version` и `npm --version`; вывод сохраняется в setup-отчёте, и расхождение с baseline останавливает установку.

### Альтернативы

- Node 22 LTS — отклонён как target, потому что текущая машина уже использует ветку 24 и Remotion/better-sqlite3 совместимы с обеими.
- Node 26 — отложен до отдельного smoke test всех native dependencies.
- текущий 24.11 — отклонён из-за требования Vue `>=24.12.0`.

### Последствия

- setup требует одного ручного шага до установки;
- exact Node patch фиксируется в `.nvmrc` и `engines`;
- обновление Node не выполняется автоматически скриптом проекта.

## 6. ADR-004: Fastify для REST

### Контекст

Fastify 5 и Express 5 имеют permissive MIT license и работают с Node.js 24. Fastify предоставляет встроенную JSON Schema validation, сериализацию и Pino logging.

### Решение

- backend использует Fastify `5.12.8`;
- HTTP schema генерируется из Zod contracts через Fastify type provider либо поддерживается вручную с compile-time проверкой соответствия;
- API префикс `/api/v1`;
- в production backend раздаёт собранный Vue frontend с того же origin.

### Альтернативы

- Express 5 — рабочий вариант, но не выбран из-за меньшей встроенной schema/tooling support.
- NestJS — отклонён: decorators, DI container и модульная convention тяжелее небольшого локального приложения.
- tRPC — отклонён: задача явно задаёт REST.

### Последствия

- меньше middleware boilerplate;
- нужен отдельный plugin для multipart upload и static files;
- versioned contract test обязателен.

## 7. ADR-005: SQLite, better-sqlite3 и Drizzle

### Контекст

Требования фиксируют SQLite и Drizzle ORM. Локальная desktop-like система не нуждается в database server.

### Решение

- `drizzle-orm 0.45.4`;
- `better-sqlite3 13.2.0`;
- `drizzle-kit` — только dev dependency для migrations;
- foreign keys, WAL и busy timeout включаются при открытии;
- все SQL identifiers задаются статически, пользовательские значения передаются parameters;
- версия `better-sqlite3` фиксируется только после отдельной проверки установки и запуска под Node.js `24.23.0` на Windows (ADR-023); проверка пройдена 06.12.2026, зафиксирована версия `13.2.0`.

### Альтернативы

- `node:sqlite` — отклонён как persistence driver: Drizzle adapter стабильность и prebuilt native package лучше подтверждены для целевой Windows.
- libSQL — отклонён: remote/sync сценарии не нужны.
- Prisma — отклонён: тяжелее и добавляет generated client вне Drizzle requirement.

### Последствия

- до фиксации версий выполняется отдельная проверка установки и запуска `better-sqlite3` под Node.js `24.23.0` на Windows (ADR-023); при неуспехе готовится отчёт и альтернатива, а не патчи на месте; проверка 06.12.2026 пройдена, fallback-драйвер не потребовался;
- при отсутствии compatible prebuild может потребоваться Visual Studio Build Tools, но автоматическая установка build tools не выполняется; фактический набор компонентов для `better-sqlite3 13.2.0` на Windows зафиксирован в ADR-023 (уточнение от 06.12.2026);
- schema version и migration journal остаются обязательными.

## 8. ADR-006: Бинарные файлы отдельно от SQLite

### Контекст

Изображения, аудио, видео и шрифты могут быть большими. Хранение BLOB в SQLite ухудшает backup, memory pressure и incremental migration.

### Решение

- SQLite хранит metadata и relative path;
- files находятся под `storage/`;
- UUID формирует directories, пользовательское имя не используется как path component;
- writes выполняются temp + atomic rename;
- SHA-256 обязателен для каждого файла.

### Последствия

- backup состоит из DB snapshot и file tree;
- missing file отображается как degraded metadata state;
- consistency между DB и filesystem проверяется отдельным diagnostics job.

## 9. ADR-007: Структура Project Bible

### Контекст

Bible содержит творческие логические разделы с редактируемыми данными. Персонажи имеют собственный lifecycle и canonical assets. Техническая конфигурация производства не является частью Bible.

### Решение

- одна строка `project_bible` на project;
- `visual_style_json`, `script_rules_json`, `metadata_json`;
- технические production settings вынесены из Bible в самостоятельную сущность `production_settings` (ADR-022);
- Zod schema валидирует форму JSON;
- characters нормализованы в отдельной таблице;
- project core содержит только identity, description и status.

### Альтернативы

- четыре отдельные table — больше joins без benefit для целых JSON sections;
- character list внутри JSON — невозможно нормально enforce FK и approval workflow;
- одна giant JSON project document — ухудшает migrations и audit;
- хранение FPS, разрешения и параметров экспорта в Bible — отклонено: смешивает творческие правила и техническую конфигурацию и делает обе сущности зависимыми от разных потребителей.

### Последствия

- section update атомарен;
- granular history Bible отложена;
- production settings не дублируются: authoritative source — таблица `production_settings`; в `project_bible` остаются только творческие разделы;
- решение 2026-12-05 уточняет исходный ADR: до согласования секция `production_rules_json` считалась authoritative.

## 10. ADR-008: Canonical materials как неизменяемые версии

### Контекст

Канонические model sheets являются source of truth. Обычная overwrite operation не должна менять утверждённый файл.

### Решение

- отдельные `canonical_assets` и `canonical_asset_versions`;
- canonical entity различает `model_sheet`, `turnaround`, `reference`; на каждый kind допускается не более одной entity; primary source of truth персонажа — approved `model_sheet`;
- физическое отдельное canonical storage;
- version path/checksum/content immutable с момента создания;
- status workflow: draft → pending_approval → approved → archived;
- новая замена создаёт новую version, не меняет предыдущую;
- approval повторно проверяет checksum;
- triggers запрещают delete и content update;
- ordinary Asset Manager не может выбрать canonical path;
- canonical projection в общем asset catalog также защищён от delete и content update;
- сцена фиксирует exact canonical version, а approval новой version не переключает сцену неявно;
- любое изменение записывается в audit log.

### Альтернативы

- overwrite + backup одного файла — не сохраняет надёжную provenance history;
- Git/LFS для canonical assets — полезно позже, но скрытая dependency и избыточна для первой версии;
- read-only filesystem attribute — не защищает от владельца процесса и не работает как DB invariant.

### Последствия

- approved material никогда не меняется in-place;
- backup обязан включать все versions;
- project deletion требует отдельной export/cleanup policy.

## 11. ADR-009: Job Manager

### Контекст

Будущие операции могут выполняться минуты или часы и должны переживать restart. In-memory queue теряет задачи, а отдельный daemon усложняет локальную установку.

### Решение

- persistent state в `jobs` и `job_logs`;
- небольшой `JobManager` interface: enqueue, get, cancel;
- backend имеет sequential executor только для лёгких handlers;
- тяжёлые handlers запускаются отдельным process через versioned job payload;
- job type регистрируется в registry и проверяется при enqueue;
- progress ограничен `0..100`;
- orphaned running job определяется heartbeat timeout и retry policy.

Уточнение ADR-034: «versioned job payload» конкретизирован как формальный Worker Protocol — JSON Lines поверх stdin/stdout с handshake, версионированием протокола, типизированными сообщениями, timeout heartbeat, graceful cancellation, retry policy и идемпотентностью повторных попыток. Worker не пишет в SQLite: единственная точка записи — backend.

### Последствия

- queue переживает restart;
- один backend остаётся consistency owner;
- concurrent heavy workers не появляются до профилирования;
- отдельный daemon может быть добавлен позже, не меняя job schema.

## 12. ADR-010: Integration Registry и адаптеры

### Контекст

ComfyUI, Piper, OpenToonz и FFmpeg могут отсутствовать. Их наличие не должно ломать studio startup.

### Решение

- generic `ToolAdapter` interface с `checkAvailability()`;
- предметные interfaces: AI, TTS, Animation, Render, Media Processing;
- конкретные адаптеры инкапсулируют executable paths, protocols и output formats;
- проверка lazy: по команде, dashboard TTL или перед job;
- startup не выполняет external probe и network request;
- adapters не хранят credentials в app settings;
- process calls используют `spawn`, `shell: false`, allowlisted executable и argument array.

### Альтернативы

- проверка executable только через `which` — не определяет version/configuration;
- универсальный command adapter — скрывает слишком много различий между HTTP, CLI и renderer;
- mandatory plugin install — нарушает offline-first и clean startup.

### Последствия

- UI получает стабильный status contract;
- добавление нового tool не меняет core domain;
- для каждого нового adapter необходимы contract tests и failure-mode tests.

## 13. ADR-011: Remotion изолирован от Vue

### Контекст

Remotion требует React. Vue и React в одном SPA увеличивают bundle и усложняют ownership.

### Решение

- отдельный каталог `optional/remotion-renderer`, не входящий в root npm workspaces (ADR-031);
- React, React DOM, Remotion и `@remotion/*` не являются dependencies frontend;
- renderer получает versioned JSON через файл или stdin;
- backend запускает renderer отдельным Node process;
- demo composition не содержит персонажей и реальных ассетов;
- output path передаётся аргументом и проверяется внутри storage root;
- renderer package не входит в обязательный dependency set до подтверждения лицензии (ADR-024); Render Adapter сохраняется как обязательный интерфейс.

### Версии и Node

- Remotion `4.0.548` требует Node.js `>=16` и React `>=16.8`;
- Node.js `24.23.0` находится в совместимом диапазоне;
- React `19.3.1` удовлетворяет peer dependency;
- все Remotion packages фиксируются одной exact version.

### Лицензия

- Remotion не является OSI open source: source-available custom license;
- применимость Free License к нашему сценарию (один пользователь, локальная программа, собственные мультфильмы, отсутствие SaaS и отсутствие продажи доступа к генерации видео) разобрана в `docs/research/REMOTION_LICENSE_ANALYSIS.md`; вывод анализа на 05.12.2026 — сценарий соответствует критериям Free License, но это технический вывод, а не письменное разрешение правообладателя;
- Free License действует для physical person, non-profit и for-profit организации с численностью до трёх человек, допускает unlimited commercial use и не ограничивает число локальных renders;
- Company License требуется, если организация не соответствует критериям Free License; тариф `Remotion for Automators` тарифицирует renders при праве на automation;
- automation в смысле Remotion — код, программно вызывающий `renderMedia()`, `renderStill()`, `renderFrames()`, `npx remotion render` или `Player`; наш renderer вызывает `renderMedia()` server-side, то есть относится к automation-сценарию, но при Free License renders не тарифицируются;
- запрещённый сценарий — возможность загружать пользовательский Remotion-код на сторонний render server; студия такого сервиса не предоставляет и не должна превращаться в multi-tenant render service;
- client-side render имеет telemetry по умолчанию, и она не отключается; server-side render не имеет automatic telemetry, для Free License telemetry остаётся добровольной; `Player` в студии не используется;
- codec patents не покрываются Remotion license — это отдельный риск распространения;
- до письменного подтверждения применимости лицензии Remotion не является обязательной зависимостью приложения (ADR-024).

### Последствия

- renderer требует отдельного build/test command;
- browser binary и FFmpeg/ffprobe должны быть доступны локально до offline render;
- лицензионный статус необходимо перепроверять перед публикацией installer или расширением продукта.

## 14. ADR-012: Offline-first и optional tools

### Контекст

Основная работа не должна зависеть от сети или GPU.

### Решение

- network-required dependency отсутствует в core;
- setup использует npm registry только для первоначальной установки;
- после установки package versions фиксируются lockfile;
- ComfyUI, OpenToonz, Piper и FFmpeg не запускаются при startup;
- models, browser binaries и voice files имеют локальные manifest paths;
- core operations не вызывают availability probes без явного refresh.

### Последствия

- для полного offline render нужен заранее подготовленный bundle;
- setup script может проверять connectivity, но не делать её обязательной для запуска;
- disk budget на `D:` необходимо контролировать, поскольку `C:` имеет только 14.47 GB free;
- fully offline clean install поддерживается одним документированным путём: source + перенесённый npm `_cacache` с `npm ci --offline`; portable single-file поставка не реализуется (ADR-028);
- npm cache и temp рекомендуется направить на `D:` до первой установки.

## 15. ADR-013: Локальная security perimeter

### Контекст

Даже localhost service может быть атакован другим локальным процессом или ошибочной web page.

### Решение

- bind только `127.0.0.1`;
- production same-origin;
- CORS allowlist только для dev frontend;
- Zod validation всех path/body/query;
- multipart body limit и file count limit;
- MIME + extension + magic-byte allowlist;
- path containment после canonicalization;
- blocked executable extensions, scripts, double extensions и NTFS ADS;
- `spawn` без shell;
- user data отдельно от application files;
- safe error mapper без stack trace/absolute path.

Уточнение ADR-030: `bind 127.0.0.1` и CORS allowlist сами по себе не защищают от DNS rebinding и cross-site POST. Поэтому perimeter расширен проверкой `Host`, проверкой `Origin` для изменяющих методов, обязательным custom header `X-Mig-Request: 1` и обработкой `Sec-Fetch-Site: cross-site`. CORS не считается CSRF-защитой. Browser HTTP perimeter и внутренний worker IPC разделены: worker не обращается к HTTP API (ADR-034).

### Последствия

- localhost не считается полностью доверенной средой;
- future multi-user mode потребует authentication и отдельного threat model.

## 16. ADR-014: Logging, audit и diagnostics

### Контекст

Пользователю нужны понятные ошибки, а разработчику — контекст, не раскрывая внутренние данные.

### Решение

- три разных журнала:
  - structured backend log для runtime diagnostics;
  - `job_logs` для выполнения job;
  - `audit_logs` для пользовательских и значимых business actions;
- backend error содержит code, safe message, details и requestId;
- absolute paths и stack trace остаются только в локальном log;
- UI показывает version приложения и schema version.

### Последствия

- поддержка incident требует correlation по requestId/jobId;
- audit details не должны содержать credentials или binary content;
- log rotation нужна до длительного production использования.

## 17. ADR-015: Стратегия тестирования

### Контекст

Canonical safety и filesystem consistency нельзя проверить только UI test.

### Решение

- Vitest для unit, repository, API и module tests;
- Fastify `inject` для API без открытого порта;
- real temporary SQLite и temp filesystem для integration tests;
- Vue Test Utils для component tests;
- Playwright для критических browser journeys;
- migration fixture и `PRAGMA integrity_check`;
- offline smoke test с заблокированными external adapters;
- performance benchmark для startup, import и search.

Canonical и job tests являются release gate, а не optional coverage.

## 18. ADR-016: Frontend architecture

### Решение

- Vue 3 Composition API;
- `<script setup lang="ts">` во всех SFC;
- TypeScript strict, `noUncheckedIndexedAccess`, no `any`;
- Vue Router для pages;
- Pinia только для cross-feature state;
- typed API client на основе `contracts`;
- feature modules: dashboard, projects, bible, characters, assets, episodes, jobs, settings;
- shared UI primitives отделяются от feature-specific components;
- props down/events up; composable владеет request lifecycle;
- computed — для derived state, watcher — только для side effects;
- UI kit и сложные таблицы создаются внутри проекта без обязательной heavy UI library.

### Последствия

- frontend не содержит domain write rules;
- формы используют Zod client validation для UX, server остаётся authority;
- visual design реализуется без отдельного design-system dependency на первом этапе.

## 19. ADR-017: Exact versions и воспроизводимая установка

### Решение

- direct dependencies фиксируются exact versions;
- `package-lock.json` обязателен;
- установка выполняется `npm ci`;
- TypeScript фиксируется на стабильной `6.0.3`; TypeScript `7.x` не используется до отдельного ADR (ADR-021);
- обновление dependency groups оформляется отдельным изменением;
- transitive license audit выполняется для production dependencies;
- security update может быть отдельным patch, но lockfile обновляется целиком.

### Последствия

- предсказуемый build;
- patch security update требует review, но не ожидает major upgrade;
- current Node version нужно обновить до lockfile-compatible toolchain;
- перед фиксацией lockfile exact versions supporting packages перепроверяются в registry на совместимость с Node `24.23.0`, Vue `3.5.47`, Vite `8.4.1`, TypeScript `6.0.3` и `vue-tsc 3.4.0`.

## 20. ADR-018: Storage, backup и portability

### Решение

- project storage разделён по project/episode/scene;
- canonical storage дополнительно отделён;
- `storage/cache` и `storage/temp` пересоздаваемы;
- `storage/renders` содержит production output;
- backup выполняется через SQLite backup API;
- backup manifest содержит schema version и file checksums;
- restore сначала идёт в отдельный каталог;
- path configuration задаётся относительно root или environment variable;
- пользовательские данные (database, projects, assets, renders, cache, temp) хранятся отдельно от исполняемых файлов приложения;
- поставка использует обычную структуру установки; portable single-file поставка не реализуется (ADR-028);
- portable copy включает DB, projects, assets, renders и optional model manifests.

### Последствия

- перенос на другой компьютер воспроизводим;
- `storage/cache` не backup-ится;
- model weights и optional tool binaries либо копируются, либо документируются как prerequisites;
- переустановка или обновление приложения не удаляет пользовательские данные, если storage root вынесен за пределы каталога установки.

## 21. ADR-019: License gate для optional tools

### Решение

До подключения каждого optional tool фиксируются:

1. версия и источник binary/package;
2. лицензия engine;
3. лицензия models, fonts, plugins и assets;
4. наличие network requirements;
5. необходимость source obligations при redistribution;
6. совместимость с коммерческим production workflow.

Конкретный baseline:

| Tool | Лицензия | Решение для проекта |
|---|---|---|
| Remotion | custom source-available Free/Company | применение Free License к нашему сценарию разобрано в `docs/research/REMOTION_LICENSE_ANALYSIS.md`; до письменного подтверждения Remotion не обязательная зависимость (ADR-024) |
| FFmpeg | LGPL-2.1+ core; GPL-опции; возможны non-free/patent issues | использовать отдельно установленную LGPL-compatible сборку; приложение не встраивает и не распространяет binary (ADR-025) |
| OpenToonz | BSD 3-Clause с third-party notices | допустим как optional local tool при сохранении notices |
| ComfyUI | GPL-3.0 | запускать отдельным unmodified optional tool; не утверждать GPL obligation для output без legal analysis; redistribution требует review |
| Piper engine | maintained fork GPL-3.0-or-later (`OHF-Voice/piper1-gpl`, PyPI `piper-tts`); archived rhasspy fork MIT | engine остаётся отдельным локальным инструментом, его код не связывается с backend; voice проверяются по MODEL_CARD chain (ADR-026) |
| Python | PSF | допустим |
| Git | GPL-2.0 | используется как dev tool, не входит в distributed runtime |

Piper voices не выбираются автоматически. Для каждого утверждённого voice сохраняются MODEL_CARD, dataset chain, attribution и commercial-use decision; лицензия engine не является лицензией модели. Русская модель `ru_RU-denis-medium` имеет собственный датасет CC0 и дообучена на CC0-базе `nl_BE-rdh-medium`, поэтому вся цепочка допускает коммерческое использование — при условии, что используемая копия действительно дообучена на `rdh`, а не является старой lessac-версией. Финальное license decision для Remotion, FFmpeg, ComfyUI и Piper является gate перед этапом Automation (3), а не prerequisite для Foundation. До этого optional tools остаются local-only и не включаются в redistributable bundle.

## 22. ADR-020: Project deletion

### Контекст

Cascade delete может уничтожить canonical history. Требование явно защищает canonical materials.

### Решение

- в Foundation project не удаляется каскадно;
- физическое удаление проекта через пользовательский интерфейс не реализуется;
- project archive допустим и сохраняет все данные проекта, включая сцены и ассеты;
- полное project deletion реализуется только после export, backup и явного подтверждения;
- canonical versions остаются в backup до завершения cleanup transaction;
- уничтожение canonical file требует отдельного privileged workflow, недоступного обычному UI.

Уточнение ADR-038: правило «archive сохраняет все данные» само по себе не определяет, что делать с активными задачами. Зафиксирована явная политика: `running` job блокирует архивирование (`409 PROJECT_ARCHIVE_BLOCKED`), `queued` job отменяется в той же транзакции, что и архивирование, а после архивирования новые jobs и изменяющие операции запрещены.

### Последствия

- storage может требовать manual cleanup;
- multi-project lifecycle будет завершён на этапе 2;
- обычные episode/asset delete policies остаются более простыми и подтверждаемыми;
- архивный проект исключается из активной работы, но остаётся полностью проверяемым и восстановимым.

## 23. ADR-021: TypeScript 6.x как baseline

### Контекст

На 05.12.2026 в npm доступны:

- TypeScript `7.0.2` — dist-tag `latest`;
- TypeScript `7.1.0-beta` и `7.1.1-rc` — prerelease;
- TypeScript `6.0.3` — последняя стабильная ветка 6.x (опубликована 2026-04-16), ветка 6.0.2 предшествует ей.

TypeScript 7 — переходная ветка с новым компилятором; экосистема type-aware tooling для Vue остаётся на линии TypeScript 6. `vue-tsc 3.4.0` объявляет peer dependency `typescript >=5.0.0` и зависит от `@vue/language-core 3.4.0` и `@volar/typescript 2.4.32`; `@vue/language-core 3.4.0` опирается на `@volar/language-core 2.4.32` и `@vue/shared ^3.5.0`. Vue `3.5.47` и Vite `8.4.1` совместимы с TypeScript 6.x.

### Решение

- baseline TypeScript — `6.0.3`, фиксируется exact pin;
- baseline type-check tooling — `vue-tsc 3.4.0` и `@vue/language-core 3.4.0`;
- TypeScript `7.x` не используется в baseline и не является обязательной целью;
- нестабильные мосты и экспериментальные обходы (`@typescript/typescript6`, собственные tsc wrappers, prerelease-каналы) в baseline не применяются;
- переход на TypeScript 7.x оформляется отдельным ADR-040 после появления стабильной поддержки в Vue/Volar и успешного typecheck/build smoke test;
- перед фиксацией `package-lock.json` exact versions supporting packages перепроверяются в registry.

### Альтернативы

- TypeScript `7.0.2` — отклонён как обязательный baseline: type-aware tooling Vue/Volar не переведён на новый компилятор, а стабильная поддержка не подтверждена;
- TypeScript `5.9.x` — отклонён как baseline, но остаётся допустимым fallback, если `6.0.3` не проходит smoke test;
- `7.1.0-beta` / `7.1.1-rc` — отклонены: prerelease не фиксируется в production toolchain.

### Последствия

- typecheck и build воспроизводимы на стабильной версии;
- обновление TypeScript требует отдельного изменения с полным typecheck;
- появление стабильной поддержки TypeScript 7 не меняет baseline автоматически.

## 24. ADR-022: Production Settings как самостоятельная сущность

### Контекст

Project Bible — творческая сущность: персонажи, характеры, сценарные правила, визуальный стиль, художественные ограничения. Техническая конфигурация производства (FPS, разрешение, соотношение сторон, параметры рендеринга и экспорта) имеет других потребителей: render worker, exporter, очередь задач. Смешение в одном JSON создаёт два конкурирующих источника истины и смешивает ответственность.

Уточнение ADR-035: формулировка «Bible содержит персонажей, характеры» была неоднозначной — она читалась как «структурированные данные персонажей хранятся в Bible». Слово «персонажи» в этом ADR относится к тому, что Bible задаёт правила их изображения и поведения, а сами персонажи как сущности нормализованы в таблице `characters`.

### Решение

- создаётся отдельная таблица `production_settings` — одна строка на проект;
- `project_bible` содержит только творческие секции: `visual_style_json`, `script_rules_json`, `metadata_json`;
- production settings хранят FPS, разрешение, соотношение сторон, параметры рендеринга, параметры экспорта и остальные настройки производства;
- отдельный REST resource `/projects/:projectId/production-settings` с собственным audit trail;
- seed создаёт defaults production settings вместе с Bible defaults;
- секция `project_bible.production_rules_json` в первой миграции удаляется, данные переносятся в новую таблицу.

### Альтернативы

- оставить production settings в Bible — отклонено: смешивает домены и возвращает конфликт authoritative source;
- глобальные app settings — отклонено: параметры производства относятся к конкретному проекту и могут различаться между проектами;
- колонки в `projects` — отклонено: разные потребители и разные темпы изменений, а также невозможность полноценной истории.

### Последствия

- у каждой сущности один authoritative source;
- изменение технических настроек не затрагивает творческие разделы и наоборот;
- требуется отдельная миграция данных и обновление UI-навигации.

## 25. ADR-023: Проверка better-sqlite3 до фиксации версий

### Контекст

`better-sqlite3` — native addon. Совместимость prebuilt-бинарника или локальной сборки с Node.js `24.23.0` под Windows не была проверена: установка зависимостей ещё не выполнялась.

### Решение

- до фиксации версии `better-sqlite3` в `package.json` и lockfile выполняется отдельная проверка в чистом временном каталоге;
- проверка включает: фактические `node --version` и `npm --version`, установку пакета, импорт модуля, открытие временной БД, `PRAGMA journal_mode`, `PRAGMA foreign_keys`, CRUD и проверку `PRAGMA integrity_check`;
- результат сохраняется как setup-отчёт с фактическими версиями и логом проверки;
- если нативный модуль не устанавливается штатно, случайные патчи и локальные обходы не применяются: готовится отчёт и сравнение альтернатив;
- альтернативы к оценке: возврат к `node:sqlite` с пересмотром ADR-005, libSQL, либо сборка native addon через документированный Build Tools path;
- версия пакета фиксируется только после успешной проверки.

### Альтернативы

- сразу зафиксировать версию и проверять в общем workspace — отклонено: неисправность обнаруживается позже и загрязняет основной lockfile;
- prebuild-only политика без fallback — отклонено: оставляет проект без workable persistence path;
- патчинг native binding — отклонено: непереносимо и ломает воспроизводимость.

### Последствия

- lockfile фиксируется на проверенной комбинации;
- при неуспехе проект получает обоснованный выбор persistence-драйвера отдельным ADR;
- установка Visual Studio Build Tools остаётся ручным шагом пользователя.

### Уточнение от 06.12.2026: проверка пройдена, версия `13.2.0` зафиксирована

Решение владельца от 06.12.2026: основной SQLite-драйвер — `better-sqlite3@13.2.0`; переход на `node:sqlite` не рассматривается; нативная компиляция через MSVC Build Tools разрешена; глобальный `npm ci --ignore-scripts` не принимается как постоянное решение.

**Диагностика причины падения `npm ci`.** npm `11.21.3` синтезирует install-скрипт `node-gyp rebuild` для любого пакета, у которого в распакованном tarball есть `binding.gyp` и нет собственного install-скрипта (`@npmcli/arborist/lib/install-scripts.js`, строки 65–72). `better-sqlite3@13.2.0` публикует `binding.gyp`, но готовые бинарники внутри пакета (`prebuilds/win32-x64.node`, NAPI 10) и собственного install-скрипта не имеет: его `binding.gyp` при `prebuild_exists=1` переводит targets в `type: none`, то есть аддон не компилируется. При этом node-gyp всё равно обязан дойти до стадии configure, поэтому требует найти Visual Studio с MSVC-тулсетом и Windows SDK. На машине без MSVC `npm ci` падал на этапе configure, хотя компиляция аддона не требовалась. Первая установка (`npm install`) проходила, потому что на момент сбора install-скриптов пакет ещё не был распакован на диск; воспроизводимая установка (`npm ci`) — падала.

**Требования к Windows toolchain (проверены фактически).**

- Visual Studio Build Tools 2026 (Visual Studio `18.12.12412.261`), компонент `Microsoft.VisualStudio.Component.VC.Tools.x86.x64` — MSVC v14.x, `cl.exe 14.52.37025`;
- MSBuild (`Microsoft.VisualStudio.VC.MSBuild.Base`), путь `...\MSBuild\Current\Bin\MSBuild.exe`;
- Windows SDK `10.0.26100.0` — заголовки `Include\10.0.26100.0\{um,shared,ucrt}` и библиотеки `Lib\10.0.26100.0\{ucrt,um}` (компонент `Microsoft.VisualStudio.Component.Windows11SDK.26100`);
- Python 3.x в PATH — используется node-gyp `12.4.0` (в среде `3.14.0`);
- отдельная сборка node-gyp не требуется: node-gyp `12.4.0` из состава npm `11.21.3` поддерживает Visual Studio 18 (`find-visualstudio.js`, `getVersionInfo`: major `18` → year `2026`).

**Результаты Setup Gate.** Stage 1 зафиксировал падение `npm ci` на этой машине и вынес выбор способа сборки владельцу (`docs/reports/STAGE_01_REPORT.md`, §11.1). Диагностика подтвердила, что причина — отсутствие MSVC-тулсетина, а не несовместимость пакета: prebuild для `win32-x64` в пакете присутствует.

**Результат проверки драйвера.** Изолированная установка `better-sqlite3@13.2.0` в чистом временном каталоге под Node.js `24.23.0` / npm `11.21.3`: `npm ci --foreground-scripts` завершился успешно, node-gyp нашёл VS 2026 и прошёл configure/build. Функциональная проверка — 17/17 PASS: загрузка нативного аддона, открытие реального файла SQLite, `journal_mode = WAL`, `foreign_keys = ON`, CRUD (insert/select/update/delete), транзакция (COMMIT фиксирует, ROLLBACK отменяет), `integrity_check = ok`, отклонение внешним ключом сироты, закрытие, повторное открытие и сохранность данных; SQLite `3.54.1`. Повторная проверка в контексте root workspace — 17/17 PASS.

**Результат проверки `npm ci` в корне.** `better-sqlite3@13.2.0` возвращён в зависимости `packages/database`; в root `package.json` добавлена политика `allowScripts: { "better-sqlite3@13.2.0": true }`, одобренная npm (`npm install-scripts approve better-sqlite3@13.2.0`) — без глобального `--ignore-scripts`. `npm ci --strict-allow-scripts` в корне проходит: 115 пакетов, 0 уязвимостей; `npm ls --all`, typecheck, build, `npm test` (13/13) и `npm run check:deps` (11/11) — PASS.

**Следствия.** Fallback-драйвер не требуется, ADR-005 остаётся в силе без изменения. Версия `13.2.0` фиксируется exact pin в `package.json` и lockfile; любое изменение версии требует повторной проверки по этому же сценарию — для этого в репозитории сохранён воспроизводимый скрипт `scripts/verify-sqlite-driver.mjs` (`npm run check:sqlite`), 17 проверок на реальном файле SQLite. Отчёт: `docs/reports/SETUP_GATE_DECISIONS_REPORT.md`.

## 26. ADR-024: Remotion не обязательная зависимость до подтверждения лицензии

### Контекст

Remotion использует source-available custom license. Применимость Free License к сценарию студии разобрана в `docs/research/REMOTION_LICENSE_ANALYSIS.md` и на 05.12.2026 выглядит применимой, но письменного подтверждения правообладателя нет.

### Решение

- до подтверждения применимости Remotion не входит в обязательный dependency set приложения;
- `RenderAdapter` сохраняется как обязательный интерфейс с contract tests на fake-реализации;
- renderer разрабатывается отдельно в каталоге `optional/remotion-renderer`, который не входит в root npm workspaces, и может быть исключён из сборки по feature flag;
- платные сервисы, Remotion Cloud, Remotion Lambda и внешние API не подключаются;
- telemetry не включается: используется только server-side render, `Player` в студии отсутствует;
- условие перевода Remotion в обязательную зависимость: письменное подтверждение применимости Free License для сценария студии плюс зафиксированное решение по codec patents и по формату поставки.

Уточнение ADR-031: «не входит в обязательный dependency set» должно быть проверяемым, а не только декларацией. Renderer вынесен из root npm workspaces в `optional/remotion-renderer` со своим lockfile, поэтому root `npm ci` не устанавливает React/Remotion. Отсутствие renderer'а не блокирует запуск студии и не входит в acceptance criteria Foundation.

### Альтернативы

- считать Free License применимым и сразу зафиксировать Remotion — отклонено: лицензия не проверяется предположением;
- отказаться от Remotion полностью — отклонено: Render Adapter остаётся, а реализация может быть заменена;
- использовать только client-side Player — отклонено: включает неотключаемую telemetry и связывает UI с renderer.

### Последствия

- Foundation не зависит от лицензионно неподтверждённого компонента;
- renderer проверяется отдельно и может отсутствовать в production build;
- решение о зависимости фиксируется отдельным ADR после подтверждения.

## 27. ADR-025: FFmpeg как отдельно установленная программа

### Контекст

FFmpeg не входит в поставку приложения на этапе Foundation. Сборки различаются лицензией (LGPL core, GPL-опции, non-free components) и codec patents.

### Решение

- приложение не встраивает и не распространяет FFmpeg binary;
- используется отдельно установленная программа, путь к executable задаётся пользователем и хранится в `app_settings.tool_paths` (и может переопределяться переменной окружения);
- `FfmpegMediaProcessingAdapter` выполняет четыре проверки: доступность executable, получение версии, проверку необходимых capabilities (например, нужные encoders, decoders, filters, protocol support), понятное сообщение об отсутствии или несовместимости;
- detected версия и конфигурация сборки (`ffmpeg -version`, `-buildconf`) сохраняются в статусе интеграции для аудита;
- ограничения выбранной сборки документируются: LGPL/GPL-состав, non-free components, codec patents;
- если FFmpeg отсутствует, media jobs недоступны, но CRUD, поиск, Project Bible и очередь продолжают работать.

### Альтернативы

- встраивать FFmpeg в поставку — отклонено: переносит GPL/non-free обязательства и патентные риски на проект;
- полагаться на FFmpeg из состава Remotion — отклонено: разные версии и лицензии, неясная provenance;
- выполнять media операции только через Python-обёртки — отклонено: скрывает capability check и версию.

### Последствия

- пользователь отвечает за установку и состав сборки;
- приложение даёт диагностируемое сообщение вместо тихой деградации;
- license и patent review остаются обязательными перед распространением готовых видео.

## 28. ADR-026: Piper TTS через TTS Adapter и реестр голосов

### Контекст

Piper — отдельный локальный инструмент. Лицензия engine (GPL-3.0-or-later у maintained fork `OHF-Voice/piper1-gpl`) не является лицензией voice-моделей: права на голос определяются датасетом голоса и цепочкой дообучения.

### Решение

- Piper не связывается с backend напрямую: используется `TtsProviderAdapter` с process-based protocol и versioned JSON payload;
- код engine не импортируется и не встраивается в приложение;
- в БД ведётся реестр voice-моделей с полями: название, язык, версия, ссылка или локальная копия MODEL_CARD, лицензия датасета голоса, происхождение базовой модели, цепочка обучения, признак commercial-use eligibility, признак approved;
- цепочка обучения проверяется до корня: от голоса к базовой модели, обученной с нуля;
- русская модель `ru_RU-denis-medium` обрабатывается отдельно: её датасет — CC0, базовая модель — `nl_BE-rdh-medium` (CC0, обучена с нуля), поэтому цепочка допускает коммерческое использование; перед утверждением проверяется, что локальная копия дообучена именно на `rdh`, а не является старой версией, descended от lessac;
- MODEL_CARD хранится рядом с одобренной voice и сопровождает её при копировании или распространении;
- голоса, чья цепочка не подтверждена, не могут быть выбраны для production jobs.

### Альтернативы

- встроить Piper в Python worker — отклонено: смешивает GPL engine с приложением и лишает его независимой установки;
- хранить только имя voice-файла — отклонено: теряется единственный источник лицензионной информации;
- автоматически подставлять голос по умолчанию — отклонено: выбор голоса — сознательное действие с проверкой прав.

### Последствия

- commercial-use decision принимается по фактической цепочке, а не по имени файла;
- реестр голосов становится частью release gate для озвучки;
- обновление или замена voice требует повторной проверки MODEL_CARD.

## 29. ADR-027: Потоковый импорт файлов с настраиваемыми лимитами

### Контекст

Крупные медиафайлы не должны загружаться в память целиком: 16 GB RAM на целевой машине делятся между UI, backend и тяжёлыми процессами.

### Решение

- импорт выполняется потоково: multipart-поток читается частями и пишется во временный файл, в памяти файл целиком не хранится;
- начальные лимиты: `1 GB` на файл и `5 GB` на пакетный импорт; оба значения настраиваются в `app_settings` и могут быть переопределены;
- перед началом записи проверяется свободное место с учётом лимитов и текущего размера файла;
- по ходу записи проверяются фактический размер, MIME type, расширение и magic bytes; при превышении лимита поток прерывается, temp-файл удаляется;
- SHA-256 вычисляется по потоку записи, без повторного чтения файла;
- запись выполняется temp + atomic rename, metadata фиксируется транзакцией после успешного перемещения.

### Альтернативы

- чтение файла в memory buffer — отклонено: файл 1 GB и более вызывает риск OOM и не масштабируется;
- фиксированные лимиты без настройки — отклонено: разные рабочие сценарии требуют разных значений;
- отказ от пакетного импорта — отклонено: пакетная загрузка является обычным сценарием работы.

### Последствия

- импорт больших файлов безопасен для памяти;
- превышение лимитов даёт понятную ошибку с фактическим значением;
- настройки лимитов видны в Settings и участвуют в diagnostics.

## 30. ADR-028: Обычная структура установки без portable single-file

### Контекст

Portable single-file поставка усложняет native dependencies, обновление и диагностику, а пользовательские данные всё равно нельзя надёжно держать внутри одного файла.

### Решение

- используется обычная структура установки: каталог приложения с `apps/`, `packages/`, `node_modules` и скриптами;
- portable single-file поставка не реализуется;
- пользовательские данные хранятся отдельно от исполняемых файлов: storage root задаётся конфигурацией (`MIG_STORAGE_ROOT`) и по умолчанию располагается вне каталога установки;
- offline-установка поддерживается переносом source и npm `_cacache` с `npm ci --offline`;
- installer, Electron-оболочка и background service не реализуются на этом этапе.

### Альтернативы

- portable single-file — отклонено согласно решению от 05.12.2026;
- prepared portable bundle с `node_modules` — отклонено: переносит проверку native-сборки на получателя и размывает ответственность за состав;
- установка в `%ProgramFiles%` с данными рядом — отклонено: обновление и удаление приложения затронет пользовательские данные.

### Последствия

- обновление приложения не затрагивает пользовательские данные;
- перенос студии выполняется копированием storage root и lockfile;
- offline-установка требует предварительно подготовленного кеша.

## 31. ADR-029: Атомарный approval canonical version

### Контекст

Partial unique index `uq_canonical_one_approved` гарантирует не более одной approved version на canonical asset. SQLite проверяет unique index немедленно после каждого `UPDATE` внутри транзакции, а не на commit. Поэтому порядок «approve новой версии → archive прежней» физически невозможен: второй шаг уже не выполнится, а транзакция будет отклонена. Документация при этом описывала именно этот порядок, то есть схема и процесс были противоречивы.

### Решение

- partial unique index `uq_canonical_one_approved` **сохраняется** — это единственный механизм, делающий «не более одной approved version» свойством БД, а не дисциплиной приложения;
- approval выполняется в одной транзакции в порядке **archive-old → approve-new**;
- до любых `UPDATE` проверяются: принадлежность версии к canonical asset, допустимый исходный статус (`draft` или `pending_approval`) и checksum файла на диске;
- статус canonical entity (`canonical_assets.status`) обновляется триггерами БД внутри той же транзакции, а не кодом приложения: у entity и её версий нет двух источников истины;
- допускается переход `archived → approved` для восстановления прежней версии, но только если другой approved version не существует; иначе сервис возвращает `409 CANONICAL_VERSION_SUPERSEDED` до изменения состояния;
- повторный approval уже утверждённой версии отклоняется (`409 CANONICAL_VERSION_ALREADY_APPROVED`), а версия в статусе `archived` — `409 CANONICAL_VERSION_NOT_APPROVABLE`;
- ошибка на любом шаге приводит к `ROLLBACK`: прежняя approved version остаётся approved, `archived_at` не выставлен, audit logs не записаны;
- audit trail фиксирует `canonical.version.approved`, `canonical.version.archived` (при наличии прежней версии) и `canonical_asset.status_changed`.

### Альтернативы

- удалить partial unique index — отклонено: потеряется гарантия на уровне БД, и ошибка станет возможна при любом обходе service layer;
- оставить прежний порядок и полагаться на отложенную проверку — отклонено: SQLite не поддерживает deferred unique index для partial index с таким условием, а «проверить вручную» означало бы проверку до commit без защиты от гонки;
- отдельная транзакция на archive и approve — отклонено: между транзакциями сущность остаётся без approved version, а при аварии после archive новой версии проект остаётся в несогласованном состоянии.

### Последствия

- порядок операций в approval фиксирован и проверяем: старый порядок отклоняется с `UNIQUE constraint failed`, новый проходит, rollback восстанавливает прежнюю approved version;
- логика проверена исполняемой проверкой в in-memory SQLite (без установки пакетов);
- требуется отдельный `restore` endpoint для отката к прежней версии;
- `canonical_assets.status` больше не пишется приложением — это меняет только repository layer, контракт API не меняется.

## 32. ADR-030: Browser HTTP perimeter: Host, Origin, CSRF и DNS rebinding

### Контекст

Сервис на `127.0.0.1` доступен любой web-странице, открытой в браузере пользователя, и любому локальному процессу. `bind 127.0.0.1` не защищает от DNS rebinding: вредоносная страница может подменить DNS на `127.0.0.1`, и браузер отправит запрос с `Host` домена атакующего. CORS ограничивает чтение ответа, но не блокирует сам запрос: simple cross-site POST с `Content-Type: text/plain` или `application/x-www-form-urlencoded` не вызывает preflight и может изменить состояние.

### Решение

Browser HTTP perimeter и внутренний worker IPC — две разные поверхности, правила к ним разные.

Правила browser perimeter:

1. Backend слушает только `127.0.0.1`; `0.0.0.0` и `::` запрещены.
2. **Проверка Host** для каждого запроса: допустимы `127.0.0.1:<port>`, `localhost:<port>` и явно настроенный dev-frontend host; порт обязан совпадать с фактическим портом прослушивания. Иной Host — `403 HOST_NOT_ALLOWED`. Это основная защита от DNS rebinding.
3. **Проверка Origin** для изменяющих методов (`POST`, `PUT`, `PATCH`, `DELETE`): Origin обязан входить в allowlist. Несовпадение — `403 ORIGIN_NOT_ALLOWED`.
4. **Custom header** `X-Mig-Request: 1` обязателен на изменяющих методах: отсутствие — `403 CSRF_HEADER_MISSING`. Заголовок невозможно отправить из чужого origin без preflight, а preflight для недоверенного origin не подтверждается.
5. **`Sec-Fetch-Site: cross-site`** отклоняется с `403 CROSS_SITE_REQUEST_BLOCKED`. Значения `same-origin`, `same-site`, `none` допускаются.
6. **Запросы без Origin** разрешены: безопасные методы — всегда; изменяющие — если клиент не-браузерный, что определяется по отсутствию одновременно `Origin` и `Sec-Fetch-Site`. Так работают локальные CLI, `curl`, integration tests и process workers.
7. **CORS не является CSRF-защитой**: `Access-Control-Allow-Origin` выдаётся только для allowlisted dev-origin, preflight подтверждается только для него; в production CORS-заголовки не выдаются.
8. **Пользовательская авторизация не вводится**: приложение однопользовательское и слушает только loopback. Multi-user режим потребует отдельного threat model и отдельного ADR.
9. **Filesystem через API ограничен**: API не принимает абсолютных путей, каталогов и имён файлов для чтения; файл выдаётся только по asset ID, путь разрешается на сервере внутри storage root; эндпоинта «перечислить произвольный каталог» не существует. Нарушение — `400 PATH_OUTSIDE_STORAGE_ROOT`.

Worker-процессы не обращаются к HTTP API: они используют Worker Protocol (ADR-034) с handshake-токеном. HTTP-правила к worker не применяются, и worker не может обойти их внутренним маршрутом.

### Альтернативы

- полагаться только на CORS — отклонено: CORS не блокирует отправку запроса и не защищает от DNS rebinding;
- пользовательская авторизация и токены сессий — отклонено как избыточное для однопользовательского loopback-приложения; решение пересматривается при появлении multi-user режима;
- требовать Origin на всех запросах, включая GET — отклонено: ломает CLI, тесты и прямые health-check'и;
- запретить все запросы без Origin — отклонено: это ломает воспроизводимый offline toolchain (CLI, `curl`, worker tooling).

### Последствия

- ожидаемые ответы на отклонение зафиксированы (см. `docs/ARCHITECTURE.md`, раздел 14.2) и покрыты обязательными security tests;
- отклонённые запросы пишутся в backend log с `requestId`, но не в `audit_logs`: пользовательских действий в них не было;
- frontend обязан всегда добавлять `X-Mig-Request: 1`; это проверяется typed API client'ом, а не памятью разработчика.

### Уточнение

Правила 3, 5 и 6 уточнены ADR-045: проверка Origin применяется к запросам всех методов, `Origin: null` не допускается никогда, `Sec-Fetch-Site: cross-site` отклоняется, кроме явно разрешённого dev-origin, признак не-браузерного клиента дополнен отсутствием `Sec-Fetch-Mode`, добавлена проверка `Sec-Fetch-Mode: navigate` и адреса удалённого сокета. Таблица решений целиком приведена в `docs/ARCHITECTURE.md`, раздел 14.1.1. Настоящий ADR сохраняет историю решения и не переписывается.

## 33. ADR-031: Remotion как opt-in install вне root npm workspaces

### Контекст

ADR-024 зафиксировал, что Remotion не входит в обязательный dependency set. Однако renderer находился в общем npm workspaces как `packages/remotion-renderer`, а root `package-lock.json` покрывал весь workspace. Следствие: `npm ci` в корне тянул React, React DOM, Remotion и `@remotion/*`, то есть формально «опциональная» зависимость устанавливалась всегда. Отдельный каталог сам по себе не решает проблему: если он объявлен в `workspaces`, npm включает его в общий dependency graph.

### Решение

- renderer переносится в каталог `optional/remotion-renderer`, который **не объявлен** в root `package.json` `workspaces`;
- у renderer собственный `package.json` и собственный lockfile; установка выполняется отдельно: `cd optional/remotion-renderer && npm ci`;
- `optional/remotion-renderer` не входит в root `tsconfig.base.json` references и не попадает в typecheck и build основного приложения;
- backend не импортирует код renderer'а: связь только через `RenderAdapter` interface и через запуск отдельного процесса по CLI-контракту;
- установка renderer'а выполняется только после письменного подтверждения применимости Remotion Free License (ADR-024);
- наличие renderer'а определяется detection'ом (`IntegrationStatus`), а не наличием каталога;
- отсутствие renderer'а не блокирует запуск студии, CRUD, Job Manager и demo job; job типа `render_scene` отклоняется с `409 RENDER_ADAPTER_UNAVAILABLE`;
- `RenderAdapter` и `FakeRenderAdapter` входят в Foundation всегда; smoke test реального Remotion render запускается только при явно включённой интеграции и не входит в acceptance criteria Foundation.

### Альтернативы

- оставить renderer в root workspaces с feature flag — отклонено: feature flag не влияет на установку, зависимости всё равно попадают в lockfile и `node_modules`;
- `optionalDependencies` в root `package.json` — отклонено: npm всё равно регистрирует и устанавливает optional dependency в lockfile; проверяемость «не установлено» теряется;
- отдельный git submodule или внешний репозиторий — отклонено: ломает offline-установку одним переносом каталога и добавляет управление версиями сверх необходимого;
- полностью отказаться от Remotion — отклонено: `RenderAdapter` сохраняет точку расширения, а реализация может быть заменена.

### Последствия

- проверяемый критерий: после чистого root `npm ci` в `node_modules` отсутствуют `remotion`, `@remotion/*`, `react` и `react-dom`; это проверяется CI-скриптом по составу root lockfile и `npm ls`;
- обновление Remotion не изменяет root lockfile и не требует переустановки основного приложения;
- offline-перенос требует отдельного переноса каталога renderer'а, его lockfile и npm cache — базовый offline install от Remotion не зависит;
- лицензионный gate ADR-024 остаётся в силе: install boundary не отменяет лицензионные требования.

## 34. ADR-032: Output Profiles как отдельная проектная сущность

### Контекст

Production Settings отвечали одновременно за «как снимаем» (FPS, рабочий холст) и «что отдаём» (контейнер, кодек, битрейт, субтитры, перекадрирование). Эти данные имеют разных потребителей и разные темпы изменений: рабочий холст меняется редко и влияет на композицию, параметры выдачи меняются под конкретный релиз и не должны менять композицию. Кроме того, требование зафиксировало две выдачи — Master 16:9 и Adapted 9:16 — но модель для них отсутствовала.

### Решение

- создаётся отдельная таблица `output_profiles` — проектная сущность со следующими полями: `role` (`master`, `adapted`), `name`, `aspect_ratio`, `width`, `height`, `export_container`, `codec`, `bitrate`, `subtitle_settings_json`, `reframe_policy_json`, `revision`, `status` (`active`, `archived`);
- Production Settings хранят только «как снимаем»: FPS, `master_width`, `master_height`, `master_aspect_ratio`, `render_settings_json`, `export_settings_json` (политика выдачи по умолчанию), `production_settings_json`. Колонки `width`/`height`/`aspect_ratio` переименованы в `master_*`, чтобы рабочий холст не путали с растром выдачи;
- встроенные значения Master 16:9 и Adapted 9:16 заданы application constant `DEFAULT_OUTPUT_PROFILES` и копируются в строки проекта при создании проекта; глобальной таблицы шаблонов нет — это исключает второй источник истины и проблему NULL-уникальности, аналогичную `voice_models`;
- partial unique index `uq_output_profiles_project_role` гарантирует не более одного активного профиля каждой роли в проекте;
- растр master-профиля обязан совпадать с `production_settings.master_*`; проверка выполняется сервисом при записи профиля и повторно startup-диагностикой. Расхождение — `409 OUTPUT_PROFILE_MASTER_MISMATCH`;
- при постановке render job в `jobs.input_json` записывается snapshot профиля (`outputProfileId`, `outputProfileRevision`, `outputProfileSnapshot`) в той же транзакции, что и insert job row;
- render worker читает только snapshot: изменение профиля после постановки job не влияет ни на выполняющийся, ни на завершённый job;
- изменение профиля увеличивает `revision` и пишет audit log; удаление или архивирование профиля не влияет на существующие snapshot'ы;
- визуальный редактор кадрирования не создаётся: `reframe_policy_json` хранит выбранную политику и safe area.

### Альтернативы

- оставить выдачу в Production Settings — отклонено: два домена в одной сущности с разными потребителями и темпами изменений;
- глобальная таблица шаблонов профилей с `project_id IS NULL` — отклонено: NULL-уникальность в SQLite не выражает «один шаблон на роль», а копирование в проект создаёт второй источник истины;
- хранить соотношение сторон в эпизоде — отклонено: дублирование данных профилей и второй источник истины; эпизод ссылается на роль профиля;
- редактировать output profile в момент render — отклонено: результат перестаёт быть воспроизводимым.

### Последствия

- добавление третьей роли выдачи (например, квадрат) не требует изменения Production Settings;
- `episodes.primary_format`/`secondary_format` заменены на ссылки на роли профиля; миграции ещё не создавались, переименование выполнено до появления схемы в БД;
- требуется отдельный REST resource `/projects/:projectId/output-profiles` и UI-раздел настроек выдачи;
- требуется UI выбора профиля при постановке render job.

### Уточнение

Роль профиля и её соотношение сторон уточнены ADR-044: `master` — только `16:9` с растром `production_settings.master_*`, `adapted` — только `9:16`; произвольные master-форматы не проектируются. Настоящий ADR сохраняет историю решения и не переписывается.

## 35. ADR-033: Межпроектная ссылочная целостность через composite foreign keys

### Контекст

Связи между сущностями разных проектов были объявлены простыми foreign key'ами по `id`. Поскольку `id` — UUID, ссылка формально корректна, но проект при этом не проверяется: asset мог быть привязан к эпизоду другого проекта, сцена — к персонажу другого проекта. Запрет мог реализовать только service layer, а frontend, полностью контролирующий тело запроса, оставался последней линией обороны. На уровне БД такого запрета не было.

### Решение

- каждая таблица, участвующая в проектной связи, получает unique index на `(project_id, id)` — это требование SQLite для composite foreign key;
- join-таблицы `scene_characters`, `scene_assets`, `scene_canonical_references` и таблица `scenes` получают denormalized scope key `project_id`, записываемый сервисом в той же транзакции, что и сама связь;
- ссылки строятся по паре `(project_id, id)`: персонаж, ассет, canonical entity, episode, scene и character в `scene_canonical_references`;
- `canonical_asset_versions` получает unique index `(canonical_asset_id, id)`, чтобы `scene_canonical_references` мог ссылаться на пару «canonical asset + version»;
- `assets.episode_id` становится nullable composite FK с `ON DELETE NO ACTION` вместо `ON DELETE SET NULL`: SQLite не поддерживает `SET NULL` только для `episode_id` в составном ключе, поскольку обнулился бы и `NOT NULL` `project_id`;
- `jobs` получает composite FK на `episodes` и `scenes` плюс CHECK-constraints `episode_id IS NULL OR project_id IS NOT NULL` и `scene_id IS NULL OR project_id IS NOT NULL`: без них composite FK не проверялся бы при `project_id IS NULL`;
- при `NULL` во внешнем ключе ограничение не проверяется (MATCH SIMPLE) — это используется намеренно: asset без эпизода не привязан к эпизоду;
- service layer сохраняет собственные проверки как второй слой, но не как единственный.

### Альтернативы

- только проверки сервиса — отклонено: не защищает от прямых записей, миграций и обходов service layer;
- глобальные ID с префиксом проекта и парсингом — отклонено: не выражается ограничением БД и ломается при переносе данных;
- отдельная БД на проект — отклонено: ломает cross-project отчёты, усложняет backup и противоречит модульному монолиту;
- triggers вместо composite FK — отклонено: composite FK декларативен, проверяется `PRAGMA foreign_key_check` и работает при любом клиенте БД.

### Последствия

- попытка связать сущности разных проектов отклоняется SQLite с `FOREIGN KEY constraint failed` — это проверено исполняемой проверкой в in-memory SQLite;
- `PRAGMA foreign_key_check` становится обязательной проверкой миграционного набора;
- схема содержит денормализованный `project_id` — это осознанная плата за доказуемую целостность;
- удаление эпизода и сцены теперь требует явной последовательности внутри транзакции (обнуление ссылок → удаление), а не полагается на `SET NULL`.

## 36. ADR-034: Формальный Worker Protocol

### Контекст

ADR-002 запрещает worker обращаться к backend repository, а ADR-009 фиксировал «versioned job payload». Однако формат обмена, версионирование, heartbeat, отмена, обработка падения worker'а, поведение при рестарте backend и идемпотентность повторных попыток не были определены. Без этого «worker не пишет в SQLite» оставалось намерением, а падение или перезапуск приводили к зависшим `running` job'ам, дублирующимся файлам и перезаписи готового результата.

### Решение

- транспорт: JSON Lines поверх stdin/stdout worker-процесса; одно сообщение — одна строка JSON; backend остаётся единственной точкой записи в SQLite, worker не открывает БД;
- handshake: backend передаёт одноразовый токен запуска и версию протокола; worker отвечает `hello` с `protocolVersion`, `workerId` и `capabilities`, backend подтверждает `hello-ack` с `jobId` и `accepted`; несовпадение версий приводит к отказу handshake и завершению процесса с кодом `2`;
- сообщения Backend → Worker: `run` (`jobId`, `jobType`, `attempt`, `payload`, `cancelToken`, `env`), `cancel` (`jobId`, `cancelToken`, `reason`), `ping`;
- сообщения Worker → Backend: `hello`, `started`, `heartbeat`, `progress`, `log`, `completed`, `failed`, `cancelled`;
- все входящие сообщения валидируются Zod-схемой; неизвестный тип, чужой `jobId`, неверная версия протокола или нарушение схемы логируются в `job_logs` и игнорируются — состояние job не меняется;
- большие данные передаются ссылками на файлы (относительные пути внутри `storage` + checksums), а не в payload;
- heartbeat ожидается не реже одного раза в `15 s`, таймаут — `60 s`; значения конфигурируемы, но не могут быть нулевыми;
- отмена: `cancel_requested_at` и `cancelToken` фиксируются в БД, затем отправляется `cancel`; при отсутствии подтверждения за `30 s` процесс снимается принудительно, job переводится в `cancelled`, частичные файлы остаются в temp и удаляются по temp-cleanup policy;
- падение worker'а определяется heartbeat timeout: job возвращается в `queued` (если `attempt < max_attempts`) или переводится в `failed` с `WORKER_LOST`; `max_attempts` по умолчанию `1`;
- при рестарте backend `queued` job'ы подхватываются, `running` job'ы с исчезнувшим worker'ом разрешаются по той же heartbeat-логике; temp-каталог попытки очищается перед повтором;
- идемпотентность: уникальный индекс `uq_jobs_idempotency` на `(type, idempotency_key)`; worker переиспользует существующий итоговый файл при совпадающем checksum, не перезаписывает готовый результат, пишет результат через temp + atomic rename; backend перечитывает файл и сверяет checksum перед фиксацией `jobs.output_json`.

### Альтернативы

- HTTP API между backend и worker — отклонено: worker получил бы сетевой доступ и HTTP-поверхность perimeter, что размывает границу доверия и усложняет локальный запуск;
- shared SQLite file для worker — отклонено: две точки записи конфликтуют за write lock и обходят транзакционные инварианты;
- gRPC/Protobuf поверх localhost — отклонено: требует кодогенерации и runtime-зависимостей ради процесса, который запускает сам backend;
- fire-and-forget без heartbeat — отклонено: зависший job неотличим от долгой работы.

### Последствия

- контракт worker'а становится проверяемым: для каждого типа сообщения есть схема и contract test;
- появляется явная стоимость: heartbeat-таймауты, окно отмены и лимит попыток требуют настройки и наблюдения в UI;
- `jobs` получает поля `cancel_requested_at`, `protocol_version`, `idempotency_key`;
- backend и worker не могут использовать общие DTO без собственной версии — версия протокола хранится в job row.

### Уточнение

Механизм попыток и публикации результата уточнён ADR-043: вместо счётчика `attempt` вводится сущность `job_attempts` с attempt id и глобально монотонным fencing token, отдельный `cancelToken` упраздняется, а публикацию результата выполняет только backend. Настоящий ADR сохраняет историю решения и не переписывается.

## 37. ADR-035: Граница домена Project Bible

### Контекст

Формулировка «Project Bible содержит персонажей, характеры, сценарные правила» допускала два прочтения: Bible хранит правила работы с персонажами либо Bible хранит структурированные данные персонажей. При втором прочтении возникает второй источник истины рядом с таблицей `characters` и размывается ответственность за lifecycle персонажа. Неоднозначность повторялась в Architecture, Roadmap и Database Schema.

### Решение

- `project_bible` хранит **правила и художественные договорённости**, а не структурированные данные сущностей;
- персонажи — нормализованные сущности в таблице `characters` со своим lifecycle, approval status и связями с каноническими версиями; структурированных данных персонажей в Bible нет;
- Bible **может** описывать правила работы с персонажами — например, как рисовать глаза или как строить диалоги; это правила для всех персонажей, а не запись конкретного персонажа;
- канонические материалы и их версии — отдельная модель хранения, не производная от Bible и не её часть;
- Zod-схема секции запрещает структурированные списки персонажей, canonical versions и ассетов в `visual_style_json`, `script_rules_json` и `metadata_json`;
- техническая конфигурация производства — в `production_settings` (ADR-022), выходные форматы — в `output_profiles` (ADR-032);
- формулировка ADR-007 уточнена: слово «персонажи» там означает правила их изображения, а не хранение сущностей.

### Альтернативы

- переименовать секции Bible так, чтобы слово «персонажи» не встречалось — отклонено: правила работы с персонажами — законная часть художественных соглашений, запрещать их неправильно;
- запретить любые упоминания персонажей в Bible — отклонено: теряется художественная ценность раздела;
- хранить персонажей в Bible как embedded-массив — отклонено: возвращает второй источник истины и ломает нормализацию связей со сценами.

### Последствия

- определение Bible становится однозначным и проверяемым Zod-схемой;
- ревью и UI-подсказки используют одну формулировку;
- историческая формулировка ADR-007 сохранена и уточнена ссылкой на ADR-035, а не переписана.

## 38. ADR-036: Уникальность `voice_models` через два partial unique index

### Контекст

Таблица `voice_models` объявляла unique index на `(project_id, name, version)` при nullable `project_id`. В SQLite `NULL` в unique index не считается значением: несколько глобальных моделей (`project_id IS NULL`) с одинаковыми `name` и `version` проходили без ошибки. Глобальные модели — нормальный случай (модель доступна всем проектам), поэтому дефект был не гипотетическим.

### Решение

- идентичность модели определяется тройкой `provider` + `name` + `version` в пределах scope; `provider` входит, потому что `piper` и другой TTS-движок с тем же именем — разные модели; `language`, `model_file_name` и лицензионные поля в идентичность не входят;
- `name` приводится к lowercase при записи, поэтому уникальность регистронезависима по построению;
- глобальный scope защищён partial unique index `uq_voice_models_global_identity` на `(provider, name, version)` с условием `WHERE project_id IS NULL`;
- проектный scope защищён partial unique index `uq_voice_models_project_identity` на `(project_id, name, version)` с условием `WHERE project_id IS NOT NULL`;
- повторная регистрация той же модели в том же scope отклоняется с `409 VOICE_MODEL_DUPLICATE`;
- та же модель с другой версией допускается; одна и та же модель в двух разных проектах допускается, поскольку scope'ы независимы;
- глобальная и проектная записи с одинаковым именем сосуществуют: это разные scope, а не дубликат; при выборе голоса проектная запись перекрывает глобальную.

### Альтернативы

- оставить один составной index и полагаться на service layer — отклонено: не защищает от прямой записи и от расхождения с БД;
- `COALESCE(project_id, '')` в expression index — отклонено: маскирует семантику NULL и всё равно требует ручного выбора sentinel-значения;
- отдельная таблица `global_voice_models` — отклонено: удваивает сущность и код выбора голоса ради обхода ограничения SQLite;
- включить `provider` в прежний составной index — отклонено: не решает проблему NULL, а лишь уточняет идентичность.

### Последствия

- дефект устранён на уровне схемы, а не приложения; поведение проверено исполняемой проверкой в in-memory SQLite;
- `provider` становится обязательным полем идентичности — существующие записи без него требуют backfill;
- UI реестра голосов должен различать глобальный и проектный scope и показывать источник записи.

## 39. ADR-037: Безопасное удаление файла через quarantine и журнал операций

### Контекст

SQLite и filesystem не имеют общей атомарной транзакции. Удаление выполнялось как «удалить строку, затем удалить файл», что при аварии между шагами даёт два дефекта: файл исчез, а метаданные остались (невидимый orphan), либо метаданные исчезли, а файл остался (потерянный файл без записи о нём). Startup-диагностика не могла отличить одно от другого.

### Решение

- вводится таблица `deletion_operations` — журнал незавершённых удалений со состояниями `prepared`, `metadata_deleted`, `completed`, `aborted`;
- удаление разбито на фазы: preflight → транзакция 1 (`prepared`) → rename в `storage/quarantine` → транзакция 2 (удаление metadata + audit log, `metadata_deleted`) → физическое удаление файла → транзакция 3 (`completed`, строка операции удаляется);
- файл перемещается в quarantine операцией rename в пределах одного тома: байты не уничтожаются, файл не исчезает раньше, чем БД зафиксировала безопасное состояние;
- preflight проверяет все ссылки на сущность (`scene_assets`, `scene_canonical_references`, `scene_characters`) и активные jobs; canonical projection обычным workflow не удаляется (`409 CANONICAL_DELETE_FORBIDDEN`);
- ошибка транзакции 2 оставляет файл в quarantine, а операцию в состоянии `prepared` — startup-recovery её завершит;
- startup-recovery обрабатывает все операции в состояниях `prepared` и `metadata_deleted` идемпотентно: перемещение из `original_path` при необходимости, затем завершение metadata-фазы, затем физическое удаление; если файла нет ни в одном из путей и metadata удалены — операция переводится в `completed` с `FILE_ALREADY_MISSING` в audit log;
- повторный запуск recovery на обработанной операции ничего не меняет;
- startup-диагностика сравнивает содержимое `storage/assets`, `storage/projects` и `storage/renders` с метаданными и сообщает о файлах без владельца; файлы старше 24 часов переносятся в quarantine, а не удаляются сразу;
- canonical assets и их файлы в этот workflow не попадают: канонические файлы удаляются только отдельным подтверждаемым privileged workflow.

### Альтернативы

- удалить строку, затем файл — отклонено: авария оставляет потерянный файл или невидимый orphan;
- удалить файл, затем строку — отклонено: авария оставляет метаданные без файла, и пользователь видит «файл есть», а на диске его нет;
- soft delete с флагом `deleted_at` — отклонено: не решает судьбу файла на диске и накапливает мусор в горячей таблице;
- журнал только в файле — отклонено: лог не участвует в той же транзакции, что и метаданные, и снова допускает рассинхронизацию.

### Последствия

- удаление восстанавливаемо: авария на любой фазе не приводит к безвозвратной потере;
- появляется каталог `storage/quarantine` и периодическая задача его очистки;
- завершённые операции удаляются из таблицы, а их след остаётся в `audit_logs`;
- `DELETE /assets/:assetId` получает расширенную семантику: успех означает «metadata удалена, файл в quarantine или удалён», а не «файл удалён мгновенно».

### Уточнение

Модель удаления уточнена ADR-042: журнал `deletion_operations` описывает операцию, а состав удаляемого содержимого хранится построчно в `deletion_manifest_entries`; отдельные `original_path`, `quarantine_path` и `checksum_sha256` в журнале операции больше не хранятся. Срок хранения, восстановление и очистка карантина уточнены ADR-046. Настоящий ADR сохраняет историю решения и не переписывается.

## 40. ADR-038: Политика архивирования проекта при активных jobs

### Контекст

ADR-020 зафиксировал, что проект в Foundation не удаляется каскадно, а архивирование сохраняет все данные. Но политика не определяла, что происходит с активными задачами: фоновый worker мог завершить render и изменить данные уже архивированного проекта, а queued job мог остаться в очереди и стартовать после архивирования. Неопределённость приводила к тому, что «архивный» статус не означал запрета на изменения.

### Решение

- `running` job проекта блокирует архивирование: `409 PROJECT_ARCHIVE_BLOCKED`, в `details` перечисляются `blockingJobIds`; проверка выполняется до открытия транзакции, поэтому состояние не меняется частично;
- `queued` job проекта отменяется в той же транзакции, что и смена статуса проекта; для каждой отменённой задачи пишется audit `job.cancelled` с причиной `project_archived`;
- `completed`, `failed` и `cancelled` job'ы не препятствуют архивированию; история задач сохраняется;
- повторный вызов archive на уже архивном проекте идемпотентен: состояние не меняется, новые audit-записи об отмене не создаются;
- после архивирования запрещены: создание новых job (`409 PROJECT_ARCHIVED`) и все изменяющие операции — project, bible, production settings, output profiles, characters, episodes, scenes, импорт ассетов, canonical approve;
- разрешены: чтение, просмотр audit log, просмотр jobs, экспорт и `POST /projects/:projectId/unarchive`;
- фоновые операции не изменяют содержимое архивного проекта: worker, завершивший job после архивирования, дописывает только технические поля job (`finished_at`, `output_json`, `error_code`) и пишет `job_logs`;
- unarchive возвращает статус `active` и не изменяет данные: физического удаления не было, поэтому восстановление безопасно и полно.

### Альтернативы

- разрешить архивирование при любых jobs и полагаться на проверку при записи — отклонено: фоновые операции всё равно изменяли бы проект после архивирования;
- отменять и running, и queued jobs при архивировании — отклонено: прерывание уже идущего render'а теряет частичный результат и время пользователя; явный блокирующий ответ безопаснее;
- тихо отменять queued jobs без audit — отклонено: пользователь не увидит, что его задача не выполнится;
- удалять проект вместо архивирования — отклонено: противоречит ADR-020 и защите canonical history.

### Последствия

- «архивный» статус приобретает проверяемое поведение, а не только label;
- UI обязан показывать список блокирующих job'ов при отказе и подтверждать отмену queued-задач;
- требуется транзакционная отмена queued job'ов в модуле projects;
- unarchive добавляется в REST API как операция, обратная archive.

## 41. ADR-039: Политика удаления сцены при зависимых jobs и render outputs

### Контекст

Удаление сцены не было определено: не указано, какие jobs блокируют удаление, что происходит с результатами завершённых render job'ов, удаляются ли audit logs и связи, и защищены ли canonical materials. При `ON DELETE CASCADE` на join-таблицах и nullable `jobs.scene_id` со `SET NULL` результаты render'а формально сохранялись, но файлы каталога сцены и логика удаления не были согласованы, а частичное удаление (файлы стёрты, метаданные живы) оставалось возможным.

### Решение

- `queued` или `running` job со ссылкой на сцену блокируют удаление: `409 SCENE_DELETE_BLOCKED`, в `details` — `blockingJobIds`; проверка выполняется до открытия транзакции;
- `completed`, `failed` и `cancelled` job'ы не блокируют удаление: их `scene_id` обнуляется, сами job'ы, их `job_logs` и результаты сохраняются;
- удаление выполняется в одной транзакции: `UPDATE jobs SET scene_id = NULL WHERE scene_id = ?` → `DELETE FROM scenes` (cascade удаляет `scene_characters`, `scene_assets`, `scene_canonical_references`) → insert `audit_logs` с `action = 'scene.deleted'` → commit;
- `audit_logs` не удаляются: журнал действий сохраняется независимо от существования сцены;
- canonical materials не затрагиваются: удаляются только reference-row, сама canonical version, её файл и canonical entity остаются;
- обычные assets не удаляются: удаляются только scene link'и, сами assets остаются в библиотеке;
- файлы каталога сцены, включая render outputs, переносятся в quarantine по workflow ADR-037, а не стираются; результаты завершённых job'ов не теряются;
- удаление сцены для архивированного проекта запрещено (ADR-038): изменяющие операции в архивном проекте не выполняются.

### Альтернативы

- удалять сцену вместе со связанными jobs и результатами — отклонено: теряется история производства и audit trail;
- запретить удаление сцены при любых jobs — отклонено: блокировало бы нормальную уборку после завершённого производства;
- каскадно удалять canonical versions — отклонено: нарушает защиту канонических материалов (ADR-008);
- удалять файлы каталога сцены сразу — отклонено: теряются результаты завершённых render job'ов; quarantine даёт восстановимость.

### Последствия

- удаление сцены безопасно и предсказуемо: заблокированные случаи дают actionable ошибку со списком job'ов;
- требуется `DELETE /scenes/:sceneId` в REST API и обработка `SCENE_DELETE_BLOCKED` в UI;
- требуется транзакционная последовательность обнуления ссылок и удаления в модуле scenes;
- файлы результатов render'а переживают удаление сцены и остаются доступными через job history.

## 42. ADR-040: Переход на TypeScript 7.x (отложенное решение)

### Контекст

ADR-021 зафиксировал baseline TypeScript `6.0.3` и потребовал отдельного ADR для перехода на TypeScript 7.x. Номер этого будущего решения был зарезервирован как ADR-029, но в корректирующем проходе 05.12.2026 номер ADR-029 занят решением об атомарном approval canonical version. Чтобы не переписывать историю и не переиспользовать номера, номер будущего решения перенесён на ADR-040.

TypeScript 7 — переходная ветка с новым компилятором. На 05.12.2026 стабильная поддержка в Vue/Volar не подтверждена, а `vue-tsc 3.4.0` объявляет peer dependency `typescript >=5.0.0`.

### Решение

- номер ADR-040 зарезервирован за решение о переходе на TypeScript 7.x;
- до появления стабильной поддержки в Vue/Volar и успешного typecheck/build smoke test baseline остаётся TypeScript `6.0.3` с `vue-tsc 3.4.0`;
- переход оформляется **отдельным ADR, заменяющим ADR-040**, с указанием проверенных версий, результатов typecheck/build и полного diff зависимостей;
- нестабильные dist-tags (`beta`, `rc`, `next`), экспериментальные мосты и собственные tsc wrappers в baseline не применяются;
- переход не выполняется автоматически при обновлении зависимостей.

### Альтернативы

- переименовать ADR-029 в ADR-040 и переиспользовать освободившийся номер — отклонено: переписывание истории ADR нарушает принцип сохранения решений; освободившийся номер не переиспользуется;
- оставить «ADR-029» как безымянную ссылку — отклонено: двусмысленная ссылка в трёх документах и в research-отчёте;
- объявить переход на TypeScript 7.x обязательной целью следующего этапа — отклонено: стабильная поддержка Vue/Volar не подтверждена.

### Последствия

- все ссылки на будущее решение указывают на ADR-040 и остаются проверяемыми;
- baseline toolchain не меняется до принятия нового ADR;
- условия перехода определены заранее и не зависят от того, кто будет принимать решение.

## 43. ADR-041: Каноническая nullability-схема

### Контекст

В `docs/DATABASE_SCHEMA.md` колонка `Null` не имела определённого значения, поэтому её нельзя было прочитать как SQL-ограничение. В результате все 208 колонок 20 таблиц имели `Null = no`, а текст правила в 29 из них утверждал «nullable» — противоречие, неразличимое по документу. Кроме того, не было сказано, чем `NULL` отличается от пустого значения по соглашению, а правило SQLite `MATCH SIMPLE` для составных FK упоминалось только для одного примера. Реализация, написанная по такому документу, могла получить как `NOT NULL` там, где нужен `NULL`, и наоборот — а для `assets.episode_id` и `jobs.episode_id`/`jobs.scene_id` это означало бы нарушение межпроектной ссылочной целостности из ADR-033.

### Решение

- колонка `Null` получает строгое значение: `no` — SQL `NOT NULL`, `yes` — `NULL` допустим и имеет определённый смысл;
- доменная необязательность при `NOT NULL` выражается пустым значением (`''`, `{}`, `0`) и документируется в правиле колонки; пустое значение не подменяет `NULL`, если `NULL` несёт отдельный смысл;
- каждая nullable-колонка обязана объяснять, что означает `NULL` и почему его нельзя заменить пустым значением;
- реестр nullable-полей ведётся в `docs/DATABASE_SCHEMA.md`, раздел 2.5.1, и сверяется с фактической схемой миграционным тестом;
- 29 исходно противоречивых полей решены по смыслу, а не механически:
  - `characters.age` и `characters.height` остаются `NOT NULL` с пустым значением по умолчанию: «возраст не задан» — это отсутствие значения, а не «состояние неприменимо»; второе представление для того же факта не создаётся;
  - `canonical_asset_versions.replacement_reason` допускает `NULL`: `NULL` означает «версия не является заменой ранее утверждённого материала»; при замене approved material причина обязательна и непуста, проверка выполняется сервисом, потому что `CHECK` не может обращаться к соседним строкам;
  - `canonical_asset_versions.submitted_at`, `approved_at`, `archived_at` допускают `NULL`: это моменты событий, которых ещё не было; согласованность со статусом обеспечивается новым триггером `trg_canonical_version_timestamps_required`;
  - `assets.episode_id` и `assets.canonical_version_id` допускают `NULL`: это требуется поведением `MATCH SIMPLE` и CHECK-constraint'ом canonical-связи;
  - `scene_assets.purpose`, `job_logs.data_json`, `integrations.version`, `integrations.last_checked_at`, `audit_logs.entity_id`, `deletion_operations.error_code` допускают `NULL`;
  - `audit_logs.project_id` допускает `NULL`: глобальные действия не относятся к проекту, а `ON DELETE SET NULL` сохраняет историю проекта;
  - `voice_models.project_id` допускает `NULL`: именно `NULL` разделяет global и project scope в двух partial unique index (ADR-036);
  - `jobs.project_id`, `jobs.episode_id`, `jobs.scene_id`, `jobs.output_json`, `jobs.error_code`, `jobs.error_message`, `jobs.cancel_requested_at`, `jobs.worker_id`, `jobs.protocol_version`, `jobs.idempotency_key`, `jobs.started_at`, `jobs.finished_at`, `jobs.heartbeat_at` допускают `NULL`: это scope-связи и lifecycle-события задачи;
- новые таблицы `job_attempts` и `deletion_manifest_entries` проектируются по тому же правилу; итоговая схема содержит 22 таблицы, 235 колонок, из них 36 nullable и 199 `NOT NULL`;
- миграционный набор проверяет совпадение nullability фактической схемы с реестром 2.5.1.

### Альтернативы

- объявить все поля `NOT NULL` и считать «nullable» соглашением о пустом значении — отклонено: такое толкование стирает разницу между «неприменимо» и «пусто», а для `assets.episode_id` и `jobs.episode_id` делает composite FK нерабочим;
- механически проставить `NULL` везде, где текст говорил «nullable» — отклонено: `characters.age` получил бы второе представление «не задано» рядом с `''`, а `scene_assets.purpose` — лишнюю двусмысленность без выигрыша; решение принимается по смыслу поля;
- оставить противоречие и добавить сноску — отклонено: именно неопределённость смысла `Null` позволила накопиться 29 расхождениям;
- вынести nullability в отдельную таблицу-реестр вне основной схемы — отклонено: реестр без привязки к строкам таблиц быстро разойдётся с ними.

### Последствия

- у каждого поля схемы ровно одно каноническое значение nullability, и оно проверяемо автоматически;
- 36 nullable-колонок требуют явной обработки в DDL/DTO: «поле отсутствует» и «поле пустое» — разные значения;
- появляется один новый trigger — `trg_canonical_version_timestamps_required`;
- число таблиц растёт с 20 до 22; число колонок — с 208 до 235.

**Связи:** REQ-38; R-66; TC-12-01…TC-12-08.

**Уточнение ADR-041 (третий корректирующий проход, 06.12.2026).** Правило «одно каноническое значение на поле» уточнено двумя требованиями: каждый пункт реестра 2.5.1 выражает ровно один смысл `NULL` (не перечисляет альтернативные состояния), а различие между «значение ещё не получено» и «значение неприменимо» выражается другими полями, а не двумя значениями внутри одного `NULL`. После добавления `job_attempts.result_manifest_json` итоговая схема содержит 22 таблицы и 236 колонок, из них nullable-колонок 37, а не 36 (199 остаются `NOT NULL`). Полный текст — раздел 51 и `docs/DATABASE_SCHEMA.md`, §2.5.

## 44. ADR-042: Manifest-модель удаляемого содержимого

### Контекст

ADR-037 описал безопасное удаление как операцию над одним файлом: `deletion_operations` содержала единственные `original_path`, `quarantine_path` и `checksum_sha256`. Но удаление сцены и эпизода переносит в карантин целый каталог, а ADR-039 прямо требует переносить каталог сцены в карантин, а не стирать. Одна строка не может описатьMany файлов: нет индивидуального checksum, нет статуса перемещения по файлам, невозможно выразить частичный сбой перемещения и нельзя доказать, что посторонний файл внутри каталога не будет удалён вместе с содержимым.

### Решение

- одна модель для обоих объёмов удаления: `scope = 'file'` (ровно одна запись манифеста) и `scope = 'tree'` (по записи на каждый файл);
- `deletion_operations` хранит операцию, а новая таблица `deletion_manifest_entries` — построчный учёт содержимого: относительный путь внутри корня, индивидуальный SHA-256, размер, original-путь, quarantine-путь, статус перемещения (`pending`, `moved`, `verified`, `deleted`, `restored`, `missing`, `failed`) и временные метки перемещения и проверки;
- манифест — единственный источник истины о том, что будет удалено; каталог целиком не переименовывается, файлы перемещаются по одному, чтобы состояние каждого файла было точным;
- **посторонние файлы не удаляются никогда**: физическое удаление выполняется только для строк манифеста и только по quarantine-пути с повторной сверкой SHA-256; если после перемещения в исходном каталоге остались не перечисленные в манифесте файлы, каталог остаётся на месте, а факт фиксируется в audit как `FOREIGN_FILES_PRESERVED`;
- **используемые файлы не удаляются**: если файл из удаляемого дерева указан в `stored_path` другой живой сущности, операция отклоняется с `409 DELETE_TARGET_IN_USE`; проверка повторяется перед каждым физическим удалением (`FILE_IN_USE`);
- **частичный сбой перемещения** — штатный сценарий: неудачный rename переводит запись в `failed`, операция остаётся в `moving`, ошибка `QUARANTINE_MOVE_FAILED` пишется в audit, уже перемещённые файлы остаются в карантине, остальные — на прежнем месте; отката «всё или ничего» нет, recovery продолжает с места сбоя;
- checksum каждого файла проверяется в карантине до удаления metadata; несовпадение — `DESTINATION_CHECKSUM_MISMATCH`, файл не удаляется и остаётся в карантине для разбора;
- состояния операции расширены до `prepared`, `moving`, `metadata_deleted`, `restoring`, `deleting`, `completed`, `restored`, `aborted`;
- `restore_payload_json` хранит снимок удалённых строк сущности и её связей, достаточный для восстановления;
- `manifestDigest` (SHA-256 канонической записи манифеста) сохраняется в `audit_logs`; полный построчный манифест остаётся в manifest'е backup'а.

### Альтернативы

- атомарно переименовать весь каталог в карантин — отклонено: индивидуальный checksum и статус перемещения по файлу невозможно зафиксировать, а частично завершённое перемещение невозможно выразить и восстановить;
- хранить манифест как JSON в `deletion_operations` — отклонено: состояние по файлу не становится адресуемым, любое изменение переписывает весь блоб, а ссылочная целостность между операцией и её содержимым отсутствует;
- отдельные таблицы для файлов и для деревьев — отклонено: две модели одного workflow удваивают логику recovery и формат audit;
- удалить только metadata, оставив каталог как orphan для ручной уборки — отклонено: нарушается гарантия, что файл не исчезает раньше, чем БД зафиксировала безопасное состояние;
- складывать файлы в один архив внутри карантина — отклонено: теряется индивидуальная проверка целостности и возможность частичного восстановления.

### Последствия

- появляется новая таблица `deletion_manifest_entries`; `deletion_operations` переписывается;
- удаление дерева становится медленнее (пофайловый rename и checksum), но становится проверяемым и восстановимым;
- startup-recovery становится пофайловым и идемпотентным;
- пользовательский интерфейс удаления показывает состав манифеста до подтверждения.

**Связи:** REQ-39; R-67; TC-13-01…TC-13-09.

**Уточнение ADR-048 (третий корректирующий проход, 06.12.2026).** Модель манифеста сохранена, но путь перестал быть «произвольной строкой в данных»: `relative_path` обязан быть каноническим относительным путём, `original_path`/`quarantine_path` — производными значениями, symlink/reparse point не следуются и не попадают в манифест, а корень удаления проверяется по закрытому списку deletable roots. Также введены таблица терминальных состояний, владелец состояния `aborted` с откатом и политика восстановления (запрет перезаписи, проверка checksum, предикат «частично удалён»). Полный текст — раздел 50.

## 45. ADR-043: Fencing-модель Worker

### Контекст

ADR-034 ввёл `attempt` (счётчик) и `cancelToken` (случайная строка), но не ввёл сущность «попытка». `attempt` был просто числом в сообщении, не сохранённым в БД; `cancelToken` привязывал отмену к запуску, но не привязывал результат. Worker при этом мог писать в финальный каталог сам. Последствия: позднее сообщение от предыдущей попытки выглядело как текущее; медленный старый worker мог перезаписать результат более новой попытки; правило «backend проверяет результат перед записью в БД» не работает, если файл уже перемещён worker'ом на место.

### Решение

- вводится таблица `job_attempts`: `seq INTEGER PRIMARY KEY AUTOINCREMENT` — глобально монотонный fencing token, который SQLite никогда не переиспользует даже после удаления строк; `id` — UUID попытки; `job_id`, `attempt_number`, `worker_id`, `status`, `temp_dir`, `cancel_requested_at`, `started_at`, `finished_at`;
- текущей попыткой считается попытка с максимальным `seq` для данного job'а; указатель на неё в `jobs` не хранится, чтобы не создавать второй источник истины;
- все сообщения протокола содержат `attemptId` и `fencingToken`; `cancelToken` из ADR-034 удалён — отмена привязана к паре `attemptId` + `fencingToken`;
- единственный write target worker'а — изолированный temp-каталог его попытки `storage/temp/jobs/<job-id>/attempt-<attempt-number>-<attempt-id>/`; финальный путь результата worker'у неизвестен;
- в `completed` поле `output` содержит только ссылки на файлы внутри temp-каталога попытки и их SHA-256;
- backend публикует результат только после семи упорядоченных проверок: job активна; `attemptId` совпадает с текущей попыткой; `fencingToken` совпадает с токеном текущей попытки; отмена не запрашивалась ни для job'а, ни для попытки; результат лежит внутри temp-каталога попытки; SHA-256 совпадает; предметные проверки результата пройдены;
- только после проверок backend перемещает результат в финальный путь атомарным rename и фиксирует в одной транзакции `jobs.status = 'completed'`, `jobs.output_json`, `jobs.finished_at` и `job_attempts.status = 'succeeded'`;
- устаревшее сообщение отклоняется с `STALE_ATTEMPT_REJECTED`; токен больше текущего — с `ATTEMPT_FENCING_VIOLATION`; состояние job'а при этом не меняется;
- падение backend между проверкой и публикацией: job остаётся `running`, после heartbeat timeout выделяется новая попытка с новым `attemptId` и большим токеном, позднее сообщение старой попытки отклоняется;
- падение backend после rename, но до commit: startup-recovery сверяет SHA-256 финального файла с checksum попытки — при совпадении job завершается идемпотентно, при несовпадении файл переносится в карантин, а job переочередивается;
- temp-каталог попытки удаляется при завершении, отмене или признании попытки устаревшей.

### Альтернативы

- полагаться только на счётчик `attempt` — отклонено: счётчик привязан к job'у и не упорядочивает попытки глобально; устаревший worker может прислать правдоподобный номер;
- оставить `cancelToken` и добавить отдельный токен результата — отклонено: это два перекрывающихся понятия; `attemptId` + `fencingToken` уже привязывают и отмену, и результат;
- позволить worker'у записать финальный файл, а backend'у только зафиксировать результат — отклонено: worker обошёл бы проверки, а старый worker смог бы перезаписать результат актуальной попытки;
- хранить fencing token прямо в `jobs` — отклонено: второй источник истины; источник — строка попытки, текущая попытка выводится как `MAX(seq)`;
- использовать время вместо токена — отклонено: часы не монотонны между процессами и не выражают порядок выделения попыток.

### Последствия

- появляется новая таблица `job_attempts`;
- протокол worker'а меняется: сообщения получают два обязательных поля, `cancelToken` удаляется (ADR-034 уточняется, а не переписывается);
- попытки становятся наблюдаемыми через `GET /jobs/:jobId/attempts`;
- worker реализует работу только внутри своего каталога попытки.

**Связи:** REQ-40; R-68; TC-14-01…TC-14-09.

**Уточнение ADR-047 (третий корректирующий проход, 06.12.2026).** Решение сохранено, но описанная в ADR-043 последовательность публикации заменена на двухфазную: право на публикацию захватывается атомарно в БД (состояние `publishing`), затем выполняются файловые операции, затем фиксация результата. Основание: исходная последовательность оставляла окно между проверкой fencing token и `rename`, в котором устаревшая попытка успевала опубликовать результат; это подтверждено исполняемой симуляцией. Также введены durable-манифест публикации `job_attempts.result_manifest_json` (checksum из одноразового IPC-сообщения иначе негде взять после аварии) и правило, что финальный путь вычисляет backend. Полный текст — раздел 49.

## 46. ADR-044: Единственный master-формат 16:9

### Контекст

`production_settings.master_aspect_ratio` имел allowlist `16:9` и `9:16`, и `output_profiles.aspect_ratio` — тот же allowlist для обеих ролей. Ничто не мешало назначить `9:16` профилю с ролью `master`: «master» становился вертикальным, пока код композиции, safe area, субтитров и перекадрирования исходил из 16:9. Если master может быть произвольным, каждое правило композиции превращается в ветку по формату — целая система, которая студии не нужна.

### Решение

- в Foundation существует ровно один master-формат: `16:9`, `1920×1080`, зафиксированные в `production_settings.master_*`; значения записываются только при создании проекта и пользователем не меняются;
- попытка изменить master-растр — `409 MASTER_FORMAT_IMMUTABLE`; значение `master_aspect_ratio`, отличное от `16:9`, — `409 MASTER_ASPECT_RATIO_NOT_ALLOWED`;
- в `output_profiles` роль жёстко связана с соотношением сторон: `master` — только `16:9` и растр, совпадающий с `production_settings.master_*`; `adapted` — только `9:16`; нарушение — `409 OUTPUT_PROFILE_ASPECT_MISMATCH`;
- вертикальный кадр получается из master-кадра политикой перекадрирования (`fit_center_safe_area` по умолчанию, `crop_center`, `letterbox`) и safe area, а не отдельным master'ом;
- перед публикацией результата адаптированного профиля backend проверяет композицию: ключевые объекты целиком внутри safe area, субтитры и текст не пересекают safe area субтитров и соблюдают минимальную высоту, доля площади кадра с содержимым не ниже порога профиля; нарушение — job в статусе `failed` с `ADAPTATION_CHECK_FAILED`;
- использованная политика и результат проверки записываются в render manifest, поэтому адаптация воспроизводима;
- система произвольных master-форматов не проектируется: любой другой master — отдельное решение с отдельным ADR.

### Альтернативы

- сделать master-соотношение сторон настраиваемым — отклонено: каждое правило композиции становится веткой по формату, а проект может оказаться в состоянии, на которое render-конвейер не рассчитан;
- оставить `9:16` в allowlist master'а «для гибкости» — отклонено: это ровно тот дефект; вертикальный master ломает предположения композиции 16:9 и делает правила адаптации бессмысленными;
- сделать master обычным редактируемым профилем — отклонено: master — источник композиции, а не один из выходов; его растр связан с `production_settings` (ADR-032, ADR-044);
- оставить проверку композиции на стороне worker'а — отклонено: worker не может публиковать результат (ADR-043), значит и подтверждать пригодность кадра он не должен.

### Последствия

- `production_settings.master_*` становятся read-only в Foundation; UI показывает их как фиксированные значения;
- выход `9:16` зависит от правил адаптации, поэтому проверка композиции (`quality_check`) входит в render-путь;
- появляются новые коды ошибок и раздел render manifest'а с политикой перекадрирования и результатом проверки.

**Связи:** REQ-41; R-69; TC-15-01…TC-15-07.

## 47. ADR-045: Границы browser security perimeter

### Контекст

ADR-030 зафиксировал проверки Host, Origin, `X-Mig-Request` и `Sec-Fetch-Site`, но формулировки оставляли пробелы. «Запросы без Origin разрешены, если клиент не-браузерный», причём не-браузерным считалось отсутствие Origin и `Sec-Fetch-Site` — то есть отсутствие Origin де-факто становилось доказательством безопасности. Значение `Origin: null` не рассматривалось. Правило «`Sec-Fetch-Site: cross-site` отклоняется» заблокировало бы dev-frontend на `localhost:5173`, обращающийся к `127.0.0.1:3210`: для браузера это cross-site. Наконец, не было разделения inject-тестов и browser-level тестов, поэтому утверждение «DNS rebinding покрыт» означало проверку заголовка, а не DNS.

### Решение

- правила проверяются в фиксированном порядке, и первая непройденная проверка определяет ответ; полная таблица решений приведена в `docs/ARCHITECTURE.md`, раздел 14.1.1;
- **отсутствие Origin не является доказательством ни безопасности, ни атаки**: запрос без Origin принимается, только если метод безопасен либо клиент не-браузерный, а не-браузерный определяется одновременным отсутствием `Origin`, `Sec-Fetch-Site` и `Sec-Fetch-Mode`;
- `Origin: null` не допускается никогда — opaque origin невозможно проверить по allowlist, а легитимной потребности студии в нём нет: `403 ORIGIN_NOT_ALLOWED`;
- `Sec-Fetch-Site: cross-site` отклоняется, с единственным исключением: `Origin` присутствует и разрешён allowlist'ом — это явно настроенный dev-frontend на соседнем порту или на `localhost`;
- `Sec-Fetch-Mode: navigate` на изменяющем методе отклоняется как classic cross-site POST без preflight: `403 CROSS_SITE_REQUEST_BLOCKED`;
- `X-Mig-Request` обязан равняться `1`: отсутствие — `403 CSRF_HEADER_MISSING`, неверное значение — `403 CSRF_HEADER_INVALID`;
- адрес удалённого сокета обязан быть loopback: `403 REMOTE_ADDRESS_NOT_ALLOWED`;
- поддержка браузеров зафиксирована: Fetch Metadata доступен в Chromium 76+, Firefox 90+ и Safari 16.4+; периметр **не зависит** от него — проверка Host, проверка Origin и требование custom header остаются основными средствами защиты;
- уровни тестов разделены: уровень 1 — unit/integration через `inject`, покрывает таблицу решений целиком и обязателен; уровень 2 — browser-level через Playwright, обязательный минимум (приложение работает в Chromium; cross-site страница не может изменить состояние; `fetch` с custom header без preflight-разрешения не доходит до сервера; DNS rebinding подменой `Host` даёт 403; sandboxed iframe с `Origin: null` не может изменить состояние) и дополнительные сценарии (матрица Firefox и Safari, настоящая подмена DNS, варианты `Sec-Fetch-Dest`, `same-site` на соседнем порту, реальная навигация формы);
- модель угроз названа явно: периметр защищает от удалённой web-страницы и сетевого доступа к loopback, но не защищает от вредоносного локального процесса.

### Альтернативы

- требовать `Origin` на всех изменяющих запросах — отклонено: ломает CLI, тестовый harness и локальные инструменты, которые являются легитимными сценариями локальной студии;
- считать отсутствие Origin признаком атаки — отклонено: отсутствие заголовка ничего не доказывает, большинство не-браузерных клиентов его не присылают;
- разрешить `Origin: null` для sandboxed iframe — отклонено: opaque origin не сверяется с allowlist, а UI студии не нуждается в запуске во встроенном фрейме;
- полагаться только на проверку Host — отклонено: Host защищает от DNS rebinding, но не от страницы, отданной с разрешённого origin; custom header и Origin остаются необходимыми;
- считать периметр проверенным одними `inject`-тестами — отклонено: `inject` не воспроизводит заголовки настоящего браузера и реальный preflight;
- не упоминать `Sec-Fetch-Dest` вовсе — отклонено: заголовок не принимается как решение по допуску, но его отсутствие в документе выглядело бы как недосмотр; он явно объявлен неиспользуемым.

### Последствия

- появляются новые коды ошибок `CSRF_HEADER_INVALID`, `REMOTE_ADDRESS_NOT_ALLOWED`;
- конфигурация dev-frontend становится явным исключением, а не побочным эффектом правила;
- browser E2E получает обязательный блок security-проверок;
- любые утверждения о покрытии perimeter'а должны указывать уровень проверки.

**Связи:** REQ-42; R-70; TC-16-01…TC-16-14.

**Уточнение ADR-045 (третий корректирующий проход, 06.12.2026).** Набор проверок не изменён, уточнены границы гарантий: `Sec-Fetch-Mode: navigate` отклоняется и для same-origin form POST, отправленного навигацией (сознательный размен, UI навигационные form POST не использует); `X-Mig-Request` прямо назван не самостоятельной защитой, а сигналом, обязывающим клиента пройти preflight; таблица границ гарантий по классам угроз (cross-origin браузер / DNS rebinding / посторонний локальный процесс / удалённый доступ) добавлена в `docs/ARCHITECTURE.md`, §14.1.2. Полный текст — раздел 50 и `docs/ARCHITECTURE.md`, §14.1.

## 48. ADR-046: Lifecycle карантина, срок хранения и восстановление

### Контекст

ADR-037 упоминал «периодическую задачу очистки», но не определял ни срок хранения, ни то, кто её запускает. ADR-039 переносил каталог сцены в карантин, и при конечном сроке хранения обещание «результаты сохраняются» требовало уточнения: сами render output лежат в отдельном корне `storage/renders/<job-id>` и в карантин не попадают, но рабочие файлы сцены — попадают. Гонка между восстановлением и очисткой не была определена, случай нехватки диска не обрабатывался, и не было сказано, что остаётся в `audit_logs` после удаления строки операции. Срок хранения числился открытым вопросом; назначать его односторонне — произвольное продуктовое решение о пользовательских данных.

### Решение

- полный lifecycle фиксирован: перемещение → хранение → восстановление (возможно до физического удаления) → физическое удаление; карантин — буфер с восстановлением, а не корзина;
- **фиксируется механизм, а не число**: срок хранится в `app_settings.quarantine_policy` (`retention_days`, `quota_bytes`, `cleanup_interval_minutes`) и не зашит в код; пока политика не задана, автоматическая очистка не выполняется, а UI предупреждает о неограниченном росте карантина;
- очистку запускает backend — тот же процесс, который владеет БД и filesystem: при старте и затем по расписанию (интервал по умолчанию 360 минут); отдельный daemon не создаётся; ручная очистка с подтверждением доступна всегда;
- очистка обрабатывает только операции в состоянии `metadata_deleted`, у которых `updated_at` старше срока хранения; незавершённые операции (`prepared`, `moving`, `restoring`, `deleting`) не очищаются, а восстанавливаются;
- **гонка очистки и восстановления** разрешается условным `UPDATE` состояния под единственным writer'ом: `UPDATE ... SET state = 'deleting' WHERE id = ? AND state = 'metadata_deleted'` и аналогичный запрос для `restoring`; ровно один изменяет строку, проигравший получает `409 QUARANTINE_STATE_CHANGED` и не трогает файлы;
- **нехватка диска**: удаление отклоняется на preflight с `409 INSUFFICIENT_SPACE_FOR_QUARANTINE`; карантин не освобождает место за счёт чужого payload, потому что это сломало бы гарантию восстановления; пользователь освобождает место или запускает ручную очистку;
- **сбой во время физического удаления**: файлы удаляются по одному с фиксацией состояния каждого (`move_state = 'deleted'`); ошибка оставляет операцию в `deleting` с `error_code`, startup-recovery повторяет удаление с ограниченным числом попыток; частично удалённый payload не восстанавливается — `409 QUARANTINE_RESTORE_IMPOSSIBLE`;
- **после удаления строки `deletion_operations`** в `audit_logs` остаётся неизменяемая запись: `operationId`, `scope`, `entryCount`, `totalBytes`, `rootPath`, `quarantinePath`, `manifestDigest`, `phaseTimestamps`, `outcome`, `errorCode`; полный построчный манифест остаётся в manifest'е backup'а, а его целостность подтверждается digest'ом;
- **файлы, используемые другими сущностями, исключаются**: `409 DELETE_TARGET_IN_USE` на preflight и повторная проверка перед каждым физическим удалением (`FILE_IN_USE`);
- значение срока хранения требует подтверждения владельца; варианты и их обоснование перечислены в разделе 59.

### Альтернативы

- удалять файлы сразу после транзакции metadata (поток ADR-037 в исходном виде) — отклонено: это лишает возможности восстановить ошибочное удаление;
- удалять сразу для ассетов и хранить срок только для сцен — отклонено: две политики хранения для одного механизма; цена хранения payload ограниченное время несопоставима с ценой безвозвратно потерянного удаления;
- выполнять очистку отдельным daemon'ом — отклонено: лишний процесс и второй владелец БД без выигрыша; backend уже владеет и БД, и filesystem;
- разрешить гонку очистки и восстановления и разрешать её по timestamps — отклонено: timestamps не дают атомарности, условный `UPDATE` под единственным writer'ом даёт;
- назначить TTL в 7 или 30 дней односторонно — отклонено: срок хранения — продуктовое решение о пользовательских данных и дисковом бюджете; документ фиксирует механизм и предлагает варианты владельцу;
- хранить полный манифест в `audit_logs` — отклонено: при удалении большого дерева журнал разрастается; digest в audit плюс манифест в backup'е сохраняют проверяемость без роста журнала.

### Последствия

- UI получает раздел карантина: список операций, размер, возраст, действия «восстановить» и «очистить»;
- diagnostics показывают размер карантина и действующую политику;
- до подтверждения срока автоматическая очистка выключена — это осознанный размен роста диска на отсутствие непреднамеренной потери данных;
- открытым остаётся только числовое значение срока и квоты.

**Связи:** REQ-43; R-71; TC-17-01…TC-17-10.

**Уточнение ADR-046 (третий корректирующий проход, 06.12.2026).** Механизм lifecycle сохранён, уточнены терминальные состояния и политика восстановления: несовпадение checksum больше не оставляет файл в карантине навсегда — выполняется откат перемещения и операция переходит в `aborted`; состояние `aborted` получило владельца (откат, удаление каталога карантина, удаление строки операции, след в `audit_logs`); восстановление не перезаписывает существующий файл и проверяет checksum перед возвратом; предикат «частично удалён» определён формально. Числовое значение срока хранения остаётся `PROPOSED`: автоочистка выключена во всех сценариях и документах до выбора варианта. Полный текст — раздел 50 и `docs/DATABASE_SCHEMA.md`, §6.11.

## 49. ADR-047: Атомарная публикация результата и durable-манифест публикации

### Контекст

ADR-043 ввёл fencing через `attemptId` + `fencingToken` и зафиксировал, что публикует только backend. Но описанная там последовательность «проверить токен → позже переместить файл» защищала только запись в БД, а не файловую систему: между шагом проверки токена и `rename` попытка могла перестать быть текущей. Исполняемая симуляция документированной последовательности подтвердила дефект: новая попытка успела стать текущей между шагом 4 и шагом 8 (нумерация шагов исходной версии §6.9, до исправления), после чего устаревшая попытка выполнила `rename` в финальный путь и зафиксировала `jobs.status = 'completed'`.

Второй дефект того же рода: checksum результата приходит в одноразовом IPC-сощении worker'а и нигде не сохраняется. Утверждение «startup-recovery сверяет SHA-256 финального файла с checksum, зафиксированным в попытке» было нереализуемо — в `job_attempts` не было ни одной колонки для такого значения, а TC-14-09 опирался на несуществующее поле.

Третьи: в `job_attempts.status` не было состояния публикации, поэтому невозможно было отличить «попытка готова публиковать» от «попытка уже публикует»; и не было правила вычисления финального пути — backend мог выбрать путь произвольно, а это делало невозможной проверку, что результат попадает в каталог своего job'а.

### Решение

- в `job_attempts` добавляется колонка `result_manifest_json` (nullable, TEXT) — durable-манифест публикации: для каждого результата относительный путь внутри temp-каталога попытки, размер, SHA-256 и вычисленный backend'ом финальный относительный путь;
- в перечень состояний попытки добавляется `publishing` — попытка захватила право на публикацию;
- публикация разбита на три фазы:

  1. **Фаза A — захват права (одна транзакция БД, до любой файловой операции).** Выполняются проверки строго в указанном порядке, код отказа определяется первой неуспешной: job существует; `attemptId` совпадает с текущей попыткой (максимальный `seq` **в пределах job'а**); `fencingToken` совпадает с токеном текущей попытки (меньше — `STALE_ATTEMPT_REJECTED`, больше — `ATTEMPT_FENCING_VIOLATION`); отмена не запрашивалась; `status = 'running'` (иначе `ATTEMPT_NOT_PUBLISHABLE`); `temp_dir` задан (иначе `ATTEMPT_NOT_STARTED`); job в статусе `running` (иначе `ATTEMPT_NOT_PUBLISHABLE`); результаты лежат внутри temp-каталога; SHA-256 совпадает; предметные проверки пройдены. Затем backend вычисляет финальные пути, записывает `result_manifest_json` и переводит попытку в `publishing` условным `UPDATE ... WHERE id = ? AND status = 'running' AND cancel_requested_at IS NULL`. Если обновление изменило 0 строк, право не получено, файлы не трогаются. Порядок закреплён намеренно: состояние попытки проверяется раньше состояния job'а, поэтому повторная доставка уже опубликованного `completed` отклоняется с `ATTEMPT_NOT_PUBLISHABLE`, а не с кодом, зависящим от статуса job'а;
  2. **Фаза B — файловые операции.** Каждый файл перемещается из temp-каталога попытки в вычисленный финальный путь атомарным `rename` в пределах одного тома; существующий файл другой попытки не перезаписывается;
  3. **Фаза C — фиксация (одна транзакция БД).** `jobs.status = 'completed'`, `jobs.output_json`, `jobs.finished_at`, `job_attempts.status = 'succeeded'`, `job_attempts.finished_at`, записи в `job_logs`/`audit_logs`.

- **пока попытка в состоянии `publishing`, новая попытка для этого job'а не выделяется и job не переочередивается** — именно это закрывает окно между проверкой токена и перемещением файла; выделение новой попытки помечает старую `superseded` в той же транзакции, поэтому две попытки не могут претендовать на публикацию одновременно;
- **финальный путь вычисляет backend** из `job_id` и типа job (`storage/renders/<job-id>/...`); worker финальный путь не задаёт и не может задать, в протоколе у него нет ни финального пути, ни права его выбрать;
- **манифест сохраняется до любого `rename`** — после аварии backend'а именно он является источником истины для reconciliation;
- **reconciliation после рестарта**: попытка в `publishing` с заполненным `result_manifest_json` доводится до публикации по сохранённому манифесту; если финальные файлы уже созданы, их SHA-256 сверяется с checksum из манифеста — при совпадении job завершается идемпотентно, при несовпадении файл переносится в карантин, а job переочередивается;
- повторная доставка того же `completed` отклоняется с `ATTEMPT_NOT_PUBLISHABLE` (попытка уже не в состоянии `running`), состояние job'а не меняется и результат не публикуется повторно.

### Альтернативы

- «проверить токен ещё раз непосредственно перед `rename`» — отклонено: повторная проверка не атомарна относительно выделения новой попытки; между второй проверкой и `rename` остаётся то же окно;
- advisory lock или мьютекс в процессе backend'а — отклонено: не защищает от падения процесса и от нескольких экземпляров; право на публикацию должно переживать рестарт, поэтому оно хранится в БД;
- отдельная таблица `publish_intents` — отклонено: `job_attempts` уже является сущностью попытки, а манифест публикации — её атрибутом; отдельная таблица создала бы второй источник истины о том, что публикуется;
- позволить worker'у писать финальный файл — отклонено: worker обошёл бы все проверки, включая проверку композиции адаптированного профиля (ADR-044);
- полагаться на `mtime` или размер файла для reconciliation — отклонено: эти признаки не доказывают целостность; нужен SHA-256, а он должен быть сохранён до аварии.

### Последствия

- `job_attempts` получает одну колонку и одно состояние; миграция — expand, без удаления столбцов;
- появляется отдельный путь reconciliation, покрытый тестами TC-14-10…TC-14-18;
- протокол worker'а не меняется: worker по-прежнему не знает финального пути и не публикует результат;
- задержка переочередивания при зависшей публикации ограничена проверкой `publishing` на старте backend'а: если попытка осталась в `publishing`, backend сначала завершает или отменяет публикацию по сохранённому манифесту и только затем допускает новую попытку.

**Связи:** уточняет ADR-043; REQ-44; R-72; TC-14-10…TC-14-18.

## 50. ADR-048: Безопасность путей манифеста, терминальные состояния и политика восстановления

### Контекст

ADR-042 зафиксировал manifest-модель удаляемого содержимого, но оставила путь частью данных без правил. Исполняемая проверка на in-memory SQLite показала: unique index по `(operation_id, relative_path)` отклоняет только точный дубль, а пути `sub\a.png`, `sub/./a.png`, `sub/../sub/a.png` и `/sub/a.png` принимаются как четыре разные записи одного и того же файла. `original_path` и `quarantine_path` хранились независимо от `root_path`/`quarantine_root_path` и `relative_path`, поэтому не было связи, из которой выводился бы фактический путь операции. Правила для symlink/reparse point не было.

Вторая группа дефектов — терминальные состояния. При несовпадении checksum после перемещения файл оставался в карантине, а metadata сущности продолжала ссылаться на исходный путь: операция навсегда оставалась в `moving`, recovery повторял падающую фазу, а пользователь получал ссылку на несуществующий файл. Состояние `aborted` не имело владельца: строка операции не удалялась, payload не очищался, а таблица recovery не содержала этого состояния. Терминальное состояние для `failed`/`missing` записей манифеста, кроме `missing`, определено не было.

Третья группа — политика восстановления. Не было правила о перезаписи (что делать, если по `original_path` уже есть файл), не было проверки checksum перед возвратом файла и не было формального предиката «payload частично удалён».

Четвёртая — счётчики `manifest_entry_count` и `total_bytes` дублировали данные манифеста без правила сверки, а список разрешённых deletable roots не был зафиксирован.

### Решение

- **`relative_path` — канонический POSIX-относительный путь.** Канонизация выполняется при построении манифеста и повторяется перед каждой файловой операцией: разделитель только `/` (обратный слэш приводится к `/` **до** проверок); запрещены пустые сегменты, `.`, `..`, ведущий `/`, drive letter, UNC-префикс, NUL и управляющие символы, а также конечные пробелы и точки в имени сегмента; выполняется нормализация и проверка, что результат остался относительным и не вышел за пределы `root_path`; сравнение на дубли идёт по канонической форме, на Windows — регистронезависимо;
- **`original_path` и `quarantine_path` — производные значения** (`root_path + '/' + relative_path`, `quarantine_root_path + '/' + relative_path`), сохраняемые для аудита, но не являющиеся источником истины: каждая файловая операция вычисляет путь заново и проверяет принадлежность разрешённому корню;
- **symlink и reparse point:** обход дерева ведётся по `lstat`, symlink-запись не является файлом манифеста и её назначение не читается; перед каждым `rename` и каждым `unlink` проверяется, что ни один компонент пути не является symlink/reparse point; пропущенный symlink фиксируется в `audit_logs` как `SYMLINK_SKIPPED` с относительным путём;
- **allowlist deletable roots:** разрешены только `assets/<project-id>/<asset-id>`, `projects/<project-id>/scenes/<scene-id>`, `projects/<project-id>/episodes/<episode-id>`; canonical storage — `409 CANONICAL_DELETE_FORBIDDEN`, любой другой корень — `409 DELETE_ROOT_NOT_ALLOWED`; проверка выполняется на preflight;
- **таблица терминальных состояний.** `DESTINATION_CHECKSUM_MISMATCH`, `FILE_ALREADY_MISSING` и `QUARANTINE_WRITE_FAILED` немедленно переводят операцию в `aborted`; `QUARANTINE_MOVE_FAILED` повторяется ограниченное число раз и при исчерпании также даёт `aborted`; `INSUFFICIENT_SPACE_FOR_QUARANTINE` отклоняется на preflight, операция не создаётся;
- **владелец `aborted`:** уже перемещённые файлы возвращаются на исходные места (байты ни разу не уничтожались, поэтому откат безопасен), каталог карантина операции удаляется, строка операции и её манифест удаляются, а в `audit_logs` остаётся запись с `outcome = 'aborted'`, кодом ошибки и digest'ом манифеста; исключение — `FILE_IN_USE`: чужой ссылающийся ассет не позволяет вернуть файл, файл остаётся в карантине, а операция помечается невосстановимой (`QUARANTINE_RESTORE_IMPOSSIBLE`) до явного решения пользователя;
- **политика восстановления:** восстановление не перезаписывает существующий файл — конфликт по `original_path` даёт `409 QUARANTINE_RESTORE_TARGET_EXISTS`, существующий файл не трогается; перед возвратом каждого файла пересчитывается SHA-256 и сверяется с манифестом, несовпадение — `409 QUARANTINE_CHECKSUM_MISMATCH`; вариант «восстановить под другим именем» остаётся открытым продуктовым решением;
- **предикат «payload частично удалён»:** операция невосстановима тогда и только тогда, когда хотя бы одна запись манифеста находится в `move_state = 'deleted'`;
- **исходный каталог** удаляется только когда все записи манифеста перемещены и каталог пуст; появившийся после манифеста посторонний файл не удаляется никогда, каталог остаётся на месте, факт фиксируется в `audit_logs` как `DELETE_SOURCE_NOT_EMPTY` и попадает в diagnostics;
- **счётчики** `manifest_entry_count` и `total_bytes` вычисляются по манифесту и сверяются на preflight и при recovery.

### Альтернативы

- хранить абсолютные пути в манифесте — отклонено: абсолютный путь не переносим между машинами и не выражает принадлежность корню;
- выражать канонизацию CHECK-constraint'ом в БД — отклонено: SQLite не имеет функций нормализации путей, а семантика правил различается между ОС;
- оставить файл в карантине при несовпадении checksum для ручного разбора — отклонено: metadata сущности продолжала бы ссылаться на несуществующий файл, а операция застревала бы в `moving` навсегда; байты ни разу не уничтожались, поэтому безопасный откат существует;
- разрешить перезапись при восстановлении с предварительным сохранением существующего файла — отклонено: это отдельный сценарий «restore as», его семантика (имя, уведомление пользователя, взаимодействие с повторным импортом) — продуктовое решение, которое владелец ещё не принял;
- хранить полный манифест в `audit_logs` — отклонено: при удалении большого дерева журнал разрастается; digest в audit плюс манифест в backup'е сохраняют проверяемость без роста журнала (ADR-046).

### Последствия

- появляются правила канонизации и no-follow, общие для импорта, удаления и restore: они живут в одном модуле безопасных путей;
- появляется терминальный путь `aborted` с явным владельцем и следом в `audit_logs`;
- UI восстановления получает три различных отказа с разными сообщениями: конфликт пути, повреждённый payload, невосстановимый payload;
- счётчики манифеста перестают быть ручными значениями.

**Связи:** уточняет ADR-042 и ADR-046; REQ-45; R-73; TC-13-10…TC-13-19, TC-17-11, TC-17-12.

## 51. ADR-049: Согласованность `jobs.project_id` с составными scope-FK

### Контекст

`jobs.project_id` был объявлен с `ON DELETE SET NULL`, а таблица `jobs` содержала CHECK-ограничения `CHECK (episode_id IS NULL OR project_id IS NOT NULL)` и `CHECK (scene_id IS NULL OR project_id IS NOT NULL)`. Действие `SET NULL` обнуляет `project_id`, что нарушает оба ограничения, если у job'а заполнен `episode_id` или `scene_id`. Противоречие подтверждено исполнением в in-memory SQLite: `DELETE FROM projects` при job с непустым `episode_id` отклонялся с `CHECK constraint failed`.

Модель при этом была внутренне непоследовательной: `episode_id` и `scene_id` уже использовали `ON DELETE NO ACTION` с обоснованием «`SET NULL` обнулил бы и `project_id`», а `project_id` — нет. Второй аспект: обнуление `project_id` при живом `episode_id` сделало бы составной FK непроверяемым (SQLite `MATCH SIMPLE` при `NULL` в составном ключе не проверяется), то есть позволило бы job остаться связанным с чужой сценой — ровно то, что запрещает ADR-033.

### Решение

- `jobs.project_id` использует `ON DELETE NO ACTION`, а не `SET NULL`: удаление проекта при живых job'ах отклоняется базой данных, что является корректным сигналом «сначала открепи job'ы»;
- destructive operation удаления проекта в Foundation не реализуется (ADR-020, архив-only lifecycle); правило описывает поведение на случай появления такой операции;
- если операция появится, сервис обязан **в одной транзакции** сначала открепить jobs (`project_id`, `episode_id`, `scene_id` → `NULL`) и только затем удалить проект; порядок обязателен: обнуление `project_id` при живом `episode_id` сделало бы составной FK непроверяемым и позволило бы межпроектную привязку;
- `audit_logs.project_id` сохраняет `ON DELETE SET NULL`: журнал истории переживает удаление проекта, и это не противоречит решению по `jobs`, потому что `audit_logs` не содержит составных scope-FK и не участвует в CHECK-ограничениях привязки.

### Альтернативы

- оставить `SET NULL` и отбросить CHECK-ограничения — отклонено: тогда job с эпизодом остался бы без проекта, а составной FK перестал бы проверяться, и межпроектная привязка снова стала бы возможной;
- оставить `SET NULL` и считать, что «job без проекта, но с эпизодом» — допустимое состояние — отклонено: это ровно то состояние, в котором `MATCH SIMPLE` перестаёт защищать от межпроектных связей;
- удалять jobs каскадно вместе с проектом — отклонено: потеря результатов и audit-истории, а `jobs` — не подчинённая сущность проекта (ADR-039);
- отложить решение до появления destructive operation — отклонено: противоречие живёт в схеме и воспроизводится, а миграция с `SET NULL` на `NO ACTION` дешевле, чем исправление данных после появления операции.

### Последствия

- `DELETE FROM projects` при живых job'ах отклоняется с ошибкой внешнего ключа, а не с `CHECK constraint failed` — сообщение соответствует причине;
- появляется документированная последовательность «открепить jobs → удалить проект», обязательная для любого будущего destructive workflow;
- ADR-033 и ADR-039 сохраняют силу: межпроектная привязка по-прежнему запрещена на уровне БД.

**Связи:** уточняет ADR-033 и ADR-039; REQ-46; R-74; TC-12-09…TC-12-11.

## 52. ADR-050: Контракт version-endpoint'а `GET /api/v1/version`

### Контекст

`docs/ARCHITECTURE.md` §15 требует показывать на dashboard версию приложения и schema version, но формат ответа version-endpoint'а не был зафиксирован: ни §6.2 (список REST-групп), ни §6.3 (формат ошибки) не определяют тело успешного ответа. На этапе 3 backend реализовал `GET /api/v1/version` как минимальное предложение, и без документации это означало риск расхождения: frontend мог бы ожидать другое поле или другое имя, а изменение формы ответа прошло бы как обычная правка кода. Открытый вопрос зафиксирован как R-81.

### Решение

Контракт version-endpoint'а фиксируется в закрытом виде:

```json
{
  "service": "mig-studio-backend",
  "version": "0.1.0",
  "schemaVersion": "0005_generation_models",
  "build": {
    "nodeVersion": "24.23.0"
  }
}
```

| Поле | Тип | Источник значения | Nullable |
|---|---|---|---|
| `service` | литерал `mig-studio-backend` | константа сервиса, совпадает с health | нет |
| `version` | непустая строка (semver) | поле `version` в `apps/backend/package.json`, читается при старте | нет |
| `schemaVersion` | непустая строка | тег последней применённой миграции | да: `null`, если БД недоступна или миграции ещё не применены |
| `build.nodeVersion` | непустая строка | `process.versions.node` | нет |

Правила поведения:

- endpoint всегда отвечает HTTP 200, когда он доступен: недоступность базы не превращается в отказ, `schemaVersion` становится `null`, остальные поля остаются заполненными;
- endpoint не является пользовательским действием и не пишет `audit_logs`;
- запрос проходит общие правила browser perimeter как обычный безопасный GET;
- абсолютные пути, параметры запуска, имена каталогов и идентификаторы хоста не выдаются: `build.nodeVersion` — единственная информация о сборке;
- контракт закрытый: добавление полей (например, git-ревизии или времени сборки) требует отдельного ADR, а не молчаливого расширения ответа;
- единственный источник истины — `packages/contracts/src/version.ts` (`versionResponseSchema`): backend проверяет собственный ответ этой схемой перед отправкой, frontend разбирает ответ той же схемой. Дублирующая схема во frontend или в backend запрещена.

### Альтернативы

- не публиковать version-endpoint и показывать версию только в UI из собранного бандла — отклонено: собранный frontend и запущенный backend могут быть разных сборок, а schema version известен только у backend'а;
- отдельный endpoint `/build` с расширенной информацией — отклонено: лишняя поверхность API без добавления полезных данных; версия приложения и schema version — разные факты, но оба технические и безопасные;
- включать git-ревизию, время сборки, абсолютные пути или имя машины — отклонено: это данные окружения, не данные о версии, и они раскрывают лишние детали локальной машины;
- отдавать версию как plain text — отклонено: frontend и логи разбора ошибок работают с JSON, а единый формат ответа упрощает клиент.

### Последствия

- форма ответа больше не является «предложением реализации»: frontend может опираться на него, а изменение требует ADR;
- `schemaVersion = null` — штатное состояние при недоступной БД, а не признак поломки контракта;
- health и version используют одну схему ошибок и один реестр кодов (ADR-051);
- отображение версии в dashboard появится вместе с UI-этапом; к этому моменту клиент frontend'а добавляет метод, разбирающий `versionResponseSchema`.

**Связи:** R-81 (закрыт); ADR-004; REQ-12; `docs/ARCHITECTURE.md` §6.2, §15.

## 53. ADR-051: Транспортные коды ошибок API и единый машинный реестр

### Контекст

`docs/ARCHITECTURE.md` §6.3 задаёт конверт ошибки и перечисляет доменные коды, §14.2 — коды отклонений perimeter'а. Транспортные отказы HTTP-слоя (ошибка валидации входа, неизвестный маршрут, неподдерживаемый метод, превышение лимита тела, неожиданная внутренняя ошибка) кодов не имели: §6.3 фиксирует только форму ответа. Реализации требовался машинно-читаемый код для каждого ответа, иначе frontend вынужден различать отказы по тексту сообщения или по HTTP-статусу, а диагностика отказа теряет причину.

Дополнительный риск — второй реестр кодов: backend, contracts и документация могут начать перечислять коды независимо, и тогда один и тот же отказ получает разные коды в разных слоях.

### Решение

Транспортные коды утверждаются и добавляются в перечень §6.3:

| Код | HTTP | Когда применяется |
|---|---:|---|
| `VALIDATION_FAILED` | 400 | входные данные не прошли валидацию (body, query, params) либо иной клиентский отказ 4xx |
| `NOT_FOUND` | 404 | маршрут не найден либо запрошенный ресурс не существует |
| `METHOD_NOT_ALLOWED` | 405 | маршрут существует, но метод не поддерживается |
| `PAYLOAD_TOO_LARGE` | 413 | тело запроса превышает лимит (уже зафиксирован §14.2) |
| `INTERNAL_ERROR` | 500 | неожиданная внутренняя ошибка сервера |

Правила:

- **единственный машинный реестр** — `packages/contracts/src/errors.ts`: `API_ERROR_CODE_VALUES` (список кодов), `API_ERROR_HTTP_STATUS` (код → HTTP-статус), `apiErrorResponseSchema` (конверт §6.3). Второй реестр — в backend, frontend или в отдельном документе — не создаётся;
- HTTP-статус выводится из кода по реестру, а не задаётся вызывающим кодом: доменный модуль сообщает код (`ApiError`), а не «400 с текстом»;
- коды в `packages/contracts` и перечень в `docs/ARCHITECTURE.md` §6.3 — две проекции одного набора: изменение выполняется в обоих местах в одном изменении, иначе реестр и документация расходятся;
- доменные коды добавляются в тот же реестр на том этапе, который вводит доменный отказ; новые коды не появляются в backend локально;
- `details` допускает только безопасные машинные данные (например, перечень невалидных полей или `blockingJobIds`); stack trace, SQL, абсолютные пути, текст исключения и секреты в ответе отсутствуют, диагностика остаётся в backend log;
- неизвестная внутренняя ошибка отдаёт нейтральное сообщение и код `INTERNAL_ERROR`; в лог пишутся только `errorName` и `errorCode`.

### Альтернативы

- различать отказы только по HTTP-статусу — отклонено: 400 не различает ошибку валидации тела и отказ по безопасному пути, а 500 не различает сбой БД и сбой бизнес-правила; frontend и логи теряют причину;
- отдавать в ответе текст исключения — отклонено: раскрывает внутренние имена, пути и секреты (R-30);
- держать отдельный реестр кодов в backend и в contracts — отклонено: два источника истины расходятся при любом добавлении кода;
- завести отдельный документ «коды ошибок» — отклонено: §6.3 уже является этим местом для читателя, а машинный реестр живёт в `packages/contracts`; третья проекция создала бы лишнее расхождение.

### Последствия

- каждый ответ об ошибке имеет стабильный машинный код; frontend может ветвиться по коду, не разбирая сообщение;
- перечень §6.3 и §14.2 полон: доменные коды, коды perimeter'а и транспортные коды присутствуют в документации;
- добавление кода — это изменение контракта: оно затрагивает `packages/contracts/src/errors.ts` и §6.3 одновременно;
- реализация Stage 3 маппит ошибки HTTP-фреймворка именно в эти коды, поэтому документация описывает фактическое поведение, а не только пожелание.

**Связи:** R-81 (закрыт), R-30; ADR-004; `docs/ARCHITECTURE.md` §6.3, §14.2.

## 54. ADR-052: Размещение доменных repositories

### Контекст

Расхождение было зафиксировано как R-79: `docs/IMPLEMENTATION_PLAN.md` §4.3 и §7.6 относили доменные repositories к `packages/database` (включая «типизированные repository-функции по доменам» в публичный интерфейс пакета), тогда как ADR-002 фиксирует обратное: «`packages/database` не содержит generic repository framework: schema/migrations/client находятся там, а domain repositories — рядом с backend module». План появился позже ADR-002, но не был сверён с ним, и до Stage 4 расхождение оставалось нерешённым.

Расхождение касается не только файлов, но и границ: `packages/database` — инфраструктура хранения, а доменные правила (архивирование проекта, порядок approval canonical version, политика удаления файлов) принадлежат доменным модулям backend'а. Размещение repository в пакете базы данных протащило бы доменные решения в пакет, который по §4.1 не должен содержать бизнес-правил.

### Решение

- **`packages/database` — инфраструктура хранения:** Drizzle-схема, миграции, lifecycle подключения (`openStorageConnection`), transaction helpers (`withTransaction`), диагностика, низкоуровневые DB-примитивы и тестовые помощники. Доменные repositories пакет не содержит, generic repository framework в нём не создаётся;
- **доменные repositories живут в `apps/backend/src/modules/<domain>/`** рядом с доменным модулем, которому они принадлежат: например, `modules/projects/project-repository.ts` (порт) и `modules/projects/project-repository.drizzle.ts` (реализация поверх Drizzle);
- **порт** — интерфейс операций домена, объявленный в модуле-потребителе; он не знает про SQL и не выдаёт Drizzle-типы наружу;
- **реализация** — адаптер, переводящий операции порта в запросы Drizzle; она принимает клиент или открытую транзакцию явно;
- **сборка реализаций** выполняется в composition root (`apps/backend/src/bootstrap`): модули получают готовые экземпляры через параметры, скрытых импортов и глобальных singleton нет;
- **доступ модулей:** доменный сервис получает repository через конструктор или фабрику модуля; HTTP-слой не обращается к repository напрямую (§4.7); worker-процессы не имеют доступа к repository (ADR-002, ADR-034);
- **транзакции:** транзакцию открывает доменный сервис через `withTransaction` из `@mig-studio/database` и передаёт её в repository явно; repository не открывает собственных транзакций и не полагается на глобальное соединение;
- **границы repository:** repository не выходит за свою доменную таблицу и не содержит бизнес-правил; правила вроде «архивирование проекта при живых jobs запрещено» или «путь карантина проверяется по deletable roots» остаются в доменных сервисах;
- **направление зависимостей** не меняется: `apps/backend → @mig-studio/database` разрешено (ADR-002), обратное — нет; граф workspace остаётся ациклическим, проверка `npm run check:deps` сохраняет силу;
- журнал действий остаётся в backend-модуле `modules/audit`: запись в `audit_logs` — часть backend, а не доменная функция пакета базы данных.

Противоречие `IMPLEMENTATION_PLAN.md` §4.3 и §7.6 устраняется правкой плана: repositories исключаются из ответственности и публичного интерфейса `packages/database` и переносятся в Stage 4 как содержимое backend-модулей.

### Альтернативы

- оставить repositories в `packages/database` — отклонено: доменные решения попадают в пакет, который по §4.1 не содержит бизнес-правил; пакет перестаёт быть заменяемым слоем хранения, а доменный модуль backend'а теряет владение своей логикой доступа к данным;
- выделить отдельный пакет `packages/repositories` — отклонено: лишний уровень для локального модульного монолита; зависимость backend от «репозиториев» не устраняет связность, а добавляет пакет ради переименования;
- общий generic repository framework в `packages/database` — отклонено: ADR-002 его прямо исключает; типизированные запросы к доменным таблицам не выигрывают от абстракции, которая скрывает SQL;
- хранить SQL прямо в HTTP-слое — отклонено: §4.7 запрещает HTTP-слою обращаться к репозиториям напрямую, а §6.1 разделяет слои.

### Последствия

- Stage 4 создаёт для каждого домена порт и реализацию внутри backend-модуля; `packages/database` остаётся тонким слоем хранения;
- R-79 закрыт: расхождение между планом и ADR-002 устранено, нормативным считается ADR-002;
- `npm run check:deps` (матрица ADR-002) остаётся обязательной проверкой: правило «backend → database» уже зафиксировано, новых направлений зависимостей не появляется;
- доменные тесты могут подменять порт fake-реализацией, не поднимая SQLite, а интеграционные тесты проверяют Drizzle-реализацию на реальной временной базе;
- правило «repository скрывает SQL и не выходит за свою доменную таблицу» (архитектура §6.1) сохраняется без изменений и теперь имеет однозначное место размещения.

**Связи:** R-79 (закрыт); уточняет ADR-002; ADR-001, ADR-033; `docs/ARCHITECTURE.md` §4, §6.1; `docs/IMPLEMENTATION_PLAN.md` §4.3, §4.8, §7.6.

## 55. ADR-053: Безопасность карантина при откате удаления

### Контекст

Код-ревью от 10.12.2026 (`docs/reports/CODE_REVIEW_2026-12-10.md` §3.1, §3.9, §3.18) обнаружило, что `abortOperation` удаляет каталог карантина и строку операции даже тогда, когда `rollback` не смог вернуть файл: исходный путь занят посторонним файлом или перенос не выполнен. Это единственный путь, где байты уничтожались без явного решения пользователя, и он прямо противоречил ADR-046 и ADR-048: оба обещают, что содержимое карантина переживает откат до решения оператора.

Три смежных дефекта того же класса:

- прерванную операцию в состояниях `deleting` и `restoring` можно было вывести из состояния только перезапуском backend — пользовательский маршрут отказывал `409 QUARANTINE_STATE_CHANGED`;
- preflight карантина требовал свободного места под весь объём переносимых файлов, хотя перенос выполняется `rename` в пределах одного тома и места не требует: на заполненном диске удаление блокировалось ровно тогда, когда оно было нужно;
- пакетная очистка и перенос файлов без владельца прерывались на первой ошибке, оставляя часть операций выполненными, а часть — нет, без отчёта о том, что именно не удалось.

### Решение

- **Откат не уничтожает байты.** Если `rollback` вернул все файлы, поведение прежнее: каталог карантина удаляется, строка операции и манифест удаляются, в `audit_logs` пишется `deletion.aborted` с `outcome: 'aborted'`, кодом ошибки и digest'ом манифеста. Если вернуть не удалось, каталог карантина и строка операции **сохраняются**, операция переводится в терминальное состояние `aborted`, в `error_code` записывается код причины, а в `audit_logs` пишется отдельное событие `deletion.aborted_incomplete` с `rollbackBlockedPaths`, `retainedPaths`, `entryCount`, `totalBytes` и digest'ом манифеста;
- **решение принимается по фактическому содержимому карантина:** каталог удаляется только тогда, когда в нём не осталось ни одного файла. Откат возвращает и файлы, не прошедшие проверку checksum (`failed`): они лежат в карантине и принадлежат удаляемой сущности, а расхождение checksum фиксируется в журнале действий. Раньше такие файлы оставались в карантине, но каталог удалялся вместе с ними — байты исчезали без следа;
- **операция `aborted` остаётся в журнале карантина.** Она видна в `GET /api/v1/deletion-operations` и `GET /api/v1/deletion-operations/:operationId`, её манифест доступен для сверки checksum'ов с диском. Содержимое уничтожается только явной командой `POST /api/v1/deletion-operations/:operationId/purge` — это решение пользователя по оставшимся байтам;
- **прерванная операция продолжается по команде.** `purge` для операции в состоянии `deleting` и `restore` для операции в состоянии `restoring` продолжают работу, а не отказывают. Конкуренция защищена условным `UPDATE` (переход из `metadata_deleted`) и блокировкой операции в процессе: второй вызов получает `409 QUARANTINE_STATE_CHANGED` и файлы не трогает;
- **свободное место проверяется по типу переноса.** Карантин лежит внутри storage root, поэтому перенос — это `rename` в пределах одного тома: место под сами файлы не требуется, проверяется только запас `quarantineSpaceReserveBytes` на метаданные и журнал. Разные тома невозможны в текущей раскладке; если конфигурация изменится, перенос завершится `EXDEV` с кодом `QUARANTINE_MOVE_FAILED`;
- **пакетные операции не останавливаются на первой ошибке.** Отчёт плановой очистки разделяет `processedOperationIds`, `skippedOperationIds` и `failedOperationIds` с кодами причин; перенос файлов без владельца продолжается после ошибки одного файла, а неудачные пути возвращаются отдельным списком и пишутся в журнал действий одним событием.

### Альтернативы

- оставить удаление карантина при откате — отклонено: это единственный путь потери байт без решения пользователя, и он противоречит ADR-046;
- удалять строку операции, оставив файлы в карантине — отклонено: без строки операции карантин становится анонимным мусором, который нельзя ни вернуть, ни объяснить пользователю;
- требовать `totalBytes` свободного места — отклонено: проверка блокирует удаление на заполненном диске, хотя `rename` места не требует;
- требовать перезапуск backend для выхода из `deleting`/`restoring` — отклонено: в локальной студии это выглядит как «кнопка не работает».

### Последствия

- операция `aborted` — терминальное состояние с явным владельцем: пользователь видит оставшееся содержимое в журнале карантина и решает, что с ним делать;
- UI журнала карантина показывает «Вернуть» только там, где восстановление возможно, и «Удалить окончательно» — для операций, ожидающих решения, прерванных и прерванных с оставшимся содержимым;
- проверки `npm test`, `npm run typecheck` и `npm run check:deps` остаются обязательными; контракт ответа очистки расширен новыми полями с обратной совместимостью (`processedOperationIds` и `retentionPolicyConfigured` не изменились).

**Связи:** уточняет ADR-046 и ADR-048; `docs/reports/CODE_REVIEW_2026-12-10.md` §3.1, §3.9, §3.18; `docs/specs/archives/024-deletion-quarantine-safety.md`; `docs/ARCHITECTURE.md` §8.4; `docs/DATABASE_SCHEMA.md` §4.20, §4.22, §6.11.

## 56. ADR-054: Надёжность планировщика и публикации результатов задач

### Контекст

Код-ревью от 10.12.2026 (`docs/reports/CODE_REVIEW_2026-12-10.md` §3.2, §3.18) обнаружило P0-дефект в Job Manager: promise публикации не наблюдался (`void completion`), поэтому любой технический сбой публикации — ошибка SQLite, файловой системы или аудита — выходил наружу как необработанный reject. На Node.js 24 это останавливало процесс backend'а: студия падала в момент публикации, все активные worker'ы терялись, пользователь видел «backend недоступен». Startup-recovery разбирал последствия при следующем запуске, но не в текущей сессии.

Три смежных P2-дефекта того же модуля:

- один общий `catch` на весь тик планировщика: сбой `pingWorkers` отменял проверку потерянных worker'ов и запуск очереди, а отказ повторялся каждый тик;
- `ping` отправлялся на каждом тике, а не не чаще интервала heartbeat, хотя докстринг обещал обратное: молчащий worker получал до 45 сообщений вместо одного за интервал;
- тип задачи в команде `run` подставлялся по умолчанию (`diagnostic.demo`), если задача была удалена или её тип не входил в реестр протокола: worker получал команду на чужой тип, а утверждение `as JobType` скрывало расхождение от компилятора.

### Решение

- **Публикация не выбрасывает исключение наружу.** `publishAttemptResult` оборачивает тело в `try/catch` и возвращает новый исход `kind: 'error'` с кодом `INTERNAL_ERROR` и безопасным сообщением. Технический сбой отличается от отказа по правилам (`rejected` — отказ проверок публикации, `failed` — отказ композиции, `cancelled` — отмена). В `job_logs` пишется запись уровня `error` с кодом; стек, SQL и абсолютные пути остаются в серверном логе (`job_publication.failed`) и наружу не выходят. Если недоступна и запись в журнал, сбой всё равно не превращается в исключение;
- **отказ публикации разрешается по retry-политике.** Job Manager обрабатывает исход `error` и отклонённые промисы через единую точку `handleCompletionFailure` → `handlePublicationFailure`: при свободных попытках задача возвращается в очередь, иначе переводится в `failed` с `RETRY_LIMIT_EXCEEDED` и кодом причины `INTERNAL_ERROR`. Temp-каталог попытки очищается, остальные задачи в очереди не затрагиваются;
- **захваченное право на публикацию не отдаётся.** Если попытка уже в состоянии `publishing` (durable-манифест сохранён, часть файлов могла быть перемещена), задача не переочередивается: попытка остаётся в `publishing`, temp-каталог не удаляется, а публикацию доводит startup-recovery (`docs/DATABASE_SCHEMA.md` §6.9.1). Это сохраняет fencing-инвариант ADR-047: переочередивание потеряло бы манифест и оставило бы перемещённые файлы без владельца;
- **тик планировщика изолирует подзадачи.** `pingWorkers`, `reapLostWorkers` и `startQueuedJobs` выполняются под собственными `try/catch` (`runSafely`); сбой одной подзадачи пишется в лог событием `job_manager.tick_step_failed` с именем подзадачи и не отменяет остальные. Частота тика, порядок вызовов и логика внутри подзадач не меняются;
- **частота `ping` ограничена интервалом heartbeat.** Сессия хранит `lastPingAt`, а условие отправки учитывает `max(lastHeartbeatAt, lastPingAt)`: молчащий worker получает не больше одного `ping` за интервал heartbeat, а не одно сообщение за тик;
- **тип задачи не подставляется молча.** В `handleHello` задача, удалённая до handshake, отклоняется с `ATTEMPT_NOT_PUBLISHABLE`, тип вне `JOB_TYPE_VALUES` — с `WORKER_PROTOCOL_MISMATCH`; утверждение типа `as JobType` удалено. Worker не получает команду на чужой тип;
- **сбой обработки сообщения worker'а не останавливает backend.** Обработка входящей строки обёрнута в `try/catch`: сбой фиксируется в серверном логе и в журнале задачи, а сессия worker'а продолжает работу.

### Альтернативы

- оставить необработанный reject, полагаясь на recovery — отклонено: recovery разбирает последствия при следующем запуске, а текущая сессия теряет worker'ов и выглядит как «backend упал»;
- пробрасывать исключение публикации в HTTP-контур — отклонено: публикация происходит вне HTTP-запроса, маршрута для её ошибки нет;
- всегда переочередивать задачу при сбое публикации — отклонено: после захвата права публикации переочередивание потеряло бы durable-манифест и оставило бы перемещённые файлы без владельца;
- завершать процесс backend'а при сбое одной подзадачи тика — отклонено: отказ одной обязанности планировщика не означает отказа студии.

### Последствия

- сбой публикации виден пользователю как обычный отказ задачи с кодом причины, а backend продолжает обслуживать остальные задачи;
- публикация, прерванная после захвата права, разбирается при следующем запуске backend — это осознанный размен: двухфазная модель публикации не меняется;
- публичные контракты API не меняются: код `INTERNAL_ERROR` уже есть в реестре `packages/contracts/src/errors.ts`, новая ветка `kind: 'error'` — внутренний тип публикатора;
- проверки `npm test`, `npm run typecheck`, `npm run check:deps` и `npm run build` остаются обязательными; сценарии сбоя закреплены тестами `tests/job-publication-failure.test.mjs`, `tests/job-scheduler-isolation.test.mjs`, `tests/job-heartbeat-ping-rate.test.mjs` и `tests/job-handshake-type.test.mjs`.

**Связи:** уточняет ADR-034, ADR-043 и ADR-047; `docs/reports/CODE_REVIEW_2026-12-10.md` §3.2, §3.18; `docs/specs/archives/025-job-publication-robustness.md`; `docs/ARCHITECTURE.md` §10.2, §10.5.1, §10.5.4, §10.5.8; `docs/DATABASE_SCHEMA.md` §6.9.3; `docs/TEST_SPECIFICATION.md` TC-06-13, TC-14-19…TC-14-22.

## 57. ADR-055: Честная проверка внешних инструментов и предсказуемая отзывчивость студии

### Контекст

Код-ревью от 10.12.2026 (`docs/reports/CODE_REVIEW_2026-12-10.md` §3.3, §3.4, §3.7, §3.8, §3.10, §3.18) обнаружило, что студия проверяет локальные инструменты внутри HTTP-запросов и внутри открытых транзакций SQLite:

- `renderScene` вызывал `isFfmpegAvailable()` — `spawnSync('ffmpeg', ['-version'])` с таймаутом 10 секунд — прямо в пути запроса, а `buildRenderSnapshot` запускал `ffprobe` через `spawnSync` для каждой реплики без измеренной длительности: event loop блокировался, транзакция SQLite оставалась открытой во время внешнего процесса, а сцена с 20 репликами давала 20 последовательных запусков;
- `POST /api/v1/integrations/status/refresh` обходил пять инструментов последовательно через `spawnSync` с повторной попыткой: один запрос держал event loop десятки секунд;
- кэш движков озвучки (`statusCache`, `pythonCommandCache`, `piperPackageCache`) жил до перезапуска процесса: установленный Piper не появлялся в статусе после нажатия «Обновить»;
- при недоступном Piper и явно выбранной голосовой модели синтез молча уходил на системный голос: реплика персонажа звучала другим голосом, а ответ содержал `provider`, который интерфейс не показывал;
- чтение `GET /api/v1/integrations/status` и `GET /api/v1/dashboard` вставляло недостающие строки реестра — операция чтения меняла состояние БД;
- разбор WAV-заголовка читал файл целиком, а таймаут убивал только прямой процесс: на Windows зависший PowerShell или Python продолжал писать в файл уже после того, как студия объявила синтез неудачным.

### Решение

- **Внешние процессы не выполняются в пути запроса и при открытой базе.** Проверка инструментов переведена на `spawn` с промисом, измерение длительности аудио — на асинхронный запуск вне транзакции. `renderScene` стала асинхронной и работает в три фазы: короткая транзакция на чтение сцены, композиции и ассетов, измерение недостающих длительностей вне транзакции, сборка снимка в транзакции на чтение;
- **доступность FFmpeg проверяется явно.** Результат проверки хранится с отметкой времени и обновляется при старте backend и по команде «Обновить» (`POST /api/v1/production/engines/refresh`). `POST /scenes/:sceneId/render` использует последний известный результат: недоступный движок — `409 RENDER_ENGINE_UNAVAILABLE`, ещё не проверенный — тот же код с `details.reason: 'not_checked'`. Смена пути к инструменту (`MIG_FFMPEG_PATH`, `app_settings.tool_paths.ffmpeg`) сбрасывает результат: прежний факт относился к другому бинарнику;
- **проверка интеграций параллельна и ограничена дедлайном.** Инструменты проверяются одновременно, у каждого — свой таймаут (5 секунд), у набора — общий (15 секунд). Инструмент, не ответивший вовремя, получает статус `unavailable` с причиной `timeout`; результаты завершившихся проверок сохраняются сразу. Сбой одной проверки не прерывает весь набор;
- **чтение реестра не пишет в БД.** Строки реестра создаются при сборке composition root, seed остаётся основным путём; `GET /api/v1/integrations/status` и `GET /api/v1/dashboard` только читают. Пути инструментов читаются один раз на вызов проверки, а не на каждый ключ;
- **кэш движков инвалидируется явно.** У сервиса озвучки есть `refresh()`, который сбрасывает кэши и проверяет заново; вызывается из `POST /api/v1/production/engines/refresh` и из `POST /api/v1/integrations/status/refresh` с ключом `piper`. Кэш имеет TTL 30 секунд, а ответ `GET /api/v1/production/engines` показывает момент последней проверки (`checkedAt`);
- **выбранная голосовая модель не подменяется.** Синтез получает явный признак «модель выбрана пользователем»: если Piper недоступен или файл модели не найден, синтез отказывает с `409 TTS_ENGINE_UNAVAILABLE` (для выбранной модели — с `details.requestedModel`). Системный синтезатор используется только тогда, когда модель не выбрана явно;
- **длительность аудио измеряется один раз.** При импорте аудио длительность измеряется вне транзакции и сохраняется в `assets.metadata_json` (блок `media`); для файлов, импортированных раньше, она измеряется при первом рендере и тоже сохраняется. Блок `media` не редактируется пользователем и не теряется при правке пользовательских метаданных;
- **процессы завершаются вместе с деревом.** По истечении таймаута на Windows процесс завершается через `taskkill /T /F`, на других платформах — `SIGTERM` с последующим `SIGKILL`; ошибка `taskkill` не маскирует исходную ошибку;
- **разбор WAV-заголовка читает только начало файла** (64 КБ), при этом размер аудиоданных берётся из заголовка чанка и ограничивается размером файла: обрезание по прочитанному буферу дало бы заниженную длительность.

### Альтернативы

- оставить проверки в пути запроса с кэшем — отклонено: первый вызов после старта или после установки инструмента блокировал event loop на десятки секунд, а установка инструмента кэшем не замечалась;
- выполнять проверку инструментов лениво при первом обращении к API — отклонено: чтение статуса не должно поднимать процессы, иначе страница настроек становится источником фоновых проверок;
- сохранить молчаливый откат на SAPI — отклонено: подмена голоса персонажа в детском мультсериале означает брак, а не деградацию;
- хранить длительность только в композиции сцены — отклонено: один и тот же ассет используется в нескольких сценах, и измерение повторялось бы для каждой;
- завершать процесс по таймауту через `child.kill()` — отклонено: на Windows дочерние процессы продолжают работать и писать в файл.

### Последствия

- студия перестаёт «зависать» при нажатии «Рендер» или «Обновить»: внешние процессы выполняются асинхронно, а HTTP-запросы и планировщик задач продолжают обслуживаться;
- постановка рендера требует предварительной проверки FFmpeg: до неё сцена получает честный отказ с `reason: 'not_checked'`, а не фантомный рендер;
- публичные контракты расширяются обратно совместимо: ответ `GET /api/v1/production/engines` получает поля `checkedAt` и `reason`, а `available` остаётся булевым;
- проверки `npm test`, `npm run typecheck`, `npm run check:deps` и `npm run build` остаются обязательными; сценарии закреплены тестами `tests/integration-probe-async.test.mjs`, `tests/integration-read-only.test.mjs`, `tests/production-render-probe.test.mjs`, `tests/voice-engine-refresh.test.mjs` и `tests/voice-provider-selection.test.mjs`.

**Связи:** уточняет ADR-023, ADR-031 и ADR-036; `docs/reports/CODE_REVIEW_2026-12-10.md` §3.3, §3.4, §3.7, §3.8, §3.10, §3.18; `docs/specs/archives/026-external-tools-integrations.md`; `docs/ARCHITECTURE.md` §10.6.1—§10.6.3, §11.2, §11.4; `docs/DATABASE_SCHEMA.md` §4.6; `docs/TEST_SPECIFICATION.md` TC-18-01…TC-18-07; REQ-47; R-90.

## 58. ADR-056: Исчезнувший файл — доменный исход, а не сбой сервера

### Контекст

Код-ревью от 10.12.2026 (`docs/reports/CODE_REVIEW_2026-12-10.md` §3.5, §3.18) обнаружило, что работа с файловой системой в двух местах не рассчитана на исчезновение файла:

- `buildDeletionManifest` (`packages/media-core/src/manifest.ts`) вызывал `lstatSync` без обработки `ENOENT`: исчезнувший файл или исчезнувший корень удаления превращались в сырое исключение, а `error-mapper` переводил незнакомую ошибку в `INTERNAL_ERROR` (HTTP 500). Пользователь удалял каталог и получал «внутреннюю ошибку сервера» вместо «файл уже отсутствует» (`409 FILE_ALREADY_MISSING`);
- тот же обход выполнялся дважды: `collectDirectory` строил манифест, затем `collectForeignEntries` обходил дерево заново. Каждый файл читался дважды, а на большом дереве это удваивало время построения манифеста и вероятность встретить исчезнувший файл;
- импорт ассетов удалял временный файл сразу после уничтожения потока записи: на Windows файл мог быть ещё не освобождён, `rmSync` падал с `EPERM`/`EBUSY`, и исходная ошибка импорта («файл превышает лимит») терялась;
- проверка зарезервированных имён Windows не учитывала расширение: `con.png` проходил проверку, хотя Windows не может создать такой файл;
- длина имени ограничивалась только по основе: расширение длиной 200 символов давало имя длиннее лимита хранилища и ломало соглашения о длине пути на Windows.

### Решение

- **исчезновение пути — доменный исход.** Файловая система манифеста описана портом `ManifestFileSystem` (`readDirectory`, `statPath`): исчезнувший путь возвращает `null` вместо исключения. Исчезнувший файл не попадает в манифест, его путь фиксируется в новом поле `missingPaths`; исчезнувший корень удаления даёт `InvalidManifestRootError`, который `error-mapper` переводит в `409 FILE_ALREADY_MISSING`;
- **факт исчезновения виден пользователю.** Пути из `missingPaths` попадают в журнал действий: событие `deletion.files_missing` с `code: 'FILE_ALREADY_MISSING'`. Событие пишется и когда операция не создаётся (пустой манифест), и когда она создаётся;
- **обход дерева один.** Состояние каждого пути читается ровно один раз: `lstat` вызывается один раз на файл и один раз на каталог. Повторный полный обход удалён; посторонние файлы определяются сравнением состава каталогов со снимками обхода, без `lstat` и без рекурсии. Файл, не вошедший в манифест, не перемещается и не удаляется никогда;
- **очистка временного файла не маскирует исходную ошибку.** Поток записи закрывается до удаления файла (`finished` из `node:stream/promises`), удаление повторяется несколько раз с паузой, а ошибка очистки пишется в лог и не заменяет причину отказа импорта;
- **имя файла в хранилище безопасно для Windows и ограничено целиком.** Появился общий помощник `isWindowsReservedName`, который проверяет основу имени (до первой точки) без учёта регистра; он используется и в канонизации пути, и в импорте. `normalizeStoredFileName` даёт зарезервированной основе безопасный префикс (`con.png` → `_con.png`) — файл пользователя полезен, импорт не отклоняется. Расширение ограничивается отдельно (16 символов), итоговое имя — 120 символов.

### Альтернативы

- считать исчезновение файла ошибкой сборки манифеста — отклонено: файл мог забрать антивирус или параллельная операция, а пользователь должен видеть причину, а не сбой;
- оставить второй обход для поиска посторонних файлов — отклонено: он удваивал число обращений к диску, при этом посторонние файлы и так не перемещаются: переносятся только записи манифеста;
- отклонять импорт зарезервированного имени — отклонено: файл пользователя полезен, безопасное имя достигается переименованием без потери содержимого;
- ограничивать длину имени усечением расширения — отклонено: тип файла определяется по расширению, поэтому расширение усекается отдельно, а основа — по оставшемуся лимиту.

### Последствия

- удаление ассета, чей файл исчез, отвечает `409 FILE_ALREADY_MISSING` с записью в журнале действий, а не `500`;
- построение манифеста линейно по числу путей: на дереве из N файлов выполняется N + D обращений к состоянию путей, где D — число каталогов;
- имя файла в хранилище всегда пригодно для Windows: зарезервированные имена и чрезмерная длина не приводят к отказу импорта;
- схема БД не менялась: `missingPaths` — поле внутренней структуры `media-core`, а факт исчезновения фиксируется в существующей таблице `audit_logs`;
- проверки `npm test`, `npm run typecheck`, `npm run check:deps` и `npm run build` остаются обязательными; сценарии закреплены тестами `tests/deletion-manifest-missing-file.test.mjs`, `tests/deletion-manifest-single-walk.test.mjs`, `tests/asset-import-cleanup.test.mjs` и `tests/asset-import-file-name.test.mjs`.

**Связи:** уточняет ADR-042 и ADR-048; `docs/reports/CODE_REVIEW_2026-12-10.md` §3.5, §3.18; `docs/specs/archives/027-asset-import-manifest-integrity.md`; `docs/ARCHITECTURE.md` §8.2, §8.4.2; `docs/DATABASE_SCHEMA.md` §4.22; `docs/TEST_SPECIFICATION.md` TC-19-01…TC-19-06; REQ-48; R-91.

## 59. ADR-057: Производительность чтения и управляемый рост данных

### Контекст

Код-ревью от 10.12.2026 (`docs/reports/CODE_REVIEW_2026-12-10.md` §3.11–§3.14, §3.18, §5.2, §5.3) обнаружило, что студия растёт вместе с данными пользователя, а чтение выполнено так, что стоимость растёт быстрее, чем нужно:

- `jobs.list` применял предел после чтения всей таблицы: `query.all()` с последующим `rows.slice(0, limit)`. Таблица `jobs` растёт с каждым рендером и озвучкой, поэтому и страница очереди, и дашборд каждый раз сортировали всю таблицу ради нескольких строк;
- `assets.listByProject` возвращал все ассеты проекта без постраничного ограничения; поиск по имени с `LIKE '%...%'` дополнительно не использует индекс `idx_assets_name`;
- диагностика storage обходила дерево синхронно (`readdirSync` + `lstatSync` на каждый файл) прямо в обработчике HTTP: на архиве с десятками тысяч файлов это блокировка event loop на секунды, а параллельное удаление приводило к необработанному `ENOENT`;
- чтение канонических материалов было N+1: отдельный запрос персонажа на материал, отдельный запрос версий на материал, отдельный запрос projection-строки на версию. Фактическое число `SELECT` — `2 + 2A + V`, то есть 242 запроса на проекте с 20 материалами по 10 версий;
- `moveAndVerify` перечитывал манифест на каждой строке: `n` транзакций и `n` полных чтений таблицы `deletion_manifest_entries` — O(n²) на каталоге с сотнями кадров;
- `job_logs` и `audit_logs` пополнялись постоянно, а процедуры удаления старых записей не существовало: для локальной студии это годы роста базы и её бэкапов.

### Решение

- **предел применяется в SQL.** `jobs.list` получает `.limit(filter.limit)` и вторичную сортировку по `id` при равных `created_at`, чтобы страницы не пересекались. `assets.listByProject` получает `limit`/`offset` и сортировку `createdAt, id`; значение по умолчанию — `DEFAULT_ASSET_LIST_LIMIT = 500`. Контракт `assetListQuerySchema` получает опциональные `limit` (1…500) и `offset` (≥ 0), разбираемые через `z.preprocess`;
- **каталог ассетов читается пачками.** Связи ревизий (`AssetRepository.findRevisionSuccessors`) и связи со сценами (`AssetSceneLinkRepository.listByAssets`) читаются одним запросом на страницу, а не по запросу на каждый ассет;
- **диагностика storage асинхронна и кэшируется.** `StorageDiagnosticsService.scan()` возвращает `Promise` и использует `fs/promises.readdir` с `withFileTypes`; исчезнувшие во время обхода файлы пропускаются. Результат кэшируется на 30 секунд и сбрасывается после операций удаления и импорта. Публичный контракт ответа не меняется;
- **канонические материалы читаются пачкой.** Версии, имена персонажей и projection-строки читаются тремя запросами по спискам идентификаторов; `buildResponse` и `toVersionResponse` становятся чистыми функциями и не обращаются к БД;
- **манифест операции читается один раз.** После цикла перемещений манифест читается один раз и складывается в `Map` по `id`; переходы `pending → moved` и `moved → verified` записываются пачками одной транзакцией на операцию. Проверка checksum и crash-safety не меняются: файл в карантине по-прежнему сверяется по SHA-256, а файл, уже лежащий в карантине при отсутствующем источнике, по-прежнему трактуется как перемещённый;
- **журналы имеют срок хранения.** Настройка `app_settings.log_retention_days` (по умолчанию 180 дней) задаёт срок; процедура `prune(now)` удаляет старые записи `job_logs` и `audit_logs`. Записи операций удаления и карантина ротации не подлежат: по правилу `docs/DATABASE_SCHEMA.md` §4.20 они хранятся бессрочно. Планировщик запускает процедуру раз в сутки, дата последнего запуска хранится в `app_settings`, поэтому перезапуск студии не превращает ежедневную процедуру в ежеминутную.

### Альтернативы

- оставить предел в JavaScript — отклонено: чтение всей таблицы остаётся, а выигрыш даёт только сеть;
- вернуть `limit` в HTTP-ответе вместе с `items` — отклонено: это меняет контракт ответа, а границы спецификации требуют прежних полей и кодов ошибок; постраничность вынесена в query-параметры;
- ввести FTS5 для поиска по имени ассета — отклонено в этой спецификации: FTS5 требует новой схемы и миграции, а границы объявляют модель хранения неизменной. Переход зафиксирован как отдельная работа при библиотеке свыше нескольких тысяч ассетов;
- удалять журналы карантина вместе с остальными — отклонено: по ним восстанавливается история того, что было с содержимым пользователя, и `docs/DATABASE_SCHEMA.md` §4.20 требует бессрочного хранения;
- назначить срок хранения журналов произвольно — отклонено: срок задан настройкой со значением по умолчанию 180 дней, и владелец может его изменить; процедура удаляет только журналы, а не содержимое пользователя.

### Последствия

- страницы списков не растут вместе с таблицами: `jobs`, `assets` и канонические материалы читаются ограниченной выборкой;
- число `SELECT` при чтении канонических материалов не зависит от размера библиотеки: 5 запросов (статус проекта, материалы, имена, версии, projection-строки) вместо 242 на 20 материалах по 10 версий;
- удаление каталога с N файлами выполняет единичное число запросов к манифесту, а не N;
- диагностика storage не блокирует event loop, а данные могут отставать на TTL — осознанный компромисс;
- база и её бэкапы перестают расти бессрочно: через 180 дней старые записи журналов удаляются автоматически;
- модель хранения не менялась: новых таблиц и индексов нет, изменена только настройка `app_settings`;
- проверки `npm test`, `npm run typecheck`, `npm run check:deps` и `npm run build` остаются обязательными; сценарии закреплены тестами `tests/job-list-limit.test.mjs`, `tests/asset-list-pagination.test.mjs`, `tests/storage-diagnostics-async.test.mjs`, `tests/canonical-list-query-count.test.mjs`, `tests/deletion-manifest-queries.test.mjs` и `tests/log-retention.test.mjs`.

**Связи:** уточняет ADR-052 (размещение доменных repositories) и ADR-055 (предсказуемая отзывчивость студии); `docs/reports/CODE_REVIEW_2026-12-10.md` §3.11–§3.14, §3.18, §5.2, §5.3; `docs/specs/archives/028-query-performance-data-growth.md`; `docs/ARCHITECTURE.md` §8.2, §8.4; `docs/DATABASE_SCHEMA.md` §4.16, §4.20; `docs/TEST_SPECIFICATION.md` TC-20-01…TC-20-06; REQ-49; R-92.

## 60. ADR-058: Корректность доменных ответов backend API

### Контекст

Код-ревью от 10.12.2026 (`docs/reports/CODE_REVIEW_2026-12-10.md` §3.16, §3.17, §3.18) обнаружило расхождения между тем, что backend отвечает, и тем, что он же сохраняет:

- `episode-service.update` требовал живого профиля роли при любом редактировании эпизода — даже если роль не передавалась. После архивирования профиля правка названия переставала работать;
- `output-profile-service.archive` архивировал профиль, не проверяя ссылки эпизодов: роль исчезала из-под живых эпизодов;
- `scene-service.update` отвечал переданным запросом, а не сохранённым значением: зарезервированный ключ `composition` терялся в ответе, хотя оставался в строке `scenes.metadata_json`;
- `changedFields` сцены и настроек производства перечисляли все переданные поля, поэтому идемпотентный PATCH выглядел как изменение;
- политика чтения архивного проекта была неоднородной: часть модулей читала архив, часть отказывала;
- `assertMasterFormatImmutable` отклонял передачу текущего растра, даже если значение не менялось: форма, отправляющая растр целиком, получала `MASTER_FORMAT_IMMUTABLE` вместо смены FPS;
- `statSync` в ответе файла бросал `ENOENT`, и исчезнувший файл отдавался как `500 INTERNAL_ERROR`;
- реестр кодов ошибок содержал две записи в одной строке, а worker-реестр бросал обычный `Error` вместо доменного.

### Решение

- **роль профиля проверяется только при назначении.** `episode-service.update` проверяет активность профиля роли, только если роль передана и отличается от текущей. Правка названия или описания не зависит от состояния профиля;
- **используемый профиль не архивируется.** `output-profile-service.archive` считает эпизоды проекта, ссылающиеся на роль профиля, одним SQL-запросом (`countByProfileRole`). Если ссылка есть, операция отклоняется доменной ошибкой `OUTPUT_PROFILE_IN_USE` (HTTP 409). Эпизод хранит роль, а не профиль: активный профиль роли в проекте один, поэтому архивирование ломает все эпизоды этой роли;
- **ответ собирается из сохранённого значения.** `scene-service.update` вычисляет фактически записанные метаданные (`mergeSceneMetadata`) один раз и отвечает ими; сохранённый ключ `composition` присутствует в ответе. `changedFields` сцены и настроек производства считаются по фактическому изменению значения, сравнение JSON — по содержимому (порядок ключей не значим);
- **архивный проект читается.** Политика фиксируется один раз: чтение разрешено, запись запрещена (`409 PROJECT_ARCHIVED`). Проверка существования проекта на чтении выполняется через `requireReadableProject`, проверка активности — только на записи через `requireActiveProject`. Политика применяется ко всем модулям: `projects`, `episodes`, `scenes`, `characters/canonical`, `output-profiles`, `assets`;
- **master-формат неизменен по ADR-044, но идемпотентен.** `assertMasterFormatImmutable` сравнивает переданный растр с текущими значениями настроек: передача текущего растра допустима, фактическое изменение — `MASTER_FORMAT_IMMUTABLE`;
- **исчезнувший файл — 404.** Размер файла читается через `readFileSize`: `ENOENT` и `ENOTDIR` дают доменный `NOT_FOUND` (HTTP 404), остальные ошибки чтения остаются сбоем сервера;
- **реестр ошибок приведён к единому виду.** В `SAFE_MESSAGES` одна запись на строку; worker-реестр бросает `DomainError('RENDER_ADAPTER_UNAVAILABLE')` с уточнением в `message`.

### Альтернативы

- проверять роль профиля при любом обновлении эпизода — отклонено: правка не связанного поля не должна зависеть от состояния профиля, а тихая поломка редактирования после архивирования профиля — плохой пользовательский опыт;
- архивировать используемый профиль и переводить эпизоды в отдельное состояние «профиль отсутствует» — отклонено до решения владельца: это меняет модель данных (`episodes`) и контракт API, а консервативный отказ `OUTPUT_PROFILE_IN_USE` сохраняет существующие сценарии;
- запретить чтение архивного проекта — отклонено: архив означает «сделано, но не в работе», а не «недоступно»; единая политика «читаем, но не пишем» применена ко всем модулям сразу;
- отвечать переданным запросом и сохранять merge — отклонено: клиент, применяющий ответ как состояние сцены, терял бы постановку;
- считать `changedFields` по факту передачи — отклонено: идемпотентный PATCH не является изменением, и аудит не должен его выдавать за правку.

### Последствия

- редактирование эпизода не ломается после архивирования профиля, а архивирование используемого профиля даёт понятный отказ вместо тихой поломки;
- ответы API совпадают с сохранёнными строками: клиент может применять ответ как состояние;
- аудит записывает только действительно изменившиеся поля;
- архивный проект доступен для просмотра во всех модулях и недоступен для изменений во всех модулях;
- исчезнувший файл даёт `404 NOT_FOUND`, а не `500`;
- модель хранения не менялась: новых таблиц и колонок нет, в `packages/database/src/schema/content-scope.ts` добавлены только поясняющие комментарии к дубльным внешним ключам `scene_characters` и `scene_assets`;
- проверки `npm test`, `npm run typecheck`, `npm run check:deps` и `npm run build` остаются обязательными; сценарии закреплены тестами `tests/episode-profile-validation.test.mjs`, `tests/scene-update-response.test.mjs`, `tests/project-archive-read-policy.test.mjs`, `tests/production-settings-idempotent-patch.test.mjs`, `tests/file-response-missing.test.mjs`.

**Связи:** уточняет ADR-032 (Output Profiles), ADR-038 (политика архивирования проекта) и ADR-044 (неизменность master-формата); `docs/reports/CODE_REVIEW_2026-12-10.md` §3.16, §3.17, §3.18; `docs/specs/archives/029-backend-api-correctness.md`; `docs/ARCHITECTURE.md` §6.3, §7.6; `docs/TEST_SPECIFICATION.md` TC-21-01…TC-21-06; REQ-50; R-93.

## 61. ADR-059: Устойчивость интерфейса — отмена, таймауты, честные ошибки

### Контекст

Код-ревью от 10.12.2026 (`docs/reports/CODE_REVIEW_2026-12-10.md` §3.15, §3.18) показало, что интерфейс не даёт владельцу остановить тяжёлую операцию и сообщает неверную причину отказа:

- `uploadAssets` отправлял файлы через `fetch` без `AbortSignal` и без отчёта о прогрессе: при лимитах импорта 1 ГБ на файл и 5 ГБ на пакет пользователь не мог ни отменить импорт, ни понять, идёт ли он;
- запросы не имели предела ожидания: зависший backend оставлял страницу без состояния и без кнопки «повторить»;
- `toApiError` превращал любую не-`ApiError` в «Backend недоступен»: ошибка в коде страницы выглядела как мёртвый сервер, и владелец перезапускал студию;
- карточка задачи опрашивала журнал целиком каждые полторы секунды, а журнал растёт построчно;
- формат размера был продублирован в двух экранах и не знал гигабайт.

### Решение

- **импорт отменяем и показываем прогресс.** `ApiClient.importAssets` принимает `signal` и `onProgress`; загрузка идёт через `XMLHttpRequest`, потому что `fetch` не сообщает прогресс отправки. `AssetsPage` показывает отправленный объём и кнопку «Отменить импорт». Общий предел ожидания к загрузке не применяется: её время определяет скорость диска;
- **запросы имеют предел ожидания.** `ApiClientOptions.requestTimeoutMs` (по умолчанию 30 000 мс) ограничивает каждый запрос: клиент создаёт собственный `AbortController`, связывает его с сигналом вызывающего и по истечении предела отдаёт `ApiError` с кодом `BACKEND_UNAVAILABLE` и отдельным сообщением «Backend не ответил за N с»;
- **причины отказа различаются.** `toApiError` различает доменный отказ (`ApiError` — как есть), отмену приложением (`REQUEST_ABORTED`), ошибку транспорта (`TransportError` → `BACKEND_UNAVAILABLE`) и всё остальное (`CLIENT_ERROR` — ошибка кода интерфейса, полное описание уходит в консоль). `useResource` отмену не считает отказом, а `CLIENT_ERROR` не считает недоступностью backend;
- **журнал задачи читается постранично.** `GET /api/v1/jobs/:jobId/logs` принимает `limit` (1…500, по умолчанию 200) и курсор `before`; ответ получает поля `hasMore` и `nextBefore` поверх прежнего массива `items`. Предел применяется в SQL. Карточка задачи опрашивает состояние каждые 1.5 с, журнал — каждые 5 с, а завершённой задачи читает журнал целиком, постранично;
- **формат размера общий.** `formatBytes` живёт в `apps/frontend/src/shared/format-bytes.ts` и знает гигабайты; дубликат в `CanonicalPage.vue` удалён.

### Альтернативы

- оставить импорт на `fetch` и показывать только «Импортирую…» — отклонено: самая тяжёлая операция студии остаётся неуправляемой, а отмена — обязательное свойство интерфейса;
- отменять импорт серверным сообщением вместо отмены HTTP-запроса — отклонено: отмена запроса не отменяет уже начатую серверную работу, а серверный отказ требует нового контракта; интерфейс сообщает «импорт отменён», а не «файл не импортирован»;
- не вводить предел ожидания для долгих операций — отклонено: предел защищает интерфейс от зависшего backend; долгие операции отключают его явно;
- оставлять «Backend недоступен» для любой не-`ApiError` — отклонено: ошибка в коде страницы не исправляется перезапуском студии, а маскировка уводит владельца не туда;
- расширять контракт `GET /jobs/:id/logs` заменой массива на объект — отклонено: прежнее поле `items` сохраняется, новые поля `hasMore` и `nextBefore` дописываются, поэтому старый клиент продолжает разбирать ответ.

### Последствия

- тяжёлая операция студии видна и отменяема: прогресс отправки и кнопка отмены есть на странице материалов;
- зависший backend даёт понятный отказ с указанием времени ожидания, а не бесконечную загрузку;
- интерфейс различает «сервер не отвечает», «запрос отменён» и «ошибка в приложении»;
- карточка задачи не перечитывает журнал целиком: объём запроса ограничен страницей в 200 записей, а журнал завершённой задачи дочитывается постранично;
- размер материала больше гигабайта показывается гигабайтами на всех экранах;
- контракт `GET /jobs/:id/logs` расширен: прежний массив `items` сохранён, добавлены `hasMore` и `nextBefore`;
- модель хранения не менялась: таблица `job_logs` остаётся append-only, добавлены только выборка и курсор;
- проверки `npm test`, `npm run test --workspace @mig-studio/frontend`, `npm run typecheck` и `npm run build` остаются обязательными; сценарии закреплены тестами `apps/frontend/src/shared/api/client.test.ts`, `apps/frontend/src/shared/api/errors.test.ts`, `apps/frontend/src/shared/format-bytes.test.ts`, `apps/frontend/src/modules/jobs/JobPage.test.ts`, `tests/job-log-pagination.test.mjs`.

**Связи:** уточняет ADR-015 (browser perimeter), ADR-038 (политика архивирования проекта) и ADR-043 (fencing token); `docs/reports/CODE_REVIEW_2026-12-10.md` §3.15, §3.18; `docs/specs/archives/030-frontend-resilience.md`; `docs/ARCHITECTURE.md` §5, §6.3, §14.1; `docs/TEST_SPECIFICATION.md` TC-22-01…TC-22-07; REQ-51; R-94.

## 62. ADR-060: Производственный профиль персонажа

### Контекст

Студия умеет описать персонажа, утвердить для него канонический материал (модельный лист, turnaround, референс) и положить плоскую картинку в кадр сцены. Между «листом персонажа» и «анимационным персонажем» нет ничего: у персонажа нет частей тела, нет скелета, нет опорных точек, нет поз, нет привязанного голоса. Повторное использование обеспечивается только тем, что сцена ссылается на утверждённую каноническую версию — то есть на одну картинку.

Итог: персонаж нельзя подготовить к анимации, движение персонажа нельзя собрать из частей, а голос нельзя закрепить за персонажем. Карта производственных пробелов (`docs/reports/PRODUCTION_GAP_MAP_2026-12-12.md` §4, §6) ставит этот блок первым: без него сценарий, раскадровка, монтаж и контроль качества работают с плоскими картинками.

### Решение

- **профиль — отдельная доменная сущность, а не поле в Bible и не расширение `characters`.** У профиля своя версия, свой approval-цикл и своя привязка к сцене. Таблицы `character_production_profiles`, `character_production_profile_versions` и `scene_character_profile_references` (`docs/DATABASE_SCHEMA.md` §4.23–§4.25) добавлены отдельной миграцией `0001_character_production_profile`: применённая `0000_foundation` не редактируется, потому что её хеш фиксируется в `__drizzle_migrations`;
- **профиль хранит ссылки на материалы, а не байты.** Часть персонажа — обычный ассет Asset Manager: тот же карантин, те же ревизии, та же диагностика хранилища;
- **документ версии — иммутабельный снимок.** Форма документа задана Zod-схемой `packages/contracts/src/character-production.ts` (canvas, кости, части, позы, голос), доменные правила проверяет сервис: кость родителя существует и циклов нет, часть ссылается на существующую кость, имена уникальны, ассет принадлежит тому же проекту и является изображением, голосовая модель не архивирована, утвердить версию без частей нельзя;
- **не более одной утверждённой версии обеспечивает сама БД.** Partial unique index `uq_character_profile_one_approved` (`profile_id`) — единственный механизм, а не дисциплина приложения. Утверждение выполняется в одной транзакции в порядке archive-old → approve-new, потому что SQLite проверяет индекс после каждого `UPDATE`;
- **версия, привязанная к сцене, не архивируется.** `scene_character_profile_references.version_id` объявлен `ON DELETE RESTRICT`, а сервис дополнительно считает ссылки и отказывает с `CHARACTER_PROFILE_IN_USE`: сцена помнит точную версию, и молчаливый архив оставил бы её без персонажа. По той же причине утверждение новой версии отказывает, если прежняя утверждённая версия ещё используется сценой;
- **математика рига считается в одном месте.** `packages/shared/src/rig.ts` — единственная реализация кинематики: pivot кости — точка родителя плюс собственный сдвиг, повёрнутый на угол родителя; угол кости — сумма углов цепочки; часть рисуется в pivot кости с суммарным углом; поза накладывается поверх рига. Один и тот же код использует предпросмотр в браузере и будущий рендер worker'а, поэтому расхождение между картинкой на экране и кадром в ролике невозможно по построению;
- **нормализация единиц измерения.** Позиции и масштабы — доли холста и размера изображения, поворот — градусы. Профиль не зависит от разрешения кадра: одна и та же версия работает в 1920×1080 и в превью 1280×720;
- **сцена фиксирует версию профиля, а не профиль.** Механизм повторяет `scene_canonical_references`: новая утверждённая версия не меняет уже собранную сцену молча.

### Альтернативы

- хранить части и риг в `characters` или в Project Bible — отклонено: у профиля своя версия и свой approval-цикл; в плоской строке персонажа или в JSON-секции Bible версия неотличима от обычных данных, а значит, теряет неизменяемость и историю;
- хранить байты частей в БД — отклонено: файлы остаются под управлением Asset Manager, карантина и диагностики; профиль ссылается на материалы;
- ограничивать «не более одной утверждённой версии» проверкой в сервисе — отклонено: ограничение принадлежит БД, иначе конкурентное решение или ручной `sqlite3` обойдут его;
- архивировать используемую версию и оставлять сцену без персонажа — отклонено: сцена молча теряет подготовленного героя; отказ `CHARACTER_PROFILE_IN_USE` требует явного решения владельца;
- автоматически сегментировать изображение на части — отклонено: автоматическая сегментация без контроля пользователя даёт непредсказуемый риг; части назначает пользователь;
- считать риг отдельно в интерфейсе и отдельно в worker'е — отклонено: два реализации расходятся при любом изменении правил; общий модуль `@mig-studio/shared` устраняет класс расхождений;
- вводить 3D-риг, веса и автоматическую разметку — отклонено: этап описывает 2D-персонажа; 3D-риг — отдельное решение с отдельными инструментами;
- выражения лица, клипы и lip sync включать в документ сразу — отклонено: поля добавляются следующим этапом как необязательные, поэтому уже сохранённые версии остаются валидными.

### Последствия

- персонаж подготовлен к анимации: у него есть части тела со ссылками на материалы, кости, позы и голос, а версия документа неизменяема после утверждения;
- повторное производство работает: сцена ссылается на точную версию профиля, новый эпизод использует ту же сущность с новой привязкой;
- предпросмотр в браузере и будущий кадр рендера считаются одним кодом;
- модель хранения изменилась: три новые таблицы, отдельная миграция `0001_character_production_profile`, 25 таблиц, 257 колонок, 66 индексов, 41 внешний ключ;
- домен не получил новых обязательных зависимостей: используются существующие Asset Manager, реестр голосов, `audit_logs` и Job Manager;
- коды отказов добавлены в единый машинный реестр: `CHARACTER_PROFILE_NOT_FOUND` (404), `CHARACTER_PROFILE_INVALID` (422), `CHARACTER_PROFILE_VERSION_IMMUTABLE` (409), `CHARACTER_PROFILE_NOT_APPROVABLE` (409), `CHARACTER_PROFILE_IN_USE` (409);
- проверки `npm test`, `npm run test --workspace @mig-studio/frontend`, `npm run typecheck`, `npm run build` и `npm run check:deps` остаются обязательными; сценарии закреплены тестами `tests/character-production-profile.test.mjs`, `packages/database/tests/character-production-invariants.test.mjs`, `packages/shared/tests/rig.test.mjs`, `apps/frontend/src/modules/characters/CharacterProductionPage.test.ts`.

**Связи:** уточняет ADR-008 (неизменяемые версии канонического материала), ADR-033 (межпроектная ссылочная целостность) и ADR-052 (размещение доменных repositories); `docs/reports/PRODUCTION_GAP_MAP_2026-12-12.md` §4, §5, §6; `docs/specs/archives/031-character-production-profile.md`; `docs/ARCHITECTURE.md` §6.2, §6.3, §9.4, §14.1; `docs/DATABASE_SCHEMA.md` §4.23–§4.25, §6.12, §7.1; `docs/TEST_SPECIFICATION.md` TC-23-01…TC-23-19; REQ-52; R-95.

## 63. ADR-061: Анимационная библиотека и многослойный рендер

### Контекст

Этап 14 дал персонажа как собираемого героя: части тела, кости рига, позы и голос. Но движение в кадре по-прежнему имитируется выражениями FFmpeg (`idle`, `talking`, `gesture_wave`): у сцены нет библиотеки движений, у движения нет длительности, скорости, переходов и адресации конкретной части тела, а персонаж в кадре остаётся плоской картинкой.

Итог: постановщик не может сказать «Мирон машет рукой, потом слушает Геру, потом говорит». Сценарий и раскадровка (этап 16) не могут опереться на движение, потому что его не существует, а монтаж (этап 17) не может собрать эпизод из повторно используемых клипов.

### Решение

- **клип — библиотека проекта, а не свойство персонажа.** Таблица `animation_clips` (`docs/DATABASE_SCHEMA.md` §4.26) добавлена отдельной миграцией `0002_animation_clips`: применённые `0000_foundation` и `0001_character_production_profile` не редактируются, потому что их хеш фиксируется в `__drizzle_migrations`. Клип переиспользуется и в Мироне, и в Гере, поэтому он адресует не кость персонажа, а **семантическую роль** (`arm_r`, `head`, `body`), а профиль персонажа сопоставляет роль с костью через необязательную карту `boneRoles`;
- **жизненный цикл клипа повторяет lifecycle канонических версий и профиля:** `draft → pending_approval → approved → archived`. Правка доступна только черновику: утверждённый клип — иммутабельный снимок (`409 ANIMATION_CLIP_IMMUTABLE`), исправление — это новый клип. Архивный клип остаётся пригодным: сцены, собранные до архивирования, не ломаются. Удаления клипов нет — пользовательские данные не удаляются;
- **«не более одного клипа на имя» держит сама БД.** Partial unique indexes `uq_animation_clip_active_name` (статусы `draft` и `pending_approval`) и `uq_animation_clip_one_approved` (статус `approved`) — единственный механизм, а не дисциплина приложения. Утверждение выполняется в одной транзакции в порядке archive-old → approve-new, потому что SQLite проверяет индекс после каждого `UPDATE`;
- **документ клипа описывает движение, а не кадр.** Документ (`packages/contracts/src/animation.ts`) содержит `durationMs`, `loop` и дорожки: `character` (весь персонаж) и `bone` с ролью. Ключевые кадры задают поворот, сдвиг и масштаб с режимом интерполяции `linear` или `step`. Домен проверяет: первый ключевой кадр дорожки — в 0 мс, времена строго возрастают и не выходят за длительность, у дорожки кости обязана быть роль, `scale` положителен. Нарушения собираются в один доменный код `ANIMATION_CLIP_INVALID` (422): пользователь правит документ целиком, а не по одному символу за попытку;
- **математика клипа считается в одном месте.** `packages/shared/src/animation.ts` — единственная реализация: время клипа (по модулю длительности для зацикливаемого), интерполяция по режиму левого кадра, кроссфейд между состояниями, аддитивность к позе (собственное значение кости сохраняется, дельта клипа добавляется) и разрешение ролей на кости. Один и тот же код использует предпросмотр в браузере, сборку кадра в worker'е и проверки backend'а, поэтому расхождение между картинкой на экране и кадром в ролике исключено по построению;
- **движение слоя задаётся сегментами клипа.** Слой персонажа композиции получает список сегментов (`clipId`, `startMs`, `endMs`, `speed` 0.25…4, `transitionMs` ≤ 2000); сегменты одного слоя не перекрываются. Если сегменты не заданы, студия подставляет их сама: утверждённый клип категории `idle` на всё время слоя и утверждённый клип категории `talk` на интервал каждой реплики этого персонажа. Правило живёт в общем модуле `resolveDefaultAnimationSegments`, поэтому backend и интерфейс считают одно и то же. Это и есть синхронизация с репликой: разговорный клип занимает ровно интервал реплики;
- **кадр сцены собирает worker, а не выражения FFmpeg.** FFmpeg декодирует фон и части в raw RGBA, worker складывает слои в порядке `zIndex` (части персонажа — по ригу и клипу, с обратной выборкой и билинейной интерполяцией при повороте), затем отдаёт готовые кадры в FFmpeg через stdin (`rawvideo`) — тот кодирует H.264/AAC и сводит реплики (`adelay` + `amix`), как раньше. Прежний путь «FFmpeg считает позицию слоя выражением» удалён: он не умеет рисовать персонажа из частей и давал разное поведение для сцен с ригом и без него;
- **совместимость клипа и персонажа проверяется при постановке.** При сохранении композиции backend проверяет, что клип существует, принадлежит проекту, утверждён и что каждая роль клипа есть в `boneRoles` персонажа; нарушение — `SCENE_COMPOSITION_INVALID` (422) с уточняющей причиной;
- **снимок рендера несёт всё, что нужно кадру.** Для слоя персонажа с профилем снимок содержит версию профиля, документ, части с путями к материалам и resolved-сегменты с документами клипов; слой без плоского источника (`sourcePath = null`) рисуется из частей.

### Альтернативы

- хранить клипы как ассеты категории `animations` — отклонено: файл клипа не описывает семантику движения (роли костей, длительность, скорость) и не участвует в approval-цикле; движение — документ, а не картинка;
- адресовать клип конкретной костью персонажа — отклонено: клип перестаёт быть переиспользуемым между Мироном и Гера; семантическая роль сохраняет переносимость и оставляет проверку совместимости явной;
- хранить движение в документе профиля персонажа — отклонено: движение переиспользуется между персонажами, а профиль — свойство одного персонажа; смешение сущностей ломает повторное производство;
- хранить движение в композиции сцены как значения поз — отклонено: каждая сцена получит собственную копию движения, а библиотека не появится;
- оставить вычисление позиции слоя на FFmpeg и добавить только клипы — отклонено: две реализации движения расходятся при любом изменении правил, а персонаж из частей FFmpeg не рисует вовсе;
- вычислять движение в интерфейсе, а в worker'е — отдельно — отклонено: предпросмотр и кадр разойдутся; общий модуль `@mig-studio/shared` устраняет класс расхождений;
- вводить артикуляционную (фонемную) синхронизацию губ — отклонено на этом этапе: локальный TTS не даёт выравнивания фонем; синхронизация по времени — честное ограничение, а не имитация.

### Последствия

- движение стало содержимым студии: библиотека клипов, сегменты в слое сцены, кроссфейд, скорость и длительность;
- персонаж в кадре — собранный из частей по ригу герой, а не плоская картинка; один путь сборки для сцен с профилем и без него;
- повторное производство работает: утверждённый клип используется в следующем эпизоде без переделки;
- предпросмотр в браузере и кадр worker'а считаются одним кодом;
- модель хранения изменилась: одна новая таблица, отдельная миграция `0002_animation_clips`, 26 таблиц, 271 колонка, 70 индексов, 42 внешних ключа; таблица `audit_logs` пересобрана внутри этой миграции, чтобы в журнал попадали действия над клипами (`entity_type = 'animation_clip'`);
- домен не получил новых обязательных зависимостей: используются существующие Asset Manager, `audit_logs` и Job Manager;
- коды отказов добавлены в единый машинный реестр: `ANIMATION_CLIP_NOT_FOUND` (404), `ANIMATION_CLIP_INVALID` (422), `ANIMATION_CLIP_IMMUTABLE` (409), `ANIMATION_CLIP_NOT_APPROVABLE` (409);
- проверки `npm test`, `npm run test --workspace @mig-studio/frontend`, `npm run typecheck`, `npm run build` и `npm run check:deps` остаются обязательными; сценарии закреплены тестами `tests/animation-clips.test.mjs`, `packages/database/tests/animation-clip-invariants.test.mjs`, `packages/shared/tests/animation.test.mjs`, `tests/stage15-multi-layer-render.test.mjs`, `apps/frontend/src/modules/animations/AnimationClipsPage.test.ts`.

**Связи:** уточняет ADR-008 (неизменяемые версии канонического материала), ADR-033 (межпроектная ссылочная целостность), ADR-052 (размещение доменных repositories) и ADR-060 (производственный профиль персонажа); `docs/reports/PRODUCTION_GAP_MAP_2026-12-12.md` §4, §5, §6; `docs/specs/archives/032-animation-library-and-multi-layer-render.md`; `docs/ARCHITECTURE.md` §6.2, §6.3, §9.7, §10.6.1, §10.6.3, §14.1; `docs/DATABASE_SCHEMA.md` §4.26, §6.13, §7.1; `docs/TEST_SPECIFICATION.md` TC-24-01…TC-24-14; REQ-53; R-96.

## 64. ADR-062: Сценарий, раскадровка и локации

### Контекст

Этапы 14—15 дали персонажа как собираемого героя и движение как содержимое
студии: у сцены есть слои, у персонажа — риг и клипы, у реплики — голос и
аудиодорожка. Но производственный цикл по-прежнему не начинается со сценария:
статусы эпизода `scripting` и `storyboard` меняются, за ними нет ни одной
строки текста, ни одного кадра, ни одного тайминга.

Следствия:

1. **Сценарий — свободный текст в поле сцены.** Реплики, actions и порядок
   реплик приходится держать в `scenes.script_text`, а постановщик заново
   переносит их в композицию сцены. Два источника правды расходятся.
2. **Кадра нет.** Сцена — это единица рендера, но постановщик не может
   сказать «общий план → средний → крупный», не указать локацию и не задать
   хронометраж кадра.
3. **Раскадровки нет.** Ничего, кроме списка сцен, нельзя показать
   постановщику как «лист кадров»: ни порядка с таймингом, ни привязки к
   локациям, ни состава персонажей в кадре.
4. **Локация — случайный файл.** Фоны лежат в Asset Manager как ассеты
   категории `backgrounds` и не переиспользуются как места действия: в двух
   эпизодах «комната Геры» — это два разных файла с разными именами.

### Решение

- **сцена — это кадр, а не отдельная сущность.** Таблица `scenes` получает пять
  колонок: `script_id` (ревизия сценария), `heading` (slug line), `location_id`
  (место действия), `shot_type` (`establishing`, `wide`, `medium`, `close`,
  `insert`, `over_the_shoulder`, `two_shot`, `pov`) и `camera_movement`
  (`static`, `pan`, `tilt`, `dolly`, `zoom`, `handheld`, `crane`). Отдельной
  таблицы «кадр» нет: иначе появились бы две сущности с одним и тем же
  смыслом. Длительность кадра — существующая `scenes.duration_seconds`, иначе
  хронометраж кадра получил бы два источника правды. Поля кадра принимаются
  общим `PATCH /scenes/:sceneId`;
- **сценарий эпизода — ревизия.** Таблица `episode_scripts` хранит `title`,
  `logline`, `synopsis`, `status` и отметки переходов. Lifecycle повторяет
  lifecycle канонических версий, профиля и клипа: `draft → pending_approval →
  approved → archived`. Правка доступна только черновику: утверждённый сценарий
  — иммутабельный снимок (`409 EPISODE_SCRIPT_IMMUTABLE`), исправление — это
  новая ревизия. Ограничения держит сама БД: `uq_episode_scripts_active` (один
  неархивированный сценарий на эпизод) и `uq_episode_scripts_approved` (не
  более одного утверждённого). Создание сценария архивирует прежнюю ревизию и
  переводит в новую все сцены эпизода: сценарий покрывает эпизод целиком, а не
  выборочные сцены. Удаления сценария нет — пользовательские данные не
  удаляются;
- **строки сценария принадлежат сцене.** Таблица `script_lines` хранит
  `sort_order`, `kind` (`action` или `dialogue`), `character_id` и `text`.
  Порядок непрерывен и уникален в пределах сцены
  (`uq_script_lines_scene_order`), а реплика не может сослаться на персонажа
  другого проекта (composite foreign key). У `action` персонажа нет по
  определению, у `dialogue` он обязателен; проверяет это домен
  (`422 SCRIPT_LINE_INVALID`), потому что CHECK-constraint на разные значения
  `character_id` для разных `kind` в SQLite не выражается. Перестановка строк —
  отдельная операция с полным списком идентификаторов: порядок переписывается
  целиком, поэтому он всегда однозначен;
- **локация — переиспользуемое место действия проекта.** Таблица `locations`
  хранит `name`, `description`, `background_asset_id` и `status`. Фон обязан быть
  ассетом категории `backgrounds` того же проекта: категорию и проект
  проверяет домен (`422 LOCATION_INVALID`), границу проектов — composite foreign
  key. Название уникально среди неархивированных локаций
  (`uq_locations_active_name`): архивирование освобождает его. Правка доступна
  только в статусе `draft`. Удаления локации нет — она архивируется, чтобы
  история сцен сохраняла место действия; удаление ассета-фона отказывает на
  preflight с `DELETE_TARGET_IN_USE`;
- **раскадровка — производная модель, а не хранилище.** `GET
  /episodes/:episodeId/storyboard` собирает лист кадров из сцен эпизода,
  строк сценария, локаций и композиций: slug line, тип и движение камеры,
  локация, состав персонажей, строки, длительность, накопленное начало
  (`startMs`), оценка длительности речи (`estimatedDialogueMs`) и перебор
  хронометража (`overflowMs`). Фон кадра — реальный ассет фонового слоя
  композиции сцены, а не заглушка: кадр без композиции показывает пустое
  состояние;
- **математика раскадровки считается в одном месте.** `packages/shared/src/
  storyboard.ts`: `SPEECH_CHARS_PER_SECOND = 10`, `SPEECH_LINE_PAUSE_MS = 400`,
  `SPEECH_MIN_LINE_MS = 600`. Это оценка, а не измерение: точная длительность
  появляется после синтеза голоса. Один и тот же код использует сервер и
  интерфейс, поэтому лист кадров в браузере и на сервере совпадает;
- **сценарий переносится в постановку отдельной командой.** `POST
  /scenes/:sceneId/script/sync` переносит строки вида `dialogue` в композицию
  сцены: идентификатор реплики совпадает с идентификатором строки сценария,
  поэтому уже сгенерированный голос (`voiceModelId`, `audioAssetId`)
  сохраняется; говорящий персонаж привязывается к сцене; тайминг идёт по
  порядку — измеренная длительность аудио, иначе оценка; ручные реплики
  композиции сохраняются и идут после реплик сценария; слои композиции не
  меняются. После синхронизации работает конвейер этапов 12 и 15: голос
  синтезируется локально, разговорный клип `talk` подставляется на интервал
  реплики, кадр рендерится в MP4.

### Альтернативы

- завести отдельную таблицу «кадр» — отклонено: сцена уже является единицей
  рендера, а вторая сущность с тем же смыслом развела бы источники правды о
  длительности и составе кадра;
- хранить раскадровку в отдельной таблице — отклонено: лист кадров — это
  представление сцен, а не самостоятельный документ; отдельное хранилище
  разошлось бы со сценами при любой правке постановки;
- хранить сценарий как один текст в поле эпизода — отклонено: реплики нужны
  по персонажам и по сценам, а их порядок — это данные, с которыми работает
  синхронизация с постановкой и тайминг;
- сделать сценарий бессрочным документом с правкой в любом статусе — отклонено:
  утверждённый сценарий — база производства, молчаливая правка изменила бы
  эпизод, собранный по старой ревизии;
- удалять сценарий и локации вместе с проектом — отклонено: история сцен
  должна сохранять место действия и текст, по которому сцена собрана;
- оценивать длительность речи в каждом модуле отдельно — отклонено: сервер и
  интерфейс показали бы разный хронометраж одного и того же эпизода.

### Последствия

- производственный цикл начинается с текста: сценарий → строки → лист кадров →
  постановка → голос → рендер;
- повторное производство работает: локация и строки сценария переиспользуются
  между эпизодами, а утверждённый сценарий остаётся базой производства;
- раскадровка не может разойтись со сценами: она собирается из них при каждом
  чтении;
- модель хранения изменилась: три новые таблицы, пять новых колонок `scenes`,
  отдельная миграция `0003_script_storyboard`, 29 таблиц, 305 колонок, 82
  индекса, 49 внешних ключей; таблица `audit_logs` пересобрана внутри этой
  миграции, чтобы в журнал попадали действия над локациями и сценариями
  (`entity_type = 'location' | 'episode_script'`);
- домен не получил новых обязательных зависимостей: используются существующие
  Asset Manager, `audit_logs` и Job Manager;
- коды отказов добавлены в единый машинный реестр: `LOCATION_NOT_FOUND` (404),
  `LOCATION_INVALID` (422), `EPISODE_SCRIPT_NOT_FOUND` (404),
  `EPISODE_SCRIPT_IMMUTABLE` (409), `EPISODE_SCRIPT_NOT_APPROVABLE` (409),
  `SCRIPT_LINE_INVALID` (422);
- проверки `npm test`, `npm run test --workspace @mig-studio/frontend`, `npm run typecheck`, `npm run build` и `npm run check:deps` остаются обязательными; сценарии закреплены тестами `tests/script-storyboard.test.mjs`, `packages/database/tests/script-storyboard-invariants.test.mjs`, `packages/shared/tests/storyboard.test.mjs`, `tests/stage16-script-to-render.test.mjs`, `apps/frontend/src/modules/storyboard/StoryboardPage.test.ts`, `apps/frontend/src/modules/storyboard/LocationsPage.test.ts`.

**Связи:** уточняет ADR-008 (неизменяемые версии канонического материала),
ADR-033 (межпроектная ссылочная целостность), ADR-041 (каноническая
nullability-схема), ADR-052 (размещение доменных repositories) и ADR-061
(анимационная библиотека и многослойный рендер);
`docs/reports/PRODUCTION_GAP_MAP_2026-12-12.md` §4, §5, §6;
`docs/specs/archives/033-script-and-storyboard.md`; `docs/ARCHITECTURE.md` §6.2,
§6.3, §9.8, §10.6.1, §14.1; `docs/DATABASE_SCHEMA.md` §2.5.1, §4.8, §4.27–4.29,
§6.14, §7.1; `docs/TEST_SPECIFICATION.md` TC-25-01…TC-25-16; REQ-54; R-97.

## 65. ADR-063: Монтаж эпизода и сборка по таймлайну

### Контекст

Этапы 14—16 дали производству персонажа, движение, сценарий и раскадровку. Рендер сцены уже собирает настоящий MP4 (`render_scene`), но эпизода из этих кадров не получается: между «кадр готов» и «эпизод готов» нет ни монтажа, ни единого файла.

Итог: порядок кадров есть только как `scenes.sort_order`, длительность кадра живёт в сцене, а «вот тут камера переходит в средний план, а вот тут музыка входит на втором кадре» сказать нечем — сущности, которая это хранит, не существует. Тип задачи `assemble_episode` объявлен в реестре с этапа 1, но исполнителя у него нет: worker умеет только `render_scene`. Вертикальный профиль 9:16 и превью 720p существуют как профили и как намерение, но ни один из них не получается из готовых кадров.

### Решение

- **таймлайн — производная модель.** Видеодорожка монтажа не хранится: сервер собирает её из сцен эпизода в порядке `scenes.sort_order`, переходов и аудиодорожек. Это тот же приём, что и раскадровка этапа 16: сцена уже является кадром, поэтому вторая сущность «кадр монтажа» создала бы два источника правды об одном и том же;
- **хранится только то, чего нет в сцене.** Таблица `episode_transitions` (`docs/DATABASE_SCHEMA.md` §4.30) хранит переход после кадра, таблица `episode_audio_tracks` (§4.31) — музыку и звуковые эффекты поверх речи сцен. Обе добавлены отдельной миграцией `0004_episode_assembly`: применённые миграции не редактируются, потому что их хеш фиксируется в `__drizzle_migrations`;
- **отсутствие строки — обычная склейка.** Типа `cut` в перечне нет: жёсткая склейка — состояние по умолчанию, а не запись. Переход после последнего кадра запрещён (накладывать нечего), длительность урезается до длительности меньшего из соседей, предел `MAX_TRANSITION_DURATION_MS` проверяет сервис (`TIMELINE_TRANSITION_INVALID`, 422);
- **длительность дорожки не хранится.** Она принадлежит ассету и читается из измеренной длительности файла (`assets.metadata_json.media.durationMs`): второй источник правды о длине аудио не появляется. `ON DELETE NO ACTION` на ассете запрещает удалить используемый материал молча;
- **математика таймлайна живёт в одном месте.** `packages/shared/src/timeline.ts` — единственная реализация: `clampTransitionDurationMs`, `computeTimelineTiming` и `sumTimelineDurationMs`. Переход **накладывает** конец кадра на начало следующего: длительность эпизода равна сумме длительностей кадров минус сумма переходов. Один код считает и сервер, и интерфейс, и worker, поэтому длина на экране и длина собранного файла не расходятся;
- **эпизод собирается из уже отрендеренных сцен.** Сцену монтаж не рисует: рисование сцены — работа `render_scene` (этапы 12 и 15), а повторное рисование в монтаже означало бы две реализации сборки кадра и рассинхрон между ними. Постановщик рендерит сцены пачкой (`POST /episodes/:episodeId/render`), монтаж берёт **последний успешный `render_scene` в master-профиле**; отсутствие такого рендера — отказ `ASSEMBLY_SCENE_RENDER_MISSING` (409) со списком недостающих сцен;
- **рендеры берутся из результатов задач, а не из Asset Manager.** Файл рендера — производный артефакт задачи; регистрировать его вторым каталогом означало бы два места хранения одного и того же файла. Роль профиля в снимке рендера не хранится, поэтому master определяется по растру: у проекта две роли, `master` (16:9) и `adapted` (9:16), и вертикальный кадр в горизонтальный эпизод не годится;
- **снимок сборки кладёт backend.** `jobs.input_json` задачи `assemble_episode` содержит пути к готовым кадрам, тайминги, профили выдачи и ключевые объекты композиции. Клиент не может подменить путь, длительность или профиль (ADR-043, ADR-048), а публичная постановка `assemble_episode` через `POST /jobs` отклоняется;
- **worker выполняет три прохода FFmpeg.** master — видео и звук сцен склеиваются по таймлайну: обычная склейка фильтром `concat`, переход — `xfade` (видео) и `acrossfade` (звук); каждый вход нормализуется (`settb=AVTB`, `setpts=PTS-STARTPTS`), без этого смешивание `concat` и `xfade` падает на несовпадении timebase. adapted — перекадрирование собранного master по политике профиля (`crop_center`, `letterbox`, `fit_center_safe_area`). preview — 1280×720 из master. Каждый результат проверяется `ffprobe`: разрешение, FPS, наличие аудиопотока и длительность;
- **safe area проверяется на уровне эпизода до постановки.** Ключевые объекты всех кадров собираются в один список и проверяются против safe area адаптированного профиля; нарушение — `ADAPTATION_CHECK_FAILED` (422): обрезанный персонаж хуже, чем честный отказ. Ключевыми считаются персонажи и предметы: фон занимает кадр целиком и при обрезке уходит за край по определению, поэтому проверять его нельзя — иначе вертикальный выход был бы недостижим для любой сцены с фоном.

### Альтернативы

- хранить видеодорожку монтажа отдельной таблицей — отклонено: сцена уже является кадром, а вторая сущность создала бы два источника правды о порядке и длительности;
- завести отдельную сущность «кадр монтажа» — отклонено по той же причине, что и «кадр раскадровки» в ADR-062;
- рисовать сцены прямо в монтаже — отклонено: две реализации сборки кадра разойдутся при любом изменении правил композиции;
- регистрировать рендер сцены в Asset Manager — отклонено: производный файл получил бы второй каталог хранения и вторую стратегию удаления;
- хранить длительность аудиодорожки в дорожке — отклонено: длина файла измеряется, а не декларируется; копия значения в дорожке разошлась бы с файлом;
- добавить тип перехода `cut` — отклонено: жёсткая склейка — отсутствие перехода, а не запись; отдельный тип означал бы две записи для одного состояния;
- собирать вертикальный выход отдельным рендером сцен под 9:16 — отклонено: перекадрирование сохраняет одну композицию и не удваивает время рендера;
- разрешить клиенту присылать снимок сборки — отклонено: клиент мог бы указать произвольный путь и произвольный хронометраж (ADR-043, ADR-048);
- делать вертикальный выход отдельным рендером сцен — отклонено по той же причине, что и выше: удвоенное время рендера без выигрыша в качестве.

### Последствия

- монтаж стал содержимым студии: переходы между кадрами, аудиодорожки эпизода и настоящий MP4-файл эпизода;
- вертикальный выход 9:16 и превью 720p получаются из тех же кадров, без повторного рисования сцен;
- повторное производство работает: переходы и дорожки принадлежат эпизоду, а кадры — сценам, общим для следующих эпизодов;
- хронометраж на экране и в собранном файле совпадает по построению: математика таймлайна одна;
- модель хранения изменилась: две новые таблицы, отдельная миграция `0004_episode_assembly`, 31 таблица, 323 колонки, 88 индексов, 52 внешних ключа; применённые миграции не редактировались;
- домен не получил новых обязательных зависимостей: используются существующие Asset Manager, `audit_logs` и Job Manager, а сборка выполняется локальным FFmpeg;
- коды отказов добавлены в единый машинный реестр: `TIMELINE_TRANSITION_INVALID` (422), `AUDIO_TRACK_INVALID` (422), `ASSEMBLY_EMPTY` (409), `ASSEMBLY_SCENE_RENDER_MISSING` (409), `ASSEMBLY_FAILED` (500); `ADAPTATION_CHECK_FAILED` (422) переиспользован;
- проверки `npm test`, `npm run test --workspace @mig-studio/frontend`, `npm run typecheck`, `npm run build` и `npm run check:deps` остаются обязательными; сценарии закреплены тестами `packages/shared/tests/timeline.test.mjs`, `packages/database/tests/assembly-invariants.test.mjs`, `tests/episode-assembly.test.mjs`, `tests/stage17-assembly.test.mjs`, `apps/frontend/src/modules/assembly/AssemblyPage.test.ts`.

**Связи:** уточняет ADR-043 (иммутабельный снимок задачи), ADR-044 (проверка safe area), ADR-048 (границы безопасности worker'а), ADR-052 (размещение доменных repositories) и ADR-062 (сценарий, раскадровка и локации); `docs/reports/PRODUCTION_GAP_MAP_2026-12-12.md` §4, §5, §6; `docs/specs/archives/034-episode-assembly-and-timeline.md`; `docs/ARCHITECTURE.md` §6.2, §6.3, §9.9, §10.6.3; `docs/DATABASE_SCHEMA.md` §4.30–4.31, §6.14, §7.1; `docs/TEST_SPECIFICATION.md` TC-26-01…TC-26-17; REQ-55; R-98.

## 66. ADR-064: Контроль качества и инкрементальный рендер

### Контекст

Этап 17 дал монтаж и файл эпизода. Но конвейер упирается в две неудобства,
и обе стоят дорого:

1. **Ошибки видно только в момент сбоя.** Отсутствующий материал, исчезнувший
   файл, неутверждённая каноническая версия, реплика без голоса, пустой
   аудиофайл или несоответствие экспортному профилю обнаруживаются тогда,
   когда worker уже взял задачу и потратил время на сборку. В перечне
   пробелов это названо прямо: «нет preflight».
2. **Повторное производство стоит как первый раз.** Пакетный рендер эпизода
   перерисовывает каждую сцену целиком, хотя изменилась одна. Двадцать сцен —
   двадцать сборок MP4 ради одной правки. В перечне пробелов это названо
   «нет зависимостей сцены и кэша».

Обе задачи решаются одной конструкцией — **отпечатком кадра**: если состояние
кадра не изменилось, его уже нарисованный файл годен. Отпечаток превращает
«перерисовать всё» в «перерисовать изменившееся» и одновременно позволяет
честно сказать «этот кадр устарел».

### Решение

- **отпечаток кадра — производная величина.** `SHA-256(canonicalJson(snapshot))`,
  где снимок — уже существующий `sceneRenderSnapshotSchema` (`jobs.input_json`
  завершённой задачи `render_scene`). Канонический JSON сортирует ключи
  объектов и сохраняет значимость порядка элементов массива. Вычисление живёт
  в `packages/media-core/src/render-fingerprint.ts` (`canonicalJson`,
  `computeRenderFingerprint`) рядом с хешированием файлов и безопасными
  путями. Отпечаток **не хранится колонкой**: вторая копия была бы вторым
  источником правды о состоянии кадра;
- **кэш рендеров — производная модель.** Актуальный рендер сцены — это
  завершённая задача `render_scene`, у которой совпадают три признака:
  отпечаток снимка с текущим состоянием сцены, растр master-профиля и
  наличие файла результата внутри storage root. Таблицы `scene_render_cache`
  нет: инвалидация бесплатна (изменили слой — отпечаток изменился — прежний
  рендер перестал быть актуальным сам), очистка не нужна, восстановление после
  сбоя не требует отдельного кода (упавшая задача не даёт завершённого
  рендера). Кандидаты читаются одним запросом на эпизод
  (`JobRepository.listCompletedBySceneIds`), а не по одному на сцену;
- **контроль качества — производная проверка.** `GET /episodes/:episodeId/preflight`
  ничего не сохраняет: проверка всегда отражает текущее состояние. Ответ
  отвечает флагами `passed` и `readyToAssemble`, счётчиками по серьёзности,
  списком находок и состоянием каждой сцены (`current`, `staleJobId`);
- **находки QC — не коды отказов.** Находка описывает состояние и не прерывает
  запрос, поэтому 16 кодов `PREFLIGHT_*` живут в контрактах
  `packages/contracts/src/qc.ts` и в перечне `PREFLIGHT_FINDING_CODES` пакета
  `@mig-studio/shared`, отдельно от реестра доменных отказов
  `packages/contracts/src/errors.ts`. Серьёзность `error` блокирует сборку,
  `warning` — нет;
- **проверка сцены живёт в модуле производства, проверка эпизода — в модуле
  монтажа.** `ProductionService.readRenderState(sceneId)` возвращает находки по
  сцене и отпечаток текущего кадра, переиспользуя ровно тот же путь сборки
  снимка, что и рендер: расхождение между «проверка прошла» и «кадр собрался»
  невозможно, потому что это один и тот же код. `assembly` добавляет
  эпизодные проверки (профили выдачи, safe area, аудиодорожки, актуальность
  рендеров). Сцена — свойство сцены, эпизод — свойство эпизода;
- **пакетный рендер переиспользует готовые кадры.** `POST /episodes/:episodeId/render`
  для каждой сцены вычисляет текущее состояние кадра: есть актуальный рендер —
  сцена попадает в новый список `reused` (`sceneId`, `jobId` задачи, породившей
  кадр), иначе задача ставится в очередь (`enqueued`), а неотрисовываемая
  сцена — в `skipped`. Ручной `POST /scenes/:sceneId/render` по-прежнему
  ставит задачу всегда: экономия появляется там, где перерисовка «впустую» не
  нужна;
- **сборка берёт только актуальные рендеры.** Правило «последний успешный
  `render_scene` в master-профиле» (ADR-063) пропускало устаревший кадр:
  видео собиралось из файла, нарисованного до правки композиции. Теперь
  признаков три — растр, отпечаток и наличие файла; актуального рендера нет —
  отказ `ASSEMBLY_SCENE_RENDER_MISSING` (409) со списком недостающих сцен;
- **сборка проходит контроль качества, порядок гейтов фиксирован.** Сначала
  preflight: при блокирующих находках сборка отклоняется с `PREFLIGHT_FAILED`
  (422) и списком находок. Только затем проверяется наличие актуальных
  рендеров (409). Порядок неслучаен: если сцену нельзя отрисовать, сообщение
  «отрендерите сцены» ведёт в тупик, а находка preflight прямо называет
  причину. Предупреждения сборку не блокируют: «реплика длиннее сцены» — это
  повод посмотреть, а не причина отказа;
- **окно анимации — свойство сцены, а не параметр выдачи.** Сегменты клипов
  в снимке считаются по `plannedDurationSeconds`, а отпечаток — по плановой
  длительности (`plannedDurationMs`). Укороченный выдаваемый ролик
  (`durationSeconds`) даёт тот же отпечаток, что и плановый кадр, а картинка
  префикса при этом идентична: содержание кадра не менялось, изменился только
  объём выдачи.

### Альтернативы

- хранить отпечаток кадра в колонке `scenes` — отклонено: колонка и снимок
  разошлись бы при любом изменении правил снимка, и «актуальность» начала бы
  врать;
- завести таблицу `scene_render_cache` — отклонено: у кэша не появилось бы
  проблемы инвалидации, потому что нечего инвалидировать — состояние кадра
  уже выражено снимком;
- считать отпечаток по файлу результата (хеш MP4) — отклонено: файл не
  описывает сцену, поэтому «изменилась сцена, файл тот же» и «файл изменился
  из-за кодера» дали бы противоположные ответы;
- хранить результат QC как сущность — отклонено: отчёт сам устаревает, а
  пользователю нужен ответ на вопрос «можно ли собирать сейчас», а не запись
  о том, что было можно вчера;
- проверять качество только в worker'е — отклонено: worker узнаёт о дефекте
  после постановки задачи, когда время уже потрачено; preflight существует
  ради экономии времени постановщика;
- перерисовывать сцену по любому изменению файла материала — отклонено:
  подмена файла в обход студии не должна превращать все кадры эпизода в
  устаревшие; каталог материалов иммутабелен, а отпечаток отражает
  постановку сцены;
- блокировать пакетный рендер при устаревшем кадре — отклонено: устаревший
  кадр — это ровно тот случай, когда пакетный рендер и нужен: он и
  перерисовывает изменившееся.

### Последствия

- контроль качества стал содержимым студии: дефекты кадра видны до рендера, а
  не в журнале упавшей задачи;
- повторное производство стоит как правка одной сцены, а не как производство
  эпизода заново;
- модель хранения не изменилась: миграций для этапа 18 нет, таблиц не
  добавлено, `schemaVersion` остался `0004_episode_assembly`;
- домен не получил новых обязательных зависимостей: используются существующие
  Asset Manager, Job Manager и локальный FFmpeg;
- код отказа добавлен в единый машинный реестр: `PREFLIGHT_FAILED` (422);
  `ASSEMBLY_SCENE_RENDER_MISSING` (409) переиспользован и теперь означает «у
  сцены нет актуального master-рендера»;
- проверки `npm test`, `npm run test --workspace @mig-studio/frontend`,
  `node scripts/workspace-tasks.mjs build`, `node scripts/workspace-tasks.mjs
  typecheck` и `npm run check:deps` остаются обязательными; сценарии
  закреплены тестами `packages/media-core/tests/render-fingerprint.test.mjs`,
  `tests/episode-preflight.test.mjs`, `tests/stage18-incremental-render.test.mjs`
  и `apps/frontend/src/modules/assembly/AssemblyPage.test.ts`.

**Связи:** уточняет ADR-043 (иммутабельный снимок задачи), ADR-052 (размещение
доменных repositories), ADR-055 (честная проверка внешних инструментов) и
ADR-063 (монтаж и сборка эпизода); `docs/reports/PRODUCTION_GAP_MAP_2026-12-12.md`
§4, §5, §6; `docs/specs/archives/035-qc-and-incremental-render.md`;
`docs/ARCHITECTURE.md` §6.3, §9.10, §10.6.3; `docs/TEST_SPECIFICATION.md`
TC-27-01…TC-27-16; REQ-56; R-99.

## 67. ADR-065: Локальная генерация изображений (ComfyUI)

### Контекст

Этапы 14—18 дали студии полный производственный цикл, но окружение и
дополнительные материалы по-прежнему приходилось приносить вручную: нарисовать
в сторонней программе и импортировать в Asset Manager. Студия не умела
предложить фон локации, когда она ещё не придумана, а «комната Геры» в третьем
эпизоде не должна быть тем же файлом, что и во втором.

Ограничения, унаследованные от всего проекта, делают выбор инструмента
очевидным:

- никаких облачных API: студия работает на одной машине, и «ни одного
  облачного запроса» должно быть технической гарантией, а не обещанием;
- никаких фиктивных изображений: результат — настоящий PNG, проверенный по
  сигнатуре и разрешению;
- лицензия модели проверяется **до** генерации, а не после;
- студия ничего не скачивает: веса и модели ставит пользователь;
- отсутствие генератора не ломает ничего: остальные восемь этапов работают как
  работали.

### Решение

- **ComfyUI — необязательный вспомогательный источник.** Тип задачи
  `generate_image` (объявленный с этапа 1) реализован: heavy (`concurrency`
  тяжёлых задач равен 1 — VRAM не делится), без профиля выдачи
  (`profileRole: null`), со снимком, который кладёт backend. Клиент не может
  подменить workflow, модель, промпт, seed и адрес сервера — тот же принцип,
  что у `render_scene` и `assemble_episode`;
- **endpoint обязан быть loopback.** `127.0.0.1`, `::1` или `localhost`; всё
  остальное — `GENERATION_ENDPOINT_NOT_LOCAL` (422). Проверка живёт в трёх
  местах: при записи настроек, при постановке задачи и в worker'е перед
  обращением к сети. Адрес берётся из `app_settings.tool_paths`
  (`comfyui_endpoint`), затем из `MIG_COMFYUI_ENDPOINT`, затем из значения по
  умолчанию `http://127.0.0.1:8188`; каталог установки — `comfyui_root` в том же
  месте или `MIG_COMFYUI_ROOT`;
- **модель — запись с лицензионной цепочкой, а не файл в папке.** Новая
  таблица `generation_models` устроена как `voice_models` (ADR-026, ADR-036):
  `project_id` (`NULL` — глобальная модель), имя (в нижнем регистре), версия,
  провайдер, имя файла чекпойнта, лицензия, источник, статус коммерческого
  использования и статус карточки (`draft → approved → archived`) с двумя
  partial unique index. Миграция `0005_generation_models` (+1 таблица, +12
  колонок, +4 индекса, +1 внешний ключ); ранее применённые миграции не
  редактировались;
- **лицензионный gate — до постановки.** Генерация разрешена только при
  `status = approved` и `commercial_use_status = approved`; иначе
  `GENERATION_MODEL_NOT_APPROVED` или `GENERATION_MODEL_LICENSE_RESTRICTED`
  (422). Лицензионная сводка копируется в метаданные материала: у картинки
  должен быть тот же вопрос «можно ли это использовать», что и у голоса;
- **файл модели проверяется локально, до постановки.** Студия ищет
  `model_file_name` в `models/checkpoints` каталога установки; файла нет —
  `GENERATION_MODEL_FILE_MISSING` (409), задача не ставится;
- **тяжёлая работа — в worker'е.** Порядок: проверка снимка → проверка
  loopback → сборка встроенного workflow `txt2img` поверх
  `CheckpointLoaderSimple` (узлы 1—7) → `POST /prompt` → опрос
  `GET /history/{prompt_id}` → `GET /view` → проверка PNG (сигнатура и IHDR) →
  `POST /free` (unload_models/free_memory; сбой — warning, а не отказ) →
  файл `generated.png` в temp-каталоге попытки. Отмена задачи вызывает
  `POST /interrupt`, превышение дедлайна — `GENERATION_FAILED`;
- **результат — материал каталога, а не файловый артефакт задачи.** Штатная
  двухфазная публикация (ADR-047) переносит файл в
  `storage/renders/<job-id>/`, после чего новый узкий порт публикации
  `JobMaterializer` регистрирует его в Asset Manager — идемпотентно, по
  checksum (`duplicate = true`). Сбой регистрации — `GENERATION_ASSET_REGISTRATION_FAILED` (500), задача переходит в `failed`, а файл остаётся в
  `renders/<job-id>/` и может быть зарегистрирован повторно;
- **персонажи и канонические материалы этот путь не создаёт.** Результат —
  обычный ассет категории `backgrounds` или `props`; канонические материалы
  персонажа создаются только через Canonical Workflow (ADR-008): сгенерированная
  картинка не становится источником правды о персонаже;
- **произвольные workflow-графы не исполняются.** ControlNet, Flux, img2img,
  inpaint/outpaint, апскейл и пакетная генерация не поддерживаются: студия
  исполняет один встроенный workflow и не принимает произвольный JSON от
  пользователя;
- **отсутствие ComfyUI не ломает студию.** Раздел генерации показывает
  честную причину недоступности (`not_configured`, `not_reachable`, `timeout`,
  `http_error`), а startup и тесты работают без установленного ComfyUI.
  Проверка доступности инструмента остаётся в Integration Registry: ключ
  `comfyui` probe'ится по настроенному endpoint'у и отдаёт версию из
  `comfyui_version.py`.

### Альтернативы

- облачный генератор изображений — отклонено: студия обязана работать без
  сети и без подписки, а «облачный» адрес нельзя отличить от локального по
  одному имени хоста;
- выполнять ComfyUI в процессе backend'а — отклонено: генерация занимает
  минуты, а backend обслуживает интерфейс; тяжёлая работа живёт в worker'е,
  как и рендер;
- отдавать worker'у произвольный workflow — отклонено: исполнение чужого
  графа — это исполнение чужого кода в доверенном процессе; студия
  ограничивается своим встроенным workflow;
- хранить карточку модели в настройках проекта — отклонено: лицензионная
  цепочка должна пережить backup/restore проекта и попасть в метаданные
  каждого материала; настройка этого не обеспечивает;
- публиковать результат прямо в каталог ассетов — отклонено: финальный путь
  результата задачи задаёт публикация (ADR-047), а каталог материалов устроен
  иначе (имя файла, нормализация, дубликаты, лимиты); запись в каталог из
  публикации сломала бы единый механизм ради экономии одной копии PNG;
- генерировать персонажей тем же путём — отклонено: канонические материалы
  персонажа имеют approval-цикл и версионирование; сгенерированная картинка не
  проходит через него и не должна подменять источник правды;
- запретить генерацию без установленного ComfyUI полностью (сделать этап
  обязательным) — отклонено: восемь уже закрытых этапов дают рабочую студию
  без генератора, и требовать от пользователя ComfyUI ради фонов — лишнее
  условие.

### Последствия

- окружение студии пополняется локально: фон или предмет получается за минуты,
  а не за ручной цикл «нарисовать — найти — импортировать»;
- лицензионная дисциплина распространяется на картинки: у материала есть
  происхождение (модель, промпт, seed, лицензия), и по нему можно ответить на
  вопрос «можно ли это использовать»;
- схема БД изменилась: миграция `0005_generation_models` (+1 таблица, +12
  колонок) → 32 таблицы, 336 колонок, 92 индекса, 53 внешних ключа; версия
  схемы — `0005_generation_models`;
- домен не получил новых обязательных зависимостей: ComfyUI не входит в
  npm workspaces и не устанавливается вместе со студией; используются
  существующие Asset Manager, Job Manager и Worker Protocol;
- коды отказа добавлены в единый машинный реестр: `GENERATION_ENDPOINT_NOT_LOCAL` (422), `GENERATION_ENDPOINT_UNAVAILABLE` (409), `GENERATION_MODEL_NOT_FOUND` (404), `GENERATION_MODEL_NOT_APPROVED` (422), `GENERATION_MODEL_LICENSE_RESTRICTED` (422), `GENERATION_MODEL_FILE_MISSING` (409), `GENERATION_FAILED` (500), `GENERATION_ASSET_REGISTRATION_FAILED` (500);
- проверки `npm test`, `npm run test --workspace @mig-studio/frontend`, `node scripts/workspace-tasks.mjs build`, `node scripts/workspace-tasks.mjs typecheck` и `npm run check:deps` остаются обязательными; сценарии закреплены тестами `tests/generation-models.test.mjs`, `tests/generation-request.test.mjs`, `packages/media-core/tests/image-generation-workflow.test.mjs`, `workers/media-worker/tests/generate-image.test.mjs`, `tests/stage19-image-generation.test.mjs` и `apps/frontend/src/modules/generation/GenerationPage.test.ts`.

**Связи:** уточняет ADR-026 (лицензионная цепочка голоса), ADR-034 (Worker
Protocol), ADR-036 (уникальность voice-моделей), ADR-047 (публикация
результата), ADR-052 (размещение доменных repositories) и ADR-055 (честная
проверка внешних инструментов); `docs/reports/PRODUCTION_GAP_MAP_2026-12-12.md`
§4, §5, §6; `docs/specs/archives/036-comfyui-local-image-generation.md`;
`docs/ARCHITECTURE.md` §6.3, §9.11, §11.3; `docs/TEST_SPECIFICATION.md`
TC-28-01…TC-28-16; REQ-57; R-100.

## 68. Плановые direct dependencies

### 68.1. Production

| Workspace | Пакет | Версия baseline | Лицензия |
|---|---|---:|---|
| frontend | `vue` | `3.5.47` | MIT |
| frontend | `vue-router` | определить exact при установке | MIT |
| frontend | `pinia` | определить exact при установке | MIT |
| shared/contracts/backend | `zod` | определить exact при установке | MIT |
| backend | `fastify` | `5.12.8` | MIT |
| backend | `@fastify/multipart` | определить exact при установке | MIT |
| backend | `@fastify/static` | определить exact при установке | MIT |
| backend | `drizzle-orm` | `0.45.4` | Apache-2.0 |
| backend/database | `better-sqlite3` | `13.2.0` (проверено 06.12.2026, ADR-023) | MIT |
| remotion (optional, отдельный install) | `react` | `19.3.1` | MIT |
| remotion (optional, отдельный install) | `react-dom` | `19.3.1` | MIT |
| remotion (optional, отдельный install) | `remotion` | `4.0.548` | custom Remotion license |
| remotion (optional, отдельный install) | `@remotion/cli` | `4.0.548` | custom Remotion license |
| remotion (optional, отдельный install) | `@remotion/renderer` | `4.0.548` | custom Remotion license |

Remotion-пакеты помечены optional: они не входят в обязательный dependency set до подтверждения применимости Free License (ADR-024). Они также не входят в root npm workspaces: renderer живёт в `optional/remotion-renderer` со своим lockfile, поэтому root `npm ci` их не устанавливает (ADR-031). Pino и связанные transitive packages входят через Fastify; license следует проверять по lockfile.

### 68.2. Development и test

| Назначение | Пакеты |
|---|---|
| TypeScript | `typescript 6.0.3`, `@types/node` |
| Vue build | `vite 8.4.1`, `@vitejs/plugin-vue` (exact при установке), `vue-tsc 3.4.0` |
| Database migrations | `drizzle-kit` |
| Unit/API | `vitest`, `@vitest/coverage-v8` |
| Vue tests | `@vue/test-utils`, `jsdom` |
| Browser E2E | `@playwright/test` |
| Formatting/linting | `eslint`, `typescript-eslint`, `eslint-plugin-vue`, `prettier` |
| Backend execution | `tsx` |

Exact versions supporting packages фиксируются перед `npm install`; их license и Node engine проверяются отдельным lockfile audit. Этот список не считается установленным dependency set до следующего этапа.

### 68.3. Python

В Foundation Python worker только получает versioned JSON protocol и не требует package. На automation stage выбираются `pytest`, Ruff и конкретные Piper/ComfyUI packages с проверкой engine/model licenses. Piper устанавливается пользователем как отдельный локальный инструмент и не связан с кодом приложения.

## 69. Решения, требующие явного согласования

1. Выбор конкретной сборки FFmpeg и решение по codec patents и форматам (H.264/HEVC/AAC) — до подключения FFmpeg adapter и до распространения готовых видео.
2. Письменное подтверждение применимости Remotion Free License для сценария студии — до того как Remotion станет обязательной зависимостью.
3. Альтернатива persistence-драйверу, если нативная установка `better-sqlite3` под Node.js `24.23.0` не пройдёт проверку, — отдельный ADR после отчёта о неуспехе.
4. Перечень утверждённых voice-моделей Piper кроме `ru_RU-denis-medium` и проверка их MODEL_CARD chain.
5. Значения по умолчанию для пользовательского хранилища и направление backup вне рабочего диска.
6. Формат истории Production Settings (snapshot или section-level audit) — этап Production Content.
7. Переход на TypeScript 7.x — отдельный ADR-040 после появления стабильной поддержки в Vue/Volar.
8. Формат распространения студии и проекта (installer, export-архив) — этап Quality and Scale.
9. Перечень кодеков, разрешённых в `output_profiles.codec` по умолчанию — до этапа Animation and render; сейчас allowlist ограничен `h264`, `h265`, `vp9`, `av1`, а фактический выбор ограничен лицензионным gate по codec patents (ADR-019, ADR-025).
10. **Срок жизни файлов в `storage/quarantine` и допустимый размер квоты — требует подтверждения владельца.** Механизм зафиксирован в ADR-046: срок хранится в `app_settings.quarantine_policy`, очистку запускает backend, восстановление возможно до физического удаления. Числовое значение не назначается произвольно. Варианты:

| Вариант | Значение | Обоснование | Последствие |
|---|---|---|---|
| A | `retention_days = 7`, `quota_bytes = 10 GB` | неделя — достаточный срок, чтобы заметить ошибочное удаление; квота ограничивает риск переполнения диска | при большом числе удалений возможен ранний purge только по явной команде |
| B | `retention_days = 30`, `quota_bytes = 25 GB` | максимальное окно восстановления, удобно для активной работы над эпизодом | заметно больше расход диска; при превышении квоты нужен явный purge |
| C | автоматический TTL выключен, только ручная очистка | нулевой риск непреднамеренной потери; полный контроль у пользователя | карантин растёт бесконечно без квоты; нужен триггер по давлению диска |

Ни один вариант не выбирается документацией: выбор принадлежит владельцу, а обоснования приведены симметрично, без предпочтительного варианта. До выбора варианта автоматическая очистка не выполняется, а UI показывает предупреждение о неограниченном росте карантина. Это осознанный размен: отсутствие непреднамеренной потери данных важнее экономии дискового пространства.
11. Allowlist ролей Output Profile — в Foundation закреплены `master` (16:9) и `adapted` (9:16); добавление иных ролей (например, `social`) — отдельное решение с отдельным ADR (ADR-044).
12. Использование `Sec-Fetch-Dest` как сигнала допуска — сейчас не используется; если понадобится, требуется отдельное решение с обновлением таблицы решений perimeter (ADR-045).

### 69.1. Решения, закрытые корректирующим проходом ревью 05.12.2026

| Вопрос | Решение | ADR |
|---|---|---|
| Порядок операций в approval canonical version | archive-old → approve-new в одной транзакции; partial unique index сохранён | ADR-029 |
| Защита localhost API от DNS rebinding и cross-site POST | проверки Host, Origin, `X-Mig-Request`, `Sec-Fetch-Site`; CORS не считается CSRF-защитой | ADR-030 |
| Реальная опциональность Remotion | renderer вне root npm workspaces, отдельный install и lockfile, отсутствие не блокирует запуск | ADR-031 |
| Модель выходных форматов | отдельная сущность `output_profiles` со snapshot'ом в render job | ADR-032 |
| Запрет межпроектных связей | composite foreign keys по `(project_id, id)` | ADR-033 |
| Формат обмена backend ↔ worker | JSON Lines, handshake, версионирование, heartbeat, идемпотентность | ADR-034 |
| Содержимое Project Bible | правила и договорённости; персонажи — нормализованные сущности | ADR-035 |
| Уникальность voice-моделей | два partial unique index для глобального и проектного scope | ADR-036 |
| Удаление файлов | quarantine + журнал `deletion_operations` + startup recovery | ADR-037 |
| Архивирование проекта при активных jobs | running блокирует, queued отменяется, изменяющие операции запрещены | ADR-038 |
| Удаление сцены | queued/running блокирует, результаты и audit сохраняются, файлы в quarantine | ADR-039 |

### 69.2. Решения, закрытые согласованием 05.12.2026

| Вопрос | Решение | ADR |
|---|---|---|
| Версия Node.js | обновление до `24.23.0` LTS с фактической проверкой node/npm перед установкой | ADR-003 |
| Версия TypeScript | стабильная `6.0.3`; TypeScript 7.x — отдельный будущий ADR | ADR-021 |
| REST framework | Fastify вместо Express | ADR-004 |
| SQLite driver | better-sqlite3 `13.2.0`, проверка пройдена 06.12.2026 | ADR-005, ADR-023 |
| Хранение production settings | отдельная проектная сущность вместо секции Bible | ADR-022 |
| Удаление проектов | archive-only, физическое удаление через UI не реализуется | ADR-020 |
| Remotion | не обязательная зависимость до подтверждения лицензии, Render Adapter сохранён | ADR-024 |
| FFmpeg | отдельно установленная программа, без встраивания | ADR-025 |
| Piper | отдельный локальный инструмент, TTS Adapter, реестр голосов | ADR-026 |
| Лимиты импорта | 1 GB на файл и 5 GB на пакет, настраиваемые, потоковая запись | ADR-027 |
| Portable single-file | не реализуется, обычная структура установки | ADR-028 |

### 69.3. Решения, закрытые вторым корректирующим проходом аудита 05.12.2026

| Вопрос | Решение | ADR |
|---|---|---|
| Nullability каждого поля схемы | одно каноническое значение на поле; `Null = no` означает SQL `NOT NULL`; 37 nullable-полей объяснены в реестре (после добавления `job_attempts.result_manifest_json`), после ADR-060 — 40, после ADR-061 — 43 | ADR-041, ADR-060, ADR-061 |
| Удаление каталога, а не только файла | единая manifest-модель: `scope = 'file'` (одна запись) и `scope = 'tree'` (запись на файл); посторонние файлы не удаляются | ADR-042 |
| Публикация результата worker'а | attempt id + fencing token, изолированный temp-каталог попытки, публикует только backend | ADR-043 |
| Master-формат | единственный master 16:9; 9:16 — адаптированный профиль с проверкой композиции | ADR-044 |
| Границы browser perimeter | таблица решений Host/Origin/Fetch Metadata/`X-Mig-Request`; `Origin: null` не допускается; inject- и browser-level тесты разделены | ADR-045 |
| Lifecycle карантина | перемещение → хранение → восстановление → физическое удаление; очистку запускает backend; гонка restore/cleanup разрешается условным `UPDATE` | ADR-046 |

### 69.4. Решения, закрытые третьим корректирующим проходом аудита 06.12.2026

| Вопрос | Решение | ADR |
|---|---|---|
| Атомарность публикации результата и источник checksum'а | право на публикацию захватывается условным `UPDATE` в состояние `publishing`; durable-манифест публикации в `job_attempts.result_manifest_json`; финальный путь вычисляет backend; пока попытка в `publishing`, новые попытки для job'а не выделяются | ADR-047 |
| Безопасность путей манифеста | `relative_path` канонизируется, `original_path`/`quarantine_path` производные, symlink не следуется и не попадает в манифест, корень удаления проверяется по allowlist | ADR-048 |
| Терминальные состояния операции удаления | `aborted` с откатом перемещённых файлов и следом в `audit_logs`; неповторяемые ошибки ведут в `aborted`, повторяемые — с ограниченным числом попыток | ADR-048 |
| Политика восстановления | перезапись запрещена (`QUARANTINE_RESTORE_TARGET_EXISTS`), checksum проверяется до возврата (`QUARANTINE_CHECKSUM_MISMATCH`), предикат «частично удалён» определён формально | ADR-048 |
| Один смысл `NULL` в реестре nullable-полей | каждый пункт реестра 2.5.1 выражает ровно один смысл; nullable-колонок 37 | ADR-041, ADR-049 |
| `jobs.project_id` и составные scope-FK | `ON DELETE NO ACTION`; destructive operation сначала открепляет jobs в одной транзакции, затем удаляет проект | ADR-049 |
| Границы гарантий browser perimeter | `X-Mig-Request` не самостоятельная защита; таблица границ по классам угроз; `inject` не доказывает поведение браузера | ADR-045 |

### 69.5. Решения, закрытые 07.12.2026 при подготовке к Stage 4

| Вопрос | Решение | ADR |
|---|---|---|
| Контракт version-endpoint'а `GET /api/v1/version` | закрытый контракт `{ service, version, schemaVersion, build.nodeVersion }`; `schemaVersion` nullable и равен `null` при недоступной БД; источник истины — `packages/contracts/src/version.ts` | ADR-050 |
| Транспортные коды ошибок API | `VALIDATION_FAILED` (400), `NOT_FOUND` (404), `METHOD_NOT_ALLOWED` (405), `INTERNAL_ERROR` (500); `PAYLOAD_TOO_LARGE` (413) зафиксирован §14.2; единственный машинный реестр — `packages/contracts/src/errors.ts` | ADR-051 |
| Расхождение TC-02-04 и ADR-045 | нормативно ADR-045: `cross-site` без разрешённого Origin отклоняется, с разрешённым Origin допускается; `docs/TEST_SPECIFICATION.md` приведён в соответствие | ADR-045 |
| Размещение доменных repositories | `packages/database` — инфраструктура хранения; доменные repositories — в `apps/backend/src/modules/<domain>/` (порт и Drizzle-реализация), сборка — в composition root | ADR-052 |
