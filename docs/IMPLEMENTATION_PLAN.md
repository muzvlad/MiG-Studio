# План реализации M&G Studio — Foundation

Дата документа: 06.12.2026.
Статус: план реализации. Этапы 1–4 выполнены (отчёты `docs/reports/STAGE_01_REPORT.md`, `docs/reports/STAGE_02_REPORT.md`, `docs/reports/STAGE_03_REPORT.md`, `docs/reports/STAGE_04_REPORT.md`); этап 5 не начат.
Спецификация работы: `docs/specs/archives/006-foundation-implementation-plan.md`.

## 1. Назначение, статус и границы плана

### 1.1. Назначение

Документ переводит подтверждённую архитектуру M&G Studio в конкретный, проверяемый порядок реализации первой версии приложения (Foundation). Он отвечает на четыре вопроса:

1. что именно и в каких границах реализуется на первом этапе;
2. в каком порядке появляются модули и что является входом каждого этапа;
3. как выглядит первый работающий вертикальный срез «UI → API → БД → Worker → файл → UI» с перезапуском;
4. чем проверяется готовность каждого этапа и Foundation в целом.

### 1.2. Что этот документ не делает

- Не содержит исходного кода приложения, worker'ов, скриптов и тестов.
- Не создаёт миграции, DDL, `package.json`, lock-файлы и конфигурацию.
- Не принимает новых архитектурных решений. Любое утверждение, выходящее за пределы принятых ADR, помечено `PROPOSED` и вынесено в отдельные блоки.
- Не выбирает продуктовые значения за владельца проекта.
- Не описывает реализацию всей студии: только Foundation и точки входа в следующие этапы.

### 1.3. Связь с существующими документами

| Документ | Роль в плане |
|---|---|
| `docs/ARCHITECTURE.md` | источник структуры каталогов, слоёв, REST-контракта, Worker Protocol, границ perimeter'а |
| `docs/DATABASE_SCHEMA.md` | источник схемы 22 таблиц, nullability-реестра, протоколов публикации, удаления и lifecycle карантина |
| `docs/TECHNICAL_DECISIONS.md` | источник ADR-001…ADR-052; новые предложения помечаются `PROPOSED` |
| `docs/ROADMAP.md` | источник подэтапов 1.1–1.28, 53 acceptance criteria Foundation и open questions |
| `docs/TEST_SPECIFICATION.md` | источник 186 документированных test cases; план ссылается на них, не дублирует |
| `docs/RISKS.md` | источник risk register R-01…R-82 и release gates |
| `docs/research/TOOLING_COMPATIBILITY.md` | источник проверенных версий и лицензий инструментов |
| `docs/research/REMOTION_LICENSE_ANALYSIS.md` | источник вывода о лицензии Remotion |
| `memory.md`, `memory/06.12.2026.md` | источник принятых решений и журнала корректирующих проходов |

### 1.4. Правила чтения документа

- Ссылка вида `ADR-047` означает принятое решение; ссылка вида `PROPOSED` — предложение этого плана, требующее отдельного ADR перед реализацией.
- Номера `TC-xx-xx` — идентификаторы существующих документированных test cases в `docs/TEST_SPECIFICATION.md`.
- Ссылка вида `REQ-xx` означает требование из матрицы трассировки `docs/ROADMAP.md` §14; `R-xx` — риск из `docs/RISKS.md` §4.

## 2. Подтверждённый baseline и предпосылки

### 2.1. Инвентарь состояния репозитория на 06.12.2026

- Git repository в каталоге отсутствует: `git status` возвращает `fatal: not a git repository`. Пользовательских изменений в VCS нет, поэтому инвентарь изменений ведётся по файловой системе.
- В репозитории присутствуют только Markdown-документы: 6 основных, 2 research, 5 архивных спецификаций, `memory.md` и два файла в `memory/`.
- Исходного кода, `package.json`, lock-файлов, миграций, SQL-файлов, `node_modules` и файлов конфигурации нет. Это состояние фиксируется как точка отсчёта реализации.

### 2.2. Версионный baseline

| Компонент | Версия | Источник | Статус |
|---|---|---|---|
| Node.js | `24.23.0` | `docs/ROADMAP.md` §3, ADR-003 | **не установлен**: в среде `v24.11.0`, ниже prerequisite Vue `>=24.12.0` |
| npm | фактическая версия фиксируется в setup-отчёте | ADR-017 | в среде `11.6.1`; отдельно не обновлять |
| TypeScript | `6.0.3` | ADR-021 | не установлен |
| vue-tsc | `3.4.0` | `docs/research/TOOLING_COMPATIBILITY.md` §1.5a | не установлен |
| Vue | `3.5.47` | ADR-016 | не установлен |
| Vite | `8.4.1` | research §1.4 | не установлен |
| Fastify | `5.12.8` | ADR-004 | не установлен |
| Drizzle ORM | `0.45.4` | ADR-005 | не установлен |
| better-sqlite3 | `13.2.0` | ADR-023 | проверено 06.12.2026, версия зафиксирована (`docs/reports/SETUP_GATE_DECISIONS_REPORT.md`) |
| React / React DOM | `19.3.1` | research §1.6 | только для optional Remotion, вне root workspaces |
| Remotion | `4.0.548` | ADR-024, ADR-031 | optional; не устанавливается в Foundation |

### 2.3. Что уже решено и не обсуждается в плане

- Модульный монолит: один Fastify backend, одна SQLite, один filesystem, тяжёлые операции — в отдельных process worker'ах (ADR-001, ADR-002).
- Backend — единственный владелец SQLite; worker не открывает БД и не использует repository backend'а напрямую (ADR-002, ADR-034).
- Архитектура — browser-first SPA без Electron-оболочки и installer'а (ADR-016, ADR-028).
- Физическое удаление проекта недоступно; lifecycle проекта — archive-only (ADR-020, ADR-038).
- Remotion не является обязательной зависимостью; `RenderAdapter` тестируется fake-реализацией (ADR-024, ADR-031).
- Browser HTTP perimeter — набор из 11 правил с фиксированным порядком проверок и двумя уровнями тестов (ADR-030, ADR-045).
- Публикация результата job'а — двухфазная, единолично принадлежит backend'у (ADR-043, ADR-047).
- Пути манифеста канонизируются, symlink не следуется, корень удаления проверяется по закрытому списку (ADR-048).
- `jobs.project_id` — `ON DELETE NO ACTION`; порядок «открепить jobs → удалить проект» обязателен (ADR-049).
- Числовое значение срока хранения карантина не назначено и остаётся `PROPOSED` до решения владельца (ADR-046).
- Контракт version-endpoint'а закрытый: `{ service, version, schemaVersion, build.nodeVersion }`, `schemaVersion` nullable, единственный источник истины — `packages/contracts` (ADR-050).
- Транспортные коды ошибок: `VALIDATION_FAILED` (400), `NOT_FOUND` (404), `METHOD_NOT_ALLOWED` (405), `PAYLOAD_TOO_LARGE` (413), `INTERNAL_ERROR` (500); единственный машинный реестр — `packages/contracts/src/errors.ts` (ADR-051).
- Доменные repositories размещаются в backend-модулях, а не в `packages/database`; `packages/database` — инфраструктура хранения (ADR-002, ADR-052).

### 2.4. Блокирующее замечание к среде

Установленный Node.js `24.11.0` ниже минимальной версии, требуемой Vue `3.5.47`. Обновление Node.js до `24.23.0` — первый шаг реализации (подэтап 1.1 Roadmap) и условие всех последующих этапов. План не предполагает обхода этого ограничения: понижение версии Vue не рассматривается, поскольку зафиксировано в ADR-016 и ADR-021.

## 3. Целевая структура каталогов и её границы

### 3.1. Структура Foundation

Структура каталогов реализации фиксируется в `docs/ARCHITECTURE.md` §4 и повторяется здесь как рабочая карта для планирования. Каталоги создаются на этапе 1.2 Roadmap, а не этим планом.

```text
M&G-Studio/
├── apps/
│   ├── frontend/                    # Vue 3 SPA
│   │   ├── src/app/                 # Router, Pinia, bootstrap, layout
│   │   ├── src/modules/             # feature-модули по доменам
│   │   ├── src/shared/              # UI-kit, formatters, API client
│   │   └── src/main.ts
│   └── backend/                     # Fastify, модульный монолит
│       ├── src/bootstrap/           # composition root и запуск процессов
│       ├── src/http/                # routes, schemas, error mapper
│       ├── src/modules/             # projects, characters, assets, episodes,
│       │                            # jobs, integrations, audit, health
│       ├── src/infrastructure/      # DB, filesystem, logging, process runner
│       └── src/server.ts
├── packages/
│   ├── shared/                      # ID, enums, ошибки, value types
│   ├── contracts/                   # Zod DTO и REST-контракты
│   ├── database/                    # Drizzle schema, миграции, DB client
│   ├── media-core/                  # hashing, MIME, safe paths, manifest
│   └── integrations/                # интерфейсы адаптеров и registry contracts
├── workers/
│   ├── media-worker/                # process runner для тяжёлых операций
│   └── python-worker/               # Python automation, JSON через stdout
├── optional/
│   └── remotion-renderer/           # opt-in renderer, ВНЕ root npm workspaces
├── storage/
│   ├── database/                    # mig-studio.db и WAL/backup
│   ├── projects/<project-id>/       # episodes/scenes, source, previews, renders
│   ├── canonical/                   # <canonical-asset-id>/<version-id>/
│   ├── assets/                      # обычные импортированные материалы
│   ├── renders/                     # финальные и промежуточные рендеры
│   ├── quarantine/<operation-id>/   # payload операции удаления
│   └── temp/                        # staging-операции и temp-каталоги попыток
├── docs/                            # спецификации, ADR, guides, research
└── scripts/                         # setup, migrations, diagnostics, backup
```

### 3.2. Правила владения каталогами

Правила повторяют `docs/ARCHITECTURE.md` §4.1 и применяются как проверка на code review.

| Каталог | Владеет | Не должен содержать |
|---|---|---|
| `apps/frontend` | Vue-состоянием, маршрутами, представлениями | React, Remotion, прямой доступ к filesystem |
| `apps/backend` | REST, orchestration, backend-модулями | UI-компонентов, React-компонентов |
| `packages/shared` | runtime-независимыми типами и enum-значениями | Drizzle, Fastify, Vue |
| `packages/contracts` | сериализуемыми DTO и Zod-схемами | SQL, файловых операций |
| `packages/database` | схемой, миграциями, DB client, transaction helpers | бизнес-правил удаления канонических файлов; доменных repositories (ADR-052) |
| `packages/media-core` | файловыми и медиа-инвариантами | HTTP-фреймворка и Vue |
| `packages/integrations` | контрактами адаптеров | командными строками конкретных инструментов |
| `optional/remotion-renderer` | React-композициями и render entrypoint | Vue-компонентов; вхождения в root npm workspaces |
| `workers/*` | длительными процессами | прямых вызовов из UI, доступа к SQLite |

### 3.3. Что не создаётся в Foundation

- Electron-оболочка, installer, background service, portable single-file поставка (ADR-028).
- `optional/remotion-renderer` как рабочая часть: каталог создаётся, но не входит в root npm workspaces и не устанавливается (ADR-031).
- Полноценные shot/scene editor'ы, manifests сцен, versioned export/import — это этап Production Content.
- ComfyUI/Piper/FFmpeg адаптеры с реальными вызовами — этап Automation.

## 4. Карта модулей

Для каждого модуля указаны ответственность, публичный интерфейс, зависимости, граница владения и то, чего модуль не делает.

### 4.1. `packages/shared`

- **Ответственность:** идентификаторы (UUID), enum-значения домена, коды ошибок, value types, не зависящие от runtime.
- **Публичный интерфейс:** перечисления статусов (`JobStatus`, `AttemptStatus`, `DeletionOperationStatus`, `EpisodeStatus` и другие), типы `ProjectId`/`AssetId`/`JobId`, реестр кодов ошибок с HTTP-статусами.
- **Зависимости:** нет.
- **Граница:** не знает о Fastify, Drizzle и Vue.
- **Не должен:** содержать SQL, Zod-схемы ответов, файловые операции, код, зависящий от Node API.

### 4.2. `packages/contracts`

- **Ответственность:** сериализуемые DTO и Zod-схемы запросов и ответов для всех REST-групп из `docs/ARCHITECTURE.md` §6.2.
- **Публичный интерфейс:** схемы по доменам (`projectContracts`, `assetContracts`, `jobContracts`, `deletionOperationContracts`), типы `ApiError`, общий формат ошибки §6.3.
- **Зависимости:** `packages/shared`, Zod.
- **Граница:** контракт не содержит реализации; backend и frontend используют одну схему.
- **Не должен:** выполнять SQL, обращаться к filesystem, содержать доменные решения, не отражённые в архитектуре.

### 4.3. `packages/database`

- **Ответственность:** Drizzle-схема 22 таблиц, миграции, DB client, transaction helpers, диагностика подключения.
- **Публичный интерфейс:** `openStorageConnection`, `withTransaction`, `runMigrations`, `resolveAppliedSchemaVersion`, `collectDatabaseDiagnostics`, схема таблиц и типы DB-клиента.
- **Зависимости:** Drizzle ORM, better-sqlite3, `packages/shared`.
- **Граница:** пакет отвечает за хранение: подключение, миграции, транзакции, диагностику. Доменные repositories размещаются в backend-модулях рядом с доменным сервисом: порт (`*-repository.ts`) и реализация поверх Drizzle (`*-repository.drizzle.ts`) — в `apps/backend/src/modules/<domain>/`, сборка — в composition root (ADR-002, ADR-052).
- **Не должен:** содержать бизнес-правил (например, правил удаления канонических файлов), доменные repositories и generic repository framework, знать про HTTP, открывать соединение из worker-процессов.

### 4.4. `packages/media-core`

- **Ответственность:** хеширование (SHA-256 по потоку), MIME/extension/magic-byte allowlist, безопасные пути внутри storage root, канонизация относительных путей, модели манифестов, no-follow операции.
- **Публичный интерфейс:** `hashFile`, `hashStream`, `resolveStoragePath`, `canonicalizeRelativePath`, `buildDeletionManifest`, `atomicMove`, `assertNoFollow`.
- **Зависимости:** Node filesystem API, `packages/shared`.
- **Граница:** все файловые примитивы, общие для Asset Manager, канонических материалов, карантина и публикации результатов, сосредоточены здесь; это единственное место, где появляется логика no-follow и канонизации.
- **Не должен:** зависеть от HTTP-фреймворка и Vue, содержать ссылки на конкретные домены БД.

### 4.5. `packages/integrations`

- **Ответственность:** контракты адаптеров (`AiProviderAdapter`, `TtsProviderAdapter`, `AnimationAdapter`, `RenderAdapter`, `MediaProcessingAdapter`), `IntegrationDescriptor`, `IntegrationStatus`.
- **Публичный интерфейс:** интерфейсы адаптеров, `IntegrationStatus` со статусами `available`/`missing`/`misconfigured`/`unknown`, код `RENDER_ADAPTER_UNAVAILABLE`.
- **Зависимости:** `packages/shared`, `packages/contracts`.
- **Граница:** контракт не содержит командных строк конкретных инструментов и не запускает процессы.
- **Не должен:** содержать реализации, зависящие от Node child_process, или знать про внутренние пути storage.

### 4.6. `apps/backend/src/bootstrap` (composition root)

- **Ответственность:** создание зависимостей один раз, порядок старта: открытие БД → миграции → recovery → планировщик job'ов → HTTP listener; корректное завершение (SIGINT/SIGTERM).
- **Публичный интерфейс:** `bootstrap()`, `shutdown()`, функция сборки приложения для тестов (`buildApp`).
- **Зависимости:** все backend-модули и infrastructure-адаптеры.
- **Граница:** единственное место, где создаются экземпляры; глобальные синглтоны и скрытые импорты не используются.
- **Не должен:** содержать бизнес-логику, знать про конкретные feature-модули UI.

### 4.7. `apps/backend/src/http`

- **Ответственность:** Fastify routes под `/api/v1`, валидация входа, вызов одного use case, приведение известных ошибок к единому формату, browser perimeter как preHandler.
- **Публичный интерфейс:** набор route-регистраторов по доменам, `errorMapper`, `registerPerimeter`.
- **Зависимости:** Fastify, `packages/contracts`, `packages/shared`, backend-модули.
- **Граница:** HTTP-слой не содержит доменных правил и не обращается к репозиториям напрямую.
- **Не должен:** возвращать stack trace и абсолютные пути, принимать абсолютные пути и имена файлов для чтения, ослаблять правила perimeter'а.

### 4.8. Backend-модули

| Модуль | Ответственность | Публичный интерфейс | Зависимости | Не должен |
|---|---|---|---|---|
| `modules/projects` | Project, Project Bible, Production Settings, Output Profiles, archive/unarchive | `createProject`, `getProject`, `updateProject`, `archiveProject`, `unarchiveProject`, `getBible`, `putBible`, `getProductionSettings`, `putProductionSettings`, `listOutputProfiles`, `updateOutputProfile`, `archiveOutputProfile` | `database`, `contracts`, `media-core`, `audit` | удалять проект физически, хранить production-параметры в Bible, разрешать произвольный master-формат |
| `modules/characters` | Персонажи и canonical workflow (version, submit, approve, archive, restore) | `listCharacters`, `createCharacter`, `updateCharacter`, `createCanonicalVersion`, `submitCanonicalVersion`, `approveCanonicalVersion`, `archiveCanonicalVersion`, `restoreCanonicalVersion` | `database`, `contracts`, `media-core`, `audit` | изменять approved-файл обычным asset-endpoint'ом, нарушать порядок archive-old → approve-new |
| `modules/episodes` | Episode и Scene, связи с персонажами и ассетами, политики удаления | `listEpisodes`, `createEpisode`, `updateEpisode`, `archiveEpisode`, `deleteEpisode`, `listScenes`, `createScene`, `updateScene`, `deleteScene` | `database`, `contracts`, `audit` | удалять не-draft эпизод обычным delete, терять результаты завершённых jobs, связывать сущности разных проектов |
| `modules/assets` | Импорт, поиск, фильтры, metadata, archive, безопасное удаление | `importAssets`, `listAssets`, `getAsset`, `archiveAsset`, `deleteAsset` | `database`, `contracts`, `media-core`, `audit`, `deletion` | грузить файл в память целиком, удалять файл вне карантина, удалять файл, не внесённый в манифест |
| `modules/deletion` | Операции удаления: манифест, перемещение в карантин, recovery, restore, purge | `deleteTarget`, `restoreOperation`, `purgeOperation`, `listOperations`, `recoverPendingOperations` | `database`, `contracts`, `media-core`, `audit` | физически удалять файл вне записей манифеста, обходить allowlist deletable roots, перезаписывать файл при restore |
| `modules/jobs` | Job Manager, попытки, fencing, публикация результата, worker lifecycle | `enqueue`, `get`, `list`, `cancel`, `listAttempts`, `listLogs`, внутренние `beginAttempt`, `capturePublication`, `publishResult` | `database`, `contracts`, `media-core`, `audit`, `infrastructure/process-runner` | позволять worker'у писать в SQLite, публиковать результат из worker'а, выбирать текущую попытку глобальным `MAX(seq)` |
| `modules/integrations` | Registry адаптеров, lazy probing, статус инструментов | `listStatuses`, `refreshStatuses` | `integrations`, `database` | ломать startup при отсутствии optional tool, сканировать сеть при старте |
| `modules/generation` | Локальная генерация изображений: реестр моделей с лицензией, настройки loopback-сервера, постановка задачи `generate_image`, регистрация результата в Asset Manager | `listModels`, `createModel`, `updateModel`, `approveModel`, `archiveModel`, `readStatus`, `readSettings`, `writeSettings`, `enqueueImage`, `listImages` | `database`, `contracts`, `media-core`, `assets`, `jobs`, `audit` | обращаться к не-loopback адресу, генерировать персонажей и канонические материалы, принимать workflow от клиента |
| `modules/audit` | Запись пользовательских действий и системных следов | `record`, `listForProject` | `database`, `contracts` | хранить stack trace, смешивать системные изменения job'ов с пользовательскими действиями |
| `modules/health` | `/health`, `/version`, диагностика схемы и storage | `getHealth`, `getVersion` | `database` | раскрывать абсолютные системные пути |

Каждый доменный модуль содержит собственный repository: порт (`*-repository.ts`) и реализацию поверх Drizzle (`*-repository.drizzle.ts`) — в `apps/backend/src/modules/<domain>/`. Реализации собираются в composition root и передаются модулям явно; HTTP-слой к repository не обращается, worker-процессы к repository доступа не имеют (ADR-052).

### 4.9. `apps/backend/src/infrastructure`

- **Ответственность:** адаптеры портов: DB client, filesystem adapter, structured logger, process runner, clock.
- **Публичный интерфейс:** `createFilesystemPort`, `createProcessRunner`, `createLogger`, `createClock`.
- **Зависимости:** Node API, `packages/media-core`, `packages/database`.
- **Граница:** порты инфраструктуры инвертированы: модули зависят от интерфейсов, реализации подставляются в composition root.
- **Не должен:** содержать доменные правила, запускать `spawn` через shell, подставлять непроверенные пути в команды.

### 4.10. `workers/media-worker`

- **Ответственность:** выполнение тяжёлых заданий вне процесса backend'а, запись только в temp-каталог своей попытки, обмен по JSON Lines.
- **Публичный интерфейс:** процессный контракт Worker Protocol (`hello` → `hello-ack` → `run` → `started`/`heartbeat`/`progress`/`log` → `completed`/`failed`/`cancelled`).
- **Зависимости:** `packages/shared`, `packages/contracts`, `packages/media-core` (только хеширование и безопасные пути внутри выданного temp-каталога).
- **Граница:** единственный write target — `attemptTempDir`; финальные пути результата worker'у неизвестны; SQLite недоступна.
- **Не должен:** открывать БД, писать вне temp-каталога попытки, открывать сетевые соединения (кроме отдельно настроенного локального ComfyUI endpoint: только loopback, проверяется до обращения к сети), задавать финальный путь результата.

### 4.11. `workers/python-worker`

- **Ответственность:** заготовка Python-процесса с тем же протоколом обмена (JSON через stdout) для будущих automation-сценариев.
- **Публичный интерфейс:** тот же контракт Worker Protocol, версия протокола `1.0`.
- **Зависимости:** Python 3.11, стандартная библиотека.
- **Граница:** в Foundation worker проверяется только контрактом и не запускается в production-сценарии.
- **Не должен:** требовать установки ComfyUI, Piper или моделей для старта или прохождения тестов.

### 4.12. `apps/frontend`

- **Ответственность:** маршруты, feature-модули, типизированный API client, состояние текущего проекта и предпочтения.
- **Публичный интерфейс:** роутер `/`, `/projects`, `/bible`, `/characters`, `/assets`, `/episodes`, `/episodes/:id`, `/jobs`, `/settings`; composables `useProjects`, `useAssets`, `useJobs` и другие узкие.
- **Зависимости:** Vue 3, Vue Router, Pinia (только для глобального состояния), `packages/contracts`.
- **Граница:** серверные данные загружаются feature-композициями; мутации обновляют локальное состояние только после успешного ответа сервера.
- **Не должен:** обращаться к filesystem, содержать hardcoded content вместо данных сервера, показывать stack trace и абсолютные пути, отправлять навигационные form POST.

## 5. Граф зависимостей модулей и правила слоёв

### 5.1. Граф зависимостей

```mermaid
flowchart TB
  subgraph foundation["packages — фундамент"]
    shared["packages/shared"]
    contracts["packages/contracts"]
    media["packages/media-core"]
    db["packages/database"]
    integ["packages/integrations"]
  end

  subgraph backend["apps/backend — модульный монолит"]
    infra["infrastructure"]
    projects["modules/projects"]
    characters["modules/characters"]
    episodes["modules/episodes"]
    assets["modules/assets"]
    deletion["modules/deletion"]
    jobs["modules/jobs"]
    audit["modules/audit"]
    toolstatus["modules/integrations"]
    http["http"]
    bootstrap["bootstrap"]
  end

  subgraph clients["клиенты"]
    frontend["apps/frontend"]
    worker["workers/media-worker"]
    pyworker["workers/python-worker"]
  end

  sqlite[("SQLite storage/database")]
  storage[("storage root")]
  tools["внешние инструменты"]

  shared --> contracts
  shared --> media
  shared --> db
  shared --> integ

  contracts --> http
  contracts --> frontend
  contracts --> worker
  contracts --> pyworker

  media --> projects
  media --> characters
  media --> assets
  media --> deletion
  media --> jobs

  db --> projects
  db --> characters
  db --> episodes
  db --> assets
  db --> deletion
  db --> jobs
  db --> audit
  db --> toolstatus

  projects --> http
  characters --> http
  episodes --> http
  assets --> http
  deletion --> http
  jobs --> http
  audit --> http
  toolstatus --> http
  infra --> bootstrap
  http --> bootstrap

  frontend --> http
  worker --> bootstrap
  pyworker --> bootstrap
  jobs --> worker

  db --> sqlite
  media --> storage
  db --> storage
  jobs --> storage
  integ --> tools
  toolstatus --> tools
```

### 5.2. Правила слоёв

1. `packages/shared` не зависит ни от чего внутри проекта. `packages/contracts` и `packages/database` зависят только от `shared`.
2. `packages/media-core` и `packages/integrations` не зависят от `database`: файловые и адаптерные инварианты не должны знать про SQL.
3. Backend-модули зависят от `database`, `contracts`, `media-core`, но не друг от друга напрямую: если модулю A нужна функция модуля B, общий код выносится в один из `packages/*` либо в порт модуля B.
4. `http` знает о модулях, но не содержит доменных правил; модули не знают о Fastify.
5. `bootstrap` — единственная точка, где создаются экземпляры и связываются зависимости.
6. `apps/frontend` зависит только от `packages/contracts` и HTTP API; прямых импортов из `apps/backend` и `packages/database` нет.
7. `workers/*` зависят только от `packages/shared`, `packages/contracts` и ограниченного набора `packages/media-core`; они не импортируют `packages/database` и не знают про HTTP API.
8. `optional/remotion-renderer` не входит в root npm workspaces и не импортируется из backend: backend общается с renderer'ом только через контракт `RenderAdapter` и отдельный процесс.
9. Доменные repositories живут в backend-модулях рядом с модулем-потребителем: порт (`*-repository.ts`) и реализация поверх Drizzle (`*-repository.drizzle.ts`) — в `apps/backend/src/modules/<domain>/`. `packages/database` содержит только схему, миграции, lifecycle подключения, transaction helpers и диагностику; generic repository framework в нём не создаётся (ADR-002, ADR-052). Реализации собираются в `bootstrap`, модули получают их явно, транзакцию открывает доменный сервис и передаёт в repository явно.

### 5.3. Что запрещено архитектурой

| Запрет | Основание |
|---|---|
| Worker пишет в SQLite | ADR-002, ADR-034 |
| Worker публикует результат | ADR-043, ADR-047 |
| UI обращается к filesystem | ADR-016, `docs/ARCHITECTURE.md` §5.2 |
| Remotion входит в root workspaces | ADR-031, R-53 |
| Backend слушает не только `127.0.0.1` | ADR-030, ADR-045 |
| Микросервисное разделение | ADR-001 |
| Доменные repositories размещаются в `packages/database` | ADR-002, ADR-052 |
| Второй реестр кодов ошибок API | ADR-051 |
| Тяжёлый процесс стартует вместе с backend | ADR-012, `docs/ARCHITECTURE.md` §10.4 |

## 6. Границы взаимодействия и транзакционные правила

### 6.1. Матрица границ

| Граница | Что передаётся | Правила | Транзакционность и идемпотентность |
|---|---|---|---|
| Browser → HTTP API | HTTP-запросы под `/api/v1`, JSON, `X-Mig-Request: 1` на изменяющих методах | Host/Origin/Fetch Metadata allowlist, loopback-привязка, body limits, Zod-валидация, safe error mapper | HTTP-слой не открывает транзакцию; операция атомарна внутри одного use case; повторный `PUT` идемпотентен по состоянию ресурса |
| HTTP API → backend-модуль | Типизированный use case (один вызов на запрос) | Модуль возвращает доменный результат или доменную ошибку; HTTP-слой только маппит ошибку | Транзакция открывается в модуле и ограничивается одним use case |
| Backend-модуль → repository | Параметры запроса, без SQL | Repository не выходит за свою доменную таблицу | Транзакция передаётся явно; вложенные вызовы используют одну транзакцию |
| Backend-модуль → DB | Drizzle-запросы | `foreign_keys=ON`, WAL, `busy_timeout`; SQLite — единственный write owner | Все составные изменения одной операции — одна транзакция; условный `UPDATE` для гонок |
| Backend → worker | JSON Lines по stdin/stdout: `hello`/`hello-ack`, `run`, `cancel`, `ping` | `spawn` без shell, allowlist executable, `MIG_WORKER_TOKEN`, версия протокола, изолированный `attemptTempDir` | Backend — единственный владелец job'а и его состояния; сообщения без совпадения `attemptId`/`fencingToken` игнорируются и логируются |
| Worker → backend | `started`, `heartbeat`, `progress`, `log`, `completed`, `failed`, `cancelled` | Каждое сообщение валидируется Zod; `output` содержит только ссылки на файлы внутри `attemptTempDir` + SHA-256 | Worker не идемпотентен по определению: повторная доставка `completed` отклоняется как `ATTEMPT_NOT_PUBLISHABLE` |
| Backend → filesystem | Только относительные пути внутри storage root | Запись через temp + atomic rename; no-follow перед каждой операцией; allowlist deletable roots | Файловая операция не является частью SQL-транзакции: компенсация описана протоколами публикации и удаления |
| Backend → внешние инструменты | Через порты `packages/integrations` | Lazy probing; отсутствие инструмента даёт статус, а не падение startup | Внешний инструмент не участвует в транзакции; результат фиксируется в БД после проверок |

### 6.2. Единоличное владение публикацией

Правило «публикует только backend» реализуется как последовательность, а не как соглашение:

1. Backend получает `completed` и выполняет проверки в зафиксированном порядке (ADR-047): job существует → `attemptId` совпадает с текущей попыткой **в пределах job'а** → `fencingToken` совпадает → отмена не запрашивалась → попытка `running` и имеет `temp_dir` → job `running` → результаты внутри temp-каталога → SHA-256 совпадает → предметные проверки пройдены → финальные пути вычислены backend'ом.
2. В одной транзакции записывается durable-манифест в `job_attempts.result_manifest_json` и попытка переводится в `publishing` условным `UPDATE ... WHERE id = ? AND status = 'running' AND cancel_requested_at IS NULL`.
3. Если условный `UPDATE` изменил 0 строк — право на публикацию не получено, файлы не трогаются, код отказа `ATTEMPT_NOT_PUBLISHABLE`.
4. Пока попытка в состоянии `publishing`, новые попытки для job'а не выделяются и job не переочередивается.
5. Перемещение файлов выполняется атомарным rename в пределах одного тома; затем в одной транзакции фиксируются `jobs.status`, `jobs.output_json`, `jobs.finished_at`, `job_attempts.status`, `job_attempts.finished_at` и записи в `job_logs`/`audit_logs`.

Идемпотентность обеспечивается тем, что финальный путь выводится из `job_id` и типа job, а не задаётся worker'ом, и тем, что повторная доставка `completed` отклоняется на шаге 2.

### 6.3. Владение задачей

- `jobs` — единственный источник истины о задаче; `job_attempts` — история попыток с глобально монотонным `seq` (AUTOINCREMENT, никогда не переиспользуется).
- Текущая попытка job'а — строка с максимальным `seq` **в пределах этого job'а**. Глобальный `MAX(seq)` использовать нельзя (TC-14-18).
- `jobs.cancel_requested_at` и `job_attempts.cancel_requested_at` — единственный источник запроса отмены; отдельный `cancelToken` упразднён (ADR-043).
- Backend решает судьбу job'а: `queued` → `running` → `completed`/`failed`, `queued`/`running` → `cancelled`. Worker сообщает о состоянии, но не переводит job.

### 6.4. Транзакционные границы по операциям

| Операция | Одна транзакция | Файловая часть | Компенсация |
|---|---|---|---|
| Создание проекта | `projects` + `project_bible` + `production_settings` + `output_profiles` + `audit_logs` | каталоги создаются до commit | при ошибке commit удаляется созданный пустой каталог |
| Импорт ассета | проверка duplicate → insert `assets` → insert `audit_logs` | файл атомарно перемещён в final path до commit | при ошибке транзакции файл удаляется |
| Approval canonical version | archive-old → approve-new → audit | файлы не перемещаются | откат транзакции; порядок необратим |
| Постановка задачи | insert `jobs` (+ `job_attempts` при выделении попытки) | нет | — |
| Захват публикации | `result_manifest_json` + перевод попытки в `publishing` | нет | условный `UPDATE` — отказ без побочных эффектов |
| Фиксация публикации | `jobs` + `job_attempts` + `job_logs` + `audit_logs` | rename выполнен до commit | reconciliation после рестарта по durable-манифесту |
| Удаление ассета | `deletion_operations` + `deletion_manifest_entries` + `assets` + `audit_logs` | перемещение в карантин пофайлово | `aborted` с откатом перемещённых файлов и следом в `audit_logs` |
| Архивирование проекта | смена статуса + отмена `queued` jobs + `audit_logs` | нет | транзакция целиком откатывается |
| Восстановление из карантина | `deletion_operations` → `restoring` → `restored` + восстановление metadata | возврат файлов с предварительной сверкой SHA-256 | условный `UPDATE` — ровно один победитель гонки restore/cleanup |

### 6.5. Отказоустойчивость

| Событие | Поведение | Основание |
|---|---|---|
| Backend перезапущен, job `queued` | задача подхватывается после старта | ADR-009 |
| Backend перезапущен, job `running` | после heartbeat timeout — `queued` (если `attempt < max_attempts`) или `failed` с `WORKER_LOST` | ADR-034 |
| Backend упал до захвата публикации | job остаётся `running`, выделяется новая попытка с большим токеном, позднее сообщение отклоняется | ADR-043 |
| Backend упал после захвата публикации | попытка в `publishing`, `result_manifest_json` заполнен; startup-recovery доводит публикацию | ADR-047 |
| Backend упал после rename, до commit | сверка SHA-256 финального файла с манифестом: совпадение — job завершается идемпотентно, несовпадение — файл в карантин, job переочередивается | ADR-047 |
| Worker исчез без heartbeat | `failed` с `WORKER_LOST` либо повтор по retry policy; новый `attemptId` и больший `fencingToken` | ADR-034 |
| Незавершённая операция удаления | startup recovery продолжает её идемпотентно | ADR-042, ADR-048 |

## 7. Порядок этапов реализации

### 7.1. Общая схема этапов

```mermaid
flowchart TB
  s0["Этап 0 — Setup gate"]
  s1["Этап 1 — Workspace и toolchain base"]
  s2["Этап 2 — Data foundation"]
  s3["Этап 3 — Backend kernel"]
  s4["Этап 4 — Доменное ядро"]
  s5["Этап 5 — Job Manager и Worker Protocol"]
  s6["Этап 6 — Первый вертикальный срез"]
  s7["Этап 7 — Asset Manager и карантин"]
  s8["Этап 8 — Canonical workflow"]
  s9["Этап 9 — Integration registry и диагностика"]
  s10["Этап 10 — Полнота feature UI"]
  s11["Этап 11 — Offline, backup и release gates"]

  s0 --> s1
  s1 --> s2
  s2 --> s3
  s3 --> s4
  s4 --> s5
  s5 --> s6
  s4 --> s7
  s5 --> s7
  s6 --> s8
  s7 --> s8
  s3 --> s9
  s6 --> s10
  s8 --> s10
  s9 --> s10
  s7 --> s11
  s9 --> s11
  s10 --> s11
```

Этапы 4, 5, 7 и 9 допускают частичный параллелизм: они не пересекаются по изменяемым файлам, если один инженер выполняет их последовательно. Этап 6 — контрольная точка: он не начинается, пока этапы 4 и 5 не закрыты.

### 7.2. Этап 0. Setup gate (подэтап 1.1)

- **Цель:** получить воспроизводимый toolchain, на котором вообще возможна сборка и запуск.
- **Модули:** `scripts/setup`, корневой `package.json` только в части npm workspaces и scripts.
- **Зависимости:** нет; это предусловие всех остальных этапов.
- **Результат:** установлен Node.js `24.23.0`; зафиксированы фактические `node --version` и `npm --version` в setup-отчёте; npm cache перенесён на диск `D:` (на `C:` свободно 14,9 ГБ).
- **Критерии приёмки:**
  1. `node --version` соответствует baseline, `npm --version` зафиксирован; расхождение с baseline npm не является самостоятельной причиной обновления.
  2. Создан setup-отчёт с фактическими версиями, дисковыми бюджетами и выбранным storage root.
  3. Кэш npm не размещается на диске `C:`.
- **Обязательные тесты:** процедурный smoke-скрипт setup-отчёта; проверка `npm config get cache`.
- **Риски:** R-01 (установленный Node.js `24.11.0` ниже prerequisite Vue `>=24.12.0`), R-18 (заполнение диска `C:` кэшем npm). Меры: обновление Node.js до `24.23.0` до установки зависимостей; перенос npm cache на диск `D:`; фактические версии фиксируются в setup-отчёте, а не в коде.

### 7.3. Этап 1. Workspace и toolchain base (подэтапы 1.2, 1.14 частично)

- **Цель:** создать монорепозиторий npm workspaces с единым TypeScript base, не устанавливая Remotion.
- **Модули:** корневой `package.json`, `package-lock.json`, `tsconfig.base.json`, workspace-пакеты `packages/shared`, `packages/contracts`, `packages/media-core`, `packages/integrations`, `packages/database`, `apps/backend`, `apps/frontend`, `workers/media-worker`, `workers/python-worker`, каталог `optional/remotion-renderer` с отдельным lockfile.
- **Зависимости:** этап 0.
- **Результат:** `npm ci` воспроизводит установку; `npm run typecheck` и `npm run build` проходят на пустых пакетах; в root lockfile нет `remotion`, `@remotion/*`, `react`, `react-dom`.
- **Критерии приёмки:**
  1. `npm ci` проходит из чистого клона по lockfile.
  2. Typecheck проходит на TypeScript `6.0.3` и `vue-tsc 3.4.0` в strict-режиме с `noUncheckedIndexedAccess` и без `any`.
  3. Root lockfile и `npm ls` не содержат Remotion/React; `optional/remotion-renderer` имеет собственный lockfile и не входит в root workspaces.
  4. Каталог `storage/` существует с README и `.gitkeep`, пользовательских файлов в Git нет.
- **Обязательные тесты:** TC-03-01…TC-03-06 (root lockfile без Remotion, отдельный lockfile renderer'а, работа без renderer'а, `RENDER_ADAPTER_UNAVAILABLE`); typecheck/build smoke.
- **Риски:** R-53 (root `npm ci` снова тянет React/Remotion-зависимости), R-12 (React попадает в Vue bundle или renderer связан с UI), R-28 (версии `latest` ломают сборку), R-47 (baseline TypeScript конфликтует с supporting package). Меры: отдельный install и проверка по root lockfile и `npm ls`; dependency-boundary lint; exact pins и lockfile по ADR-017; минимальный typecheck/build smoke до основной разработки; гейт `docs/ROADMAP.md` §12.

### 7.4. Этап 2. Data foundation (подэтапы 1.3, 1.23)

- **Цель:** получить согласованную схему 22 таблиц и миграционный контур, не создавая при этом ни одной строки данных о пользователе.
- **Модули:** `packages/database` (Drizzle-схема, миграции, client, transaction helpers), `packages/shared` (enum'ы), `packages/contracts` (DTO), `scripts/migrate`, `scripts/db-seed`.
- **Зависимости:** этап 1; обязательная проверка better-sqlite3 по ADR-023.
- **Результат:** миграция `0000_foundation` создаёт полную схему; `npm run migrate` создаёт чистую БД; `npm run db:seed` идемпотентен и создаёт только проект «Мирон и Гера», Bible defaults, Production Settings defaults, строки registry интеграций и `app_settings`.
- **Критерии приёмки:**
  1. `npm run migrate` создаёт чистую схему; повторное открытие уже мигрированной БД не требует действий.
  2. `PRAGMA foreign_key_check` пуст, `PRAGMA integrity_check` возвращает `ok`.
  3. Состав таблиц, индексов и триггеров совпадает с `docs/DATABASE_SCHEMA.md` §4; nullability каждой колонки совпадает с колонкой `Null`: 236 колонок, из них 37 nullable и 199 `NOT NULL`.
  4. `job_attempts.seq` монотонно возрастает и не переиспользуется после удаления строки.
  5. Composite foreign keys отклоняют межпроектные связи; `jobs.project_id` имеет `ON DELETE NO ACTION`, удаление проекта при живых jobs отклоняется ограничением внешнего ключа.
  6. Seed не создаёт персонажей, биографии, изображений и фиктивных episode/job data.
  7. До миграции создаётся backup SQLite, и backup проверяется открытием.
- **Обязательные тесты:** TC-12-01…TC-12-08 (nullability и реестр), TC-12-09…TC-12-11 (один смысл `NULL`, отказ по внешнему ключу, порядок «открепить jobs → удалить проект»), TC-05-01…TC-05-09, TC-05-11 (межпроектные связи на уровне БД и `foreign_key_check`), TC-08-01…TC-08-08 (partial unique indexes после approval/удаления/archive), TC-01-01…TC-01-08 (partial unique index `uq_canonical_one_approved`); migration integrity suite из `docs/DATABASE_SCHEMA.md` §7.2.
- **Разделение уровней ответственности:** TC-05-01…TC-05-09 и TC-05-11 проверяют ограничение на уровне схемы и закрыты этим этапом; TC-05-10 проверяет доменный уровень (HTTP-запрос не создаёт межпроектную связь) и закрывается этапом 4. Схемные ограничения, лежащие в основе TC-04-02 и TC-15-03…TC-15-05 (`uq_output_profiles_project_role`, `chk_output_profiles_role_aspect_ratio`, `chk_production_settings_master_aspect_ratio`), реализованы и проверяются на этом этапе; доменная часть этих кейсов закрывается этапом 4. Полная матрица разбиения — `docs/TEST_SPECIFICATION.md` §26.3.
- **Риски:** R-66 (nullability трактуется по-разному), R-39 (нативная установка `better-sqlite3` под Node.js `24.23.0` на Windows не проходит), R-15 (нет совместимого Windows prebuild), R-32 (production database и seed migration смешиваются). Меры: реестр nullable-полей и автоматическая сверка; ADR-023 требует отдельной проверки установки и запуска с сохранённым отчётом до фиксации версии пакета, при неуспехе — отдельный ADR по fallback, без патчей на месте; seed выделяется в отдельную идемпотентную команду.

**Статус на 07.12.2026:** этап выполнен в границах инфраструктуры хранения; доменные CRUD-сервисы и HTTP-слой не реализовывались. Схема, миграции, lifecycle подключения, transaction helpers, диагностика и тесты созданы; `npm test` — 95/95, `npm audit` — 0. Отчёт: `docs/reports/STAGE_02_REPORT.md`, спецификация: `docs/specs/archives/010-stage-2-database-foundation.md`.

### 7.5. Этап 3. Backend kernel: composition root, perimeter, health (подэтапы 1.4, 1.18, 1.27 частично)

- **Цель:** поднять backend, который безопасно принимает запросы, и зафиксировать единый формат ошибок и структурированное логирование.
- **Модули:** `apps/backend/src/bootstrap`, `src/http` (Fastify instance, error mapper, perimeter preHandler), `src/infrastructure` (logger, clock, process runner), `modules/health`, `modules/audit`.
- **Зависимости:** этап 2.
- **Результат:** backend поднимается на `127.0.0.1`, отвечает `/api/v1/health` и `/api/v1/version`, отклоняет запросы по таблице решений perimeter'а, логирует в JSON и пишет пользовательские действия в `audit_logs`.
- **Критерии приёмки:**
  1. Bind только `127.0.0.1`; не-loopback адрес удалённого сокета → `403 REMOTE_ADDRESS_NOT_ALLOWED`.
  2. Реализована таблица решений `docs/ARCHITECTURE.md` §14.1.1 целиком и в зафиксированном порядке проверок.
  3. `Origin: null` отклоняется; запрос без `Origin`, без Fetch Metadata, с корректным `Host` и `X-Mig-Request` проходит (не-браузерный клиент).
  4. `Sec-Fetch-Mode: navigate` на изменяющем методе отклоняется — включая same-origin form POST, отправленный навигацией.
  5. Ответы об ошибках имеют единый формат §6.3; stack trace и абсолютные пути в ответе отсутствуют.
  6. `audit_logs` не содержит записей об отклонённых perimeter'ом запросах.
  7. Startup не требует сети и optional tools.
- **Обязательные тесты:** TC-16-01…TC-16-09 (уровень 1, `inject`), TC-16-14 (границы гарантий: документационная проверка и не-браузерный клиент), TC-02-01…TC-02-11 (Host/Origin/header/CORS/path traversal/откат отклонённого запроса), safe error tests.
- **Риски:** R-70 (perimeter не покрывает реальные браузерные сценарии), R-50 (cross-site POST к localhost API), R-51 (DNS rebinding), R-52 (ужесточение perimeter ломает CLI и тестовый harness), R-30 (error handler показывает stack trace или абсолютный путь). Меры: реализация уровня 1 обязательна здесь, уровень 2 (Playwright) добавляется на этапах 6, 10 и 11; результаты `inject`-тестов не выдаются как доказательство поведения браузера; safe error mapper и `requestId`-корреляция.

**Статус на 07.12.2026:** этап выполнен в границах backend-ядра. Созданы composition root (`bootstrap`, `shutdown`, `buildApp`), HTTP-слой (perimeter, error mapper, request id, JSON-логирование, CORS для доверенного dev-origin), модули health/version и audit, инфраструктурные порты clock и process runner, единый реестр кодов ошибок в `packages/contracts`. Таблица решений §14.1.1 реализована целиком и в зафиксированном порядке; bind только `127.0.0.1`; отклонённые perimeter-запросы не пишут `audit_logs`. `npm test` — 130/130, `npm run typecheck` и `npm run build` — 9/9, `npm run check:deps` — 11/11, `npm run check:sqlite` — 17/17, `npm audit` — 0 уязвимостей; runtime-прогон подтвердил health/version, отказы perimeter'а, идемпотентный shutdown и повторный запуск с сохранностью БД. Открытые вопросы для владельца, оставшиеся после этапа (version-контракт и транспортные коды ошибок — R-81; расхождение TC-02-04 с ADR-045 — R-82), закрыты 07.12.2026 решениями ADR-050, ADR-051 и ADR-045; решение по размещению repositories (R-79) закрыто ADR-052. Browser-level TC-16-10…TC-16-13 остаются на этапах 6, 10 и 11. Отчёт: `docs/reports/STAGE_03_REPORT.md`, спецификация: `docs/specs/archives/011-stage-3-backend-kernel.md`. Статус: **READY FOR STAGE 4**.

### 7.6. Этап 4. Доменное ядро: проекты, Bible, Production Settings, Output Profiles, персонажи, эпизоды, сцены (подэтапы 1.5, 1.6, 1.16, 1.19, 1.26 частично)

- **Цель:** реализовать основной CRUD домена без файловых операций, кроме каталогов проекта.
- **Модули:** `modules/projects`, `modules/episodes`, `modules/characters` (только CRUD персонажей), `modules/audit`, доменные repositories внутри этих backend-модулей: порт (`*-repository.ts`) и реализация поверх Drizzle (`*-repository.drizzle.ts`) в `apps/backend/src/modules/<domain>/`, сборка — в composition root (ADR-052).
- **Зависимости:** этап 3.
- **Результат:** работают REST-группы проектов, Bible, Production Settings, Output Profiles, персонажей, эпизодов и сцен; project archive/unarchive работает; cross-project связи отклоняются базой.
- **Критерии приёмки:**
  1. Создание проекта — одна транзакция (`projects`, `project_bible`, `production_settings`, два `output_profiles`, `audit_logs`); при ошибке commit удаляется созданный пустой каталог.
  2. Production Settings отделены от Project Bible; технические параметры производства не принимаются в Bible (Zod-схема).
  3. Master-холст `1920×1080`/`16:9` неизменяем: `409 MASTER_FORMAT_IMMUTABLE`, иное соотношение — `409 MASTER_ASPECT_RATIO_NOT_ALLOWED`; роль `master` требует `16:9`, роль `adapted` — `9:16`, иначе `409 OUTPUT_PROFILE_ASPECT_MISMATCH`.
  4. `episode_number` уникален внутри проекта и может повторяться в другом проекте.
  5. `DELETE /episodes/:episodeId` разрешён только для статуса `idea`; остальные эпизоды архивируются.
  6. `DELETE /scenes/:sceneId` отклоняется при `queued`/`running` job с `409 SCENE_DELETE_BLOCKED` и списком `blockingJobIds`; завершённые jobs сохраняются с обнулённым `scene_id`.
  7. Архивирование проекта при `running` job отклоняется с `409 PROJECT_ARCHIVE_BLOCKED`; `queued` jobs отменяются в той же транзакции; после архивирования новые jobs и изменяющие операции запрещены; `unarchive` возвращает `active` без потери данных.
  8. `PRAGMA foreign_key_check` пуст после любой комбинации операций: ограничение межпроектной целостности реализовано на уровне БД этапом 2 (TC-05-01…TC-05-09, TC-05-11), доменный уровень — API не создаёт межпроектную связь (TC-05-10) — закрывается этим этапом.
- **Обязательные тесты:** TC-10-01…TC-10-04, TC-10-09 (политика архивирования), TC-11-01…TC-11-07, TC-11-09…TC-11-11 (удаление сцены), TC-07-01…TC-07-07 (граница домена Bible), TC-15-01…TC-15-05 (master-формат и роли профилей), TC-04-01…TC-04-04, TC-04-09, TC-04-10 (профили: дефолты, одна активная роль, сверка с Production Settings, откат, recovery), TC-05-10 (межпроектная ссылка через API).
- **Границы этапа:** TC-04-05…TC-04-08 (snapshot профиля в job, влияние изменения профиля на существующие и завершённые jobs, запрет job без активного профиля нужной роли) и TC-15-06…TC-15-07 (проверка композиции адаптации и render manifest) требуют постановки render job, попытки worker'а и публикации результата, поэтому относятся к этапу 5. Реальный рендер не входит в Foundation (ADR-024, ADR-031): на этапе 5 правило проверяется fake render adapter, настоящий рендер подтверждается на этапе 4 Roadmap «Animation and Render». TC-10-05 (создание job для архивного проекта) и TC-10-08 (фоновый worker) требуют Job Manager'а и относятся к этапу 5; TC-10-06 (import assets) — к этапу 7, TC-10-06 (canonical approve) — к этапу 8, экспорт проекта из TC-10-07 — вне Foundation; TC-11-08 (перенос файлов сцены в карантин) и файловая часть TC-11-07 (файл asset'а на месте) — к этапу 7; файловая часть TC-11-06 (файл canonical version на месте) — к этапу 8. Разбиение по уровням ответственности — `docs/TEST_SPECIFICATION.md` §26.3.
- **Фикстуры jobs:** сценарии TC-10-01…TC-10-04, TC-10-09, TC-11-01…TC-11-05 создают строки `jobs` и `job_logs` напрямую в тестовой БД: Job Manager и worker появляются на этапе 5, поэтому на этом этапе проверяется доменное правило, а не протокол worker'а.
- **Риски:** R-69 (произвольный master-формат или `9:16` в роли `master`), R-61/R-62 (политика архивирования при активных jobs), R-63/R-64 (удаление сцены теряет результаты и canonical reference), R-55 (межпроектная связь проходит, потому что проверка только в service layer), R-54 (Output Profiles дублируют Production Settings), R-45 (production settings дублируются в Project Bible), R-58 (Bible снова трактуется как источник структурированных данных персонажей). Меры: проверки ролей и растра в доменном слое, а не в UI; snapshot профиля в `jobs.input_json`; сохранение audit logs при обнулении ссылок; composite foreign keys как единственный барьер межпроектных связей.

**Статус на 08.12.2026:** этап выполнен в границах доменного ядра. Реализованы модули `projects` (проект, Project Bible, Production Settings, Output Profiles), `episodes` (эпизоды и сцены), `characters` (CRUD персонажей) и узкий порт зависимостей домена от задач в `modules/jobs`; репозитории по таблице размещены в backend-модулях (порт + Drizzle-реализация, ADR-052), сборка — в `bootstrap/composition.ts`. Создание проекта — одна транзакция (`projects`, `project_bible`, `production_settings`, два `output_profiles`, `audit_logs`) с уборкой созданного каталога при ошибке commit; граница Bible проверяется Zod-схемой секции (`422 DOMAIN_VALIDATION_FAILED` со списком отклонённых полей); master-холст `1920×1080`/`16:9` неизменяем, роли профилей жёстко связаны с соотношением сторон; `episode_number` уникален внутри проекта; удаление эпизода разрешено только для статуса `idea`, удаление сцены блокируется при `queued`/`running` job со списком `blockingJobIds`; архивирование идемпотентно, `running` job блокирует его, `queued` jobs отменяются в той же транзакции, `unarchive` возвращает `active` без потери данных; межпроектная ссылка через API отклоняется `409 CROSS_PROJECT_REFERENCE`. Все 19 доменных кодов добавлены в единый реестр `packages/contracts/src/errors.ts`; таблица §6.3 `docs/ARCHITECTURE.md` синхронизирована. Добавлено 51 тест; `npm test` — 181/181 (99 root + 82 database), `npm run typecheck` и `npm run build` — 9/9, `npm run check:deps` — 11/11, `npm run check:sqlite` — 17/17, `npm audit` — 0 уязвимостей. Отчёт: `docs/reports/STAGE_04_REPORT.md`, спецификация: `docs/specs/archives/014-stage-4-backend-domain.md`. Статус: **READY FOR STAGE 5**.

### 7.7. Этап 5. Job Manager и Worker Protocol (подэтапы 1.9, 1.25)

- **Цель:** реализовать владение задачей, попытки, fencing и двухфазную публикацию результата — до появления UI.
- **Модули:** `modules/jobs`, `modules/integrations` (минимальный registry для запуска worker'а), `packages/media-core` (хеширование, безопасные пути), `workers/media-worker`, `packages/contracts` (схемы сообщений протокола).
- **Зависимости:** этапы 3 и 4.
- **Результат:** задача ставится в очередь, backend выделяет попытку, запускает worker через process runner, принимает сообщения протокола, публикует результат по протоколу ADR-047; задача `diagnostic.demo` работает без внешних инструментов.
- **Критерии приёмки:**
  1. Handshake `hello`/`hello-ack` с проверкой версии протокола; несовпадение → код выхода `2` и запись `WORKER_PROTOCOL_MISMATCH` в `job_logs`.
  2. Каждая попытка хранится в `job_attempts` с уникальным `attemptId` и глобально монотонным `seq`; текущая попытка выбирается по максимальному `seq` **в пределах job'а**.
  3. Worker получает единственный write target — изолированный `attemptTempDir`; финальный путь результата worker'у неизвестен.
  4. Backend отклоняет сообщение с несовпадающим `attemptId` или `fencingToken`: `STALE_ATTEMPT_REJECTED` / `ATTEMPT_FENCING_VIOLATION`; состояние job'а не меняется.
  5. Публикация двухфазная: durable-манифест в `job_attempts.result_manifest_json` записывается до любого rename; условный `UPDATE` в `publishing` даёт ровно одного победителя; пока попытка в `publishing`, новые попытки не выделяются.
  6. Повторная доставка того же `completed` отклоняется с `ATTEMPT_NOT_PUBLISHABLE`; попытка без `temp_dir` — `ATTEMPT_NOT_STARTED`.
  7. Heartbeat ожидается не реже одного раза в 15 s, таймаут 60 s; graceful cancellation подтверждается worker'ом, force termination переводит job в `cancelled`.
  8. Worker не пишет в SQLite: это проверяется отсутствием доступа к БД и отдельным тестом протокола.
  9. Тяжёлые типы задач (`render_scene`, `assemble_episode`, `export_video`) встроенный executor не выполняет; heavy concurrency равен 1.
- **Обязательные тесты:** TC-14-01…TC-14-18 (attempt id, fencing, изоляция temp-каталогов, отклонение позднего сообщения, отмена, повторный запуск, падение backend, атомарный захват публикации, durable-манифест, reconciliation), TC-06-01…TC-06-12 (handshake, несовместимая версия, heartbeat timeout, retry, cancel, идемпотентность, рестарт backend, запрет записи в SQLite), TC-14-10…TC-14-18 (REQ-44), TC-10-05 (новый job для архивного проекта), TC-10-08 (фоновый worker не меняет содержимое архивного проекта).
- **Риски:** R-68 (устаревший worker публикует результат), R-72 (fencing защищает только запись в БД), R-56 (worker падает или зависает, job остаётся `running` навсегда), R-57 (повторная попытка создаёт дублирующий файл или перезаписывает готовый результат), R-17 (restart приводит к duplicate job execution), R-16 (SQLite write contention при нескольких process writers), R-29 (user input попадает в shell command). Меры: условный `UPDATE` как единственный источник права публикации; durable-манифест до rename; выбор текущей попытки per-job, а не глобальным `MAX(seq)`; heartbeat timeout и retry policy; `idempotency_key` с unique index; `spawn` с массивом аргументов и `shell: false`.

### 7.8. Этап 6. Первый вертикальный срез (MVP)

Целевой сквозной сценарий: **запуск приложения → проект → эпизод → сцена (создание и редактирование) → SQLite → постановка фоновой задачи → выполнение Worker → сохранение результата → отображение в UI → корректное завершение и повторный запуск с сохранением данных.**

- **Цель:** доказать, что принятые архитектурные границы дают работающий продукт, до того как добавляются широкие домены (ассеты, канон, quarantine).
- **Модули:** минимальный `apps/frontend` (app-shell, роутер, API client, страницы проектов/эпизодов/сцен/задач), `apps/backend` (модули `projects`, `episodes`, `jobs`), `workers/media-worker` (инфраструктурная задача), `packages/contracts` (DTO для сценария).
- **Зависимости:** этапы 3, 4, 5.
- **Результат:** один документированный сценарий выполняется в UI от нажатия до отображения результата, переживает перезапуск backend и frontend, данные остаются в SQLite.
- **Критерии приёмки:** см. §8.4.
- **Обязательные тесты:** browser E2E-сценарий вертикального среза (Playwright), API-сценарий среза, restart persistence test, worker protocol test для инфраструктурной задачи, safe-error и perimeter-проверки на реальном UI-потоке.
- **Риски:** R-34 (E2E может скрыть отсутствие canonical field на backend), R-30 (пользователь видит stack trace или абсолютный путь), R-17 (restart приводит к duplicate job execution), R-56 (job остаётся `running` после падения worker'а), R-10 (потеря связи между DB metadata и filesystem file). Меры: API и module-тесты остаются source of truth, E2E — дополнительный слой; мутации обновляют состояние только после успешного ответа сервера; safe error mapper и относительные labels в dashboard; проверка связи «файл — metadata» при каждом запуске сценария.

**Статус на 08.12.2026:** этап выполнен в границах первого вертикального среза. Реализован интерфейс студии (`apps/frontend`: app-shell, роутер, типизированный API client на контрактах, страницы обзора, проектов, Bible, персонажей, эпизодов и сцен, задач и диагностики) с состояниями загрузки, пустого состояния, доменной ошибки и недоступности backend; серверные данные — из реальных API этапов 3—5, моков нет. Добавлен тип задачи `diagnostic.publish` (контракт, registry, исполнитель в `workers/media-worker`): worker пишет `publish-payload.json` и `infrastructure-report.json` (файлы, размеры, SHA-256, checksum payload), финальный путь `storage/renders/<job-id>/<basename>` считает backend (ADR-043, ADR-047), UI показывает относительную ссылку. Production-сервер один: backend отдаёт API, собранный SPA и опубликованные результаты (`/renders/*`) с одного origin; запуск — `npm run dev` в development и `npm run build && npm start` в build. Browser E2E на `@playwright/test`: сценарий среза целиком в Chromium, restart persistence на process-уровне, offline smoke при заблокированной внешней сети, browser-level perimeter TC-16-10, TC-16-11 и TC-16-12 закрыты. `npm test` — 232/232, `npm run typecheck` и `npm run build` — 9/9, `npm run check:deps` — 11/11, `npm run check:sqlite` — 17/17, `npm audit` — 0 уязвимостей, `npm run test:e2e` — 9/9. Отчёт: `docs/reports/STAGE_06_REPORT.md`, спецификация: `docs/specs/archives/016-stage-6-frontend-vertical-slice.md`. Статус: **READY FOR STAGE 7**.

### 7.9. Этап 7. Asset Manager, карантин, манифест и recovery (подэтапы 1.7, 1.17, 1.21, 1.24, 1.28)

- **Цель:** реализовать файловый домен: потоковый импорт, дубликаты, безопасное удаление через карантин с манифестом, идемпотентный recovery.
- **Модули:** `modules/assets`, новый `modules/deletion`, `packages/media-core` (канонизация путей, no-follow, манифесты), `packages/database` (`deletion_operations`, `deletion_manifest_entries`), `modules/audit`.
- **Зависимости:** этапы 2, 3, 4; блокирующий результат этапа 5 не требуется, но переиспользуются его примитивы.
- **Результат:** импорт одного и нескольких файлов, поиск и фильтры, archive, удаление через карантин с журналом операций и построчным манифестом, restore до физического удаления, идемпотентный startup recovery.
- **Критерии приёмки:**
  1. Импорт потоковый: содержимое файла не попадает в память целиком; лимиты 1 ГБ на файл и 5 ГБ на пакет применяются и настраиваются; при превышении temp-файл удаляется, ошибка содержит фактическое значение.
  2. До записи проверяются свободное место, MIME, расширение и magic bytes; SHA-256 считается по потоку.
  3. Дубликат по `checksum_sha256` обнаруживается без создания второго физического файла.
  4. Удаление одного файла создаёт операцию `scope = 'file'` с ровно одной записью манифеста; удаление каталога — `scope = 'tree'` с записью на каждый файл; для каждого файла зафиксированы индивидуальные SHA-256 и размер.
  5. Файл, не внесённый в манифест, не перемещается и не удаляется никогда; файл, используемый другой живой сущностью, блокирует удаление с `409 DELETE_TARGET_IN_USE`.
  6. Пути манифеста канонизированы: разделитель `/`, запрещены `..`, `.`, абсолютные пути, drive letter, UNC-префикс и NUL; эквивалентные формы не создают двух записей; symlink не попадает в манифест и не читается; перед каждой файловой операцией выполняется no-follow.
  7. Корень удаления проверяется по закрытому списку deletable roots: `DELETE_ROOT_NOT_ALLOWED`, `CANONICAL_DELETE_FORBIDDEN`.
  8. Несовпадение checksum и другие неповторяемые ошибки переводят операцию в `aborted` с откатом перемещённых файлов и следом в `audit_logs`; повторяемая ошибка перемещения повторяется ограниченное число раз; `FILE_IN_USE` оставляет файл в карантине и помечает операцию невосстановимой.
  9. Восстановление не перезаписывает существующий файл (`QUARANTINE_RESTORE_TARGET_EXISTS`) и проверяет checksum перед возвратом (`QUARANTINE_CHECKSUM_MISMATCH`); частично удалённый payload не восстанавливается (`QUARANTINE_RESTORE_IMPOSSIBLE`).
  10. Гонка restore/cleanup разрешается ровно одним победителем, проигравший получает `409 QUARANTINE_STATE_CHANGED`.
  11. Пока числовое значение срока хранения не подтверждено, автоочистка карантина не выполняется; UI предупреждает о неограниченном росте.
  12. Startup recovery идемпотентен и не требует вмешательства пользователя.
- **Обязательные тесты:** TC-13-01…TC-13-19 (манифест для файла и дерева, пофайловые checksum, частичный сбой, посторонние файлы, `DELETE_TARGET_IN_USE`, recovery, канонизация путей, symlink, терминальные состояния, allowlist корней, счётчики манифеста), TC-17-01…TC-17-12 (срок хранения, restore, purge, гонка, нехватка места, сбой удаления, состав `audit_logs`, политика восстановления, checksum перед возвратом), TC-09-01…TC-09-10 (quarantine и orphan-диагностика), TC-11-08 (перенос файлов сцены в карантин), файловые части TC-11-07 (файл asset'а на месте) и TC-10-06 (import assets для архивного проекта), TC-10-07 (чтение assets архивного проекта), import limit и streaming tests.
- **Риски:** R-67 (удаление каталога удаляет посторонние файлы), R-73 (неканонические пути и symlink), R-74 (операция застревает без терминального состояния), R-75 (restore перезаписывает существующий файл), R-71 (карантин без срока хранения переполняет диск), R-60 (авария при удалении файла теряет файл или оставляет невидимый orphan), R-11 (path traversal, drive/UNC/ADS или symlink escape), R-43 (импорт прерывается из-за заполнения диска), R-10 (потеря связи между DB metadata и filesystem). Меры: manifest-модель с пофайловыми checksum; канонизация и no-follow в `packages/media-core`; владелец состояния `aborted` с откатом; условный `UPDATE` для гонки; автоочистка выключена до решения владельца; free-space preflight и temp cleanup при импорте.

### 7.10. Этап 8. Canonical workflow (подэтап 1.8)

- **Цель:** реализовать неизменяемость канонических материалов и атомарный approval.
- **Модули:** `modules/characters` (canonical-часть), `packages/media-core`, `packages/database` (триггеры `trg_canonical_*`), `modules/audit`.
- **Зависимости:** этапы 4 и 7 (нужны файловые примитивы и карантин).
- **Результат:** версии canonical-материалов создаются, проходят submit → approve, архивируются и восстанавливаются; утверждённый файл неизменяем.
- **Критерии приёмки:**
  1. Обычный asset-endpoint не может изменить approved-файл.
  2. Новая canonical version не изменяет предыдущий файл.
  3. Approval выполняется в порядке archive-old → approve-new в одной транзакции; при ошибке состояние не меняется.
  4. Approval повторно проверяет checksum; partial unique index `uq_canonical_one_approved` сохраняется.
  5. Восстановление архивированной версии отклоняется с `409 CANONICAL_VERSION_SUPERSEDED`, если другая версия уже approved.
  6. Статус entity обновляется триггером в той же транзакции; в прикладном коде нет второго источника истины.
  7. Одновременно approved-версий быть не может; две approved version отклоняются на уровне БД.
- **Обязательные тесты:** TC-01-01…TC-01-08 (порядок archive-old → approve-new, отказ прежнего порядка, rollback, checksum mismatch, restore superseded), TC-12-06 (триггер согласует lifecycle-метки версии со статусом), canonical protection suite, TC-10-06 (часть с canonical approve для архивного проекта), файловая часть TC-11-06 (файл canonical version на месте).
- **Статус:** реализовано (08.12.2026). Спецификация: `docs/specs/archives/018-stage-8-canonical-workflow.md`, отчёт: `docs/reports/STAGE_08_REPORT.md`. Схема БД не менялась: использованы существующие `canonical_assets`, `canonical_asset_versions`, `assets` и триггеры `trg_canonical_*`. Версия создаётся из конкретного ассета проекта: ассет переводится в projection-строку каталога, файл копируется в canonical storage. Привязка версии к сцене (`scene_canonical_references`) и блокировка render по архивированной версии остаются за этапом 10.
- **Риски:** R-09 (canonical approved file перезаписывается обычной операцией), R-48 (approval выполняется в неверном порядке), R-49 (частичный approval оставляет entity без approved version), R-37 (каскадное удаление canonical reference раньше, чем audit фиксирует использование). Меры: единственная транзакция approval; откат на любом шаге; гейт `docs/ROADMAP.md` §12 «изменение canonical file возможно через обычный API».

### 7.11. Этап 9. Integration registry и диагностика (подэтапы 1.10, 1.17, 1.20)

- **Цель:** дать пользователю честную диагностику окружения, не ломая startup отсутствием инструментов.
- **Модули:** `packages/integrations`, `modules/integrations`, `modules/health`, `modules/audit`, `packages/database` (`voice_models`, `integrations`, `app_settings`).
- **Зависимости:** этап 3; UI-часть — этап 10.
- **Результат:** `GET /api/v1/integrations/status` возвращает статус, версию и путь (относительный label) каждого инструмента; refresh по требованию; реестр voice-моделей различает global и project scope.
- **Критерии приёмки:**
  1. Отсутствие FFmpeg, ComfyUI, OpenToonz и Piper не ломает startup и даёт статус, а не ошибку.
  2. Probing ленивый: сетевые проверки не выполняются при старте.
  3. Путь к executable настраивается пользователем; в UI показывается относительный label, а не абсолютный путь.
  4. Повторная регистрация той же voice-модели в том же scope отклоняется; одна модель в двух проектах допускается; глобальная и проектная записи с одинаковым именем сосуществуют.
  5. `RenderAdapter` доступен как контракт и тестируется fake-реализацией; при отсутствии renderer'а — `RENDER_ADAPTER_UNAVAILABLE`, а не падение.
- **Обязательные тесты:** TC-08-01…TC-08-10 (scope, сосуществование, регистронезависимость, откат регистрации, recovery), TC-03-01…TC-03-06 (работа без renderer'а), integration status и tool diagnostics tests, offline smoke.
- **Риски:** R-59 (дубликаты `voice_models` из-за `NULL` в unique index), R-04 (FFmpeg отсутствует — media jobs невозможны), R-41 (FFmpeg не найден, путь устарел или сборка не поддерживает capabilities), R-42 (используется voice-модель с неподтверждённой лицензией), R-02/R-40 (применимость Remotion Free License). Меры: lazy probing и статус вместо исключения; два partial unique index `uq_voice_models_global_identity` и `uq_voice_models_project_identity`; `MODEL_CARD` обязателен; Remotion остаётся optional до письменного подтверждения.

### 7.12. Этап 10. Полнота feature UI (подэтапы 1.11, 1.12, 1.13)

- **Цель:** довести интерфейс до полного набора маршрутов и основных пользовательских workflows.
- **Модули:** `apps/frontend/src/modules/*` (dashboard, projects, bible, characters, assets, episodes, jobs, settings), `src/shared/ui`, `src/app`.
- **Зависимости:** этапы 6, 7, 8, 9.
- **Результат:** все маршруты открываются на desktop viewport; пользователь проходит основные workflows без hardcoded content; раздел карантина показывает список операций, размер, возраст и действия «восстановить»/«очистить».
- **Критерии приёмки:**
  1. Все маршруты из `docs/ARCHITECTURE.md` §5.4 открываются; dashboard показывает текущий проект, episode count, последние изменения, jobs и tool status.
  2. У каждой формы есть loading, empty, error и disabled states; данные приходят с сервера.
  3. Production Settings и Output Profiles редактируются через собственные ресурсы; Bible не содержит технических параметров.
  4. Подтверждения: каноническая замена, удаление draft episode, удаление сцены, архивирование проекта.
  5. Интерфейс соответствует desktop baseline и имеет keyboard focus states; `prefers-reduced-motion` учитывается.
  6. UI не показывает stack trace и абсолютные пути; путь хранилища показан относительным label'ом.
  7. UI не использует навигационные form POST (иначе perimeter отклонит запрос по `Sec-Fetch-Mode: navigate`).
- **Обязательные тесты:** component-тесты форм и списков, browser E2E-маршруты (`docs/ROADMAP.md` §6.3), TC-16-13 (same-origin form POST, отправленный навигацией, отклоняется), keyboard-focus и визуальный baseline check.
- **Статус:** реализовано (09.12.2026). Спецификация: `docs/specs/archives/020-stage-10-feature-ui.md`, отчёт: `docs/reports/STAGE_10_REPORT.md`. Схема БД не менялась: использованы существующие `scene_canonical_references`, `scene_characters`, `audit_logs`, `output_profiles`, `production_settings`; миграция `0000_foundation` не редактировалась. Сцена фиксирует точную `approved`-версию канонического материала по ключу `(sceneId, characterId, role)`; render preflight проверяет актуальность привязок при постановке задачи и при её старте, отказ — `409 CANONICAL_REFERENCE_INVALID`, состояние при этом не меняется. Добавлен обзор производства `GET /api/v1/dashboard?projectId=<id>` (проект, episode count, последние изменения из `audit_logs`, jobs, tool status). Подтверждения необратимых действий вынесены в отдельный компонент `ConfirmDialog` (каноническая замена, удаление draft-эпизода, удаление сцены, архивирование проекта и профиля вывода). Browser-level TC-16-13 закрыт: навигационный same-origin form POST отклоняется с `403 CROSS_SITE_REQUEST_BLOCKED`, состояние БД не меняется, отказ фиксируется в backend log. Проверки: `npm test` — 304 pass / 0 fail / 1 skipped, `npm test --workspace @mig-studio/frontend` — 17/17, `npm run typecheck` и `npm run build` — 9/9, `npm run check:deps` — 11/11, `npm run check:sqlite` — 17/17, `npm audit` — 0 уязвимостей, `npm run test:e2e` — 14/14. Открытые вопросы владельцу (перенесены с этапа 7): срок хранения и квота карантина (ADR-046); этап Roadmap для экспорта проекта (часть TC-10-07); реальный production render (видеокодек, анимация, озвучка) — Roadmap «Animation and Render».
- **Риски:** R-34 (E2E может скрыть отсутствие canonical field на backend), R-30 (пользователь видит stack trace или абсолютный путь), R-50 (cross-site POST к localhost API), R-52 (жесткий perimeter ломает локальные инструменты), R-12 (React попадает в Vue bundle). Меры: мутация обновляет состояние после ответа сервера; все данные из API; явный выбор транспорта в API client без навигационных form POST; API и module-тесты как source of truth.

### 7.13. Этап 11. Offline, backup, license gates и release gates (подэтапы 1.15, 1.22, 1.14)

- **Цель:** закрыть Foundation целиком: acceptance criteria, offline-установка, backup, документация и гейты.
- **Модули:** `scripts/setup`, `scripts/backup`, `scripts/diagnostics`, `scripts/migrate`, `optional/remotion-renderer` (граница установки), документация `docs/`.
- **Зависимости:** все предыдущие этапы.
- **Результат:** все 53 acceptance criteria Foundation выполнимы и проверены; setup- и backup-процедуры документированы; offline smoke проходит.
- **Критерии приёмки:**
  1. Все 53 acceptance criteria `docs/ROADMAP.md` §5.3 отмечены выполненными с указанием проверки.
  2. Offline source install воспроизводится через перенесённый npm `_cacache` и `npm ci --offline`; portable single-file поставка не реализуется.
  3. Backup проходит проверку checksum: согласованная копия SQLite через backup API, `storage/projects`, `storage/assets`, `storage/renders`, manifest с checksums и версией schema; восстановление идёт в отдельный каталог и не перезаписывает рабочую студию.
  4. Root `npm ci` не устанавливает Remotion/React; renderer находится в `optional/remotion-renderer` со своим lockfile.
  5. Для каждого замечания ревью есть документированный test case; negative-сценарии и rollback покрыты.
  6. Browser-level perimeter-проверки пройдены отдельно от `inject`-тестов.
  7. Ни один гейт `docs/ROADMAP.md` §12 не нарушен.
- **Обязательные тесты:** полный acceptance matrix, offline smoke, backup checksum test, root lockfile check, browser E2E-блок безопасности, migration integrity suite, restart persistence suite.
- **Статус:** реализовано (10.12.2026). Спецификация: `docs/specs/archives/021-stage-11-offline-backup-release.md`, отчёт: `docs/reports/STAGE_11_REPORT.md`. Схема БД не менялась, применённые миграции не редактировались; механизмы Stage 1–10 не дублировались. Production backup (`scripts/backup.mjs`) — согласованная копия SQLite через SQLite backup API (`packages/database/src/connection/backup-database.ts`) с `integrity_check`, каталоги `storage/projects`, `storage/assets`, `storage/renders` и `manifest.json` формата `mig-studio-backup-v1` (SHA-256, размер, версия схемы); каталог backup обязан находиться вне рабочего storage root. Restore (`scripts/restore.mjs`) идёт только в новый/пустой каталог, сверяет SHA-256 каждого файла до и после копирования и никогда не перезаписывает рабочую студию; `scripts/verify-backup.mjs` проверяет backup read-only. Offline-установка — source + заранее подготовленный npm `_cacache` + `npm ci --offline`; portable single-file поставка не реализуется, root `npm ci` не ставит Remotion/React, renderer изолирован в `optional/remotion-renderer` со своим lockfile; блокирующий гейт `npm run check:offline` (`scripts/check-offline-install.mjs`) проверяет предусловия офлайн-установки. Диагностика (`scripts/diagnostics.mjs`) и setup-отчёт (`scripts/setup.mjs`) ничего не изменяют; семантика `GET /api/v1/diagnostics/storage` не менялась — canonical и manifests не считаются orphan-файлами (закреплено тестом Stage 8). Добавлена приёмочная проверка resource guard'а и heavy concurrency (`tests/stage11-resource-guard.test.mjs`), закрывающая критерий 20 §5.3. Проверки: `npm test` — 311 pass / 0 fail / 1 skipped (312), `npm test --workspace @mig-studio/frontend` — 17/17, `npm run typecheck` и `npm run build` — 9/9, `npm run check:deps` — 11/11, `npm run check:sqlite` — 17/17, `npm run check:offline` — 6/6, `npm audit` — 0 уязвимостей, `npm run test:e2e` (порты 3231/4341) — 14/14. Открытые вопросы владельцу: штатное размещение production backup и ротация копий; вхождение `storage/quarantine` в периодический backup; срок хранения и квота карантина (ADR-046); подтверждение offline-поставки «source + `_cacache` + `npm ci --offline`» без portable single-file.
- **Риски:** R-25 (backup копированием активного WAL-файла даёт неконсистентный snapshot), R-19 (низкое место на `D:` блокирует renders и backup), R-53 (root `npm ci` снова тянет React/Remotion), R-46 (пользовательские данные размещаются внутри каталога установки), R-65 (замечание ревью считается закрытым без проверяемого test case), R-70 (неполное покрытие perimeter'а), R-27 (lockfile включает пакет с нежелательной лицензией). Меры: отдельные скрипты setup/backup с сохранёнными отчётами и manifest checksums; backup target вне рабочего диска; проверка состава root lockfile; storage root вне install dir; гейты как блокирующие условия закрытия этапа.

### 7.14. Этап 12: First Episode Pipeline — реальный производственный срез

- **Цель:** превратить студию из набора доменных CRUD в производственный инструмент: сцена описывается композицией, реплики получают локальный голос, а задача `render_scene` собирает настоящий MP4 1920×1080 (16:9) со звуком.
- **Модули:** `apps/backend/src/modules/production` (композиция, локальный TTS, снимок рендера, маршруты), `packages/contracts/src/production.ts`, `packages/media-core/src/external-tools.ts` (поиск FFmpeg/Piper, резолвер модели голоса), `workers/media-worker/src/render-scene.ts` (сборка кадра), `apps/frontend/src/modules/episodes/SceneComposer.vue` (блок «Постановка сцены»), `apps/backend/src/http/file-response.ts` (отдача файлов с HTTP Range).
- **Зависимости:** все предыдущие этапы; Asset Manager и Canonical Workflow остаются единственным источником материалов, Job Manager и Worker Protocol — единственным способом исполнения тяжёлой работы.
- **Результат:** сквозной путь «проект → эпизод → сцена → композиция → локальный голос → задача `render_scene` → FFmpeg → проверяемый MP4 → просмотр и скачивание в интерфейсе».
- **Критерии приёмки:**
  1. На выходе рендера — настоящий MP4: H.264 (`libx264`), `yuv420p`, AAC, `+faststart`, растр 1920×1080, 16:9; проверка через `ffprobe` (разрешение, видеопоток, аудиопоток, длительность).
  2. Сцена содержит изображение, анимацию и звук: кадры с анимацией отличаются (проверяется сравнением извлечённых кадров), аудиодорожка присутствует в итоговом файле.
  3. Голос локальный: Piper (Python, затем CLI) или системный SAPI; при недоступности движков — честный отказ `TTS_ENGINE_UNAVAILABLE`, альтернатива — ручной импорт аудио через Asset Manager. Фиктивных аудиофайлов не создаётся.
  4. Материалы берутся только из Asset Manager и Canonical Workflow, по точным `approved`-версиям; слой персонажа требует ровно один источник.
  5. Клиент не может подменить снимок production render: публичный `POST /jobs` с зарезервированными production-ключами отклоняется, а ключ `composition` защищён от общего `PATCH /scenes/:sceneId`.
  6. Пути материалов лежат внутри storage root; проверка выполняется backend'ом и повторно worker'ом (ADR-048), safe area профиля проверяется до публикации (ADR-044).
  7. Повторный рендер создаёт новый результат и не портит предыдущий; результат отдаётся с поддержкой HTTP Range.
  8. Integration Registry отражает фактическую доступность инструментов; отсутствие FFmpeg не ломает студию, а отклоняет постановку рендера кодом `RENDER_ENGINE_UNAVAILABLE`.
  9. Тяжёлые задачи выполняются последовательно, resource guard продолжает действовать; пороги настраиваются окружением (`MIG_MIN_FREE_DISK_BYTES`, `MIG_MIN_FREE_MEMORY_BYTES`).
- **Обязательные тесты:** `tests/stage12-composition.test.mjs` (контракт и доменные отказы композиции), `tests/stage12-production-pipeline.test.mjs` (реальный MP4, анимация, Range, повторный рендер, локальный синтез), `tests/e2e/production.spec.ts` (браузерный маршрут постановки и рендера).
- **Статус:** реализовано (10.12.2026). Спецификация: `docs/specs/archives/022-stage-12-first-episode-pipeline.md`, отчёт: `docs/reports/STAGE_12_REPORT.md`. Схема БД не менялась: композиция хранится в `scenes.metadata_json` под зарезервированным ключом `composition`, доступ скрыт за портом `CompositionRepository`. Производственный payload не принимается публичным `POST /jobs`; внутренний `enqueueProductionRender` доступен только модулю `production`. Реестр кодов вырос на шесть кодов: `SCENE_COMPOSITION_INVALID` 422, `TTS_ENGINE_UNAVAILABLE` 409, `TTS_GENERATION_FAILED` 500, `RENDER_ENGINE_UNAVAILABLE` 409, `RENDER_SCENE_EMPTY` 422, `RENDER_SCENE_FAILED` 500. Remotion остаётся неподключённым опциональным адаптером. Открытые вопросы владельцу: размещение FFmpeg и voice-моделей в штатной поставке (сейчас — `tools/`, не в репозитории); политика распространения голосовых моделей; нужен ли отдельный адаптер `assemble_episode` на текущем стеке FFmpeg или сборка эпизода остаётся в Roadmap «Animation and Render».
- **Риски:** R-03 (состав сборки FFmpeg и лицензия), R-19 (свободное место на диске под рендер), R-25 (несогласованный snapshot), R-84 (испорченный PNG/WAV приводит к зависанию кодировщика), R-85 (русские модели Piper не работают через CLI), R-86 (озвучка SAPI зависит от установленных системных голосов), R-87 (двухфазная публикация требует проверки результата до rename). Меры: проверка magic bytes при импорте, проверка готового файла `ffprobe` до переименования, честная диагностика движков, последовательное выполнение тяжёлых задач.

## 8. Первый вертикальный срез (MVP)

### 8.1. Назначение среза

Срез — это минимальный, но полностью работающий продукт: одна пользовательская операция проходит через все слои системы и переживает перезапуск. Цель среза — не «показать прогресс», а доказать, что принятые границы (frontend → HTTP → backend → SQLite → worker → filesystem → backend → UI) дают работающий результат до того, как добавляются широкие домены.

### 8.2. Сквозной сценарий

**Запуск приложения → проект → эпизод → сцена (создание и редактирование) → SQLite → постановка фоновой задачи → выполнение Worker → сохранение результата → отображение в UI → корректное завершение и повторный запуск с сохранением данных.**

### 8.3. Роль фоновой задачи

Задача проверяет инфраструктуру публикации, а не медиа-конвейер:

- worker получает изолированный `attemptTempDir` и записывает в него детерминированный отчёт о проверке инфраструктуры: перечень созданных файлов, их размеры, SHA-256 каждого файла и контрольную сумму payload;
- worker не генерирует изображения, анимацию и озвучку, не требует FFmpeg, Remotion, ComfyUI или Piper и не обращается к сети;
- worker сообщает `completed` со ссылками на файлы **внутри** `attemptTempDir` и их SHA-256; финальный путь worker не задаёт;
- backend проверяет checksum, вычисляет финальный путь из `job_id` и типа job, записывает durable-манифест, выполняет rename и фиксирует результат в БД.

Тип задачи называется `diagnostic.publish` — по аналогии с `diagnostic.demo` из `docs/ARCHITECTURE.md` §10.3. **РЕШЕНО на этапе 6:** имя типа зафиксировано в `packages/shared/src/enums.ts`, контракте `packages/contracts/src/jobs.ts` и registry worker'а; набор проверяемых инвариантов не выходит за рамки ADR-034, ADR-043 и ADR-047.

### 8.4. Шаги сценария и ожидаемые состояния

| # | Шаг | Действие | Ожидаемое состояние БД и хранилища |
|---:|---|---|---|
| 1 | Старт | Backend поднимается на `127.0.0.1`, применяет миграции, выполняет startup recovery | Схема соответствует `docs/DATABASE_SCHEMA.md` §4; незавершённых deletion operations нет |
| 2 | Проект | Пользователь создаёт проект через UI | Одна транзакция: `projects`, `project_bible`, `production_settings`, два `output_profiles`, `audit_logs`; каталог проекта создан |
| 3 | Эпизод | Пользователь создаёт эпизод в проекте | `episodes` содержит строку с уникальным внутри проекта `episode_number`; `audit_logs` содержит запись |
| 4 | Сцена | Пользователь создаёт сцену и редактирует её | `scenes` содержит связанную строку; повторная правка создаёт новую `updated_at`; значения в UI совпадают с БД |
| 5 | Постановка задачи | Пользователь отправляет сцену в обработку | `jobs` содержит строку `queued`; `job_attempts` — строку попытки с `assigned`/`running`, монотонным `seq` и `attemptId`; worker запущен с изолированным `attemptTempDir` |
| 6 | Handshake | Worker представляется `hello`, backend отвечает `hello-ack` | `job_logs` содержит запись handshake; несовпадение версии протокола дало бы `WORKER_PROTOCOL_MISMATCH` |
| 7 | Работа | Worker пишет отчёт в `attemptTempDir` и отправляет `started`, `heartbeat`, `progress` | `job_logs` содержит упорядоченные записи; `jobs.progress` в диапазоне 0…100; в `storage/temp` появился только каталог текущей попытки |
| 8 | Завершение | Worker отправляет `completed` с относительными путями и SHA-256 | Сообщение принято; попытка переведена в `publishing`; `job_attempts.result_manifest_json` заполнен **до** rename |
| 9 | Публикация | Backend проверяет fencing, checksum, вычисляет финальный путь, выполняет rename, фиксирует результат | `jobs.status = 'completed'`, `jobs.output_json` заполнен, `jobs.finished_at` установлен; `job_attempts.status = 'succeeded'`; файл существует по вычисленному backend'ом пути |
| 10 | Отображение | UI показывает задачу, статус, прогресс и результат | UI читает фактическое состояние из API; показывается ссылка на результат, а не абсолютный путь |
| 11 | Завершение работы | Пользователь закрывает приложение | Процессы завершаются корректно: активные задачи не остаются в состоянии `running` без процесса; логи завершены без потери |
| 12 | Повторный запуск | Backend и frontend запускаются снова | Проект, эпизод, сцена, задача и её результат присутствуют; `job_attempts` содержит ту же попытку; новый запуск не создаёт дублирующего выполнения и не перезаписывает готовый результат |

### 8.5. Диаграмма последовательности

```mermaid
sequenceDiagram
  actor U as Пользователь
  participant UI as Frontend
  participant API as Backend HTTP
  participant SVC as Backend модули
  participant JOB as Job Manager
  participant DB as SQLite
  participant W as Worker процесс
  participant FS as Storage

  U->>UI: создать проект, эпизод, сцену
  UI->>API: POST /api/v1/projects, episodes, scenes
  API->>SVC: вызов use case
  SVC->>DB: одна транзакция
  DB-->>SVC: id и данные сущностей
  SVC-->>API: DTO
  API-->>UI: 200 и DTO
  UI-->>U: форма обновлена из ответа сервера

  U->>UI: отправить сцену в обработку
  UI->>API: POST /api/v1/jobs
  API->>JOB: enqueue
  JOB->>DB: insert jobs и job_attempts
  JOB->>FS: создать attemptTempDir попытки
  JOB->>W: spawn и hello-ack
  W-->>JOB: started
  W->>FS: запись отчёта в attemptTempDir
  W-->>JOB: heartbeat и progress
  W-->>JOB: completed с путями и SHA-256

  JOB->>DB: проверки fencing и checksum
  JOB->>DB: запись result_manifest_json и publishing
  JOB->>FS: rename в вычисленный backend путь
  JOB->>DB: фиксация completed, output_json, audit
  JOB-->>API: job с результатом
  API-->>UI: DTO задачи
  UI-->>U: статус completed и ссылка на результат

  U->>UI: закрыть и открыть приложение снова
  UI->>API: GET /api/v1/jobs
  API->>DB: чтение jobs, job_attempts, audit_logs
  DB-->>API: сохранённые данные
  API-->>UI: DTO без потерь
  UI-->>U: прежние данные и результат на месте
```

### 8.6. Критерии приёмки среза

1. Сценарий выполняется в UI без вмешательства разработчика и без ручных SQL-запросов.
2. Backend и frontend запускаются одной документированной командой в development и одним production server в build.
3. Worker-задача не требует внешних сервисов, сети и optional tools; её результат — реальный файл с проверяемым SHA-256, а не имитация.
4. Ни один путь результата не приходит от worker'а: финальный путь вычислен backend'ом.
5. Позднее сообщение от устаревшей попытки не меняет состояние job'а и не публикует файл.
6. Повторный запуск не создаёт дублирующего выполнения и не перезаписывает готовый результат.
7. UI не показывает stack trace и абсолютные пути; ошибки отображаются в едином формате.
8. Проверка проходит при отключённой сети.

### 8.7. Обязательные тесты среза

| Уровень | Что проверяется | Связь |
|---|---|---|
| Module | use case проекта, эпизода и сцены; enqueue и capture публикации | REQ-02, REQ-04, REQ-07, REQ-08 |
| Repository | `jobs`, `job_attempts`, `job_logs`; монотонность `seq`; per-job выбор текущей попытки | REQ-40, REQ-44, TC-14-18 |
| API | полный REST-путь среза через `inject`; формат ошибок | REQ-12, REQ-28 |
| Worker protocol | handshake, `started`, `heartbeat`, `completed`, отклонение позднего сообщения | REQ-32, TC-06-01…TC-06-12, TC-14-01…TC-14-18 |
| Filesystem | файл существует по вычисленному пути; checksum совпадает; в `attemptTempDir` остались только файлы своей попытки | REQ-13, TC-14-03, TC-14-04, TC-14-12 |
| Browser E2E | сценарий целиком в Chromium, включая перезапуск и отображение результата | REQ-17 |
| Security | perimeter на реальных запросах UI: `Host`, `Origin`, `X-Mig-Request`, `Sec-Fetch-Mode` | REQ-28, REQ-42, TC-16-01…TC-16-13 |
| Offline smoke | сценарий при заблокированной внешней сети | REQ-01, REQ-14 |

### 8.8. Что срез не проверяет

Срез не покрывает имипорт, канонические workflow, карантин, голосовые модели, адаптеры внешних инструментов и рендер. Это осознанно: эти домены добавляются на этапах 7–9, а уже принятые границы не меняются. Срез также не является заменой полному набору test cases `docs/TEST_SPECIFICATION.md`: он проверяет сквозной путь, а инварианты проверяются узкими тестами.

## 9. План миграций

### 9.1. Форма миграций

Схема создаётся **одной целостной миграцией** `0000_foundation`, включающей все 22 таблицы, индексы, checks, foreign keys и triggers. Это не выбор этого плана, а принятое решение `docs/DATABASE_SCHEMA.md` §7.1: «Расхождение между описанной и фактической схемой недопустимо», состав схемы проверяется миграционным тестом.

Уточнение 12.12.2026 (этап 14 «Character Production Profile», ADR-060): базовая миграция `0000_foundation` не редактировалась — её хеш фиксируется в `__drizzle_migrations`, поэтому изменение схемы оформлено отдельной миграцией `0001_character_production_profile` (+3 таблицы, +21 колонка). Уточнение 12.12.2026 (этап 15 «Animation Library and Multi-Layer Render», ADR-061): анимационная библиотека добавлена отдельной миграцией `0002_animation_clips` (+1 таблица, +14 колонок, пересборка `audit_logs` под `entity_type = 'animation_clip'`); ранее применённые миграции не редактировались. Уточнение 12.12.2026 (этап 16 «Script and Storyboard», ADR-062): сценарий, строки сценария и локации добавлены отдельной миграцией `0003_script_storyboard` (+3 таблицы, +5 колонок `scenes`, пересборка `scenes` и `audit_logs` под `entity_type = 'location' | 'episode_script'`); пересборка выполняется с отключённым `PRAGMA foreign_keys` вне транзакции, иначе неявный `DELETE FROM` при `DROP TABLE` стёр бы строки зависимых таблиц, а после миграции выполняется `PRAGMA foreign_key_check`. Уточнение 12.12.2026 (этап 17 «Episode Assembly and Timeline», ADR-063): переходы монтажа и аудиодорожки эпизода добавлены отдельной миграцией `0004_episode_assembly` (+2 таблицы, +18 колонок); таймлайн не хранится, поэтому отдельной таблицы «кадр монтажа» не появилось. Уточнение 12.12.2026 (этап 18 «QC and Incremental Render», ADR-064): миграций для этапа нет — кэш рендеров и отчёт контроля качества являются производными моделями, а отпечаток кадра вычисляется из снимка в `jobs.input_json` завершённой задачи `render_scene`. Новых таблиц не добавлено, `schemaVersion` остался `0004_episode_assembly`. Уточнение 12.12.2026 (этап 19 «ComfyUI Local Image Generation», ADR-065): реестр моделей генерации добавлен отдельной миграцией `0005_generation_models` (+1 таблица, +12 колонок, пересборка `audit_logs` под `entity_type = 'generation_model'`); ранее применённые миграции не редактировались. Итоговая схема — 32 таблицы, 336 колонок (54 nullable, 282 `NOT NULL`), 92 индекса, 53 внешних ключа, 9 триггеров; `schemaVersion` равен `0005_generation_models`. Правило «одна миграция на Foundation» относится к этапу 2 и не запрещает отдельную миграцию для новой доменной сущности.

Следствие: порядок внедрения **таблиц** в разные миграции не разбивается. Вместо этого разделены две вещи:

- **порядок создания объектов внутри `0000_foundation`** — по зависимостям внешних ключей (раздел 9.2);
- **порядок подключения доменов к уже созданной схеме** — по этапам реализации (раздел 7). Схема существует целиком с этапа 2, домены подключаются постепенно; новых миграций на это не требуется.

### 9.2. Порядок создания объектов внутри `0000_foundation`

Порядок выводится из графа внешних ключей `docs/DATABASE_SCHEMA.md` §3 и не влияет на итоговую схему, но делает миграцию читаемой и упрощает откат.

| Группа | Объекты | Почему в этом порядке |
|---:|---|---|
| 1 | `app_settings`, `integrations` | не имеют входящих FK; `app_settings` хранит `quarantine_policy` |
| 2 | `projects` | корень иерархии |
| 3 | `project_bible`, `production_settings` | единственные FK на `projects` |
| 4 | `output_profiles` | FK на `projects`; unique-индекс `uq_output_profiles_project_role` |
| 5 | `characters` | FK на `projects`; unique-индексы `uq_characters_project_name` и `uq_characters_project_id` |
| 6 | `canonical_assets` | FK на `projects` и `characters` |
| 7 | `canonical_asset_versions` | FK на `canonical_assets`; partial unique index `uq_canonical_one_approved`; триггеры `trg_canonical_*` создаются здесь же |
| 8 | `assets` | FK на `projects`; unique-индекс `uq_assets_project_checksum` |
| 9 | `episodes` | FK на `projects`; unique-индекс `uq_episodes_project_number` |
| 10 | `scenes` | FK на `projects` и `episodes`; unique-индекс `uq_scenes_project_id` |
| 11 | `scene_characters`, `scene_assets`, `scene_canonical_references` | составные FK на `scenes`, `characters`, `assets`, `canonical_asset_versions` |
| 12 | `voice_models` | FK на `projects` опционален; два partial unique index `uq_voice_models_global_identity` и `uq_voice_models_project_identity` |
| 13 | `jobs` | FK на `projects`, `episodes`, `scenes`; `jobs.project_id` — `ON DELETE NO ACTION` |
| 14 | `job_attempts` | FK на `jobs`; `seq INTEGER PRIMARY KEY AUTOINCREMENT`; индексы выборки текущей попытки |
| 15 | `job_logs` | FK на `jobs` с `ON DELETE CASCADE` |
| 16 | `audit_logs` | FK на `projects`; переживает удаление проекта |
| 17 | `deletion_operations` | FK на `projects` опционален; журнал операций удаления |
| 18 | `deletion_manifest_entries` | FK на `deletion_operations` с каскадом; unique-индекс по `(operation_id, relative_path)` |

Порядок таблиц в итоговой схеме не является контрактом: контрактом является набор объектов, а не их позиция в файле миграции.

### 9.3. Правила Drizzle

1. Схема описывается в `packages/database` единственным источником правды; миграции генерируются из неё и коммитятся в репозиторий.
2. Миграция применяется последовательно; применённые миграции фиксируются в metadata-таблице Drizzle.
3. `foreign_keys = ON`, `busy_timeout` и WAL mode задаются при каждом открытии соединения, а не только при миграции.
4. Все foreign keys объявляются с явным `ON DELETE` и `ON UPDATE` поведением; поведение `MATCH SIMPLE` фиксируется явно для составных FK.
5. Partial unique indexes создаются как `UNIQUE INDEX ... WHERE ...`, а не как вычисляемое условие в прикладном коде.
6. Триггеры канонических версий создаются в миграции и проверяются тестом, а не воспроизводятся в repository.
7. Значения `NULL` в DDL выводятся из колонки `Null` документа `docs/DATABASE_SCHEMA.md`; доменная необязательность выражается пустым значением, а не `NULL` (ADR-041).
8. Ни одна миграция не удаляет столбцы в том же релизе: destructive change проходит через expand/migrate/contract.
9. Seed не является миграцией и выполняется отдельной идемпотентной командой после миграций.

### 9.4. Стратегия миграций

| Миграция | Когда | Содержимое |
|---|---|---|
| `0000_foundation` | этап 2 | все 22 таблицы, indexes, checks, foreign keys, triggers |
| `0001_character_production_profile` | этап 14 | производственный профиль персонажа: 3 таблицы, indexes, checks, composite foreign keys (ADR-060) |
| `0002_animation_clips` | этап 15 | библиотека анимационных клипов: 1 таблица, partial unique indexes, пересборка `audit_logs` под `entity_type = 'animation_clip'` (ADR-061) |
| `0003_script_storyboard` | этап 16 | сценарий эпизода, строки сценария и локации: 3 таблицы, 5 колонок `scenes`, partial unique indexes, composite foreign keys, пересборка `scenes` и `audit_logs` под `entity_type = 'location' | 'episode_script'` (ADR-062) |
| `0004_episode_assembly` | этап 17 | монтаж эпизода: переходы между кадрами и аудиодорожки, 2 таблицы, partial unique indexes, composite foreign keys (ADR-063) |
| `0005_generation_models` | этап 19 | реестр моделей локальной генерации изображений: 1 таблица, 2 partial unique indexes, пересборка `audit_logs` под `entity_type = 'generation_model'` (ADR-065) |
| `0006_storage_refs` | только при необходимости | нормализация представления путей, если появится обоснованная потребность; до этого — не создаётся |
| `0007_indexes` | после профилирования | дополнительные FTS/performance indexes; FTS5 отложен решением `docs/ROADMAP.md` §11 |

Правила применения:

- перед production-миграцией создаётся backup SQLite, и backup проверяется открытием;
- миграция применяется на копии проверочной БД до применения к рабочей;
- откат на чистой БД проверяется тестовым набором (rollback fixture);
- сохранность данных при upgrade с предыдущей версии схемы проверяется отдельным тестом;
- миграции, удаляющие данные, требуют отдельного ADR и не входят в Foundation.

### 9.5. Проверки целостности

Обязательный набор проверок миграционного теста (`docs/DATABASE_SCHEMA.md` §7.2):

1. применение всех миграций к пустой БД;
2. повторное открытие уже мигрированной БД без действий;
3. `PRAGMA foreign_key_check` возвращает пустой результат;
4. `PRAGMA integrity_check` возвращает `ok`;
5. rollback test fixture на чистой БД;
6. сохранность данных при upgrade с предыдущей schema version;
7. seed идемпотентен;
8. состав таблиц, индексов и триггеров совпадает с разделом 4 `docs/DATABASE_SCHEMA.md`;
9. nullability каждой колонки совпадает с колонкой `Null`: 336 колонок, 54 nullable, 282 `NOT NULL`; каждый пункт реестра 2.5.1 выражает ровно один смысл `NULL`;
10. `job_attempts.seq` монотонно возрастает и не переиспользуется после удаления строки;
11. манифест операции удаления содержит ровно одну запись при `scope = 'file'` и непустой набор при `scope = 'tree'`;
12. composite foreign keys отклоняют связи между сущностями разных проектов (TC-05-01…TC-05-09, TC-05-11; доменный уровень TC-05-10 закрывается этапом 4 — `docs/TEST_SPECIFICATION.md` §26.3);
13. partial unique indexes сохраняют инварианты после каждого сценария approval, удаления и archive (TC-01-01…TC-01-08, TC-08-01…TC-08-08, TC-10-01…TC-10-09, TC-11-01…TC-11-11); сценарии TC-10-xx и TC-11-xx проверяются здесь на уровне схемы, доменные уровни распределены по этапам в `docs/TEST_SPECIFICATION.md` §26.3;
14. удаление проекта при job с непустым `episode_id`/`scene_id` отклоняется ограничениями БД (`NO ACTION` плюс CHECK), а не падает с `CHECK constraint failed` (ADR-049, TC-12-10);
15. durable-манифест публикации сохраняется в `job_attempts.result_manifest_json` до перемещения файлов, а состояние `publishing` выдаёт право на публикацию только одной попытке (ADR-047, TC-14-10…TC-14-18);
16. финальный путь результата вычисляется backend'ом из `job_id`; worker не может его задать (ADR-047, TC-14-12);
17. пути манифеста канонизированы: эквивалентные пути не создают двух записей, symlink не попадает в манифест (ADR-048, TC-13-10…TC-13-12);
18. состояние `aborted` не остаётся в таблице операций: откат возвращает перемещённые файлы, след остаётся в `audit_logs` (ADR-048, TC-13-15).

### 9.6. Тесты FK, nullable, удаления и восстановления

| Группа | Тесты | Что доказывает |
|---|---|---|
| FK | TC-05-01…TC-05-09, TC-05-11, TC-12-10, TC-12-11 | межпроектные связи отклоняются базой; удаление проекта отклоняется по внешнему ключу; порядок «открепить jobs → удалить проект» соблюдён. Доменный уровень TC-05-10 — этап 4 |
| Nullable | TC-12-01…TC-12-08, TC-12-09 | одно значение nullability на поле; реестр совпадает с фактической схемой; смысл `NULL` объяснён |
| Удаление | TC-13-01…TC-13-09, TC-13-13…TC-13-17, TC-09-01…TC-09-10 | манифест ограничивает удаление; посторонние и занятые файлы не удаляются; `aborted` имеет владельца |
| Восстановление | TC-13-08, TC-13-09, TC-13-18, TC-17-02, TC-17-04, TC-17-06…TC-17-09 | startup recovery идемпотентен; restore и purge конкурируют корректно; след в `audit_logs` сохраняется |
| Публикация | TC-14-10…TC-14-18 | захват публикации атомарен; durable-манифест до rename; reconciliation после рестарта опирается на манифест |

### 9.7. Тестовые данные

- Seed создаёт только проект «Мирон и Гера», Bible defaults, Production Settings defaults, строки registry интеграций и `app_settings` — без персонажей, биографии, изображений и фиктивных episode/job data.
- Фактические тестовые фикстуры (проекты, эпизоды, сцены, ассеты) создаются в изолированных временных каталогах и временных БД, а не в рабочей студии.
- Каждый тест, работающий с файловой системой, получает отдельный временный storage root; проверки путей выполняются относительно него.
- Проверка symlink требует прав создания символических ссылок: в среде без таких прав тест помечается как недоступный и **не** считается пройденным; отсутствие проверки фиксируется явно, а не подменяется «зелёной» отметкой.
- Данные для проверки потокового импорта создаются генератором фиксированного размера; файл объёмом 1 ГБ не хранится в репозитории.

### 9.8. Чего этот план не делает

План не создаёт ни одной миграции, SQL-файла, DDL-фрагмента или конфигурации Drizzle. Файлы миграций появятся на этапе 2 как результат реализации, а не как часть планирования.

## 10. Тестовая стратегия

### 10.1. Принципы

1. E2E не является единственным источником проверки business rules: критические инварианты canonical и filesystem проверяются быстрыми unit и module-тестами.
2. API и module-тесты — source of truth; E2E — дополнительный слой (R-34).
3. Уровень 1 (unit/integration через `Fastify.inject`) и уровень 2 (browser-level, Playwright) разделяются и не подменяют друг друга (ADR-045).
4. Документированные test cases `docs/TEST_SPECIFICATION.md` — источник ожидаемого поведения; реализация ссылается на них, а не дублирует текст.
5. Каждый этап закрывается только при прохождении всех тестов, отнесённых к нему в разделе 10.6; разделение кейсов по уровням ответственности приведено в `docs/TEST_SPECIFICATION.md` §26.3.
6. Тест, который не может быть выполнен в среде (например, symlink без прав), помечается недоступным и не считается пройденным.

### 10.2. Категории тестов

| Категория | Инструмент | Область | Обязательно для среза |
|---|---|---|---|
| Unit | Vitest | value objects, path validation, state transitions, checksum, serializers | да |
| Repository | Vitest + временная SQLite | queries, constraints, migrations, cascades | да |
| API | Fastify `inject` + Vitest | validation, status codes, error format, policies | да |
| Module | Vitest | project, episode, asset, canonical, job workflows | да |
| Frontend unit/component | Vitest + Vue Test Utils | composables, формы, состояния, route rendering | да |
| Contract | TypeScript + Zod | совместимость DTO frontend/backend | да |
| Integration | Node test runner / Vitest | реальная временная filesystem + SQLite + процесс worker'а | да |
| Worker protocol | Vitest + реальный процесс worker'а | handshake, сообщения, fencing, отмена, heartbeat | да |
| Filesystem | Vitest + temp dirs | temp+rename, no-follow, symlink, path traversal, манифест | да |
| Security | Vitest (уровень 1) + Playwright (уровень 2) | perimeter, safe errors, path traversal, лимиты импорта | да |
| Frontend E2E | Playwright | критические пользовательские пути в Chromium | да |
| Offline smoke | скрипт test harness | блокировка внешней сети и проверка основных операций | да |
| Performance | custom benchmark | SQLite query, asset search, startup memory | нет — этап Production Content и далее |

### 10.3. Разделение «сейчас» и «позже»

**Обязательно для первого вертикального среза (этап 6):**

- unit-тесты путей, checksum и переходов состояний;
- repository-тесты `jobs`, `job_attempts`, `job_logs` и выбор текущей попытки;
- API-тесты полного пути среза и единого формата ошибок;
- worker protocol тесты на реальном процессе: handshake, `started`, `heartbeat`, `completed`, отклонение позднего сообщения;
- filesystem-тесты: запись в `attemptTempDir`, atomic rename, вычисленный backend'ом финальный путь, сверка checksum;
- security-тесты уровня 1 по таблице решений perimeter'а;
- browser E2E среза и restart persistence;
- offline smoke.

**Обязательно для Foundation, но вне среза (этапы 7–11):**

- карантин, манифест удаления, recovery, restore и purge;
- canonical workflow и его rollback;
- импорт: потоковость, лимиты, дубликаты, MIME/magic bytes, path traversal;
- межпроектная ссылочная целостность и полный миграционный набор;
- browser-level perimeter (Playwright), включая DNS rebinding, sandboxed iframe и same-origin навигационный POST;
- backup с manifest checksums и offline install;
- полный acceptance matrix Foundation (53 критерия).

**Отложенные:**

- реальный render и измерение peak memory;
- производительность поиска по большой библиотеке и FTS5;
- нагрузочные и длительные тесты;
- multi-user и сетевые сценарии (не входят в модель приложения).

### 10.4. Сценарии, ранее подтверждавшиеся только симуляцией

Эти сценарии проверялись на этапе проектирования воспроизведением логики в изолированных SQL- и in-memory-скриптах. Симуляция доказывает согласованность модели, но не поведение реальной системы. Все перечисленные сценарии обязаны быть закрыты реальными тестами.

| Сценарий | Что подтверждала симуляция | Как проверяется в реализации | Тест и этап |
|---|---|---|---|
| Stale attempt | позднее сообщение от устаревшей попытки не меняет состояние job'а | реальный процесс worker'а, намеренно задержанное сообщение с предыдущим `attemptId` и `fencingToken` | TC-14-05, TC-14-06; этап 5 |
| Fencing при публикации | условный `UPDATE` в `publishing` даёт ровно одного победителя | две конкурирующие попытки публикуют результат одновременно; проверяется, что файл создан один раз | TC-14-10, TC-14-11; этап 5 |
| Повторная доставка | повторный `completed` не публикует результат повторно | тот же `completed` доставляется дважды; второй отклоняется с `ATTEMPT_NOT_PUBLISHABLE` | TC-14-16; этап 5 |
| Crash recovery | сценарии падения backend до и после rename | процесс backend принудительно завершается в контролируемых точках; после рестарта публикация доводится по durable-манифесту | TC-14-08, TC-14-09, TC-14-13…TC-14-15; этапы 5 и 6 |
| Quarantine restore/purge | гонка восстановления и очистки имеет ровно одного победителя | две операции выполняются параллельно; проверяется единственный победитель и след в `audit_logs` | TC-17-04, TC-17-08, TC-17-11, TC-17-12; этап 7 |
| Symlink и path traversal | манифест не принимает неканонические пути и не следует symlink | реальные файловые операции с symlink, `..`, drive letter и UNC; требуются права создания ссылок | TC-13-10…TC-13-12, TC-16-14; этап 7 |
| Host / Origin / CSRF | таблица решений perimeter'а логически согласована | реальные HTTP-запросы к поднятому серверу с подменёнными заголовками | TC-16-01…TC-16-09, TC-02-01…TC-02-11; этап 3 |
| Browser navigation и same-origin POST | отклонение `Sec-Fetch-Mode: navigate` | Playwright: навигационная отправка формы с чужого и с собственного origin | TC-16-05, TC-16-13; этап 10 |
| Реальная работа выбранного SQLite-драйвера | логика схемы корректна на `node:sqlite` | проверка на выбранном драйвере под Node.js `24.23.0` на Windows: WAL, `foreign_keys=ON`, `busy_timeout`, backup API, поведение при busy-lock | обязательный setup-отчёт и migration suite; этап 2 |

### 10.5. Два уровня perimeter-тестов

| Уровень | Что проверяет | Что не проверяет |
|---|---|---|
| Уровень 1: unit и integration (`Fastify.inject`) | логику обработчика perimeter'а по всем девяти строкам таблицы решений | поведение настоящего браузера: наличие preflight, Fetch Metadata, Same-Origin Policy |
| Уровень 2: browser-level (Playwright) | что cross-origin страница, sandboxed iframe и DNS rebinding действительно не могут изменить состояние | внутренние правила обработчика — они покрыты уровнем 1 |

Результаты уровня 1 не выдаются как доказательство браузерной защиты. Оба уровня обязательны для закрытия Foundation.

### 10.6. Привязка набора тестов к этапам

| Этап | Обязательные наборы |
|---:|---|
| 0 | процедурная проверка setup-отчёта |
| 1 | typecheck/build smoke; проверка состава root lockfile (TC-03-01…TC-03-06) |
| 2 | migration integrity suite; TC-12-01…TC-12-11; TC-05-01…TC-05-09, TC-05-11; TC-01-01…TC-01-08; TC-08-01…TC-08-08 |
| 3 | safe error tests; perimeter level 1 (TC-16-01…TC-16-09, TC-16-14); TC-02-01…TC-02-05, TC-02-07, TC-02-10, TC-02-11 |
| 4 | TC-10-01…TC-10-04, TC-10-09; TC-11-01…TC-11-07, TC-11-09…TC-11-11; TC-07-01…TC-07-07; TC-15-01…TC-15-05; TC-04-01…TC-04-04, TC-04-09, TC-04-10; TC-05-10; доменные части TC-02-06 |
| 5 | TC-06-01…TC-06-12; TC-14-01…TC-14-18; TC-04-05…TC-04-08; TC-15-06…TC-15-07; TC-10-05, TC-10-08; доменная часть TC-02-09 |
| 6 | browser E2E среза; restart persistence; offline smoke; browser-level perimeter TC-16-10…TC-16-12 |
| 7 | TC-13-01…TC-13-19; TC-17-01…TC-17-12; TC-09-01…TC-09-10; TC-11-08; import limit и streaming tests; доменная часть TC-02-08; части TC-10-06 (import assets), TC-10-07 (чтение assets), TC-11-07 (файл asset'а) |
| 8 | TC-01-01…TC-01-08; TC-12-06; canonical protection suite; часть TC-10-06 (canonical approve), TC-11-06 (файл canonical version) |
| 9 | TC-08-01…TC-08-10; integration status tests |
| 10 | component-тесты; browser E2E маршрутов; TC-16-13 |
| 11 | полный acceptance matrix; backup checksum; offline install; закрытие полного browser-level набора TC-16-10…TC-16-13 |
| вне Foundation | экспорт проекта из TC-10-07 (Roadmap «Production Content» / «Quality and Scale» — конкретный этап не зафиксирован) |

Правила чтения таблицы:

- набор относится к уровню ответственности, на котором проверяется объект: ограничения схемы — этап 2, доменные правила и их отказ в HTTP-конверте — этап 4, постановка задачи и публикация результата — этап 5, поведение настоящего браузера — уровень 2 (`ARCHITECTURE.md` §14.3.2);
- `inject`-тест не заменяет browser-level проверку: TC-16-10…TC-16-13 исполняются настоящим браузером и не могут быть объявлены закрытыми по результатам уровня 1;
- один кейс может входить в наборы разных этапов, если на каждом этапе проверяется разный уровень ответственности или разные перечисленные в кейсе операции; разбиение по кейсам для групп TC-02, TC-04, TC-05, TC-10, TC-11, TC-15 и TC-16 приведено в `docs/TEST_SPECIFICATION.md` §26.3, для остальных групп действует распределение, зафиксированное в `docs/TEST_SPECIFICATION.md` §26 и в этапных разделах 7.4—7.13.

### 10.7. Изоляция и детерминированность

- Каждый тест использует отдельную временную БД и отдельный временный storage root; тесты не делят состояние.
- Порядок выполнения тестов не влияет на результат: seed идемпотентен, миграции применяются к чистой БД.
- Время и случайность инъецируются через порт часов (`infrastructure/clock`), поэтому тесты переходов состояний не зависят от реального времени.
- Таймауты worker-протокола конфигурируемы, но не могут быть нулевыми; в тестах используются уменьшенные значения, не ослабляющие проверяемую семантику.
- Тяжёлые процессы в тестах не запускаются: тяжёлые типы задач не выполняются встроенным executor'ом, а concurrency ограничена единицей.

## 11. Локальное окружение и инструменты

### 11.1. Оборудование и ресурсы

| Параметр | Значение | Влияние на реализацию |
|---|---|---|
| ОС | Windows | пути, symlink, права и `spawn` проверяются на Windows; Linux-специфика не закладывается |
| CPU/GPU | RTX 4060 Laptop | **не** является основанием считать любую локальную AI-задачу выполнимой; точная VRAM не прочитана через системный query, ComfyUI требует отдельного device profile |
| RAM | 16 GB | heavy concurrency равен 1; resource guard требует ≥ 4 GB свободной RAM для render и ≥ 6 GB для GPU workflow |
| Диск C | 14,9 ГБ свободно | npm cache, Chromium и temp renders сюда не размещаются |
| Диск D | 78,89 ГБ свободно | рабочий storage и npm cache размещаются здесь |
| Диск E | 426,07 ГБ свободно | кандидат на backup target вне рабочего диска; решение владельца не принято (раздел 12) |

### 11.2. Обязательные инструменты

| Инструмент | Требуемая версия | Фактически в среде | Действие |
|---|---|---|---|
| Node.js | `24.23.0` | `24.11.0` | обновить до этапа 1; ниже prerequisite Vue `>=24.12.0` |
| npm | фиксируется в setup-отчёте | `11.6.1` | отдельно не обновлять; latest npm требует более нового Node |
| Git | `2.55.0.windows.4` | установлен | каталог не является Git repository; решение об инициализации — за владельцем |
| Python | `3.11.9` | установлен | нужен для `workers/python-worker` и будущих ComfyUI/Piper; venv создаётся отдельно |
| ripgrep | `16.0.0` | установлен | только для code search, не runtime dependency |

Обязательным является только Node.js и npm: остальные инструменты устанавливаются отдельными шагами и не блокируют Foundation.

### 11.3. Необязательные инструменты

| Инструмент | Роль | Правило |
|---|---|---|
| FFmpeg | media processing | отдельно установленная программа; пользователь выбирает LGPL-compatible сборку; path настраивается; отсутствие даёт статус, а не падение startup (ADR-025) |
| ComfyUI | AI-генерация | отдельный локальный инструмент со своими лицензиями и моделями; не запускается при старте; подключается на этапе Automation (ADR-012) |
| Piper | TTS | отдельный локальный движок; голосовая модель требует MODEL_CARD и проверенной цепочки лицензий (ADR-026) |
| OpenToonz | анимация | этап Animation and Render; сначала feasibility spike по headless CLI (R-21) |
| Remotion | renderer | opt-in, вне root npm workspaces, собственный lockfile; устанавливается только после письменного подтверждения применимости Free License (ADR-024, ADR-031) |

### 11.4. Откладываемые интеграции

Адаптеры `AiProviderAdapter`, `TtsProviderAdapter`, `AnimationAdapter`, `MediaProcessingAdapter` в Foundation реализуются как контракты с fake-реализациями и проверкой статуса. Реальные вызовы ComfyUI, Piper и FFmpeg переносятся на этап Automation; `RenderAdapter` проверяется fake-реализацией, а настоящий Remotion render не входит в acceptance criteria Foundation.

### 11.5. Проверки совместимости до начала модулей

Эти проверки выполняются до того, как конкретный модуль начинает разрабатываться, а не после:

| Проверка | Момент | Критерий прохождения |
|---|---|---|
| Node.js и npm | до `npm install` | версии соответствуют baseline, зафиксированы в setup-отчёте |
| `better-sqlite3` под Node.js `24.23.0` на Windows | до фиксации версии пакета и до этапа 2 | пройдено 06.12.2026: установка и запуск проходят, версия `13.2.0` зафиксирована, отчёт `docs/reports/SETUP_GATE_DECISIONS_REPORT.md` |
| TypeScript `6.0.3` и `vue-tsc 3.4.0` | после этапа 1 | typecheck проходит на пустых пакетах |
| Состав root lockfile | после `npm ci` | нет `remotion`, `@remotion/*`, `react`, `react-dom` |
| Доступность optional tools | этап 9 | отсутствие любого инструмента не ломает startup |
| Права создания symlink | этап 7 | тест symlink доступен; иначе тест помечается недоступным, а не пройденным |
| Playwright + Chromium | этапы 6, 10, 11 | browser-level тесты исполняются; при недоступности уровень 2 остаётся незакрытым и Foundation не закрывается |

### 11.6. Чего RTX 4060 не решает

- Наличие GPU не означает, что ComfyUI-модель запустится в 8 GB VRAM: фактический профиль памяти измеряется на первом реальном workflow.
- Наличие GPU не отменяет лицензионных ограничений моделей, голосов и движков.
- Рендер не входит в Foundation: `RenderAdapter` проверяется fake-реализацией, resource guard реализуется, но не измеряется на реальном render.
- Resource guard ограничивает запуск тяжёлых задач по свободной RAM и диску, но не является benchmark; фактический peak memory измеряется позже и используется для budgets.

### 11.7. Размещение данных

| Данные | Путь | Обоснование |
|---|---|---|
| Project storage | `D:\Projects\MiG-Studio\storage` | 78,89 ГБ свободно |
| npm cache | пользовательский cache на диске `D` | на `C` только 14,9 ГБ свободно |
| import staging | `storage/temp` с quota | лимиты 1 ГБ / 5 ГБ ограничивают расход |
| temp renders | `storage/temp` с quota | предотвращает заполнение `C` |
| удаляемые файлы | `storage/quarantine/<operation-id>` с quota | изоляция до физического удаления; TTL не назначен |
| backup target | вне рабочего диска | кандидат — диск `E`; решение владельца не принято |

## 12. Реестр нерешённых продуктовых решений

Ни один пункт этого реестра не блокирует Foundation, кроме явно отмеченного. Решения не принимаются планом: владелец выбирает вариант, после чего оформляется ADR или обновление существующего.

### 12.1. Блокирующее решение

| # | Что не решено | Влияние на этапы | Можно ли продолжать без решения | Срок принятия | Варианты |
|---:|---|---|---|---|---|
| 1 | Fallback persistence-драйвера, если нативная установка `better-sqlite3` под Node.js `24.23.0` на Windows не проходит | этап 2 полностью; этапы 3–11 зависимы | **нет** — решение принимается по отчёту о неуспехе проверки ADR-023 | до закрытия этапа 2 | ADR-023 прямо запрещает патчи на месте: при неуспехе — отдельный ADR по fallback (например, `node:sqlite` с изменением модели доступа к БД) |

Закрыто решением владельца от 06.12.2026: проверка пройдена, зафиксирован `better-sqlite3 13.2.0`, fallback-драйвер не применяется; требования к MSVC Build Tools зафиксированы в ADR-023 (уточнение от 06.12.2026), отчёт — `docs/reports/SETUP_GATE_DECISIONS_REPORT.md`. Пункт 1 сохраняется в реестре как история блокирующего решения.

### 12.2. Ненеблокирующие решения

| # | Что не решено | Влияние на этапы | Можно ли продолжать без решения | Срок принятия | Варианты |
|---:|---|---|---|---|---|
| 2 | Срок хранения и квота карантина | этап 7 (реализация механизма), этап 11 (UI и предупреждения) | да: автоочистка выключена, UI предупреждает о неограниченном росте | до включения автоочистки | A — `retention_days = 7`, `quota_bytes = 10 GB`; B — 30 дней и 25 GB; C — автоматический TTL выключен, только ручная очистка. Ни один вариант не выбран документацией (ADR-046, REQ-43) |
| 3 | Поведение восстановления при конфликте по исходному пути | этап 7 | да: действует зафиксированное поведение — перезапись запрещена, отказ `409 QUARANTINE_RESTORE_TARGET_EXISTS` | до появления функции «восстановить под другим именем» | текущее поведение против альтернативы «восстановить под другим именем» с уведомлением пользователя (ADR-048, R-75) |
| 4 | Удаление непустого исходного каталога после операции | этап 7 | да: каталог остаётся, факт фиксируется событием `DELETE_SOURCE_NOT_EMPTY` в `audit_logs` | до реализации принудительного удаления | оставить с диагностикой против принудительного удаления (ADR-048) |
| 5 | Storage root и backup target по умолчанию | этапы 0, 11 | да: значения конфигурируемы, `MIG_STORAGE_ROOT` задаёт корень | до выпуска | рабочий диск `D` против внешнего `E` для backup (ROADMAP §13.5) |
| 6 | Конкретная сборка FFmpeg и отношение к codec patents | этап 9 (диагностика), этап Automation | да: FFmpeg не обязателен, используется LGPL-compatible сборка, `H.264/HEVC/AAC` не обещаются как patent-free | до добавления binary в поставку | LGPL-compatible сборка без `--enable-nonfree` (ADR-025, R-03, R-33) |
| 7 | Применимость Remotion Free License к сценарию локального single-user automation tool | этап 11 (граница установки), этап Animation and Render | да: renderer остаётся optional, `RenderAdapter` тестируется fake-реализацией | до production render | письменное подтверждение Remotion (ADR-024, R-02, R-40) |
| 8 | Allowlist ролей Output Profile за пределами `master` и `adapted` | этап 4 | да: роли зафиксированы, новые роли не добавляются | до добавления третьей роли | расширение allowlist с отдельным ADR (ADR-044) |
| 9 | Использование `Sec-Fetch-Dest` как дополнительного сигнала допуска | этап 3 | да: заголовок не используется, таблица решений от него не зависит | при изменении правил perimeter'а | ввести или не вводить (ADR-045) |
| 10 | Перечень Piper voice-моделей кроме `ru_RU-denis-medium` и проверка цепочки MODEL_CARD | этап 9 (реестр), этап Automation | да: реестр пуст до подтверждения; лицензия модели проверяется до использования | до TTS adapter | только подтверждённые модели с проверённой цепочкой (ADR-026, R-42) |
| 11 | Формат истории Production Settings (snapshot или section-level audit) | затронут этап 4 (audit), полное решение — Production Content | да: section-level audit достаточно для Foundation | на этапе Production Content | snapshot против section-level audit (ROADMAP §13.6, R-22) |
| 12 | Переход на TypeScript 7.x | вне Foundation | да: baseline `6.0.3` зафиксирован | по отдельному ADR-040 | остаться на 6.x против перехода после поддержки в Vue/Volar |
| 13 | Формат распространения студии и проекта | вне Foundation | да: обычная структура установки (ADR-028) | этап Quality and Scale | installer, export-архив, перенос копией storage root |
| 14 | Allowlist кодеков в `output_profiles.codec` | затронут этап 4 (валидация), полное решение — Automation | да: профиль проверяет формат и допустимые значения, не рендерит | до render | согласованный список кодеков с учётом R-03 и R-33 |

### 12.3. Предложения этого плана, требующие оформления

| Предложение | Статус | Что требуется |
|---|---|---|
| Имя типа задачи `diagnostic.publish` для инфраструктурной задачи worker'а | `PROPOSED` | подтверждение владельца; при принятии — запись в `docs/ARCHITECTURE.md` §10.3 |
| Порядок создания объектов внутри `0000_foundation` (раздел 9.2) | `PROPOSED` | сверка с генератором миграций Drizzle; расхождение порядка не влияет на схему |
| Разделение тестов на «обязательно для среза», «обязательно для Foundation», «отложенные» (раздел 10.3) | `PROPOSED` | подтверждение владельца; используется как рабочая очередь, а не как изменение acceptance criteria |

## 13. Критерии готовности Foundation

### 13.1. Общие гейты

Этап не закрывается, если выполнен хотя бы один из пунктов `docs/ROADMAP.md` §12. Ниже — те же условия, сгруппированные по причине, чтобы их можно было проверять одним прогоном.

| Группа | Условие |
|---|---|
| Сборка | нет критического failing test; build и typecheck проходят |
| Автономность | startup не требует сети или optional tool; тяжёлый процесс не стартует вместе с backend |
| Безопасность | изменение canonical file невозможно через обычный API; backend проверяет `Host`/`Origin`/custom header и слушает только `127.0.0.1`; perimeter не ослаблен; абсолютный path или stack trace не попадают в UI |
| Данные | в БД нет связи между сущностями разных проектов; lockfile воспроизводит установку; backup проходит проверку checksum; seed не создаёт fake characters/images/episodes |
| Файлы | удаление содержимого идёт через quarantine, журнал и манифест; файл вне манифеста не удаляется; карантин остаётся восстановимым до физического удаления; symlink не попадают в манифест |
| Задачи | worker не публикует результат сам; устаревшее сообщение не меняет состояние job'а; право на публикацию захватывается атомарно; durable-манифест сохраняется до `rename` |
| Проекты | архивирование не отменяет `running` job; удаление сцены не теряет результаты и audit logs; удаление проекта отклоняется ограничением внешнего ключа, а не падает с `CHECK constraint failed` |
| Форматы | master-холст не настраивается; профилю с ролью `master` не назначено `9:16`; технические параметры производства не вернулись в Project Bible |
| Лицензии | решение, требующее платной лицензии, не отмечено как явное продуктовое ограничение; Remotion не стал обязательной зависимостью; root `npm ci` не устанавливает Remotion/React |
| Документация | документация не заявляет функциональность, которой нет; для каждого нового замечания ревью есть test case |

### 13.2. Критерии по доменам

| Домен | Критерий готовности | Ссылка |
|---|---|---|
| Toolchain | `npm ci` воспроизводит установку; фактические версии Node и npm зафиксированы; `better-sqlite3` прошёл проверку под Node.js `24.23.0` на Windows | acceptance criteria 1, 21, 22 |
| База | `npm run migrate` создаёт чистую схему; `foreign_key_check` пуст; nullability-реестр совпадает со схемой; миграционный набор проходит | acceptance criteria 2, 35, 44 |
| Seed | создаёт только проект «Мирон и Гера», Bible defaults и Production Settings defaults | acceptance criteria 3 |
| Проекты | проект и эпизод создаются и переживают restart; archive-only соблюдается; archive при `running` job отклоняется | acceptance criteria 5, 27, 40 |
| Ассеты | импорт потоковый с лимитами; дубликат обнаруживается без второго файла; удаление идёт через карантин | acceptance criteria 6, 7, 8, 24, 25, 39, 45 |
| Canonical | approved-файл неизменяем; approval атомарен и идёт archive-old → approve-new; checksum перепроверяется | acceptance criteria 9, 10, 11, 31 |
| Задачи | задача отображается в UI и имеет logs; протокол формализован; попытка хранится с монотонным `seq`; публикация только backend'ом | acceptance criteria 12, 36, 46, 50 |
| Файлы и карантин | манифест, терминальные состояния, allowlist корней, восстановление без перезаписи | acceptance criteria 39, 45, 49, 51, 52 |
| Perimeter | все правила реализованы; unit/integration и browser-level тесты разделены | acceptance criteria 32, 33, 34, 48 |
| Форматы | master `1920×1080`/`16:9` неизменяем; `9:16` — только `adapted` | acceptance criteria 47 |
| UI | desktop baseline, keyboard focus states, нет stack trace и абсолютных path | acceptance criteria 17, 18 |
| Автономность | отсутствие optional tools не ломает startup; offline smoke проходит; offline install воспроизводим | acceptance criteria 13, 14, 19 |
| Ресурсы | heavy concurrency равен 1; resource check блокирует запуск при нехватке RAM/disk | acceptance criteria 20 |
| Установка | пользовательские данные вне каталога установки; Remotion вне root workspaces | acceptance criteria 15, 29, 30 |
| Расширяемость | Production Settings отделены от Bible; Output Profiles — отдельная сущность со snapshot'ом | acceptance criteria 26, 42 |
| Реестры | voice-модели не дублируются в одном scope | acceptance criteria 38 |
| Документация | для каждого из 11 замечаний ревью есть test case | acceptance criteria 43 |
| Тесты | unit, API, migration, asset, canonical, project, episode и job tests passing | acceptance criteria 16 |

### 13.3. Definition of Done для отдельного этапа

Этап считается закрытым, когда одновременно выполнено следующее:

1. Все критерии приёмки этапа из раздела 7 подтверждены запущенными тестами; перечень — в разделе 10.6.
2. Код этапа проходит typecheck и build.
3. Новые или изменённые доменные правила отражены в документации, а не только в коде.
4. Для нового замечания ревью, если оно появилось, добавлен документированный test case.
5. Ни один гейт раздела 13.1 не нарушен.
6. В `docs/ROADMAP.md` отмечен факт выполнения подэтапа; открытые вопросы обновлены, если решение принято.
7. Зафиксированы известные ограничения этапа — то, что сознательно не сделано.

## 14. Риски реализации

### 14.1. Как читать этот раздел

Источник истины по рискам — `docs/RISKS.md`: 75 зарегистрированных рисков с вероятностью, влиянием, срочностью, mitigation и gate. Этот раздел не переопределяет реестр, а показывает, какие риски материальны на каждом этапе плана и где они контролируются.

### 14.2. Сводка рисков по этапам

| Этап | Материальные риски | Контроль |
|---:|---|---|
| 0 | R-01, R-18 | setup-отчёт, npm cache на `D` |
| 1 | R-53, R-12, R-28, R-47 | root lockfile без Remotion/React, exact pins, dependency-boundary lint |
| 2 | R-66, R-39, R-15, R-32 | nullability-реестр, отдельная проверка `better-sqlite3`, seed отдельной командой |
| 3 | R-70, R-50, R-51, R-52, R-30 | таблица решений perimeter'а целиком, safe error mapper |
| 4 | R-69, R-61, R-62, R-63, R-64, R-55, R-54, R-45, R-58 | доменные проверки в слое сервиса, composite FK, snapshot профиля |
| 5 | R-68, R-72, R-56, R-57, R-17, R-16, R-29 | условный `UPDATE`, durable-манифест, heartbeat, `spawn` без shell |
| 6 | R-34, R-30, R-17, R-56, R-10 | API/module-тесты как source of truth, restart persistence |
| 7 | R-67, R-73, R-74, R-75, R-71, R-60, R-11, R-43, R-10 | манифест, канонизация и no-follow, владелец `aborted`, автоочистка выключена |
| 8 | R-09, R-48, R-49, R-37 | единственная транзакция approval, откат на любом шаге |
| 9 | R-59, R-04, R-41, R-42, R-02, R-40 | lazy probing, partial unique indexes, `MODEL_CARD`, Remotion optional |
| 10 | R-34, R-30, R-50, R-52, R-12 | API client без навигационных form POST, safe errors |
| 11 | R-25, R-19, R-53, R-46, R-65, R-70, R-27 | backup manifest с checksums, storage root вне install dir, полный acceptance matrix |

### 14.3. Риски, выявленные при планировании

Эти риски не зарегистрированы в `docs/RISKS.md` и получают идентификаторы только после решения владельца о регистрации. Они помечены `PROPOSED` и не должны цитироваться как принятые.

| # | Риск | Последствие | Предлагаемая мера |
|---:|---|---|---|
| 1 | Ширина реализации опережает проверку сквозного пути: домены добавляются раньше, чем работает вертикальный срез | интеграционные дефекты обнаруживаются на этапе 11 вместо этапа 6 | вертикальный срез зафиксирован как отдельный этап 6 и блокирует расширение UI до этапа 10 |
| 2 | Инварианты, подтверждённые на этапе проектирования симуляцией, воспринимаются как доказанные | дефекты fencing, карантина и perimeter'а доходят до релиза | раздел 10.4 перечисляет такие сценарии и требует закрытия реальными тестами |
| 3 | Расхождение документации и реализации (счётчики, диапазоны test cases, коды ошибок) | реализация опирается на устаревшую спецификацию | синхронизация выполнена (приложение B) и повторяется проверкой ссылок при каждом изменении документов |
| 4 | Внешние инструменты и GPU отвлекают от Foundation | Foundation не закрывается в разумный срок | контракты и fake-реализации; реальные интеграции — этапы Automation и Animation and Render |
| 5 | Каталог не является Git repository | отсутствие отката и истории изменений; ошибку в документах трудно локализовать | решение об инициализации Git — за владельцем; до него — резервное копирование изменяемых документов |
| 6 | На Windows symlink-тесты могут быть недоступны | проверка no-follow ослабляется незаметно | тест помечается недоступным и не считается пройденным; отсутствие проверки фиксируется в отчёте этапа |
| 7 | Разрыв между `docs/ROADMAP.md` (подэтапы) и этим планом (этапы) | потеря трассировки выполненной работы | этапы плана ссылаются на подэтапы Roadmap; при каждом закрытии подэтапа отмечается соответствующий этап плана |

### 14.4. Риски, которые Foundation не закрывает

- Лицензионные риски Remotion, FFmpeg и моделей: закрываются письменным подтверждением и юридической проверкой перед выпуском.
- Риски codec patents: не могут быть закрыты кодом.
- Риск реального render и измерения peak memory: закрывается на этапе Animation and Render.
- Риски производительности и масштабирования: закрываются на этапе Quality and Scale.

## 15. Следующий шаг и приложения

### 15.1. Немедленный следующий шаг

Foundation начинается не с кода, а с setup gate — подэтапа 1.1 Roadmap. Последовательность первых действий:

1. Обновить Node.js до `24.23.0`; зафиксировать фактические `node --version` и `npm --version` в setup-отчёте.
2. Перенести npm cache на диск `D:`; проверить свободное место на `C:` и `D:`.
3. Выполнить обязательную проверку установки и запуска `better-sqlite3` под Node.js `24.23.0` на Windows; сохранить отчёт. При неуспехе — оформить отдельный ADR по fallback (ADR-023) до продолжения. **Выполнено 06.12.2026:** версия `13.2.0` зафиксирована, fallback не потребовался, отчёт — `docs/reports/SETUP_GATE_DECISIONS_REPORT.md`.
4. Принять или отклонить решение владельца о инициализации Git repository в каталоге проекта.
5. Создать root workspaces, `tsconfig.base.json` и пакеты `packages/*`; выполнить `npm ci`, typecheck и пустой build.
6. Убедиться, что root lockfile не содержит Remotion/React.
7. Сгенерировать миграцию `0000_foundation` из Drizzle-схемы и выполнить миграционный набор.

До выполнения пункта 3 ни один модуль не начинается: выбор persistence-драйвера — единственное блокирующее решение реестра (раздел 12.1). Пункт 3 выполнен 06.12.2026, блокировка снята.

### 15.2. Приложение A. Карта трассировки

| Этап | ADR | REQ | RISK | TC |
|---:|---|---|---|---|
| 0 | ADR-003, ADR-017 | REQ-16, REQ-20 | R-01, R-18 | — (процедурные проверки) |
| 1 | ADR-002, ADR-016, ADR-021, ADR-031 | REQ-20, REQ-29 | R-12, R-28, R-47, R-53 | TC-03-01…TC-03-06 |
| 2 | ADR-005, ADR-023, ADR-033, ADR-041, ADR-049 | REQ-11, REQ-31, REQ-38, REQ-46 | R-15, R-32, R-39, R-55, R-66 | TC-01-01…TC-01-08, TC-05-01…TC-05-09, TC-05-11, TC-08-01…TC-08-08, TC-12-01…TC-12-11 |
| 3 | ADR-004, ADR-013, ADR-014, ADR-030, ADR-045 | REQ-12, REQ-28, REQ-42 | R-30, R-50, R-51, R-52, R-70 | TC-02-01…TC-02-05, TC-02-07, TC-02-10, TC-02-11, TC-16-01…TC-16-09, TC-16-14 |
| 4 | ADR-020, ADR-022, ADR-032, ADR-033, ADR-035, ADR-038, ADR-039, ADR-044 | REQ-02, REQ-04, REQ-07, REQ-19, REQ-25, REQ-30, REQ-31, REQ-36, REQ-37, REQ-41 | R-45, R-54, R-55, R-58, R-61, R-62, R-63, R-64, R-69 | TC-04-01…TC-04-04, TC-04-09, TC-04-10, TC-05-10, TC-07-01…TC-07-07, TC-10-01…TC-10-04, TC-10-09, TC-11-01…TC-11-07, TC-11-09…TC-11-11, TC-15-01…TC-15-05 |
| 5 | ADR-009, ADR-034, ADR-043, ADR-047 | REQ-08, REQ-32, REQ-40, REQ-44 | R-16, R-17, R-29, R-56, R-57, R-68, R-72 | TC-04-05…TC-04-08, TC-06-01…TC-06-12, TC-10-05, TC-10-08, TC-14-01…TC-14-18, TC-15-06, TC-15-07 |
| 6 | ADR-001, ADR-012, ADR-016, ADR-034, ADR-047 | REQ-01, REQ-02, REQ-04, REQ-08, REQ-13, REQ-14, REQ-17, REQ-28, REQ-32, REQ-40, REQ-42, REQ-44 | R-10, R-17, R-30, R-34, R-56 | browser E2E среза; TC-16-10…TC-16-12 |
| 7 | ADR-006, ADR-013, ADR-027, ADR-037, ADR-042, ADR-046, ADR-048 | REQ-05, REQ-13, REQ-24, REQ-35, REQ-39, REQ-43, REQ-45 | R-10, R-11, R-43, R-60, R-67, R-71, R-73, R-74, R-75 | TC-02-08, TC-09-01…TC-09-10, TC-11-08, TC-13-01…TC-13-19, TC-17-01…TC-17-12 |
| 8 | ADR-008, ADR-029 | REQ-06, REQ-27, REQ-38 | R-09, R-37, R-48, R-49 | TC-01-01…TC-01-08, TC-10-06 (canonical approve), TC-11-06 (файл canonical version), TC-12-06 |
| 9 | ADR-010, ADR-012, ADR-024, ADR-025, ADR-026, ADR-031, ADR-036 | REQ-09, REQ-14, REQ-21, REQ-22, REQ-23, REQ-29, REQ-34 | R-02, R-04, R-40, R-41, R-42, R-59 | TC-03-01…TC-03-06, TC-08-01…TC-08-10 |
| 10 | ADR-013, ADR-016, ADR-030, ADR-045 | REQ-12, REQ-17, REQ-28, REQ-42 | R-12, R-30, R-34, R-50, R-52 | TC-16-13; browser E2E маршрутов |
| 11 | ADR-018, ADR-024, ADR-028, ADR-031 | REQ-14, REQ-18, REQ-21, REQ-26, REQ-29 | R-19, R-25, R-27, R-46, R-53, R-65, R-70 | полный acceptance matrix; закрытие browser-level набора TC-16-10…TC-16-13 |

### 15.3. Приложение B. Обнаруженные расхождения и выполненные синхронизации

Сверка проводилась по фактическому содержимому файлов, а не по отчёту аудита. Результат: заявленные в отчёте элементы (ADR-047…049, REQ-44…46, R-72…75, TC-12-09…11, TC-13-10…19, TC-14-10…18, TC-16-13, TC-16-14, TC-17-11, TC-17-12) присутствуют в документах и согласованы между собой.

Расхождения, найденные при подготовке плана, и предпринятые действия:

| # | Расхождение | Действие | Основание |
|---:|---|---|---|
| 1 | `docs/ROADMAP.md` (матрица трассировки, REQ-42) ссылался на `TC-16-01…TC-16-12`, хотя `docs/TEST_SPECIFICATION.md` содержит TC-16-13 и TC-16-14 | диапазон синхронизирован на `TC-16-01…TC-16-14` | третий корректирующий проход добавил TC-16-13 и TC-16-14 |
| 2 | `docs/TEST_SPECIFICATION.md` (сводная таблица ISSUE и абзац о полноте покрытия) содержал те же устаревшие диапазоны | сводная таблица и абзац приведены в соответствие с фактическим составом группы; распределение по уровням уточнено | фактические заголовки test cases в том же документе |
| 3 | `docs/TECHNICAL_DECISIONS.md` (ADR-045, строка «Связи») ссылался на `TC-16-01…TC-16-12` | диапазон синхронизирован; содержание и статус решения не изменялись | тот же третий корректирующий проход |
| 4 | `docs/RISKS.md` (R-70) ссылался на `TC-16-01…TC-16-12` | диапазон синхронизирован; mitigation не изменялся | тот же третий корректирующий проход |
| 5 | `docs/ARCHITECTURE.md` §6.3 не содержал кодов `ATTEMPT_NOT_PUBLISHABLE`, `ATTEMPT_NOT_STARTED`, `CANONICAL_DELETE_FORBIDDEN`, `DELETE_ROOT_NOT_ALLOWED`, `MANIFEST_INCONSISTENT`, `QUARANTINE_RESTORE_TARGET_EXISTS`, `QUARANTINE_CHECKSUM_MISMATCH` — они были описаны только в §8.4, §10.5.8 и `docs/DATABASE_SCHEMA.md` | сводный реестр кодов дополнен таблицей с явной пометкой о дате, причине и источнике по каждому коду | иначе реализация могла выбрать разные коды для одного и того же отказа |
| 6 | Счётчики схемы: 235 колонок / 36 nullable во втором проходе против 236 / 37 в третьем | расхождение не является противоречием: `docs/TECHNICAL_DECISIONS.md` содержит «Уточнение ADR-041 (третий корректирующий проход)», где числа исправлены на канонические; журнал `memory/06.12.2026.md` сохраняет исторические числа как состояние на конец второго прохода | каноническое значение — 236 колонок / 37 nullable / 199 `NOT NULL` |
| 7 | Отчёт аудита указывает 160 test cases, документы — 186 | ориентиром взяты документы: `docs/ROADMAP.md` §6.2 и фактические заголовки в `docs/TEST_SPECIFICATION.md` | расхождение отчёта и документации зафиксировано, а не замалчивано |

Синхронизации выполнены 06.12.2026 при подготовке этого плана и затрагивают только Markdown-документацию. Содержание принятых решений не изменялось.

### 15.4. Приложение C. Что остаётся за границами Foundation

| Область | Этап | Предварительное условие |
|---|---|---|
| ComfyUI, Piper, FFmpeg adapters, process workers, retry/resume, реестр voice-моделей | Automation | подтверждённые лицензии моделей и инструментов, device profile RTX 4060 |
| OpenToonz workflow, Remotion production compositions, episode assembly | Animation and Render | письменное подтверждение применимости Remotion Free License |
| QC checklist, archive/export, backup UI, multi-project workflows, performance profiling | Quality and Scale | решение по формату распространения, история Production Settings |
| Полноценный Project Bible editor, scene/shot editor, manifests, versioned export/import | Production Content | решение по формату истории Production Settings |
| Desktop wrapper, installer, background service | Quality and Scale | подтверждение desktop use case |
| Multi-user режим | не планируется | отдельный threat model и отдельный ADR; perimeter не является барьером для локального процесса |

### 15.5. Контроль целостности документа

После любого изменения этого плана выполняются проверки:

1. все ссылки на `ADR-xxx`, `REQ-xx`, `R-xx` разрешаются в существующие документы;
2. все упоминания `TC-xx-xx` существуют в `docs/TEST_SPECIFICATION.md`; заглушки вида `TC-xx-xx` не допускаются;
3. все Mermaid-диаграммы разбираются без синтаксических ошибок;
4. внутренние ссылки на файлы разрешаются;
5. изменения ограничены Markdown-документацией: исходный код, зависимости, миграции и конфигурация приложения не создаются и не изменяются.

