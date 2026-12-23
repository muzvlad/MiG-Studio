# Архитектура M&G Studio

## 1. Статус документа

Документ описывает целевую архитектуру этапа Foundation. На дату подготовки приложение ещё не реализовано; все обозначения ниже, кроме результатов аудита окружения, являются проектными решениями, а не готовой функциональностью.

Архитектурные решения согласованы 05.12.2026 и зафиксированы в ADR-001…ADR-028 (`docs/TECHNICAL_DECISIONS.md`). Корректирующий проход ревью 05.12.2026 добавил ADR-029…ADR-039. Второй корректирующий проход по замечаниям независимого аудита добавил ADR-041…ADR-046: каноническая nullability-схема, manifest-модель удаления, fencing Worker, единственный master-формат 16:9, уточнение browser perimeter и полный lifecycle карантина. Решения, уточняющие ранее зафиксированные, не переписывают историю: исходный ADR сохраняется, а уточнение оформляется новым ADR.

Принятые обозначения:

- **Реализовано** — проверено в текущем рабочем дереве.
- **Спланировано** — принято к реализации в указанном этапе.
- **Исследуется** — требует прототипа или проверки до использования в production.

## 2. Цели и ограничения

M&G Studio — локальная модульная монолитная система производства мультсериала. Основной сценарий — один пользователь на одном компьютере; сервер слушает только `127.0.0.1`.

Ключевые ограничения:

- основная работа должна продолжаться без сети;
- бинарные файлы не хранятся в SQLite;
- тяжёлые операции не запускаются автоматически при старте;
- канонические изображения изменяются только через отдельный подтверждаемый workflow;
- внешние инструменты подключаются через адаптеры и могут отсутствовать;
- FFmpeg и Piper не встраиваются в приложение: используются отдельно установленные программы;
- Remotion не является обязательной зависимостью до подтверждения применимости лицензии;
- творческие данные Project Bible и технические Production Settings хранятся раздельно;
- файлы импортируются потоково, крупные файлы не загружаются в память целиком;
- пользовательские данные отделены от исполняемых файлов приложения;
- Vue и React не смешиваются в одном frontend-приложении;
- структура должна допускать добавление сценариев, анимации, озвучки и рендеринга без переписывания ядра.

## 3. Системный контекст

```mermaid
flowchart LR
    User[Пользователь] --> Web[Vue 3 Web UI]
    Web -->|REST /api| API[Node.js Backend]
    API --> DB[(SQLite + Drizzle)]
    API --> FS[Локальное хранилище]
    API --> Queue[Job Manager]
    Queue --> MediaWorker[Media Worker]
    Queue --> PythonWorker[Python Worker]
    Queue -. опционально .-> Renderer[Remotion Renderer Process]
    MediaWorker -. опционально .-> FFmpeg[FFmpeg]
    MediaWorker -. опционально .-> ComfyUI[ComfyUI]
    MediaWorker -. опционально .-> Piper[Piper TTS]
    MediaWorker -. опционально .-> OpenToonz[OpenToonz]
```

Backend является единственной точкой записи в SQLite и координатором задач. Frontend не обращается к SQLite, файловой системе или внешним инструментам напрямую. FFmpeg, Piper, ComfyUI и OpenToonz — отдельно установленные локальные программы, а не компоненты поставки приложения.

## 4. Предлагаемая структура каталогов

Исходное имя `apps/desktop-web/frontend` заменено на `apps/frontend`: отдельного desktop-оболочки на первом этапе нет, а название `desktop-web` вводило бы в заблуждение.

```text
M&G-Studio/
├── apps/
│   ├── frontend/                    # Vue 3 SPA, только браузерный UI
│   │   ├── src/
│   │   │   ├── app/                 # Router, Pinia, bootstrap, layout
│   │   │   ├── modules/             # pages и feature-модули по доменам
│   │   │   ├── shared/              # UI-kit, formatters, API client
│   │   │   └── main.ts
│   │   ├── public/
│   │   ├── tests/
│   │   ├── package.json
│   │   └── vite.config.ts
│   └── backend/                     # Node.js REST API и модульный монолит
│       ├── src/
│       │   ├── bootstrap/           # composition root и запуск процессов
│       │   ├── http/                # Fastify routes, schemas, error mapper
│       │   ├── modules/
│       │   │   ├── projects/        # Project + Project Bible
│       │   │   ├── characters/      # персонажи и канонические workflow
│       │   │   ├── assets/          # Asset Manager
│       │   │   ├── episodes/        # Episode + Scene
│       │   │   ├── script/           # сценарий, раскадровка, локации
│       │   │   ├── assembly/         # монтаж эпизода и сборка по таймлайну
│       │   │   ├── generation/        # локальная генерация изображений (ComfyUI)
│       │   │   ├── jobs/            # Job Manager
│       │   │   ├── integrations/    # registry и адаптеры
│       │   │   ├── audit/           # журнал действий
│       │   │   └── health/          # version и диагностика
│       │   ├── infrastructure/      # DB, filesystem, logging, process runner
│       │   └── server.ts
│       ├── tests/
│       ├── package.json
│       └── tsconfig.json
├── packages/
│   ├── shared/                      # ID, enums, ошибки, money-free value types
│   ├── contracts/                   # Zod DTO и REST-контракты
│   ├── database/                    # Drizzle schema, миграции, DB client
│   ├── media-core/                  # hashing, MIME, safe paths, manifest моделей
│   └── integrations/                # интерфейсы адаптеров и registry contracts
├── workers/
│   ├── media-worker/                # process runner для тяжёлых локальных операций
│   └── python-worker/               # Python automation, обмен через JSON/stdout
├── optional/
│   └── remotion-renderer/           # opt-in renderer, ВНЕ root npm workspaces
│       ├── src/
│       │   ├── compositions/
│       │   ├── schemas/
│       │   └── render.ts
│       ├── package.json
│       └── remotion.config.ts
├── storage/
│   ├── database/                    # mig-studio.db и WAL/backup
│   ├── projects/<project-id>/
│   │   ├── episodes/<episode-id>/
│   │   │   ├── scenes/<scene-id>/
│   │   │   ├── source/
│   │   │   ├── previews/
│   │   │   └── renders/
│   │   ├── canonical/
│   │   │   └── <canonical-asset-id>/<version-id>/
│   │   └── manifests/
│   ├── assets/                      # обычные импортированные материалы
│   ├── cache/                       # пересоздаваемый cache
│   ├── renders/                     # финальные и промежуточные рендеры
│   ├── quarantine/<operation-id>/   # payload операции удаления до физического удаления
│   └── temp/                        # атомарные staging-операции и temp-каталоги попыток
├── docs/
│   ├── specs/                       # спецификации реализации
│   ├── specs/archives/              # завершённые спецификации
│   ├── architecture/
│   ├── modules/
│   ├── decisions/                   # ADR
│   ├── guides/
│   └── research/
├── scripts/                         # setup, migrations, diagnostics, backup
├── package.json                     # npm workspaces и единые scripts
├── package-lock.json
├── tsconfig.base.json
├── .gitignore
└── README.md
```

### 4.1. Границы каталогов

| Каталог | Владеет | Не должен содержать |
|---|---|---|
| `apps/frontend` | Vue-состоянием, маршрутами и представлениями | React, Remotion, direct filesystem access |
| `apps/backend` | REST, orchestration и backend-модулями | UI-компоненты, React-компоненты |
| `packages/shared` | Независимыми от runtime типами и enum-значениями | Drizzle, Express/Fastify, Vue |
| `packages/contracts` | Сериализуемыми DTO и Zod-схемами | SQL, файловые операции |
| `packages/database` | Схемой, миграциями, DB client, transaction helpers и диагностикой | Бизнес-правилами удаления канонических файлов; доменными repositories (ADR-052) |
| `packages/media-core` | Файловыми и медиа-инвариантами | HTTP-фреймворк и Vue |
| `packages/integrations` | Контрактами адаптеров | Командными строками конкретных инструментов |
| `optional/remotion-renderer` | React-композициями и render entrypoint | Vue-компонентами; вхождением в root npm workspaces; обязательных статусов до ADR-024 |
| `workers/*` | Длительными процессами | Прямыми вызовами из UI |

## 5. Frontend-архитектура

### 5.1. Технологические решения

- Vue 3 с Composition API и `<script setup lang="ts">`.
- TypeScript в strict-режиме, `noUncheckedIndexedAccess` и без `any`; baseline — стабильная `6.0.3`, переход на `7.x` оформляется отдельным ADR.
- Vite для development/build.
- Vue Router для маршрутов разделов.
- Pinia только для действительно глобального состояния: выбранный проект, состояние соединения и пользовательские предпочтения.
- Серверные данные загружаются feature-композициями через типизированный API client; не дублируются в Pinia без необходимости.
- Zod-схемы из `packages/contracts` являются источником истины для response validation во время разработки.

### 5.2. Границы feature-модулей

```text
modules/
├── dashboard/
├── projects/
├── bible/
├── characters/
├── assets/
├── episodes/
├── jobs/
└── settings/
```

Каждый feature-модуль содержит:

- route/page-компонент;
- локальный workflow формы или списка;
- тонкий вызов типизированного API client;
- компоненты, специфичные для feature.

Общие визуальные примитивы находятся в `shared/ui`, а не в feature-модулях. Страница владеет orchestration, а form/list-компоненты получают данные сверху и сообщают действия через events.

### 5.3. Поток данных

1. Route определяет feature page.
2. Feature запрашивает данные через `useProjects`, `useAssets` и другие узкие composables.
3. API client выполняет `fetch` к `/api` и проверяет payload контрактом.
4. Server state остаётся в feature-владельце; глобальное состояние переносится в Pinia только при нескольких независимых потребителях.
5. Мутации обновляют локальное состояние только после успешного ответа сервера.

### 5.3.1. Устойчивость интерфейса (ADR-059)

Интерфейс — тонкий клиент над локальным backend, поэтому он отвечает за
предел ожидания, отмену и честное имя причины отказа:

- **предел ожидания.** `ApiClientOptions.requestTimeoutMs` (по умолчанию
  30 000 мс) ограничивает каждый запрос. Клиент создаёт собственный
  `AbortController`, связывает его с сигналом вызывающего и по истечении
  предела отдаёт `ApiError` с кодом `BACKEND_UNAVAILABLE` и сообщением
  «Backend не ответил за N с». Импорт файлов общий предел не использует: его
  время определяет скорость диска;
- **отмена.** Тяжёлые операции принимают `AbortSignal`: импорт файлов
  отправляется через `XMLHttpRequest` (только он сообщает прогресс отправки),
  страница материалов показывает отправленный объём и кнопку «Отменить
  импорт». Отмена HTTP-запроса не отменяет уже начатую серверную операцию:
  интерфейс сообщает «импорт отменён», а не «файл не импортирован»;
- **причины отказа.** `toApiError` различает четыре случая: доменный отказ
  (`ApiError` — как есть), отмена приложением (`REQUEST_ABORTED`), ошибка
  транспорта (`TransportError` → `BACKEND_UNAVAILABLE`) и всё остальное
  (`CLIENT_ERROR` — ошибка кода интерфейса; полное описание уходит в консоль
  браузера). `useResource` отмену не переводит в состояние «ошибка», а
  `CLIENT_ERROR` — в «backend недоступен»;
- **постраничное чтение.** Журнал задачи читается страницами: `limit` (1…500,
  по умолчанию 200) и курсор `before`; ответ содержит `items`, `hasMore` и
  `nextBefore`. Карточка задачи опрашивает состояние каждые 1.5 с, журнал —
  каждые 5 с, а завершённой задачи читает журнал целиком, постранично;
- **общие помощники.** Формат размера файла живёт в
  `shared/format-bytes.ts` и знает гигабайты: дубликат в двух экранах разошёлся
  и больше не повторяется.

### 5.4. Навигация

Маршруты:

```text
/                                        → главная
/projects                                → проекты
/projects/:projectId/bible               → библия проекта
/projects/:projectId/characters          → персонажи
/projects/:projectId/assets              → библиотека ассетов
/projects/:projectId/assets/:assetId     → карточка ассета
/projects/:projectId/canonical           → канонические материалы и утверждение версий
/projects/:projectId/episodes            → эпизоды
/projects/:projectId/episodes/:episodeId → производственная страница эпизода
/quarantine                              → карантин и восстановление
/jobs                                    → задачи
/jobs/:jobId                             → карточка задачи
/settings                                → настройки и диагностика
```

Разделы производства (Bible, персонажи, ассеты, канонические материалы, эпизоды) адресованы
в контексте проекта: выбранный проект — общий контекст всех экранов производства (§5.1),
и данные этих разделов всегда принадлежат одному проекту. Глобальные разделы (обзор,
проекты, карантин, задачи, настройки) не требуют выбранного проекта.

### 5.5. Визуальные правила

Интерфейс ориентирован на desktop production desk, а не на generic admin dashboard:

- графитовая основа `#111315`, panel `#181B1F`, elevated surface `#20242A`, border `#30363D`;
- основной текст `#F2F4F7`, secondary text `#9BA3AF`;
- action accent — приглушённый янтарный `#D8A35D`; success — `#5FAE7A`, warning — `#D8A35D`, danger — `#D36A6A`, info — `#6FA8C7`;
- системная типографика `Segoe UI Variable`/`Segoe UI` без обязательного web-font download;
- tabular numerals для длительности, прогресса, размеров и дат;
- радиус карточек 8–10 px, тонкие borders, отсутствие декоративных градиентов и glassmorphism;
- единственный визуальный акцент на экране — active production state; status colors используются только для смысловых состояний;
- focus-visible обязателен, контраст текста соответствует WCAG 2.2 AA, `prefers-reduced-motion` учитывается.

Токены хранятся в CSS custom properties и не дублируются в компонентах.

## 6. Backend-архитектура

Backend — модульный монолит. Микросервисы не применяются: локальная система не нуждается в сетевом разделении, а несколько IPC-протоколов увеличили бы отказоустойчивость без выигрыша.

### 6.1. Слои

```text
HTTP layer
  └── use cases / module services
       └── repositories and infrastructure ports
            ├── Drizzle + SQLite
            ├── filesystem adapter
            ├── audit writer
            └── process runner
```

- HTTP-слой валидирует вход, вызывает один use case и преобразует известные ошибки в единый формат.
- Module service хранит бизнес-инварианты и координирует repository и инфраструктуру.
- Repository скрывает SQL-выражения и не выходит за свою доменную таблицу.
- Инфраструктурные адаптеры реализуют порты для файловой системы, хеширования, времени и запуска процессов.
- Composition root создаёт зависимости один раз и передаёт их модулям; глобальные синглтоны и скрытые импорты не используются.

Доменные repositories реализуются в backend-модулях, рядом с модулем-потребителем: порт (`*-repository.ts`) и реализация поверх Drizzle (`*-repository.drizzle.ts`) лежат в `apps/backend/src/modules/<domain>/`, сборка реализаций выполняется в composition root (ADR-052). `packages/database` остаётся слоем хранения: схема, миграции, lifecycle подключения, transaction helpers и диагностика; доменные repositories и generic repository framework в нём не размещаются (ADR-002). Транзакцию открывает доменный сервис и передаёт её в repository явно.

### 6.2. REST API

Базовый префикс: `/api/v1`. Для локального приложения версионирование префиксом достаточно; оно не создаёт проблему совместимости между Vue и Node.

Основные группы:

```text
GET    /health
GET    /version
GET    /dashboard

GET    /projects
POST   /projects
GET    /projects/:projectId
PATCH  /projects/:projectId
POST   /projects/:projectId/archive
POST   /projects/:projectId/unarchive
GET    /projects/:projectId/bible
PUT    /projects/:projectId/bible
GET    /projects/:projectId/production-settings
PUT    /projects/:projectId/production-settings

GET    /projects/:projectId/output-profiles
POST   /projects/:projectId/output-profiles
GET    /projects/:projectId/output-profiles/:profileId
PATCH  /projects/:projectId/output-profiles/:profileId
POST   /projects/:projectId/output-profiles/:profileId/archive

GET    /projects/:projectId/characters
POST   /projects/:projectId/characters
GET    /characters/:characterId
PATCH  /characters/:characterId

GET    /characters/:characterId/production-profile
POST   /characters/:characterId/production-profile/versions
GET    /characters/:characterId/production-profile/versions/:versionId
PUT    /characters/:characterId/production-profile/versions/:versionId
POST   /characters/:characterId/production-profile/versions/:versionId/submit
POST   /characters/:characterId/production-profile/versions/:versionId/approve
POST   /characters/:characterId/production-profile/versions/:versionId/archive

GET    /projects/:projectId/canonical-assets
GET    /canonical-assets/:canonicalAssetId
POST   /projects/:projectId/canonical-assets/:characterId/versions
GET    /canonical-assets/:canonicalAssetId/versions/:versionId/content
POST   /canonical-assets/:canonicalAssetId/versions/:versionId/submit
POST   /canonical-assets/:canonicalAssetId/versions/:versionId/approve
POST   /canonical-assets/:canonicalAssetId/versions/:versionId/reject
POST   /canonical-assets/:canonicalAssetId/versions/:versionId/archive
POST   /canonical-assets/:canonicalAssetId/versions/:versionId/restore

GET    /projects/:projectId/assets
POST   /projects/:projectId/assets/import
GET    /assets/:assetId
GET    /assets/:assetId/content
PATCH  /assets/:assetId
DELETE /assets/:assetId
POST   /assets/:assetId/archive
POST   /assets/:assetId/scenes
DELETE /assets/:assetId/scenes/:sceneId
GET    /assets/limits

GET    /projects/:projectId/episodes
POST   /projects/:projectId/episodes
GET    /episodes/:episodeId
PATCH  /episodes/:episodeId
POST   /episodes/:episodeId/archive
DELETE /episodes/:episodeId

GET    /episodes/:episodeId/scenes
POST   /episodes/:episodeId/scenes
GET    /scenes/:sceneId
PATCH  /scenes/:sceneId
DELETE /scenes/:sceneId
POST   /scenes/:sceneId/characters
GET    /scenes/:sceneId/characters
GET    /scenes/:sceneId/canonical-references
POST   /scenes/:sceneId/canonical-references
DELETE /scenes/:sceneId/canonical-references/:characterId/:role
GET    /scenes/:sceneId/character-profiles
PUT    /scenes/:sceneId/character-profiles/:characterId
DELETE /scenes/:sceneId/character-profiles/:characterId
GET    /scenes/:sceneId/composition
PUT    /scenes/:sceneId/composition
POST   /scenes/:sceneId/dialogue/:lineId/voice
POST   /scenes/:sceneId/render

GET    /projects/:projectId/locations
POST   /projects/:projectId/locations
GET    /projects/:projectId/locations/:locationId
PUT    /projects/:projectId/locations/:locationId
POST   /projects/:projectId/locations/:locationId/approve
POST   /projects/:projectId/locations/:locationId/archive

GET    /episodes/:episodeId/script
POST   /episodes/:episodeId/script
PUT    /episodes/:episodeId/script
POST   /episodes/:episodeId/script/submit
POST   /episodes/:episodeId/script/approve
POST   /episodes/:episodeId/script/archive

GET    /scenes/:sceneId/script-lines
POST   /scenes/:sceneId/script-lines
PUT    /scenes/:sceneId/script-lines/:lineId
DELETE /scenes/:sceneId/script-lines/:lineId
PUT    /scenes/:sceneId/script-lines/order

GET    /episodes/:episodeId/storyboard
POST   /scenes/:sceneId/script/sync

GET    /production/engines

GET    /jobs
POST   /jobs
GET    /jobs/:jobId
GET    /jobs/:jobId/logs
GET    /jobs/:jobId/attempts
POST   /jobs/:jobId/cancel

GET    /deletion-operations
GET    /deletion-operations/:operationId
POST   /deletion-operations/:operationId/restore
POST   /deletion-operations/:operationId/purge
POST   /deletion-operations/cleanup

GET    /diagnostics/storage

GET    /integrations/status
POST   /integrations/status/refresh

GET    /voices
POST   /voices
PATCH  /voices/:voiceId
```

`DELETE /episodes/:episodeId` разрешён только для статуса `idea`; остальные эпизоды архивируются. `DELETE /assets/:assetId` запрещён для канонических связей. Физическое удаление проекта через API и UI не реализуется: доступен только `POST /projects/:projectId/archive`, который сохраняет все данные проекта, включая сцены и ассеты, и меняет статус на `archived`. Подтверждение выполняется отдельным флагом и повторным описанием действия в UI.

`POST /projects/:projectId/unarchive` возвращает проекту статус `active`. Физического удаления при архивировании не было, поэтому восстановление возвращает полный исходный набор данных без обратной операции над файлами.

`DELETE /scenes/:sceneId` реализован с проверками зависимостей: при наличии `queued` или `running` job со ссылкой на сцену запрос отклоняется с `409 SCENE_DELETE_BLOCKED` и списком `blockingJobIds` в `details` (ADR-039). Завершённые, упавшие и отменённые jobs сохраняются: у них обнуляется `scene_id`, а результаты и audit log остаются доступными.

`POST /canonical-assets/:canonicalAssetId/versions/:versionId/restore` возвращает архивированную версию в статус `approved`. Запрос отклоняется с `409 CANONICAL_VERSION_SUPERSEDED`, если другая версия уже approved: две approved version одновременно недопустимы (ADR-029).

Канонические маршруты реализованы этапом 8 в модуле `modules/characters` (раздел 9). Версия создаётся из конкретного ассета проекта: ассет переводится в projection-строку каталога (`is_canonical = 1`, `canonical_version_id = <version-id>`), его файл копируется в canonical storage, а содержимое остаётся доступным по `GET /canonical-assets/:canonicalAssetId/versions/:versionId/content`. `POST /canonical-assets/:canonicalAssetId/versions/:versionId/reject` отклоняет версию, отправленную на проверку: версия переводится в `archived`, причина остаётся в `audit_logs`.

`PATCH /projects/:projectId/output-profiles/:profileId` изменяет профиль и увеличивает `revision`; выполняющийся или завершённый render job не затрагивается, потому что job работает по snapshot'у профиля (ADR-032).

`POST /projects/:projectId/output-profiles` создаёт профиль выдачи: роль, соотношение сторон, растр, контейнер, кодек, битрейт, настройки субтитров и политику перекадрирования. Ответ — `201` с полным описанием профиля. Доменные ограничения возвращают собственные коды (`409`), а не общую ошибку валидации.

`POST /scenes/:sceneId/characters` связывает сцену с персонажем. Связь не может пересечь границу проектов: персонаж другого проекта отклоняется с `409 CROSS_PROJECT_REFERENCE` независимо от того, прошло ли тело запроса через frontend, API-клиент или прямой HTTP-вызов (ADR-033). Повторная связь с тем же персонажем идемпотентна и не создаёт дублей.

`GET /scenes/:sceneId/characters` возвращает персонажей, участвующих в сцене: интерфейс выбирает из них персонажа, для которого фиксируется каноническая привязка.

`GET /scenes/:sceneId/canonical-references` возвращает точные утверждённые версии, зафиксированные за сценой по ролям `model_sheet`, `turnaround`, `reference`. `POST /scenes/:sceneId/canonical-references` фиксирует привязку: версия должна быть `approved`, принадлежать тому же персонажу и тому же проекту, а персонаж должен быть связан со сценой через `scene_characters`. Нарушение этих условий отклоняется с `409 CANONICAL_REFERENCE_INVALID`, детали содержат `reason` (`character_not_in_scene`, `character_mismatch`, `version_not_approved`, `version_already_bound`); пересечение границы проектов отклоняется с `409 CROSS_PROJECT_REFERENCE`. Повторная привязка той же роли заменяет версию и остаётся в `audit_logs`. `DELETE /scenes/:sceneId/canonical-references/:characterId/:role` снимает привязку; canonical-файл при этом не удаляется.

`GET /dashboard?projectId=<id>` — агрегат обзора производства: текущий проект, количество эпизодов, последние изменения из `audit_logs`, последние задачи и статус инструментов Integration Registry. Запрос только читает состояние и не пишет `audit_logs`; без `projectId` возвращается пустая сводка.

Маршруты производственного профиля персонажа реализованы этапом 14 в модуле `modules/characters` (раздел 9.6). `GET /characters/:characterId/production-profile` возвращает профиль с историей версий и идентификатором утверждённой версии; `POST …/versions` создаёт черновик (копия утверждённого документа либо пустой профиль — `copyApproved: false`); `PUT …/versions/:versionId` сохраняет документ черновика; `submit`, `approve` и `archive` проводят версию по lifecycle `draft → pending_approval → approved → archived`. Правка доступна только черновику: утверждённая версия — иммутабельный снимок (`409 CHARACTER_PROFILE_VERSION_IMMUTABLE`). `GET /scenes/:sceneId/character-profiles` возвращает привязки персонажей сцены к версиям профиля, `PUT …/character-profiles/:characterId` привязывает утверждённую версию, `DELETE` снимает привязку. Привязать можно только персонажа, участвующего в сцене, и только версию того же персонажа и проекта (`422 CHARACTER_PROFILE_INVALID`, `409 CROSS_PROJECT_REFERENCE`); версия, привязанная к сцене, не архивируется (`409 CHARACTER_PROFILE_IN_USE`).

`GET /jobs/:jobId/logs` отдаёт журнал задачи постранично (ADR-059): параметр `limit` (1…500, по умолчанию 200) ограничивает число записей в ответе, параметр `before` — курсор истории (читаются записи строго старше указанного идентификатора). Ответ содержит `items` (записи по возрастанию идентификатора), `hasMore` (осталась ли история за пределами страницы) и `nextBefore` (курсор подгрузки: идентификатор самой старой записи страницы). Предел применяется в SQL: журнал задачи растёт построчно, а карточка задачи опрашивает его постоянно. Прежнее поле `items` сохранено, новые поля дописаны, поэтому старый клиент продолжает разбирать ответ.

Маршруты анимационной библиотеки реализованы этапом 15 в модуле `modules/animations` (раздел 9.7). `GET /projects/:projectId/animation-clips` возвращает клипы проекта; `POST` создаёт черновик; `GET /projects/:projectId/animation-clips/:clipId` читает клип; `PUT` сохраняет документ черновика; `submit`, `approve` и `archive` проводят клип по lifecycle `draft → pending_approval → approved → archived`. Клип чужого проекта не виден (`404 ANIMATION_CLIP_NOT_FOUND`), правка нечерновика отклоняется (`409 ANIMATION_CLIP_IMMUTABLE`), нарушение правил документа отклоняется одним кодом с перечнем проблем (`422 ANIMATION_CLIP_INVALID`).

Маршруты сценария, раскадровки и локаций реализованы этапом 16 в модуле `modules/script` (раздел 9.8). `GET /projects/:projectId/locations` возвращает переиспользуемые места действия проекта; `POST` создаёт локацию, `PUT` сохраняет её (только в статусе `draft`), `approve` и `archive` проводят локацию по lifecycle `draft → approved → archived`. Фон локации обязан быть ассетом категории `backgrounds` того же проекта (`422 LOCATION_INVALID`), удаления локации нет.

`GET /episodes/:episodeId/script` возвращает активный сценарий эпизода или `null`; `POST` создаёт ревизию сценария (прежняя архивируется, все сцены эпизода переходят в новую), `PUT` сохраняет заголовок, логлайн и синопсис, `submit`, `approve` и `archive` проводят сценарий по lifecycle `draft → pending_approval → approved → archived`. Правка доступна только черновику: утверждённый сценарий — иммутабельный снимок (`409 EPISODE_SCRIPT_IMMUTABLE`).

`GET /scenes/:sceneId/script-lines` возвращает реплики и действия сценария сцены; `POST` добавляет строку, `PUT /scenes/:sceneId/script-lines/:lineId` сохраняет её, `DELETE` удаляет, а `PUT /scenes/:sceneId/script-lines/order` переставляет строки полным списком идентификаторов. Для реплики персонаж обязателен, для действия — нет (`422 SCRIPT_LINE_INVALID`).

`GET /episodes/:episodeId/storyboard` собирает лист кадров эпизода: slug line, тип и движение камеры, локацию, состав персонажей, строки сценария, длительность, накопленное начало, оценку длительности речи и перебор хронометража. Раскадровка — производная модель, отдельного хранилища у неё нет.

`POST /scenes/:sceneId/script/sync` переносит реплики сценария в композицию сцены: идентификатор реплики совпадает с идентификатором строки сценария, поэтому уже сгенерированный голос сохраняется; говорящий персонаж привязывается к сцене, а слои композиции не меняются.

Маршруты монтажа реализованы этапом 17 в модуле `modules/assembly` (раздел 9.9). `GET /episodes/:episodeId/timeline` собирает монтажный лист эпизода: кадры с хронометражом и переходами, аудиодорожки, целевой длительность, профили выдачи, состояние safe area и готовность кадров к сборке. `PUT /episodes/:episodeId/timeline/transitions/:sceneId` ставит переход после кадра (повторный запрос заменяет переход), `DELETE` снимает его и возвращает жёсткую склейку. `GET|POST /episodes/:episodeId/audio-tracks` читает и создаёт дорожки, `PUT|DELETE /episodes/:episodeId/audio-tracks/:trackId` правит и удаляет их. `POST /episodes/:episodeId/render` ставит пакетный рендер сцен эпизода и отвечает списками `enqueued` и `skipped`: одна непотенцируемая сцена не срывает рендер остальных. `POST /episodes/:episodeId/assembly` ставит задачу `assemble_episode`; снимок сборки кладёт backend, поэтому публичная постановка этой задачи через `POST /jobs` отклоняется (`422 DOMAIN_VALIDATION_FAILED`).

Маршруты производственного конвейера сцены реализованы этапом 12 в модуле `modules/production` (раздел 10.6). `PUT /scenes/:sceneId/composition` сохраняет структурированную композицию сцены под зарезервированным ключом `composition` в `scenes.metadata_json`; общий `PATCH /scenes/:sceneId` этот ключ не принимает. `POST /scenes/:sceneId/dialogue/:lineId/voice` синтезирует речь локальным движком и публикует результат как обычный ассет категории `audio`. `POST /scenes/:sceneId/render` ставит задачу `render_scene` со снимком композиции, собранным backend'ом. `GET /production/engines` возвращает фактическую доступность локальных движков (`piper-python`, `piper-cli`, `sapi`, `ffmpeg`) с машинными причинами недоступности; пути на диске наружу не выдаются.

### 6.2.1. Health и version

Оба endpoint'а технические: они не меняют состояние, не пишут `audit_logs` и отвечают HTTP 200, когда доступны. Доступны они всем клиентам, проходящим perimeter, — browser perimeter применяется к ним как к обычным безопасным GET.

`GET /api/v1/health` (ADR-004):

```json
{
  "status": "ok",
  "service": "mig-studio-backend",
  "uptimeSeconds": 12.345,
  "database": {
    "status": "ok",
    "schemaVersion": "0005_generation_models"
  }
}
```

| Поле | Тип | Смысл |
|---|---|---|
| `status` | `ok` \| `degraded` | состояние backend в целом |
| `service` | литерал `mig-studio-backend` | имя сервиса |
| `uptimeSeconds` | число ≥ 0 | время работы процесса backend |
| `database.status` | `ok` \| `unavailable` | доступность базы данных отдельно от backend |
| `database.schemaVersion` | строка \| `null` | тег применённой миграции; `null`, если база недоступна |

`GET /api/v1/version` (ADR-050):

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

| Поле | Тип | Nullable | Источник значения |
|---|---|---|---|
| `service` | литерал `mig-studio-backend` | нет | имя сервиса |
| `version` | непустая строка | нет | версия приложения из `apps/backend/package.json` |
| `schemaVersion` | непустая строка | да: `null` при недоступной БД | тег применённой миграции |
| `build.nodeVersion` | непустая строка | нет | версия Node.js, на которой работает backend |

Контракт version-endpoint'а закрытый: добавление полей (git-ревизия, время сборки, пути) требует отдельного ADR. Недоступность базы не превращается в отказ: `schemaVersion` становится `null`, остальные поля остаются заполненными. Абсолютные пути, параметры запуска и идентификаторы хоста не выдаются.

Единый источник истины по формам ответов — `packages/contracts`: backend проверяет собственный ответ Zod-схемой перед отправкой, frontend разбирает ответ той же схемой. Дублирующая схема во frontend или в backend не допускается.

### 6.3. Формат ошибки

```json
{
  "error": {
    "code": "ASSET_TYPE_MISMATCH",
    "message": "Содержимое файла не соответствует своему типу.",
    "details": { "fileName": "кадр.png", "extension": "png" },
    "requestId": "..."
  }
}
```

Код в примере зарегистрирован в едином реестре `packages/contracts/src/errors.ts`: пример показывает форму конверта, а не отдельный код. Дубликат по SHA-256 ошибкой не является — импорт возвращает существующий ассет с `duplicate = true`.

Во внешнем интерфейсе не передаются stack trace, SQL, абсолютные пути и внутренние имена файлов. Полные детали пишутся в backend log и доступны в диагностическом файле.

Транспортные коды ошибок HTTP-слоя (ADR-051):

| Код | HTTP | Когда применяется |
|---|---:|---|
| `VALIDATION_FAILED` | 400 | входные данные не прошли валидацию (body, query, params) либо иной клиентский отказ 4xx |
| `NOT_FOUND` | 404 | маршрут не найден либо запрошенный ресурс не существует |
| `METHOD_NOT_ALLOWED` | 405 | маршрут существует, но метод не поддерживается |
| `PAYLOAD_TOO_LARGE` | 413 | тело запроса превышает лимит (раздел 14.2) |
| `INTERNAL_ERROR` | 500 | неожиданная внутренняя ошибка сервера |

Машинный реестр кодов и HTTP-статусов — единственный: `packages/contracts/src/errors.ts` (`API_ERROR_CODE_VALUES`, `API_ERROR_HTTP_STATUS`, `apiErrorResponseSchema`). Backend и frontend используют этот реестр, второй реестр не создаётся. HTTP-статус выводится из кода, а не задаётся вызывающим кодом: доменный модуль сообщает код, а не «статус с текстом». Коды в `packages/contracts` и перечень в этом разделе — две проекции одного набора: изменение выполняется в обоих местах одновременно. Доменные коды добавляются в тот же реестр на том этапе, который вводит доменный отказ.

`details` допускает только безопасные машинные данные (например, перечень невалидных полей или `blockingJobIds`); stack trace, SQL, абсолютные пути, текст исключения и секреты в ответе отсутствуют, диагностика остаётся в backend log. Неожиданная внутренняя ошибка отдаёт нейтральное сообщение и код `INTERNAL_ERROR`.

Коды ошибок, введённые решениями ADR-041…ADR-046, и место, где они зафиксированы:

| Код | HTTP | Источник |
|---|---:|---|
| `MASTER_FORMAT_IMMUTABLE` | 409 | master-холст не настраивается (раздел 7.3, ADR-044) |
| `MASTER_ASPECT_RATIO_NOT_ALLOWED` | 409 | master — только `16:9` (раздел 7.3, ADR-044) |
| `OUTPUT_PROFILE_ASPECT_MISMATCH` | 409 | привязка роли профиля к соотношению сторон (раздел 7.6, ADR-044) |
| `ADAPTATION_CHECK_FAILED` | 422 | проверка композиции адаптированного кадра (раздел 7.6.1, ADR-044) |
| `STALE_ATTEMPT_REJECTED` | 409 | сообщение устаревшей попытки (раздел 10.5.8, ADR-043) |
| `ATTEMPT_FENCING_VIOLATION` | 409 | подмена fencing token в протоколе (раздел 10.5.8, ADR-043) |
| `DELETE_TARGET_IN_USE` | 409 | файл используется другой живой сущностью (раздел 8.4.2, ADR-042) |
| `QUARANTINE_MOVE_FAILED` | 500 | ошибка перемещения файла в карантин (раздел 8.4.3, ADR-042) |
| `QUARANTINE_WRITE_FAILED` | 500 | ошибка записи в карантин (раздел 8.4.2, ADR-042) |
| `DESTINATION_CHECKSUM_MISMATCH` | 500 | несовпадение checksum в карантине (раздел 8.4.2, ADR-042) |
| `FILE_IN_USE` | 409 | файл стал используемым после перемещения (раздел 8.4.2, ADR-046) |
| `FILE_ALREADY_MISSING` | 409 | файл отсутствует в обоих путях (раздел 8.4.3, ADR-042) |
| `INSUFFICIENT_SPACE_FOR_QUARANTINE` | 409 | нехватка места на preflight (раздел 8.4.4, ADR-046) |
| `QUARANTINE_STATE_CHANGED` | 409 | проигравшая сторона гонки restore/cleanup (раздел 8.4.4, ADR-046) |
| `QUARANTINE_RESTORE_IMPOSSIBLE` | 409 | payload частично удалён физически (раздел 8.4.4, ADR-046) |
| `PREFLIGHT_FAILED` | 422 | эпизод не проходит контроль качества: есть блокирующие находки (раздел 9.10, ADR-064) |

Коды browser perimeter (`HOST_NOT_ALLOWED`, `ORIGIN_NOT_ALLOWED`, `CSRF_HEADER_MISSING`, `CSRF_HEADER_INVALID`, `CROSS_SITE_REQUEST_BLOCKED`, `REMOTE_ADDRESS_NOT_ALLOWED`) перечислены в разделе 14.2.

Коды, введённые ADR-047 и ADR-048, добавлены в этот реестр при подготовке `docs/IMPLEMENTATION_PLAN.md` (06.12.2026): ранее они были описаны только в разделах 8.4 и 10.5.8 и DATABASE_SCHEMA §4.22/§6.9, из-за чего реализация могла выбрать разные коды для одного и того же отказа.

| Код | HTTP | Источник |
|---|---:|---|
| `ATTEMPT_NOT_PUBLISHABLE` | 409 | попытка не в состоянии `running` либо job не в состоянии `running` — публикация невозможна (раздел 10.5.8, ADR-047) |
| `ATTEMPT_NOT_STARTED` | 409 | у попытки не выделен temp-каталог (раздел 10.5.8, ADR-047) |
| `CANONICAL_DELETE_FORBIDDEN` | 409 | canonical storage не входит в deletable roots (раздел 8.4.2, ADR-048) |
| `DELETE_ROOT_NOT_ALLOWED` | 409 | корень удаления вне закрытого списка deletable roots (раздел 8.4.2, ADR-048) |
| `MANIFEST_INCONSISTENT` | 409 | счётчики манифеста не совпадают с самим манифестом (раздел 8.4.2, ADR-048) |
| `QUARANTINE_RESTORE_TARGET_EXISTS` | 409 | по исходному пути уже есть файл — перезапись запрещена (раздел 8.4.4, ADR-048) |
| `QUARANTINE_CHECKSUM_MISMATCH` | 409 | checksum файла карантина не совпал с манифестом до возврата (раздел 8.4.4, ADR-048) |

События `DELETE_SOURCE_NOT_EMPTY` и `SYMLINK_SKIPPED` не являются HTTP-отказами: они фиксируются в `audit_logs` и в diagnostics, а операция удаления при этом продолжает выполняться по правилам разделов 8.4.3 и 8.4.4.

Коды доменного ядра (этап 4 «Доменное ядро backend») добавлены в реестр `packages/contracts/src/errors.ts` вместе с модулями, которые их вводят:

| Код | HTTP | Источник |
|---|---:|---|
| `DOMAIN_VALIDATION_FAILED` | 422 | нарушение доменной границы входных данных (граница Bible, ADR-035) |
| `CROSS_PROJECT_REFERENCE` | 409 | ссылка пересекает границу проекта (раздел 7.5, ADR-033) |
| `PROJECT_ARCHIVED` | 409 | изменяющая операция в архивном проекте (раздел 7.1, ADR-038) |
| `PROJECT_ARCHIVE_BLOCKED` | 409 | архивирование при `running` job (раздел 7.1, ADR-038) |
| `EPISODE_NUMBER_CONFLICT` | 409 | `episode_number` уже занят в проекте (раздел 7.4) |
| `EPISODE_DELETE_BLOCKED` | 409 | удаление эпизода при `queued`/`running` job (раздел 7.4) |
| `EPISODE_DELETE_NOT_ALLOWED` | 409 | удаление эпизода в статусе, отличном от `idea` (раздел 7.4) |
| `EPISODE_DELETE_FAILED` | 500 | отказ транзакции удаления эпизода (раздел 7.4) |
| `SCENE_DELETE_BLOCKED` | 409 | удаление сцены при `queued`/`running` job (раздел 7.5, ADR-039) |
| `SCENE_DELETE_FAILED` | 500 | отказ транзакции удаления сцены (раздел 7.5, ADR-039) |
| `SCENE_ORDER_CONFLICT` | 409 | `sort_order` уже занят в эпизоде (раздел 7.5) |
| `CHARACTER_NAME_CONFLICT` | 409 | имя персонажа уже занято в проекте (`docs/DATABASE_SCHEMA.md` §4.3) |
| `OUTPUT_PROFILE_ROLE_CONFLICT` | 409 | активный профиль той же роли уже существует (раздел 7.6, ADR-032) |
| `OUTPUT_PROFILE_NAME_CONFLICT` | 409 | имя активного профиля уже занято в проекте (раздел 7.6, ADR-032) |
| `OUTPUT_PROFILE_MASTER_MISMATCH` | 409 | растр master-профиля разошёлся с Production Settings (раздел 7.6, ADR-032) |
| `OUTPUT_PROFILE_ROLE_MISSING` | 409 | в проекте нет активного профиля требуемой роли (раздел 7.6, ADR-032) |
| `OUTPUT_PROFILE_IN_USE` | 409 | профиль выдачи используется эпизодом, его нельзя архивировать (раздел 7.6, ADR-058) |
| `OUTPUT_PROFILE_WRITE_FAILED` | 500 | отказ записи профиля, транзакция откатывается (раздел 7.6, ADR-032) |

`MASTER_FORMAT_IMMUTABLE`, `MASTER_ASPECT_RATIO_NOT_ALLOWED` и `OUTPUT_PROFILE_ASPECT_MISMATCH` входят в доменное ядро этапа 4 и перечислены выше вместе с решениями ADR-041…ADR-046.

Коды Asset Manager и карантина (этап 7) добавлены в реестр `packages/contracts/src/errors.ts` вместе с модулями `assets` и `deletion`. Коды `DELETE_TARGET_IN_USE`, `QUARANTINE_MOVE_FAILED`, `QUARANTINE_WRITE_FAILED`, `DESTINATION_CHECKSUM_MISMATCH`, `FILE_IN_USE`, `FILE_ALREADY_MISSING`, `INSUFFICIENT_SPACE_FOR_QUARANTINE`, `QUARANTINE_STATE_CHANGED`, `QUARANTINE_RESTORE_IMPOSSIBLE`, `CANONICAL_DELETE_FORBIDDEN`, `DELETE_ROOT_NOT_ALLOWED`, `MANIFEST_INCONSISTENT`, `QUARANTINE_RESTORE_TARGET_EXISTS` и `QUARANTINE_CHECKSUM_MISMATCH` уже были описаны выше — здесь перечислены только коды, введённые вместе с реализацией этапа.

| Код | HTTP | Источник |
|---|---:|---|
| `ASSET_TYPE_NOT_ALLOWED` | 415 | тип файла вне allowlist допустимых медиатипов (раздел 8.2) |
| `ASSET_TYPE_MISMATCH` | 422 | содержимое файла не соответствует своему типу (раздел 8.2) |
| `ASSET_IMPORT_LIMIT_EXCEEDED` | 413 | превышен лимит размера файла или пакета импорта (раздел 8.2) |
| `ASSET_IMPORT_FAILED` | 500 | импорт не выполнен: файл не записан или temp-файл не удалён (раздел 8.2) |
| `ASSET_VERSION_CONFLICT` | 409 | предшественник ревизии уже заменён другим ассетом (раздел 8.1) |
| `DELETION_RECOVERY_FAILED` | 500 | startup recovery не смог довести операцию до терминального состояния (раздел 8.4.3) |

Коды Job Manager и Worker Protocol (этап 5) добавлены в реестр `packages/contracts/src/errors.ts` вместе с модулем `jobs`. Часть из них уже была описана в разделах 10.5.4 и 10.5.8 (`STALE_ATTEMPT_REJECTED`, `ATTEMPT_FENCING_VIOLATION`, `ATTEMPT_NOT_PUBLISHABLE`, `ATTEMPT_NOT_STARTED`, `ADAPTATION_CHECK_FAILED`), часть введена вместе с реализацией этапа. Эти коды — одновременно коды ответа API и машинные значения в `jobs.error_code`: реестр остаётся единственным списком известных кодов.

| Код | HTTP | Источник |
|---|---:|---|
| `STALE_ATTEMPT_REJECTED` | 409 | сообщение устаревшей попытки (раздел 10.5.8, ADR-043) |
| `ATTEMPT_FENCING_VIOLATION` | 409 | подмена fencing token в протоколе (раздел 10.5.8, ADR-043) |
| `ATTEMPT_NOT_PUBLISHABLE` | 409 | попытка или job не в состоянии `running` (раздел 10.5.8, ADR-047) |
| `ATTEMPT_NOT_STARTED` | 409 | у попытки не выделен temp-каталог (раздел 10.5.8, ADR-047) |
| `ADAPTATION_CHECK_FAILED` | 422 | проверка композиции адаптированного кадра (раздел 7.6.1, ADR-044) |
| `WORKER_PROTOCOL_MISMATCH` | 409 | нарушение протокола worker'а: несовпадение версии в handshake, неизвестный тип сообщения или нарушение схемы (раздел 10.5.1, 10.5.3, ADR-034) |
| `WORKER_LOST` | 409 | worker не подтвердил heartbeat и исчез (раздел 10.5.4, ADR-034) |
| `RETRY_LIMIT_EXCEEDED` | 409 | исчерпан лимит попыток повторяемой задачи (раздел 10.5.4, ADR-034) |
| `RENDER_ADAPTER_UNAVAILABLE` | 409 | для типа задачи нет доступного исполнителя (раздел 10.2, ADR-034) |
| `RESOURCE_GUARD_FAILED` | 409 | не пройден preflight ресурсов перед тяжёлой задачей (раздел 10.4) |

Коды canonical workflow (этап 8) добавлены в реестр `packages/contracts/src/errors.ts` вместе с модулем `modules/characters`. Всего добавлено 16 кодов. Одиннадцать перечислены ниже; остальные пять (`CANONICAL_VERSION_SUPERSEDED`, `CANONICAL_CHECKSUM_MISMATCH`, `CANONICAL_FILE_MISSING`, `CANONICAL_VERSION_NOT_APPROVABLE`, `CANONICAL_VERSION_ALREADY_APPROVED`) описаны вместе с workflow в разделе 9. Код `CANONICAL_DELETE_FORBIDDEN` введён этапом 7 и остаётся в силе: обычное удаление не применяется к канонической версии.

| Код | HTTP | Источник |
|---|---:|---|
| `CANONICAL_ASSET_NOT_FOUND` | 404 | канонический материал не найден (раздел 9.2) |
| `CANONICAL_VERSION_NOT_FOUND` | 404 | версия не найдена или принадлежит другому материалу (раздел 9.2) |
| `CANONICAL_ENTITY_CONFLICT` | 409 | материал этого вида уже создан параллельным запросом (раздел 9.3) |
| `CANONICAL_VERSION_NOT_SUBMITTABLE` | 409 | отправить на проверку можно только черновик (раздел 9.2) |
| `CANONICAL_VERSION_NOT_ARCHIVABLE` | 409 | версия уже архивирована (раздел 9.2) |
| `CANONICAL_VERSION_NOT_RESTORABLE` | 409 | восстановить можно только архивированную версию (раздел 9.2) |
| `CANONICAL_APPROVAL_CONFLICT` | 409 | состояние версии изменилось параллельной операцией (раздел 9.2, ADR-029) |
| `CANONICAL_REPLACEMENT_REASON_REQUIRED` | 409 | утверждение замены требует непустой причины (раздел 9.3) |
| `CANONICAL_REPLACEMENT_NOT_CONFIRMED` | 409 | замена утверждённого материала требует `confirmReplacement` (раздел 9.3) |
| `CANONICAL_SOURCE_ASSET_INVALID` | 409 | ассет непригоден как источник версии (раздел 9.3) |
| `CANONICAL_ASSET_ARCHIVE_FORBIDDEN` | 409 | обычное архивирование ассета не отзывает canonical-статус (раздел 9.3) |

Коды производственного конвейера сцены (этап 12) добавлены в реестр `packages/contracts/src/errors.ts` вместе с модулем `modules/production`. Шесть кодов перечислены ниже.

| Код | HTTP | Источник |
|---|---:|---|
| `SCENE_COMPOSITION_INVALID` | 422 | композиция нарушает доменные правила или неполна для рендера (раздел 10.6) |
| `TTS_ENGINE_UNAVAILABLE` | 409 | ни один локальный синтезатор речи не доступен (раздел 10.6.2) |
| `TTS_GENERATION_FAILED` | 500 | синтезатор завершился с ошибкой или создал пустой звук (раздел 10.6.2) |
| `RENDER_ENGINE_UNAVAILABLE` | 409 | FFmpeg не найден или не запускается (раздел 10.6.3) |
| `RENDER_SCENE_EMPTY` | 422 | в сцене нет слоёв (раздел 10.6.3) |
| `RENDER_SCENE_FAILED` | 500 | сборка кадра не удалась или результат не прошёл проверку (раздел 10.6.3) |

Коды производственного профиля персонажа (этап 14) добавлены в реестр `packages/contracts/src/errors.ts` вместе с модулем `modules/characters`. Пять кодов перечислены ниже.

| Код | HTTP | Источник |
|---|---:|---|
| `CHARACTER_PROFILE_NOT_FOUND` | 404 | у персонажа нет производственного профиля либо запрошенной версии (раздел 9.6) |
| `CHARACTER_PROFILE_INVALID` | 422 | документ нарушает доменные правила: цикл костей, чужой материал, пустой профиль, персонаж не в сцене, версия не утверждена (раздел 9.6) |
| `CHARACTER_PROFILE_VERSION_IMMUTABLE` | 409 | правка версии, которая не является черновиком (раздел 9.6) |
| `CHARACTER_PROFILE_NOT_APPROVABLE` | 409 | версию нельзя отправить на проверку, утвердить или архивировать из её текущего статуса (раздел 9.6) |
| `CHARACTER_PROFILE_IN_USE` | 409 | версия привязана к сцене: её нельзя архивировать, а новую версию нельзя утвердить поверх неё (раздел 9.6, ADR-060) |

Коды анимационной библиотеки (этап 15) добавлены в реестр `packages/contracts/src/errors.ts` вместе с модулем `modules/animations`. Четыре кода перечислены ниже.

| Код | HTTP | Источник |
|---|---:|---|
| `ANIMATION_CLIP_NOT_FOUND` | 404 | клип не найден в проекте (раздел 9.7) |
| `ANIMATION_CLIP_INVALID` | 422 | документ клипа нарушает доменные правила: первый ключевой кадр не в 0 мс, времена не возрастают, ключевой кадр за пределами длительности, дорожка кости без роли (раздел 9.7) |
| `ANIMATION_CLIP_IMMUTABLE` | 409 | правка клипа, который не является черновиком (раздел 9.7) |
| `ANIMATION_CLIP_NOT_APPROVABLE` | 409 | клип нельзя отправить, утвердить или архивировать из его текущего статуса (раздел 9.7) |

Ошибка постановки сцены использует существующий код `SCENE_COMPOSITION_INVALID`
(422) с уточняющей причиной в `details.reason`: клип не найден, не утверждён,
не принадлежит проекту или несовместим с профилем персонажа (раздел 9.7).

Коды сценария, раскадровки и локаций (этап 16) добавлены в реестр
`packages/contracts/src/errors.ts` вместе с модулем `modules/script`. Шесть
кодов перечислены ниже.

| Код | HTTP | Источник |
|---|---:|---|
| `LOCATION_NOT_FOUND` | 404 | локация не найдена в проекте (раздел 9.8) |
| `LOCATION_INVALID` | 422 | фон локации не является ассетом категории `backgrounds` того же проекта; локация не в статусе `draft`; название локации уже занято (раздел 9.8) |
| `EPISODE_SCRIPT_NOT_FOUND` | 404 | у эпизода нет активного сценария (раздел 9.8) |
| `EPISODE_SCRIPT_IMMUTABLE` | 409 | правка сценария, который не является черновиком, или строки сцены, входящей в такой сценарий (раздел 9.8) |
| `EPISODE_SCRIPT_NOT_APPROVABLE` | 409 | недопустимый переход статуса сценария: не черновик, не отправлен на проверку или пустой сценарий (раздел 9.8) |
| `SCRIPT_LINE_INVALID` | 422 | строка сценария нарушает доменные правила: у реплики нет персонажа, у действия есть персонаж, позиция вне диапазона или новый порядок не содержит всех строк ровно по одному разу (раздел 9.8) |

Коды монтажа эпизода (этап 17) добавлены в тот же реестр
`packages/contracts/src/errors.ts` вместе с модулем `modules/assembly`. Пять
кодов перечислены ниже.

| Код | HTTP | Источник |
|---|---:|---|
| `TIMELINE_TRANSITION_INVALID` | 422 | переход нарушает доменные правила: он стоит после последнего кадра, длительность вне диапазона `1…MAX_TRANSITION_DURATION_MS` или превышает длительность меньшего из соседей (раздел 9.9) |
| `AUDIO_TRACK_INVALID` | 422 | аудиодорожка нарушает доменные правила: ассет не является аудиофайлом проекта, громкость вне `0…1` или точка входа отрицательна (раздел 9.9) |
| `ASSEMBLY_EMPTY` | 409 | у эпизода нет сцен, поэтому собирать нечего (раздел 9.9) |
| `ASSEMBLY_SCENE_RENDER_MISSING` | 409 | у части сцен нет успешного `render_scene` в master-профиле; в ответе перечислены недостающие сцены (раздел 9.9) |
| `ASSEMBLY_FAILED` | 500 | сборка эпизода завершилась техническим отказом: FFmpeg вернул ошибку или результат не прошёл проверку `ffprobe` (раздел 9.9) |

Коды локальной генерации изображений (этап 19) добавлены в тот же реестр
`packages/contracts/src/errors.ts` вместе с модулем `modules/generation`. Восемь
кодов перечислены ниже.

| Код | HTTP | Источник |
|---|---:|---|
| `GENERATION_ENDPOINT_NOT_LOCAL` | 422 | адрес локального сервера ComfyUI не loopback: `127.0.0.1`, `::1` или `localhost` (раздел 9.11) |
| `GENERATION_ENDPOINT_UNAVAILABLE` | 409 | ComfyUI не настроен или не отвечает; причина в `details.reason` (`not_configured`, `not_reachable`, `timeout`, `http_error`) (раздел 9.11) |
| `GENERATION_MODEL_NOT_FOUND` | 404 | модели нет в реестре генерации (раздел 9.11) |
| `GENERATION_MODEL_NOT_APPROVED` | 422 | карточка модели не утверждена пользователем (раздел 9.11) |
| `GENERATION_MODEL_LICENSE_RESTRICTED` | 422 | лицензия модели не разрешает коммерческое использование (раздел 9.11) |
| `GENERATION_MODEL_FILE_MISSING` | 409 | файла чекпойнта нет в каталоге установки ComfyUI (раздел 9.11) |
| `GENERATION_FAILED` | 500 | генерация не выполнена: ошибка workflow, таймаут или результат не прошёл проверку PNG (раздел 9.11) |
| `GENERATION_ASSET_REGISTRATION_FAILED` | 500 | опубликованный результат не зарегистрирован в Asset Manager (раздел 9.11) |

Клиентские коды интерфейса лежат вне серверного реестра: они описывают
состояние браузера, а не ответ backend, поэтому в `packages/contracts/src/errors.ts`
они не попадают (ADR-059). Их источник истины — `apps/frontend/src/shared/api/errors.ts`:

| Код | Когда применяется |
|---|---|
| `BACKEND_UNAVAILABLE` | запрос не дошёл до сервера или ответ не пришёл (`TransportError`), либо истёк предел ожидания запроса (30 с по умолчанию) |
| `CONTRACT_MISMATCH` | ответ сервера не соответствует Zod-схеме контракта |
| `REQUEST_ABORTED` | запрос отменён приложением: перезагрузкой ресурса, уходом со страницы или кнопкой отмены импорта |
| `CLIENT_ERROR` | ошибка в коде интерфейса: причина не в соединении и не в данных проекта; полное описание пишется в консоль браузера |

Отмена запроса не является отказом: `useResource` не переводит ресурс в
состояние «ошибка», а страницы не показывают отменённый запрос как проблему.

### 6.4. Runtime и порты

| Режим | Процесс | Значение по умолчанию |
|---|---|---:|
| Development | Vite dev server | `http://127.0.0.1:5173` |
| Development | Fastify API | `http://127.0.0.1:3210` |
| Production | Fastify API + built Vue static | `http://127.0.0.1:3210` |

Порт backend переопределяется `MIG_BACKEND_PORT`, storage root — `MIG_STORAGE_ROOT`. Storage root по умолчанию располагается вне каталога установки приложения: пользовательские данные не смешиваются с исполняемыми файлами и переживают переустановку. Defaults хранятся в backend configuration module, а не дублируются во frontend. Root command `npm run dev` поднимает оба development-процесса; `npm run build && npm start` — один production server.

Production-сервер отдаёт три группы ресурсов с одного origin:

| Ресурс | Путь | Источник |
|---|---|---|
| REST API | `/api/v1/*` | backend |
| Собранный SPA | `/`, `/assets/*`, fallback на `index.html` | каталог `apps/frontend/dist` |
| Опубликованные результаты задач | `/renders/*` | `<storageRoot>/renders` |

Каталог собранного frontend переопределяется `MIG_FRONTEND_DIST`; пустое значение отключает раздачу SPA, и backend остаётся API-сервером. Пути внутри обоих каталогов нормализуются, выход за пределы каталога запрещён. Раздача реализована на `node:fs` без новых зависимостей.

## 7. Управление проектами, библией и эпизодами

### 7.1. Project

`Project` — корень владения данными. Он содержит идентификатор, название, описание, даты, состояние и ссылку на `Project Bible`. Список персонажей, эпизодов и ассетов вычисляется запросами по `project_id`, а не хранится как денормализованный JSON.

Проект создаётся через REST и в рамках одной транзакции получает:

1. запись `projects`;
2. запись `project_bible` с редактируемыми значениями по умолчанию;
3. запись `production_settings` с техническими значениями по умолчанию;
4. две записи `output_profiles` из константы `DEFAULT_OUTPUT_PROFILES`: `role = 'master'` (Master 16:9) и `role = 'adapted'` (Adapted 9:16);
5. начальную структуру каталогов;
6. audit log.

Начальный проект «Мирон и Гера» создаётся seed-миграцией только при пустой базе. Seed не создаёт персонажей, изображения или вымышленные биографические данные.

#### Политика архивирования (ADR-038)

Архивирование — основной способ вывести проект из активной работы. Оно не удаляет данные: меняется только `projects.status` на `archived`.

| Ситуация | Результат |
|---|---|
| Есть `running` job | `409 PROJECT_ARCHIVE_BLOCKED`, в `details` — `blockingJobIds`; состояние не меняется |
| Есть `queued` job | задачи отменяются в той же транзакции, что и архивирование; для каждой пишется audit `job.cancelled` с причиной `project_archived` |
| Есть только `completed`, `failed`, `cancelled` jobs | архивирование разрешено; история задач сохраняется |
| Проект уже `archived` | повторный вызов возвращает текущее состояние без изменений |

После архивирования:

- создание новых job запрещено — `409 PROJECT_ARCHIVED`;
- изменяющие операции запрещены: project, bible, production settings, output profiles, characters, episodes, scenes, импорт ассетов, canonical approve — `409 PROJECT_ARCHIVED`;
- разрешены чтение, просмотр audit log, просмотр jobs, экспорт и `unarchive`.

#### Политика чтения архивного проекта (ADR-058)

Политика выбирается один раз и применяется ко всем модулям: **архивный проект читается, но не принимает запись**. Архив означает «сделано, но не в работе», а не «недоступно», поэтому просмотр проекта, эпизодов, сцен, персонажей, канонических материалов, профилей выдачи, ассетов, Bible и Production Settings остаётся возможным.

| Модуль | Чтение | Запись |
|---|---|---|
| `projects` | разрешено | `409 PROJECT_ARCHIVED` |
| `episodes` | разрешено | `409 PROJECT_ARCHIVED` |
| `scenes` | разрешено | `409 PROJECT_ARCHIVED` |
| `characters` / `canonical` | разрешено | `409 PROJECT_ARCHIVED` |
| `output-profiles` | разрешено | `409 PROJECT_ARCHIVED` |
| `assets` | разрешено | `409 PROJECT_ARCHIVED` |

Проверка существования проекта на чтении выполняется через `requireReadableProject`, проверка активности — только на записи через `requireActiveProject`. Разные политики в разных модулях недопустимы: если владелец студии решит, что архив должен быть скрыт полностью, изменение вносится во все модули разом.

Фоновые операции не должны незаметно менять данные архивного проекта: worker, завершивший job после архивирования, дописывает только технические поля job (`finished_at`, `output_json`, `error_code`) и пишет `job_logs`; изменения содержимого проекта, сцен и ассетов отклоняются.

### 7.2. Project Bible

`Project Bible` хранится в отдельной строке `project_bible` и содержит только творческие разделы:

- `visual_style`;
- `script_rules`;
- `metadata`.

JSON используется внутри одной логической секции, чтобы атомарно обновить весь раздел.

Граница ответственности (ADR-035):

1. Bible хранит **правила и художественные договорённости**, а не структурированные данные сущностей.
2. Персонажи — нормализованные сущности в таблице `characters` со своим lifecycle, approval status и связями с каноническими версиями. Структурированных данных персонажей в Bible нет.
3. Bible **может** описывать правила работы с персонажами — например, как рисовать глаза или как строить диалоги. Это правила для всех персонажей, а не запись конкретного персонажа.
4. Канонические материалы и их версии — отдельная модель хранения, не производная от Bible и не её часть.
5. Zod-схема секции запрещает структурированные списки персонажей, canonical versions и ассетов.

Изменения раздела проходят через audit log: сохраняются actor, время, project и краткое описание изменённых полей. Полные старые значения в первый этап не помещаются, чтобы не создавать скрытую систему версионирования; полный snapshot Bible предусмотрен отдельным ADR на следующем этапе.

### 7.3. Production Settings

`Production Settings` — самостоятельная проектная сущность, а не раздел Bible. Она хранится в отдельной строке `production_settings` и описывает техническую конфигурацию производства:

- FPS;
- рабочий холст (`master_width`, `master_height`, `master_aspect_ratio`);
- параметры рендеринга;
- политика выдачи по умолчанию;
- прочие настройки производства.

Творческие правила (стиль, сценарные ограничения) остаются в Project Bible. Смешение доменов исключено: у Bible и Production Settings разные потребители, разные темпы изменений и один authoritative source на каждый домен. Изменения настроек пишутся в audit log отдельным типом действия.

Production Settings отвечает на вопрос **«как снимаем»**, Output Profiles — на вопрос **«что отдаём»**. Конкретный растр, контейнер, кодек, битрейт, субтитры и политика перекадрирования выхода не дублируются в Production Settings: они принадлежат профилю (раздел 7.6).

В Foundation master-холст не настраивается пользователем: он закреплён на `1920×1080`, `16:9` (ADR-044). Изменение master-растра отклоняется с `409 MASTER_FORMAT_IMMUTABLE`, а `master_aspect_ratio`, отличный от `16:9`, — с `409 MASTER_ASPECT_RATIO_NOT_ALLOWED`. Вертикальный `9:16` существует только как адаптированный Output Profile и не может быть назначен master'ом ни через API, ни через seed. Система произвольных master-форматов не проектируется: иной master — отдельное решение с отдельным ADR.

Проверка неизменности сравнивает переданный растр с текущими значениями настроек (ADR-058): форма, отправляющая растр целиком вместе с новым FPS, принимается и меняет только FPS. Отказ возникает при фактическом изменении растра, а не при самом факте передачи полей.

### 7.4. Episode

`Episode` владеет собственной структурой каталогов:

```text
storage/projects/<project-id>/episodes/<episode-id>/
```

Создание эпизода:

1. валидирует уникальный `episode_number` внутри проекта;
2. создаёт episode row;
3. создаёт каталог;
4. записывает audit log.

Эпизоды в состоянии `idea` можно удалить после подтверждения. Удаление каскадно удаляет сцены и освобождает episode association у обычных ассетов, но сами ассеты остаются в библиотеке проекта. Удаление эпизода блокируется при наличии `queued` или `running` job: `409 EPISODE_DELETE_BLOCKED`.

### 7.5. Scene

`Scene` — независимая единица производства. На первом этапе доступны CRUD-операции и структура данных; полноценный storyboard editor не реализуется.

Связи с персонажами и ассетами нормализованы через `scene_characters` и `scene_assets`. Для персонажа сцена дополнительно фиксирует точную canonical version через `scene_canonical_references`: это позволяет воспроизвести render manifest и запрещает молчаливое переключение сцены на новую версию после approval. Благодаря этому отдельную сцену можно подготовить и отрендерить, не копируя весь эпизод.

Все связи сцены принадлежат одному проекту, и это обеспечено ограничениями SQLite, а не только проверками сервиса (ADR-033): `scenes.project_id` участвует в composite foreign key на `episodes`, а join-таблицы `scene_characters`, `scene_assets` и `scene_canonical_references` содержат `project_id` и ссылаются на родителей по паре `(project_id, id)`. Попытка связать сцену с персонажем, ассетом или canonical material другого проекта отклоняется базой данных с `FOREIGN KEY constraint failed`.

Ответ `PATCH /scenes/:id` собирается из фактически сохранённого значения (ADR-058): сохранённый зарезервированный ключ `composition` присутствует в ответе, а список `changedFields` в журнале действий содержит только действительно изменившиеся поля. Идемпотентный PATCH не выглядит как правка.

#### Политика удаления сцены (ADR-039)

| Ситуация | Результат |
|---|---|
| Есть `queued` или `running` job со ссылкой на сцену | удаление запрещено: `409 SCENE_DELETE_BLOCKED`, в `details` — `blockingJobIds` |
| Есть `completed`, `failed`, `cancelled` job | удаление разрешено; job сохраняются, `scene_id` обнуляется, результаты и audit не теряются |
| Scene link на asset | link удаляется cascade; сам asset остаётся в библиотеке |
| Scene link на character | link удаляется cascade; character и его canonical materials не затрагиваются |
| Canonical reference | reference-row удаляется cascade; canonical version и canonical file сохраняются |
| Render output | файл результата не удаляется: render output лежит в отдельном корне `storage/renders/<job-id>` и не входит в каталог сцены; рабочие файлы сцены переносятся в quarantine, а не стираются |

Порядок операций в одной транзакции: обнуление `jobs.scene_id` → удаление сцены (cascade для links и references) → запись `audit_logs` с `action = 'scene.deleted'`. Проверка блокирующих job выполняется до открытия транзакции, поэтому блокирующее состояние не меняется частично.

### 7.6. Output Profiles

`Output Profile` — проектная сущность, описывающая один выходной формат. Она принадлежит таблице `output_profiles` и не является подразделом Production Settings или Bible (ADR-032).

Профиль хранит:

- `role` — `master` или `adapted`;
- отображаемое имя;
- соотношение сторон, ширину и высоту;
- контейнер экспорта (`mp4`, `mov`, `mkv`, `webm`);
- кодек (`h264`, `h265`, `vp9`, `av1`);
- битрейт;
- настройки субтитров (`none`, `burn_in`, `sidecar`) с параметрами шрифта и отступов;
- политику перекадрирования (`fit_center_safe_area`, `crop_center`, `letterbox`) и safe area;
- `revision` — счётчик изменений;
- `status` — `active` или `archived`.

Границы хранения:

| Домен | Владелец | Ответственность |
|---|---|---|
| Как снимаем | `production_settings` | FPS, рабочий холст, параметры рендеринга, политика выдачи по умолчанию |
| Что отдаём | `output_profiles` | растр, контейнер, кодек, битрейт, субтитры, перекадрирование конкретного выхода |

Встроенные значения Master 16:9 и Adapted 9:16 заданы application constant `DEFAULT_OUTPUT_PROFILES` и копируются в строки проекта при его создании. Глобальной таблицы шаблонов нет: это исключает второй источник истины и проблему NULL-уникальности, аналогичную `voice_models`.

В проекте не может быть двух активных профилей одной роли: это обеспечивает partial unique index `uq_output_profiles_project_role`. Растр master-профиля обязан совпадать с `production_settings.master_width`/`master_height`/`master_aspect_ratio`; проверка выполняется сервисом при записи профиля и повторно startup-диагностикой. Расхождение — `409 OUTPUT_PROFILE_MASTER_MISMATCH`.

Роль профиля задаётся allowlist `master`/`adapted`. Если операция требует роль, для которой в проекте нет активного профиля, операция отклоняется с `409 OUTPUT_PROFILE_ROLE_MISSING`: job не ставится, а существующий эпизод не может ссылаться на отсутствующую роль.

Проверка роли выполняется только при фактическом назначении (ADR-058): `PATCH /episodes/:id` проверяет активность профиля роли, только если роль передана и отличается от текущей. Правка названия или описания эпизода не зависит от состояния профиля.

Эпизод хранит роль, а не идентификатор профиля: активный профиль роли в проекте один. Поэтому архивирование профиля, на который ссылается хотя бы один эпизод, отклоняется с `409 OUTPUT_PROFILE_IN_USE`: иначе роль исчезла бы из-под живых эпизодов. Число ссылок считается одним SQL-запросом по `episodes.primary_profile_role` и `episodes.secondary_profile_role`.

Роль жёстко связана с соотношением сторон (ADR-044):

| Роль | `aspect_ratio` | Растр | Источник |
|---|---|---|---|
| `master` | только `16:9` | совпадает с `production_settings.master_*` | единственный master-формат Foundation |
| `adapted` | только `9:16` | 1080×1920 | адаптация master-кадра |

Наружение связи — `409 OUTPUT_PROFILE_ASPECT_MISMATCH`. Случайное назначение `9:16` в роль `master` невозможно: ни через API профилей, ни через изменение Production Settings, ни через импорт проекта.

Привязка к render job: при постановке job профиль копируется в `jobs.input_json` как `outputProfileSnapshot` вместе с `outputProfileId` и `outputProfileRevision`. Render worker читает только snapshot. Поэтому изменение профиля после постановки job не влияет ни на выполняющийся, ни на завершённый job, а результаты остаются воспроизводимыми.

Визуальный редактор кадрирования не создаётся: `reframe_policy_json` хранит выбранную политику и safe area, ручная разметка кадра отложена.

### 7.6.1. Адаптация вертикального кадра

`adapted`-профиль — не второй master. Он описывает, как вертикальный выход получается из единственного master-кадра 16:9.

Политики перекадрирования:

| Политика | Поведение | Когда допустима |
|---|---|---|
| `fit_center_safe_area` (по умолчанию) | master-кадр масштабируется по ширине и центрируется по вертикали; вертикальные поля заполняются фоном сцени | всегда |
| `crop_center` | кадр обрезается по горизонтали | только если bounding box'ы ключевых объектов остаются внутри safe area |
| `letterbox` | добавляются верхняя и нижняя полосы | всегда; содержимое не обрезается |

Safe area задаётся профилем в долях кадра и служит границей, за которую не выходят ни ключевые объекты, ни текст.

Проверка композиции выполняется backend'ом до публикации результата:

1. все ключевые объекты сцены целиком внутри safe area целевого профиля;
2. субтитры и текстовые элементы не пересекают safe area субтитров, минимальная высота текста соблюдена;
3. доля площади кадра, занятая содержимым сцены, не ниже порога профиля — «пустой» вертикальный кадр считается ошибкой адаптации, а не допустимым результатом;
4. использованная политика и результат проверки записываются в render manifest, поэтому адаптация воспроизводима.

Нарушение любого пункта — job в статусе `failed` с кодом `ADAPTATION_CHECK_FAILED`. Worker не может отметить адаптацию успешной в обход проверки: публикация результата проходит через правила fencing (раздел 10.5.8).

## 8. Asset Manager

### 8.1. Модель владения

Обычный ассет принадлежит ровно одному проекту и может быть дополнительно связан с одним эпизодом. Связь с эпизодом не определяет владение: при удалении эпизода ассет остаётся в библиотеке.

`Asset` хранит:

- ID и название;
- категорию;
- описание;
- относительный путь внутри `storage`;
- MIME type и размер;
- SHA-256;
- дату создания и обновления;
- статус;
- `project_id` и опциональный `episode_id`;
- признак canonical linkage;
- JSON metadata.

Ревизии обычных ассетов не выделены в отдельную таблицу: связь «ревизия заменяет ревизию» хранится в `assets.metadata_json` (`revision.supersedesAssetId` / `revision.supersededByAssetId`). У одного ассета не может быть двух преемников: попытка назначить преемника уже заменённому ассету отклоняется с `409 ASSET_VERSION_CONFLICT`.

### 8.2. Импорт

Импорт потоковый: содержимое файла не загружается в память целиком. Multipart-поток читается частями и пишется во временный файл, SHA-256 вычисляется по ходу записи.

Параметры импорта (`category`, `episodeId`, `description`) передаются в query-строке запроса, а не multipart-полями: иначе порядок полей относительно файлов влиял бы на результат импорта. Multipart-поля не используются.

Порядок импорта:

1. проверить project и episode;
2. проверить настраиваемые лимиты: `1 GB` на файл и `5 GB` на пакетный импорт;
3. проверить свободное место в storage root с учётом лимитов и текущего размера файла;
4. проверить расширение, MIME type, magic bytes и запрещённые типы;
5. нормализовать имя файла без потери исходного display name;
6. записать поток во временный файл внутри `storage/temp`, контролируя фактический размер и прерывая запись при превышении лимита;
7. вычислить SHA-256 по потоку;
8. проверить дубликат в пределах проекта;
9. создать ID ассета и финальный каталог;
10. атомарно переместить temp-файл в `storage/assets/<project-id>/<asset-id>`;
11. создать транзакцию записи metadata и audit log;
12. при ошибке транзакции или прерывании потока удалить temp-файл и созданный файл.

Оба лимита настраиваются в `app_settings` и могут быть переопределены; фактические значения видны в Settings и в diagnostics. При превышении лимита пользователь получает понятное сообщение с фактическим и допустимым значением, а временный файл удаляется.

Имя файла в каталоге ассета приводится к безопасному виду (ADR-056): небезопасные символы заменяются, зарезервированные имена Windows (`CON`, `NUL`, `COM1`—`COM9`, `LPT1`—`LPT9`) проверяются по основе имени без учёта расширения — `con.png` нельзя создать на Windows, поэтому основа получает безопасный префикс (`_con.png`), а импорт не отклоняется. Длина имени ограничена целиком (120 символов), расширение ограничивается отдельно (16 символов), поэтому итоговое имя никогда не превышает лимит и сохраняет расширение, по которому определяется тип файла. Отображаемое имя (`name`) при этом не меняется.

Очистка временного файла не маскирует исходную ошибку импорта (ADR-056): поток записи закрывается до удаления файла, удаление повторяется несколько раз с паузой (файл может быть ещё не освобождён антивирусом), а ошибка очистки пишется в лог и не заменяет причину отказа. Пользователь всегда видит настоящую причину: «файл превышает лимит», а не «не удалось удалить временный файл».

Проверка дубликата по SHA-256 уменьшает расход диска, но одинаковая hash-сумма не означает полное совпадение метаданных. API возвращает существующий ассет и флаг `duplicate: true`; принудительная загрузка запрещена на первом этапе.

#### 8.2.1. Чтение библиотеки (ADR-057)

Библиотека ассетов проекта читается постранично, а не целиком:

- `assets.listByProject` получает `limit`/`offset`; предел применяется в SQL, сортировка — `createdAt, id`, поэтому страницы не пересекаются при равных timestamps;
- значение по умолчанию — `DEFAULT_ASSET_LIST_LIMIT = 500`; клиент может задать `limit` в диапазоне 1…500 и `offset` ≥ 0 через `assetListQuerySchema` (числовые query-параметры разбираются через `z.preprocess`, потому что `parseDomainBody` не выполняет coercion);
- связанные данные страницы читаются пачками: преемники ревизий — одним запросом по списку `assetId` (`AssetRepository.findRevisionSuccessors`), связи со сценами — одним запросом (`AssetSceneLinkRepository.listByAssets`). Запроса на каждый ассет в цикле нет;
- клиент читает страницы подряд и собирает библиотеку целиком: ограничение выборки не скрывает данные пользователя.

Поиск по имени остаётся `LIKE '%...%'` и не использует индекс `idx_assets_name`.
Переход на FTS5 — отдельная работа с новой схемой и миграцией; в ADR-057 он сознательно не входит. Порог для перехода — библиотека свыше нескольких тысяч ассетов.

### 8.3. Безопасность путей

- Все пути в БД хранятся как POSIX-относительные.
- Клиент не может задать storage path.
- Имена каталогов формируются из UUID, а не из пользовательского имени.
- `path.resolve` результат обязан находиться внутри разрешённого корня.
- Запрещены `..`, absolute paths, UNC paths, alternate data streams и symlink/reparse point вне разрешённого корня.
- Пользовательские поля никогда не передаются в shell command.

Канонизация пути (ADR-048). Внутри хранилища разделитель — только `/`; обратный слэш приводится к `/` **до** любых проверок. Затем применяется нормализация (`path.posix.normalize`) и проверяются два условия: результат остаётся относительным и не содержит `..`. Пустой сегмент, `.`, drive letter, UNC-префикс, NUL и управляющие символы отклоняются. Сравнение на дубли выполняется по канонической форме; на Windows сравнение регистронезависимое.

Containment проверяется по каждому компоненту пути, а не только по итоговой строке: перед каждой файловой операцией (чтение, перемещение, удаление, восстановление) ни один компонент не должен быть symlink/reparse point. Обход дерева при построении манифеста выполняется по `lstat`, symlink-запись не является файлом манифеста и её назначение не читается. Полные правила — `docs/DATABASE_SCHEMA.md`, §4.22.1.

### 8.4. Безопасное удаление содержимого (ADR-037, ADR-042)

SQLite и filesystem не имеют общей атомарной транзакции, поэтому удаление разбито на фазы с журналом `deletion_operations` и построчным манифестом `deletion_manifest_entries`. Простого «удалить строку, потом удалить файл» недостаточно: авария между шагами либо потеряет файл, либо оставит невидимый orphan.

```text
Preflight → транзакция 1 (prepared + манифест) → перемещение файлов (moving)
          → транзакция 2 (metadata_deleted) → срок хранения карантина
          → восстановление (restored) ИЛИ очистка (deleting → completed)
```

#### 8.4.1. Два объёма удаления

Удаление одного файла и удаление каталога с файловым деревом — разные операции по смыслу, но одна модель учёта:

| | Один файл | Каталог / дерево |
|---|---|---|
| Что удаляется | файл ассета | каталог сцены или эпизода со всем содержимым |
| Манифест | ровно одна запись | запись на каждый файл |
| Источник состава | `assets.stored_path` | обход каталога с детерминированной сортировкой по относительному пути |
| Что происходит с каталогом | каталог ассета удаляется из исходного места, только когда файл перемещён и каталог пуст | каталог удаляется из исходного места, только когда все файлы манифеста перемещены и каталог пуст |

Обе операции проходят одинаковые фазы, обе восстанавливаются одинаково и обе используют один журнал. Различие только в количестве записей манифеста.

#### 8.4.2. Манифест удаляемого содержимого

Манифест — единственный источник истины о том, что именно удаляется. В него попадают только файлы, принадлежащие удаляемой сущности. Каждая запись содержит:

- относительный путь файла внутри удаляемого корня в канонической форме;
- индивидуальный SHA-256 файла;
- размер в байтах;
- original-путь (до перемещения) и quarantine-путь;
- статус перемещения: `pending`, `moved`, `verified`, `deleted`, `restored`, `missing`, `failed`.

`relative_path` — канонический относительный путь, а `original_path` и `quarantine_path` — производные значения (`root_path + '/' + relative_path` и `quarantine_root_path + '/' + relative_path`). Источником истины является `relative_path`: перед каждой файловой операцией путь вычисляется заново из корня и канонического пути, поэтому подмена сохранённого `original_path` не может вывести операцию за пределы разрешённого корня.

Правила, обеспечивающие безопасность:

1. **Посторонние файлы не удаляются.** Физическое удаление выполняется только для строк манифеста и только по вычисленному quarantine-пути с повторной сверкой SHA-256. Файл, не перечисленный в манифесте, не перемещается и не удаляется никогда — даже если лежит внутри удаляемого каталога.
2. **Используемые файлы не удаляются.** Если файл из удаляемого дерева указан в `stored_path` другой живой сущности, операция отклоняется с `409 DELETE_TARGET_IN_USE`. Проверка повторяется перед каждым физическим удалением: если файл успел стать используемым, запись манифеста переводится в `failed` с кодом `FILE_IN_USE` и не удаляется.
3. **Канонические файлы не входят в workflow.** Canonical storage не является deletable root: удаление canonical projection обычным workflow запрещено с `409 CANONICAL_DELETE_FORBIDDEN`, канонические файлы удаляются только через отдельный подтверждаемый privileged workflow.
4. **Целостность проверяется до удаления metadata.** Checksum каждого перемещённого файла пересчитывается в карантине; несовпадение — код `DESTINATION_CHECKSUM_MISMATCH`, файл не удаляется, но и не остаётся в карантине навсегда: он возвращается на исходное место откатом перемещения, иначе metadata сущности продолжала бы ссылаться на несуществующий файл. Операция переходит в `aborted` и не переходит в `metadata_deleted`.
5. **Ошибки записи и перемещения фиксируются явно.** Ошибка записи в карантин — `QUARANTINE_WRITE_FAILED`, ошибка отдельного rename — `QUARANTINE_MOVE_FAILED` с указанием относительного пути файла.
6. **Корень удаления проверяется по allowlist.** Операция выполняется только для корней из закрытого списка deletable roots (`assets/<project-id>/<asset-id>`, `projects/<project-id>/scenes/<scene-id>`, `projects/<project-id>/episodes/<episode-id>`); любой другой корень отклоняется на preflight с `409 DELETE_ROOT_NOT_ALLOWED`.
7. **Symlink не попадает в манифест.** Обход выполняется по `lstat`; symlink/reparse point не читаются и не следуются, перед каждой файловой операцией проверяется no-follow по всем компонентам пути. Пропущенный symlink фиксируется в `audit_logs` как `SYMLINK_SKIPPED` с относительным путём.
8. **Счётчики манифеста вычисляются, а не задаются.** `manifest_entry_count` и `total_bytes` вычисляются по манифесту и сверяются на preflight и при recovery.
9. **Исчезнувший файл — доменный исход, а не сбой (ADR-056).** Файл может исчезнуть между проверкой и чтением: антивирус забрал его или параллельная операция успела перенести. Такой файл не попадает в манифест, его путь фиксируется в списке `missingPaths` и в `audit_logs` как `deletion.files_missing` с `code: 'FILE_ALREADY_MISSING'`; исчезнувший корень удаления даёт `409 FILE_ALREADY_MISSING`, а не `500`. Остальные файлы обходятся как обычно: одно исчезновение не отменяет удаление остальных.
10. **Манифест строится одним обходом (ADR-056).** Состояние каждого пути читается ровно один раз: один вызов `lstat` на файл и один на каталог. Повторный полный обход дерева не выполняется; посторонние файлы определяются сравнением состава каталогов со снимками обхода, без `lstat` и без рекурсии.
11. **Манифест операции читается один раз (ADR-057).** После цикла перемещений манифест читается одним `SELECT` и складывается в `Map` по `id`; сверка checksum идёт по карте, без обращения к БД на каждую строку. Переходы состояний `pending → moved` и `moved → verified` записываются пачками одной транзакцией на операцию (`DeletionRepository.markManifestEntriesMoved`, `markManifestEntriesVerified`), а не по одной транзакции на файл. Отметка времени подтверждения у каждой записи своя — значения перечисляются в `CASE` по `id` внутри одного `UPDATE`.

#### 8.4.3. Частичный сбой перемещения и recovery

Файлы перемещаются в карантин по одному, но состояние фиксируется не по одному на файл: переходы `pending → moved` и `moved → verified` записываются пачками одной транзакцией на операцию (ADR-057), поэтому удаление каталога с N файлами порождает единичное число запросов к манифесту, а не N. Если отдельный rename не удался, его запись получает `move_state = 'failed'`, операция остаётся в состоянии `moving`, а ошибка фиксируется в audit log с кодом `QUARANTINE_MOVE_FAILED`. Уже перемещённые файлы остаются в карантине, остальные — на прежнем месте; ничего не откатывается молча и ни один файл не удаляется до успешного перемещения всех записей манифеста.

Ошибки делятся на повторяемые и неповторяемые (ADR-048). Повторяемая ошибка перемещения (`QUARANTINE_MOVE_FAILED`) допускает ограниченное число попыток; неповторяемая (`DESTINATION_CHECKSUM_MISMATCH`, `FILE_ALREADY_MISSING`, `QUARANTINE_WRITE_FAILED`) немедленно переводит операцию в терминальное состояние `aborted`. Откат при `aborted` возвращает все записи манифеста в состояниях `moved`/`verified`/`failed` на исходные места — байты ни разу не уничтожались, поэтому откат безопасен. Если откат не смог вернуть файл (исходный путь занят посторонним файлом или перенос не выполнился), содержимое **не уничтожается**: каталог карантина и строка операции сохраняются, состояние остаётся `aborted`, а в `audit_logs` пишется событие `deletion.aborted_incomplete` со списком заблокированных и оставшихся в карантине путей (ADR-053). Каталог карантина удаляется только тогда, когда в нём не осталось ни одного файла. Такая операция видна в журнале карантина, и её содержимое уничтожается только явной командой очистки. Тот же порядок применяется к `FILE_IN_USE`: чужой ссылающийся ассет не позволяет вернуть файл, поэтому файл остаётся в карантине, а операция ждёт явного решения пользователя.

Startup-recovery продолжает операцию с места сбоя и идемпотентен:

| Состояние при старте | Содержимое | Действие |
|---|---|---|
| `prepared` | ничего не перемещено | перемещение → проверка checksum → удаление metadata |
| `prepared`/`moving` | часть файлов уже в карантине | докатировать `moved`, продолжить перемещение остальных |
| `moving` | все файлы в карантине | проверка checksum → удаление metadata |
| `moving` | файл отсутствует в обоих путях | `missing`, код `FILE_ALREADY_MISSING`, операция `aborted`, metadata сохраняется |
| `moving` | запись `failed` с неповторяемой ошибкой | операция `aborted`, уже перемещённые файлы откатываются на исходные места |
| `moving` | запись `failed` с повторяемой ошибкой | повтор перемещения ограниченное число раз; при исчерпании — `aborted` |
| `metadata_deleted` | файлы в карантине | ожидание срока хранения |
| `restoring` | часть файлов возвращена | продолжить возврат и восстановить metadata |
| `deleting` | часть файлов удалена | удалить остальные, завершить операцию |
| `aborted` | откат выполнен, строка операции удалена | операция отсутствует; след остаётся в `audit_logs` |
| `aborted` | откат не смог вернуть файл: содержимое осталось в карантине | операция сохраняется в состоянии `aborted` с `error_code`; содержимое ждёт явной команды пользователя (ADR-053) |

Повторный запуск recovery на уже обработанной операции ничего не меняет.

Исходный каталог удаляется только тогда, когда все записи манифеста перемещены **и каталог пуст**. Если после построения манифеста в каталоге появился посторонний файл, он не перемещается и не удаляется никогда, каталог остаётся на месте, а операция завершает перемещение и переходит в `metadata_deleted`; факт непустого каталога фиксируется в `audit_logs` как `DELETE_SOURCE_NOT_EMPTY` и попадает в diagnostics.

#### 8.4.4. Восстановление и очистка карантина

Карантин — буфер с восстановлением, а не корзина. Полный жизненный цикл, сроки хранения, гонка restore/cleanup, поведение при нехватке диска и состав `audit_logs` после удаления записи операции описаны в `docs/DATABASE_SCHEMA.md`, раздел 6.11, и зафиксированы в ADR-046.

Ключевые правила, видимые на уровне архитектуры:

1. До физического удаления пользователь может восстановить удалённую сущность целиком: файлы возвращаются на исходные места, metadata восстанавливается из снимка `restore_payload_json`.
2. Очистку запускает backend — при старте и по расписанию; отдельный daemon не создаётся. Ручная очистка доступна с подтверждением.
3. Восстановление и очистка сериализованы условным `UPDATE` состояния операции: ровно одна из них побеждает, проигравшая получает `409 QUARANTINE_STATE_CHANGED`.
4. Если свободного места не хватает, удаление отклоняется на preflight (`409 INSUFFICIENT_SPACE_FOR_QUARANTINE`): карантин не освобождает место за счёт чужого payload.
5. Частично удалённый payload не восстанавливается — предикат «частично удалён» это наличие хотя бы одной записи манифеста в `move_state = 'deleted'`; восстановление возвращает `409 QUARANTINE_RESTORE_IMPOSSIBLE`.
6. Восстановление не перезаписывает существующий файл: если по `original_path` уже есть файл, операция отклоняется с `409 QUARANTINE_RESTORE_TARGET_EXISTS`, существующий файл не трогается. Вариант «восстановить под другим именем» остаётся открытым продуктовым решением.
7. Перед возвратом каждого файла пересчитывается SHA-256 и сверяется с манифестом; несовпадение — `409 QUARANTINE_CHECKSUM_MISMATCH`, файл не возвращается.
8. После удаления строки `deletion_operations` остаётся запись в `audit_logs` с digest манифеста, количеством файлов, суммарным размером, путями и кодом результата — удаление остаётся проверяемым. То же верно для операций, завершившихся состоянием `aborted` с полностью выполненным откатом: след остаётся в `audit_logs`, а сама операция и её манифест удаляются, поэтому невосстановленные payload не накапливаются. Операция, откат которой не смог вернуть файл, сохраняется в журнале карантина вместе с содержимым: её payload не уничтожается до явной команды очистки (ADR-053).

Автоочистка карантина остаётся выключенной, пока владелец не утвердит срок хранения и квоту (ADR-046, раздел 58): механизм фиксирован, значение — нет.

Незаметные orphan-файлы исключаются: startup-диагностика сравнивает содержимое `storage/assets` и `storage/projects` с метаданными и сообщает о файлах без владельца. Файлы старше 24 часов переносятся в карантин через ту же операцию удаления, а не удаляются сразу.

Владелец файла определяется по метаданным: у файла ассета это строка `assets` с совпадающим `stored_path`, у файла сцены или эпизода — сама строка `scenes` или `episodes`, которой принадлежит каталог. Файл без владельца не имеет metadata, поэтому операция создаётся с маркером `orphan`: обработчик сущности не вызывается, а возврат из карантина возвращает только байты на исходное место. Проверяются только корни из allowlist удаления: `storage/assets/**`, `storage/projects/<project-id>/scenes/**` и `storage/projects/<project-id>/episodes/**`. Каталог результатов задач (`storage/renders`), temp-каталоги и каталоги проекта `canonical` и `manifests` в проверку не входят: у них нет корня, разрешённого к удалению, и они принадлежат другому workflow. Список orphan-файлов доступен в диагностике (`GET /api/v1/diagnostics/storage`).

Canonical assets и их файлы в этот workflow не попадают: канонические файлы удаляются только при отдельном подтверждаемом privileged workflow.

## 9. Защита канонических материалов

### 9.1. Отдельное хранилище и модель

Канонические версии физически находятся только в:

```text
storage/projects/<project-id>/canonical/<canonical-asset-id>/<version-id>/
```

Модель состоит из:

- `canonical_assets` — стабильная сущность персонажа одного kind (`model_sheet`, `turnaround`, `reference`); на каждый kind допускается не более одной entity;
- `canonical_asset_versions` — неизменяемая версия файла, checksum, MIME, размера и статуса;
- `scene_canonical_references` — snapshot точной approved version, используемой персонажем в сцене.

Версия получает `draft`, `pending_approval`, `approved` или `archived`. Для каждого kind существует не более одной canonical entity, а внутри entity — не более одной approved version. Primary source of truth персонажа — approved version `model_sheet`; approved `turnaround` и `reference` являются дополнительными источниками.

### 9.2. Workflow

```mermaid
stateDiagram-v2
    [*] --> draft
    draft --> pending_approval: отправить на проверку
    draft --> archived: отклонить или архивировать
    pending_approval --> approved: подтвердить
    pending_approval --> archived: отклонить или архивировать
    approved --> archived: заменить утверждённой версией
    archived --> approved: восстановить (rollback)
    archived --> [*]
```

1. Первичный импорт создаёт новый canonical asset и `draft`-версию.
2. Версия отправляется на approval отдельной командой.
3. Approval проверяет checksum файла на диске; у каждой canonical entity остаётся не более одной approved version.
4. Предыдущая утверждённая версия получает `archived`, но её файл и метаданные остаются.
5. Обычный Asset Manager не имеет endpoint для записи в canonical storage.
6. Сцена фиксирует конкретную canonical version; approval новой версии не меняет уже подготовленную сцену. Переключение выполняется только явным rebind с audit log.

Реализация этапа 8 уточняет переходы таблицей `trg_canonical_version_status_transition`: `draft → pending_approval | archived`, `pending_approval → draft | approved | archived`, `approved → archived`, `archived → approved`. Отклонение версии переводит её в `archived`, а не в `draft`: возврат в `draft` оставил бы кэш статуса сущности несогласованным, а `archived` пересчитывает его триггером. Утверждение черновика выполняется как атомарная последовательность `draft → pending_approval → approved` в одной транзакции: переход `draft → approved` таблицей запрещён, а ADR-029 допускает исходный статус `draft` или `pending_approval`.

Источник версии — конкретный ассет проекта, импортированный через Asset Manager. Ассет переводится в projection-строку каталога (`is_canonical = 1`, `canonical_version_id = <version-id>`), его файл копируется в canonical storage и сверяется по SHA-256. Authoritative-данные остаются в `canonical_asset_versions`, а `assets` хранит только проекцию (раздел 9.3).

#### Порядок операций в approval transaction (ADR-029)

Partial unique index `uq_canonical_one_approved` проверяется SQLite немедленно после каждого `UPDATE`, поэтому утверждать новую версию **до** архивирования прежней нельзя: транзакция была бы отклонена. Обязательный порядок в одной транзакции:

1. проверить принадлежность версии к canonical asset — иначе `404 CANONICAL_VERSION_NOT_FOUND`;
2. проверить исходный статус (`draft` или `pending_approval`) — повторный approval даёт `409 CANONICAL_VERSION_ALREADY_APPROVED`, статус `archived` — `409 CANONICAL_VERSION_NOT_APPROVABLE`;
3. пересчитать SHA-256 файла версии — несовпадение даёт `409 CANONICAL_CHECKSUM_MISMATCH`, отсутствие файла — `409 CANONICAL_FILE_MISSING`;
4. архивировать прежнюю approved version (если она есть) с проставлением `archived_at`;
5. утвердить новую версию с проставлением `approved_at`;
6. обновить `canonical_assets.status` — делается триггером в рамках той же транзакции;
7. записать `audit_logs`: `canonical.version.approved`, `canonical.version.archived` (при наличии прежней версии), `canonical_asset.status_changed`;
8. commit.

Если прежней approved version нет, шаг 4 пропускается: это первое утверждение сущности.

Шаги 1—3 — предусловия, шаги 4—8 — запись. Файловая сверка checksum выполняется до открытия транзакции записи: `withTransaction` принимает синхронную операцию, поэтому хеширование внутри неё означало бы чтение файла уже после commit. Предусловия и наличие прежней approved version повторно проверяются внутри транзакции, поэтому параллельный запрос не может протащить две approved version.

Любая ошибка на любом шаге приводит к `ROLLBACK`: прежняя approved version остаётся approved, `archived_at` не выставлен, audit logs не записаны. Частичного состояния не фиксируется.

Возврат к прежней версии (`archived → approved`) допустим, только если другой approved version не существует; иначе сервис возвращает `409 CANONICAL_VERSION_SUPERSEDED` и состояние не меняет.

Порядок операций подтверждён исполняемой проверкой в in-memory SQLite: старый порядок (approve → archive) отклоняется с `UNIQUE constraint failed`, новый порядок проходит, rollback возвращает прежнюю approved version.

### 9.3. Замена файла

Замена не изменяет существующий файл. Создаётся новая версия с новым UUID, а предыдущая остаётся неизменной. Для уже утверждённого canonical asset endpoint создания версии требует `confirmReplacement: true` и текст причины. Причина, инициатор и связанные checksum записываются в audit log.

Источником версии служит конкретный ассет проекта: ассет переводится в projection-строку каталога, его файл копируется в `projects/<project-id>/canonical/<canonical-asset-id>/<version-id>/<filename>` и сверяется по SHA-256. Authoritative-данные версии хранятся в `canonical_asset_versions`; строка `assets` — только проекция, и её содержимое защищено триггером `trg_canonical_projection_content_immutable`.

Копирование файла выполняется до фиксации metadata: исходный ассет остаётся рабочим, а при откате транзакции копия удаляется. После успешной транзакции исходный файл ассета освобождается; если его удаление не удалось, файл остаётся сиротой в `assets/**` и находится обычной диагностикой хранилища.

Обычное архивирование ассета не отзывает canonical-статус: projection-строку нельзя архивировать обычным `POST /assets/:assetId/archive` (`409 CANONICAL_ASSET_ARCHIVE_FORBIDDEN`) и нельзя удалить (`409 CANONICAL_DELETE_FORBIDDEN`). Отзыв canonical-статуса выполняется только canonical workflow — архивированием версии.

### 9.4. Связь со сценой и render manifest

Когда персонаж включается в сцену, `scene_characters` фиксирует его участие, а `scene_canonical_references` — точные approved versions по ролям `model_sheet`, `turnaround`, `reference`. Перед render backend строит versioned manifest из этих links, ordinary scene assets и checksums файлов. Готовый manifest сохраняется рядом с render output как immutable historical artifact.

Approval новой version не переписывает существующий manifest. Если версия, на которую ссылается сцена, позже архивирована, новый production render по умолчанию блокируется с понятным сообщением. Пользователь может явно rebind сцену на актуальную approved version; операция записывается в audit log. Старый render manifest и его версии остаются воспроизводимыми как historical output.

Scene canonical reference удаляется вместе со сценой, но canonical version и canonical file при этом не удаляются. Historical render manifest хранится в каталоге render output и содержит version IDs и checksums, поэтому остаётся проверяемым даже после удаления draft scene.

Проверка актуальности привязок выполняется дважды: при постановке задачи и при запуске production render.

- **При постановке** (`POST /jobs`) preflight выполняется в `job-service.enqueue` до вставки строки `jobs`: отказ не меняет состояние, в очереди не появляется задача. Проверяются только типы задач, результатом которых является production render: `render_scene`, `assemble_episode`, `export_video`. Для остальных типов проверка не выполняется: технические и диагностические задачи не строят render manifest.
- **При запуске** render worker повторяет ту же проверку. Это закрывает окно между постановкой и стартом: если версия была архивирована после постановки, render не стартует на устаревшей привязке.

Отказ определяется тремя причинами, и каждая возвращается как `409 CANONICAL_REFERENCE_INVALID` с деталями `sceneId`, `versionId` и `reason`:

- `version_missing` — версия, на которую ссылается сцена, больше не существует;
- `version_not_approved` — версия переведена в статус, отличный от `approved` (в том числе `archived`);
- `version_superseded` — по тому же canonical asset утверждена другая версия.

Область проверки определяется границей задачи: `render_scene` проверяет одну сцену, `assemble_episode` — все сцены эпизода, `export_video` — сцены эпизода, если он указан. Для сцены без канонических привязок проверка проходит: привязки добровольны, а их отсутствие не является дефектом.

### 9.5. Инварианты

- SHA-256 вычисляется при каждом импорте и повторно проверяется перед approval.
- Файл и metadata версии неизменяемы после перехода в `approved` или `archived`.
- Удаление canonical row запрещено обычным API; допустимо только архивирование.
- Обычное архивирование ассета не отзывает canonical-статус: projection-строка изменяется только canonical workflow.
- Источник версии — конкретный ассет проекта: чужой проект отклоняется с `409 CROSS_PROJECT_REFERENCE`.
- Generator adapters не получают filesystem write permission в canonical storage.
- Restore из backup проверяет checksums и отмечает повреждённые версии, не перезаписывая их молча.

### 9.6. Производственный профиль персонажа (ADR-060)

Канонический материал описывает персонажа как рисунок. Производственный профиль описывает персонажа как собираемого героя: части тела со ссылками на материалы, кости рига, позы и голос. Это отдельная доменная сущность (`character_production_profiles`, `character_production_profile_versions`, `scene_character_profile_references`), а не поле в Project Bible и не расширение строки персонажа.

Документ версии (`document_json`) описывает рабочий холст (`canvas`), дерево костей (`bones`), части (`parts`), позы (`poses`) и настройки голоса (`voice`). Форму задаёт Zod-схема `packages/contracts/src/character-production.ts`, доменные правила проверяет сервис профиля:

- кость родителя существует, циклов в дереве костей нет;
- часть ссылается на существующую кость либо ни на одну — тогда она следует за холстом;
- имя части и имя кости уникальны в документе;
- ассет части существует, принадлежит тому же проекту и является изображением;
- голосовая модель существует и не архивирована;
- утвердить версию без частей нельзя: профиль без частей не производственный.

Единицы измерения нормализованы: позиции и масштабы — доли холста и размера изображения, поворот — градусы. Профиль не зависит от разрешения кадра, поэтому одна и та же версия работает в 1920×1080 и в превью 1280×720.

Жизненный цикл версии повторяет lifecycle канонических версий: `draft → pending_approval → approved → archived`. Правка доступна только черновику: утверждённая версия — иммутабельный снимок (`409 CHARACTER_PROFILE_VERSION_IMMUTABLE`). Не более одной утверждённой версии обеспечивает partial unique index `uq_character_profile_one_approved`; порядок операций в транзакции — archive-old → approve-new (`docs/DATABASE_SCHEMA.md` §6.12).

Кинематика рига считается в одном месте — `packages/shared/src/rig.ts`: pivot кости — точка родителя плюс собственный сдвиг, повёрнутый на угол родителя; угол кости — сумма углов цепочки; часть рисуется в pivot кости с суммарным углом; поза накладывается поверх рига. Один и тот же код использует предпросмотр в браузере и будущий рендер worker'а, поэтому расхождение между картинкой на экране и кадром в ролике невозможно по построению.

Сцена фиксирует точную версию профиля: `scene_character_profile_references` ссылается на строку версии, а не на профиль. Новая утверждённая версия не меняет уже собранную сцену молча. Версия, привязанная к сцене, не архивируется (`409 CHARACTER_PROFILE_IN_USE`), и утверждение новой версии отказывает, пока прежняя утверждённая версия ещё используется: сцена без персонажа — тихая поломка постановки.

Этап 14 даёт сущность, версионирование, привязку к сцене и предпросмотр. Подключение многослойного персонажа к рендеру сцены — этап 15; выражения лица, клипы и lip sync добавляются как необязательные поля, поэтому уже сохранённые версии остаются валидными.

### 9.7. Анимационная библиотека и многослойный рендер (ADR-061)

Движение — содержимое студии, а не свойство персонажа. Клип адресует
**семантическую роль** кости (`arm_r`, `head`, `body`), а профиль персонажа
сопоставляет роль с костью через необязательную карту `boneRoles`: один клип
работает и в Мироне, и в Гере. Клип без ролевой дорожки работает с любым
персонажем.

Таблица `animation_clips` (`docs/DATABASE_SCHEMA.md` §4.26) — библиотека
проекта: `name`, `category` (`idle`, `walk`, `run`, `talk`, `gesture`,
`emotion`, `custom`), `status`, `document_json`, `duration_ms`, `loop`.
Жизненный цикл повторяет lifecycle канонических версий и профиля:
`draft → pending_approval → approved → archived`. Правка доступна только
черновику: утверждённый клип — иммутабельный снимок
(`409 ANIMATION_CLIP_IMMUTABLE`), исправление — это новый клип. Архивный клип
остаётся пригодным: сцены, собранные до архивирования, не ломаются.
Удаления клипов нет.

Ограничения имени держит сама БД: `uq_animation_clip_active_name` (статусы
`draft`, `pending_approval`) и `uq_animation_clip_one_approved` (статус
`approved`). Утверждение выполняется в одной транзакции в порядке
archive-old → approve-new.

Документ клипа (`packages/contracts/src/animation.ts`) содержит
`durationMs`, `loop` и дорожки: `character` (весь персонаж) и `bone` с
обязательной ролью. Ключевые кадры задают поворот, сдвиг и масштаб с режимом
интерполяции `linear` или `step`. Домен проверяет: первый ключевой кадр
дорожки — в 0 мс, времена строго возрастают и не выходят за длительность,
у дорожки кости обязана быть роль, `scale` положителен. Нарушения собираются
в один код `ANIMATION_CLIP_INVALID` (422).

Математика клипа считается в одном месте — `packages/shared/src/animation.ts`:
время клипа (по модулю длительности для зацикливаемого), интерполяция по
режиму левого кадра, кроссфейд между состояниями, аддитивность к позе
(собственное значение кости сохраняется, дельта клипа добавляется) и
разрешение ролей на кости. Один и тот же код использует предпросмотр в
браузере, сборку кадра в worker'е и проверки backend'а, поэтому расхождение
между картинкой на экране и кадром в ролике исключено по построению.

Слой персонажа композиции получает список сегментов клипа
(`clipId`, `startMs`, `endMs`, `speed` 0.25…4, `transitionMs` ≤ 2000);
сегменты одного слоя не перекрываются. Если сегменты не заданы, студия
подставляет их сама: утверждённый клип категории `idle` на всё время слоя и
утверждённый клип категории `talk` на интервал каждой реплики этого
персонажа. Правило живёт в общем модуле `resolveDefaultAnimationSegments`,
поэтому backend и интерфейс считают одно и то же. Это и есть синхронизация с
репликой: разговорный клип занимает ровно интервал реплики. Артикуляционная
(фонемная) синхронизация губ не реализуется: локальный TTS не даёт
выравнивания фонем.

При сохранении композиции backend проверяет, что клип существует, принадлежит
проекту, утверждён и что каждая роль клипа есть в `boneRoles` персонажа;
нарушение — `SCENE_COMPOSITION_INVALID` (422) с уточняющей причиной.

Кадр сцены собирает worker, а не выражения FFmpeg (раздел 10.6.3): FFmpeg
декодирует фон и части в raw RGBA, worker складывает слои в порядке `zIndex`
(части персонажа — по ригу и клипу), затем отдаёт готовые кадры в FFmpeg через
stdin. Один путь сборки для сцен с профилем и без него.

### 9.8. Сценарий, раскадровка и локации (ADR-062)

Производственный цикл начинается с текста. Сценарий эпизода — ревизия
(`episode_scripts`), строки реплик и действий принадлежат сцене
(`script_lines`), а локации (`locations`) — переиспользуемые места действия
проекта.

**Сцена — это кадр.** Отдельной таблицы «кадр» нет: сцена остаётся единицей
рендера, а её постановочные характеристики (`script_id`, `heading`,
`location_id`, `shot_type`, `camera_movement`) добавлены в `scenes`. Длительность
кадра — существующая `scenes.duration_seconds`, поэтому хронометраж кадра не
имеет двух источников правды. Поля кадра принимаются общим
`PATCH /scenes/:sceneId`.

**Сценарий — ревизия.** Lifecycle `draft → pending_approval → approved →
archived`. Неархивированный сценарий один на эпизод
(`uq_episode_scripts_active`), утверждённый — не более одного
(`uq_episode_scripts_approved`): ограничения держит сама БД. Правка доступна
только черновику (`409 EPISODE_SCRIPT_IMMUTABLE`). Создание сценария
архивирует прежнюю ревизию и переводит в новую все сцены эпизода: сценарий
покрывает эпизод целиком, а не выборочные сцены. Удаления сценария нет.

**Строки сценария принадлежат сцене.** `sort_order` непрерывен и уникален в
пределах сцены (`uq_script_lines_scene_order`), а реплика не может сослаться на
персонажа другого проекта (composite foreign key). Перестановка — отдельная
операция с полным списком идентификаторов: порядок переписывается целиком,
поэтому он всегда однозначен.

**Локация принадлежит проекту.** Фон локации — ассет категории `backgrounds`
того же проекта; проверку выполняет домен (`422 LOCATION_INVALID`), границу
проектов — composite foreign key. Название локации уникально среди
неархивированных (`uq_locations_active_name`): архивирование освобождает его.
Удаления локации нет — она архивируется, чтобы история сцен сохраняла место
действия. Preflight удаления ассета отказывает с `DELETE_TARGET_IN_USE`, если
ассет служит фоном локации.

**Раскадровка — производная модель.** `GET /episodes/:episodeId/storyboard`
собирает лист кадров из сцен эпизода, строк сценария, локаций и композиций:
slug line, тип и движение камеры, локация, состав персонажей, строки,
длительность, накопленное начало (`startMs`), оценка длительности речи
(`estimatedDialogueMs`) и перебор хронометража (`overflowMs`). Отдельного
хранилища раскадровки нет: кадр, добавленный в сцену, появляется в листе сам.

Математика оценки и тайминга живёт в `packages/shared/src/storyboard.ts`:
`SPEECH_CHARS_PER_SECOND = 10`, `SPEECH_LINE_PAUSE_MS = 400`,
`SPEECH_MIN_LINE_MS = 600`. Это оценка, а не измерение: точная длительность
появляется после синтеза голоса.

Фон кадра в раскадровке — реальный ассет фонового слоя композиции сцены, а не
заглушка: кадр без композиции показывает пустое состояние.

**Сценарий → постановка.** `POST /scenes/:sceneId/script/sync` переносит строки
вида `dialogue` в композицию сцены: идентификатор реплики совпадает с
идентификатором строки сценария, поэтому уже сгенерированный голос
(`voiceModelId`, `audioAssetId`) сохраняется; говорящий персонаж
привязывается к сцене; тайминг идёт по порядку — измеренная длительность
аудио, иначе оценка; ручные реплики композиции сохраняются и идут после
реплик сценария; слои композиции не меняются. После синхронизации работает
конвейер этапов 12 и 15: голос синтезируется локально, разговорный клип `talk`
подставляется на интервал реплики, кадр рендерится в MP4.

### 9.9. Монтаж и сборка эпизода (ADR-063)

Монтаж — производная модель. Видеодорожка не хранится: сервер собирает
таймлайн из сцен эпизода в порядке `scenes.sort_order`, переходов
(`episode_transitions`) и аудиодорожек (`episode_audio_tracks`). Хранится
только то, чего нет в сцене: переход после кадра и музыка или звуковые
эффекты поверх речи сцен.

**Жёсткая склейка — отсутствие перехода.** Типа `cut` в перечне нет: переход —
запись, а её отсутствие — обычная склейка. На кадр допустим ровно один переход
(`uq_episode_transitions_scene`), и переход после последнего кадра запрещён
(`422 TIMELINE_TRANSITION_INVALID`): накладывать нечего.

**Переход накладывает кадры.** Длительность эпизода равна сумме длительностей
кадров минус сумма переходов: конец кадра наезжает на начало следующего.
Математика живёт в `packages/shared/src/timeline.ts` (`clampTransitionDurationMs`,
`computeTimelineTiming`, `sumTimelineDurationMs`) — один модуль читают сервер,
интерфейс и worker, поэтому длина на экране и длина собранного файла не
расходятся.

**Длительность дорожки не хранится.** Она принадлежит ассету и читается из
измеренной длительности файла (`assets.metadata_json.media.durationMs`).
`episode_audio_tracks.asset_id` объявлен с `ON DELETE NO ACTION`: используемый
материал нельзя удалить молча, удаление файла идёт через карантин. Дорожка —
часть монтажа, а не каталог: её можно удалить.

**Эпизод собирается из готовых кадров.** Сцену монтаж не рисует: рисование
кадра — работа `render_scene` (этапы 12 и 15). Постановщик рендерит сцены
пачкой (`POST /episodes/:episodeId/render`), а монтаж берёт только **актуальный**
`render_scene` в master-профиле; отсутствие такого рендера — отказ
`409 ASSEMBLY_SCENE_RENDER_MISSING` со списком недостающих сцен. Актуальность —
это совпадение отпечатка кадра с текущим состоянием сцены, совпадение растра с
master-профилем и наличие файла результата (раздел 9.10). Роль профиля в
снимке рендера не хранится, поэтому master определяется по растру: 16:9 против
9:16.

**Снимок сборки кладёт backend.** `jobs.input_json` задачи `assemble_episode`
содержит пути к готовым кадрам, тайминги, профили выдачи и ключевые объекты
композиции. Клиент не может подменить путь, длительность или профиль
(ADR-043, ADR-048), а публичная постановка `assemble_episode` через
`POST /jobs` отклоняется (`422 DOMAIN_VALIDATION_FAILED`).

**Три прохода FFmpeg.** master — видео и звук сцен склеиваются по таймлайну:
обычная склейка фильтром `concat`, переход — `xfade` (видео) и `acrossfade`
(звук); каждый вход нормализуется (`settb=AVTB`, `setpts=PTS-STARTPTS`),
без этого смешивание `concat` и `xfade` падает на несовпадении timebase.
adapted — перекадрирование собранного master по политике профиля
(`crop_center`, `letterbox`, `fit_center_safe_area`). preview — 1280×720 из
master. Каждый результат проверяется `ffprobe`: разрешение, FPS, наличие
аудиопотока и длительность.

**Safe area проверяется до постановки.** Ключевые объекты всех кадров
собираются в один список и проверяются против safe area адаптированного
профиля; нарушение — `422 ADAPTATION_CHECK_FAILED`: обрезанный персонаж хуже,
чем честный отказ. Ключевыми считаются персонажи и предметы — фон занимает
кадр целиком и при обрезке уходит за край по определению.

REST-поверхность монтажа: `GET /episodes/:episodeId/timeline`,
`PUT|DELETE /episodes/:episodeId/timeline/transitions/:sceneId`,
`GET|POST /episodes/:episodeId/audio-tracks`,
`PUT|DELETE /episodes/:episodeId/audio-tracks/:trackId`,
`POST /episodes/:episodeId/render`, `POST /episodes/:episodeId/assembly`.

### 9.10. Контроль качества и инкрементальный рендер (ADR-064)

#### 9.10.1. Отпечаток кадра

**Отпечаток кадра** — SHA-256 от канонического JSON снимка рендера:

```text
fingerprint = SHA-256(canonicalJson(snapshot))
```

Снимок (`sceneRenderSnapshotSchema`) — иммутабельное описание кадра: растр,
FPS, длительность, цвет фона, слои (материал, размещение, масштаб, порядок,
окно показа, анимация, производственный профиль персонажа и документы
клипов), реплики (аудиофайл, точка входа, длительность) и ключевые объекты
композиции. Меняется любой вход кадра — меняется снимок, а значит, и
отпечаток.

Канонический JSON сортирует ключи объектов и сохраняет значимость порядка
элементов массива: отпечаток не зависит от порядка полей при разборе JSON и
меняется при перестановке слоёв. Вычисление живёт в
`packages/media-core/src/render-fingerprint.ts` (`canonicalJson`,
`computeRenderFingerprint`) — рядом с хешированием файлов и безопасными
путями.

Отпечаток **не хранится колонкой**. Он вычисляется повторно из снимка,
который и так сохранён в `jobs.input_json` задачи `render_scene`. Вторая копия
отпечатка была бы вторым источником правды о состоянии кадра. Следствие:
снимок задачи рендера — не только вход worker'а, но и идентичность результата.

Отпечаток считается по **плановой** длительности сцены (`plannedDurationMs`):
окно анимации — свойство сцены, а не параметр выдачи, поэтому укороченный
выдаваемый ролик даёт тот же отпечаток, что и плановый кадр, а картинка
префикса при этом идентична.

#### 9.10.2. Кэш рендеров — производная модель

**Актуальный рендер сцены** — завершённая задача типа `render_scene`, у
которой одновременно:

1. отпечаток её снимка совпадает с отпечатком текущего состояния сцены;
2. растр совпадает с растром master-профиля проекта (горизонтальный кадр в
   горизонтальный эпизод; вертикальный — в вертикальный);
3. файл результата на месте: `jobs.output_json.files[].path` существует внутри
   storage root.

Таблицы `scene_render_cache` нет, отдельного хранилища кэша нет: актуальные
рендеры находятся перебором завершённых задач рендера сцены — тем же списком,
который монтаж уже читает. Следствия:

- **инвалидация бесплатна**: изменили слой — отпечаток изменился — прежний
  рендер перестал быть актуальным сам, без записи в кэш;
- **очистка кэша не нужна**: удаление задачи или файла просто убирает
  кандидата;
- **восстановление после сбоя не нужно в отдельном коде**: упавшая задача не
  даёт завершённого рендера, поэтому следующий пакетный рендер поставит её
  заново.

Чтение кандидатов делается одним запросом на эпизод
(`JobRepository.listCompletedBySceneIds`), а не по одному на сцену: список
рендеров сцены — типичный случай N+1 (ADR-057).

#### 9.10.3. Контроль качества — производная проверка

**Preflight** (`GET /episodes/:episodeId/preflight`) — проверка готовности
эпизода к рендеру и сборке. Ничего не сохраняется: проверка всегда отражает
текущее состояние, поэтому отдельная сущность «результат QC» создала бы
второй источник правды, который сам устаревает.

| Поле | Смысл |
|---|---|
| `passed` | блокирующих ошибок нет |
| `readyToAssemble` | ошибок нет и у всех сцен есть актуальные рендеры |
| `errorCount`, `warningCount` | счётчики находок по серьёзности |
| `findings[]` | находки: код, серьёзность, сцена, объект, сообщение |
| `scenes[]` | состояние каждой сцены: актуальный рендер есть, устаревший рендер есть |

Серьёзность `error` — сцена не может быть отрисована или собрана (нет
материала, файл исчез, голос не прикреплён, профиль не утверждён, safe area
нарушен); серьёзность `warning` — работать можно, но стоит посмотреть (реплика
длиннее сцены, вертикального профиля нет, сцена ещё не отрисована или её
рендер устарел).

**Коды находок — не коды отказов.** Находка не прерывает запрос, она описывает
состояние, поэтому 16 кодов `PREFLIGHT_*` живут в контрактах QC
(`packages/contracts/src/qc.ts`) и в перечне `PREFLIGHT_FINDING_CODES` пакета
`@mig-studio/shared`, отдельно от реестра доменных отказов
(`packages/contracts/src/errors.ts`).

#### 9.10.4. Где живёт код проверки

- **модуль `production`** отвечает за состояние кадра сцены:
  `ProductionService.readRenderState(sceneId)` возвращает находки по сцене и
  отпечаток текущего кадра (`null` — кадр собрать нельзя). Сборка снимка и
  проверка композиции переиспользуют один и тот же код: расхождение между
  «проверка прошла» и «кадр собрался» невозможно, потому что это один и тот
  же путь;
- **модуль `assembly`** отвечает за состояние эпизода: `preflight` собирает
  состояния всех сцен, добавляет эпизодные проверки (профили выдачи, safe
  area, аудиодорожки, актуальность рендеров) и отвечает.

Разделение по уровню: сцена — свойство сцены, эпизод — свойство эпизода.

#### 9.10.5. Инкрементальный пакетный рендер и гейты сборки

`POST /episodes/:episodeId/render` перестаёт перерисовывать всё подряд. Для
каждой сцены эпизода вычисляется текущее состояние кадра и его отпечаток:
актуальный рендер есть — сцена попадает в список `reused` (`sceneId`,
`jobId` задачи, породившей готовый кадр), иначе задача ставится в очередь
(`enqueued`), а неотрисовываемая сцена — в `skipped` с кодом и сообщением.
Ручной `POST /scenes/:sceneId/render` по-прежнему ставит задачу всегда:
экономия появляется в пакетном рендере, где перерисовка «впустую» не нужна.

Сборка эпизода проходит два гейта в фиксированном порядке:

1. **preflight** — при блокирующих находках сборка отклоняется с
   `422 PREFLIGHT_FAILED` и списком находок. Порядок неслучаен: если сцену
   нельзя отрисовать, сообщение «отрендерите сцены» ведёт в тупик, а находка
   preflight прямо называет причину;
2. **актуальные рендеры** — при отсутствии актуального master-рендера сборка
   отклоняется с `409 ASSEMBLY_SCENE_RENDER_MISSING` и списком недостающих
   сцен.

Предупреждения сборку не блокируют: «реплика длиннее сцены» — это повод
посмотреть, а не причина отказа.

REST-поверхность: `GET /episodes/:episodeId/preflight`,
`POST /episodes/:episodeId/render` (ответ содержит `reused`),
`POST /episodes/:episodeId/assembly`.

### 9.11. Локальная генерация изображений (ADR-065)

#### 9.11.1. Границы модуля

Модуль `generation` — **необязательный** источник фонов (`backgrounds`) и
предметов (`props`). Он не создаёт персонажей и канонические материалы:
канон персонажа меняется только через Canonical Workflow (§9.1–9.5), а
сгенерированная картинка не становится источником правды о персонаже.

Отсутствие ComfyUI не ломает студию: startup, остальные восемь этапов и тесты
работают без установленного генератора, а раздел «Генерация» показывает
честную причину недоступности.

#### 9.11.2. Настройки локального сервера

| Настройка | Источник (по приоритету) | Смысл |
|---|---|---|
| `comfyui_endpoint` | `app_settings.tool_paths` → `MIG_COMFYUI_ENDPOINT` → `http://127.0.0.1:8188` | адрес локального сервера |
| `comfyui_root` | `app_settings.tool_paths` → `MIG_COMFYUI_ROOT` | каталог установки ComfyUI |

Адрес обязан быть **loopback** (`127.0.0.1`, `::1`, `localhost`). Нелокальный
адрес отвергается с `422 GENERATION_ENDPOINT_NOT_LOCAL` — при записи настроек,
при постановке задачи и в worker'е перед обращением к сети. Это техническая
гарантия «ни одного облачного запроса», а не обещание.

Настройки читаются и пишутся через `GET/PUT /api/v1/generation/settings`;
вычисленное значение отдаётся пользователю, потому что переменная окружения
имеет приоритет над записанным значением.

#### 9.11.3. Реестр моделей

Таблица `generation_models` (`docs/DATABASE_SCHEMA.md` §4.32) хранит карточку
модели: имя (в нижнем регистре), версия, провайдер, имя файла чекпойнта,
идентификатор и сводка лицензии, источник, статус коммерческого использования и
статус карточки (`draft → approved → archived`). Глобальная модель
(`project_id = NULL`) доступна всем проектам, проектная — только своему.

**Лицензионный gate** выполняется до постановки задачи:

| Условие | Отказ |
|---|---|
| `status != approved` | `422 GENERATION_MODEL_NOT_APPROVED` |
| `commercial_use_status != approved` | `422 GENERATION_MODEL_LICENSE_RESTRICTED` |
| файла чекпойнта нет в `models/checkpoints` | `409 GENERATION_MODEL_FILE_MISSING` |
| модели нет в реестре или она чужого проекта | `404 GENERATION_MODEL_NOT_FOUND` / `409 CROSS_PROJECT_REFERENCE` |

#### 9.11.4. Снимок и постановка

Тип задачи `generate_image` — heavy (`concurrency` равен 1: VRAM не делится) и
без профиля выдачи (`profileRole: null`). Снимок
(`imageGenerationSnapshotSchema`) кладёт backend: endpoint, имя файла модели,
название и версию модели, лицензионную сводку и статус коммерческого
использования, промпт и негативный промпт, растр, шаги, CFG, seed, сэмплер,
планировщик, категорию, имя материала, префикс файла и дедлайн ожидания.

Клиент не может поставить такую задачу через общий API задач
(`POST /api/v1/jobs` → `422 DOMAIN_VALIDATION_FAILED`) и не может прислать
служебные поля в запрос (`endpoint`, `modelFileName`, `workflow`): схема запроса
строгая, лишние поля отклоняются, а не игнорируются.

#### 9.11.5. Исполнитель и протокол ComfyUI

Тяжёлая работа выполняется в worker'е (`workers/media-worker/src/generate-image.ts`):

1. проверка снимка и повторная проверка loopback;
2. сборка встроенного workflow `txt2img` поверх `CheckpointLoaderSimple`
   (узлы 1—7) в API-формате ComfyUI;
3. `POST {endpoint}/prompt` с телом `{ prompt, client_id }`; ошибки узлов —
   `GENERATION_FAILED` с перечнем узлов;
4. опрос `GET {endpoint}/history/{prompt_id}` до появления результата; отмена
   задачи вызывает `POST {endpoint}/interrupt`, превышение дедлайна —
   `GENERATION_FAILED`;
5. скачивание `GET {endpoint}/view?filename=&subfolder=&type=`;
6. проверка PNG: сигнатура и размеры из IHDR должны совпадать с заказанными
   (размер приводится к кратному 8 до постановки);
7. освобождение VRAM `POST {endpoint}/free` с `unload_models` и `free_memory`;
   сбой освобождения — warning в журнале задачи, а не отказ;
8. результат — файл `generated.png` в temp-каталоге попытки; финальный путь
   задаёт публикация (§10.5.8).

Произвольные workflow-графы (ControlNet, Flux, img2img, inpaint/outpaint,
апскейл, пакетная генерация) не поддерживаются: студия исполняет один
встроенный workflow и не принимает произвольный JSON пользователя.

#### 9.11.6. Результат — материал каталога

Штатная двухфазная публикация переносит файл в
`storage/renders/<job-id>/generated.png`, после чего порт публикации
`JobMaterializer` регистрирует его в Asset Manager — идемпотентно, по
checksum (`duplicate = true`). Сбой регистрации — `500
GENERATION_ASSET_REGISTRATION_FAILED`, задача переходит в `failed`, а файл
остаётся в `renders/<job-id>/` и может быть зарегистрирован повторно.

В `assets.metadata_json` пишется происхождение: провайдер, модель (имя, версия,
файл), промпт и негативный промпт, seed, размер, шаги, CFG, сэмплер,
планировщик, сводка лицензии, статус коммерческого использования и
идентификатор задачи.

#### 9.11.7. REST-поверхность

```text
GET    /api/v1/generation/status                    состояние локального сервера
GET    /api/v1/generation/settings                  вычисленные настройки
PUT    /api/v1/generation/settings                  адрес и каталог ComfyUI
GET    /api/v1/projects/:projectId/generation/status     состояние сервера для проекта
GET    /api/v1/projects/:projectId/generation/models     реестр моделей
POST   /api/v1/projects/:projectId/generation/models     зарегистрировать модель
GET    /api/v1/generation/models?projectId=…&includeGlobal=true  поиск по реестру
PATCH  /api/v1/generation/models/:modelId            изменить карточку
POST   /api/v1/generation/models/:modelId/approve    утвердить карточку
POST   /api/v1/generation/models/:modelId/archive    архивировать карточку
POST   /api/v1/projects/:projectId/generation/images  поставить генерацию (202)
GET    /api/v1/projects/:projectId/generation/images  задачи генерации и результаты
```

Глобальный `GET /api/v1/generation/status` дублирует проектный: состояние
ComfyUI относится к машине, а не к проекту.

### 9.12. Локальная генерация видео (SPEC-012)

Локальный видеодвижок — Wan 2.2 TI2V-5B на том же ComfyUI, что и генерация
изображений. Отличия от §9.11 — в модели, проверке готовности и ключевом
кадре.

#### 9.12.1. Реестр видеомоделей

Видеомодель — не один файл, а набор из трёх: модель диффузии
(`models/diffusion_models`), текстовый энкодер (`models/text_encoders`) и VAE
(`models/vae`). У каждого компонента зафиксированы размер и SHA-256.

Проверка целостности обязательна до постановки задачи: ComfyUI видит файл в
каталоге модели сразу после начала записи, принимает его в очередь и падает
уже на середине генерации. Списки ComfyUI доказательством готовности не
являются, поэтому готовность считает сама студия.

| Условие | Отказ |
|---|---|
| `status != approved` | `422 VIDEO_MODEL_NOT_APPROVED` |
| `commercial_use_status != approved` | `422 VIDEO_MODEL_LICENSE_RESTRICTED` |
| каталог установки ComfyUI не задан | `409 VIDEO_MODEL_ROOT_NOT_CONFIGURED` |
| файла набора нет или он не проходит сверку размера и SHA-256 | `409 VIDEO_MODEL_FILES_INVALID` |
| модели нет в реестре или она чужого проекта | `404 VIDEO_MODEL_NOT_FOUND` / `409 CROSS_PROJECT_REFERENCE` |

#### 9.12.2. Снимок и постановка

Тип задачи `generate_video` — heavy (`concurrency` равен 1: VRAM не делится) и
без профиля выдачи (`profileRole: null`). Снимок
(`videoGenerationSnapshotSchema`) кладёт backend: версию workflow, endpoint,
имена трёх файлов модели, лицензионную сводку и статус коммерческого
использования, режим (`i2v`/`t2v`), промпт и негативный промпт, разрешение,
число кадров, FPS, шаги, CFG, seed, сэмплер, планировщик, сдвиг, ключевой кадр
и дедлайн ожидания.

Клиент не может поставить такую задачу через общий API задач
(`POST /api/v1/jobs` → `422 DOMAIN_VALIDATION_FAILED`) и не может прислать
служебные поля в запрос (`endpoint`, имена файлов модели, `workflow`): схема
запроса строгая.

Ключевой кадр режима `i2v` — фон композиции сцены. Backend читает
композицию, находит фоновый слой и использует его материал; клиент может
подтвердить выбор, но не подменить его (`422 VIDEO_KEYFRAME_MISMATCH`).

#### 9.12.3. Исполнитель и протокол ComfyUI

Тяжёлая работа выполняется в worker'е
(`workers/media-worker/src/generate-video.ts`):

1. проверка снимка и повторная проверка loopback;
2. сборка версионированного workflow Wan из `packages/media-core`
   (`buildWanVideoWorkflow`): `UNETLoader` → `ModelSamplingSD3` → `KSampler`,
   `CLIPLoader` → два `CLIPTextEncode`, `VAELoader` →
   `Wan22ImageToVideoLatent` → `VAEDecode` → `CreateVideo` → `SaveVideo`;
3. для режима `i2v` ключевой кадр загружается в каталог `input` через
   `POST {endpoint}/upload/image`, а имя файла берётся из ответа сервера:
   при конфликте имён ComfyUI дописывает суффикс, и подставленное имя привело
   бы к отказу workflow;
4. `POST {endpoint}/prompt`; ошибки узлов — `VIDEO_FAILED` с перечнем узлов;
5. опрос `GET {endpoint}/history/{prompt_id}` до появления результата; отмена
   задачи вызывает `POST {endpoint}/interrupt` с точным `prompt_id`;
6. скачивание `GET {endpoint}/view?filename=&subfolder=&type=`;
7. проверка результата: сигнатура MP4 и `ffprobe` (разрешение и длительность
   должны совпадать с планом);
8. освобождение VRAM `POST {endpoint}/free`; сбой освобождения — warning в
   журнале задачи, а не отказ;
9. результат — файл `wan-video.mp4` в temp-каталоге попытки; финальный путь
   задаёт публикация (§10.5.8).

Статус выполнения промпта читается из той же истории: `execution_error`,
`execution_interrupted` и завершение без видеофайла немедленно отклоняют
задачу с указанием узла и исключения (`KSampler: CUDA out of memory`). Без
этой проверки отказ был бы виден только через час ожидания. Освобождение VRAM
выполняется на любом пути отказа, включая отмену: повторная попытка начинается
с чистой памяти.

Задача видео ставится с `maxAttempts = 2`: одна автоматическая повторная
попытка по общей retry-политике Job Manager. Сбой worker'а, перезапуск
локального ComfyUI или потеря публикации не оставляют пользователя без
результата; детерминированные отказы видны сразу, а повтор их не скрывает.

Совместимость workflow с установленной версией ComfyUI проверяется до
постановки задачи по `GET {endpoint}/object_info`: отсутствующий узел —
`409 VIDEO_WORKFLOW_UNAVAILABLE` со списком отсутствующих узлов.

#### 9.12.4. Варианты и результат

Вариант (`video_variants`) создаётся вместе с задачей и помнит модель, режим,
профиль, промпт, seed и решение пользователя (`pending`, `accepted`,
`rejected`). Решение принадлежит пользователю: автоматическая приёмка
означала бы, что студия сама решает, годится ли кадр.

Штатная публикация переносит MP4 в `storage/renders/<job-id>/`, после чего
порт `JobMaterializer` регистрирует его в Asset Manager как материал
категории `animations` и связывает вариант сцены с созданным материалом.

#### 9.12.5. REST-поверхность

```text
GET    /api/v1/video/status                              состояние видеодвижка
GET    /api/v1/video/models                              глобальный реестр моделей
POST   /api/v1/video/models                              зарегистрировать модель
PATCH  /api/v1/video/models/:modelId                     изменить карточку
POST   /api/v1/video/models/:modelId/approve             утвердить карточку
POST   /api/v1/video/models/:modelId/archive             архивировать карточку
GET    /api/v1/projects/:projectId/video/models          реестр моделей проекта
POST   /api/v1/projects/:projectId/video/models          зарегистрировать модель
POST   /api/v1/projects/:projectId/video/generations     поставить генерацию (202)
GET    /api/v1/projects/:projectId/video/variants        варианты видео сцены
POST   /api/v1/projects/:projectId/video/variants/:variantId/decision  принять или отклонить
```

#### 9.12.6. Интерфейс студии

Видеоинтерфейс живёт в существующем production workspace (§8 спецификации
SPEC-012): отдельная техническая админ-панель не создаётся.

| Компонент | Где подключён | Что делает |
|---|---|---|
| `apps/frontend/src/modules/video/VideoEnginePanel.vue` | `GenerationPage.vue` | состояние ComfyUI (доступность, версия, каталог установки, поддержка workflow, отсутствующие узлы), реестр видеомоделей с размерами и общим объёмом, регистрация, утверждение и архивирование |
| `apps/frontend/src/modules/video/VideoGenerationForm.vue` | `GenerationPage.vue` (сцена выбирается), `EpisodePage.vue` (сцена задана) | выбор модели, сцены и режима, промпт, seed, профили Draft/Production/Custom, показ и подтверждение ключевого кадра |
| `apps/frontend/src/modules/video/VideoVariantPanel.vue` | `EpisodePage.vue` | очередь, прогресс, отмена, превью опубликованного MP4, приёмка, отклонение, повторная генерация |

Правила интерфейса, которые следуют из §9.12.1–§9.12.4:

1. **Только поддерживаемые параметры.** Сэмплер, планировщик и сдвиг
   зафиксированы workflow'ом Wan и не редактируются: поле ввода означало бы
   предложение, которого снимок задачи не примет.
2. **Профили — из контрактов.** `VIDEO_GENERATION_PROFILE_PARAMETERS`
   (`packages/contracts/src/video-generation.ts`) — единственный источник значений
   Draft и Production; backend импортирует их оттуда же, frontend не дублирует.
   Ручные `width`, `height`, `fps`, `durationSeconds`, `steps`, `cfg` уходят в
   запрос только в профиле `custom`.
3. **Прогресс берётся из задачи.** Значения показываются из `job.progress` и
   `job.attempts` Job Manager; локального счётчика процентов в интерфейсе нет.
4. **Ключевой кадр подтверждается, но не подменяется.** Пользователь видит фон
   композиции сцены и может подтвердить выбор; другой кадр отправить нельзя.
5. **Превью публикуется по результату задачи.** Имя файла берётся из
   `job.output.files`; превью открывается через
   `GET /api/v1/jobs/:jobId/results/:fileName`.
6. **Отмена — общий маршрут задач.** `POST /api/v1/jobs/:jobId/cancel`:
   manager → worker → `POST /interrupt` ComfyUI.
7. **Повторная генерация — новая задача** с теми же параметрами и новым seed
   (`seed: null`); исходный seed остаётся в истории варианта.
8. **Готовность модели показывается честно.** Список отдаёт `availability`,
   вычисленный по размеру файлов; полный SHA-256 считается при утверждении и
   перед постановкой. Интерфейс не выдаёт сверку размера за полную проверку
   целостности.

## 10. Job Manager

### 10.1. Модель

`jobs` хранит тип, статус, прогресс, вход и выход, ошибку и временные метки. `job_logs` хранит append-only сообщения каждого job.

Статусы:

```text
queued → running → completed
                 ↘ failed
queued/running → cancelled
```

Job Manager — модуль с небольшим интерфейсом:

```ts
interface JobManager {
  enqueue(input: EnqueueJobInput): Promise<Job>;
  get(jobId: string): Promise<Job | null>;
  cancel(jobId: string): Promise<Job>;
}
```

### 10.2. Выполнение

На первом этапе backend содержит один лёгкий sequential executor:

- забирает только `queued` job;
- переводит в `running` в транзакции;
- пишет журнал;
- вызывает зарегистрированный handler;
- сохраняет результат или нормализованную ошибку.

Тяжёлые типы (`render_scene`, `assemble_episode`, `export_video`) встроенный executor не выполняет. Backend передаёт их отдельному process worker через сериализованное задание. Concurrency тяжёлых процессов на 16 GB RAM равен 1.

Планировщик выполняет тик в три независимые подзадачи: пинг worker'ов, проверка потерянных worker'ов и запуск очереди. Каждая подзадача изолирована: сбой одной не отменяет остальные и фиксируется в логе событием `job_manager.tick_step_failed` с именем подзадачи (ADR-054). Частота тика и порядок вызовов не меняются.

Публикация результата — доменный исход задачи, а не авария процесса. Технический сбой публикации (БД, файловая система, неожиданное исключение) переводит задачу в `failed` с кодом причины или возвращает её в очередь согласно retry policy; backend продолжает обслуживать остальные задачи (ADR-054, раздел 10.5.8).

Очередь должна переживать restart: `running` jobs, чей worker исчез, после heartbeat timeout переводятся в `failed` с понятным сообщением либо, для повторяемых render jobs, возвращаются в `queued` согласно retry policy.

### 10.3. Демонстрационные задачи

Доступна задача `diagnostic.demo`, которая записывает несколько сообщений в job log и завершается. Она не генерирует медиа и не имитирует работу ComfyUI, Piper или Remotion.

На этапе 6 добавлена задача `diagnostic.publish` — лёгкая задача среза, которая публикует реальный файл результата. Исполнитель `media-worker` создаёт во временном каталоге попытки файл `publish-payload.json` и детерминированный отчёт `infrastructure-report.json`: перечень созданных файлов, размер каждого, SHA-256 каждого файла и контрольная сумма payload. Профиль выдачи не требуется. Финальный путь `storage/renders/<job-id>/<basename>` вычисляет backend (ADR-043, ADR-047), наружу отдаётся относительный путь и SHA-256.

### 10.4. Resource guard

Перед heavy job выполняется лёгкая проверка без запуска внешних программ:

- free disk в storage root ≥ `max(2 GB, estimatedOutputSize * 3 + 1 GB)`;
- доступная system RAM ≥ `4 GB` для render и `6 GB` для GPU workflow, если GPU ещё не инициализирован;
- heavy concurrency semaphore равен `1`;
- результат resource check записывается в job log.

Проверка не является benchmark: фактический peak memory измеряется на первом render и используется для последующих budgets. Startup показывает предупреждение о малом диске, но не запускает optional tool и не блокирует CRUD.

### 10.5. Worker Protocol (ADR-034)

Worker — отдельный процесс, запущенный backend. Backend остаётся единственным владельцем SQLite: worker не открывает БД и не обращается к repository backend (ADR-002). Обмен идёт по stdin/stdout процессов в формате JSON Lines: одно сообщение — одна строка JSON, `\n` обязателен, пустые строки игнорируются.

#### 10.5.1. Транспорт и handshake

Backend запускает worker через process runner (`spawn`, `shell: false`, allowlist executable, массив аргументов). Worker получает:

- `MIG_WORKER_TOKEN` в окружении — одноразовый случайный токен текущего запуска;
- `MIG_WORKER_PROTOCOL_VERSION` — версия протокола, например `1.0`;
- `MIG_WORKER_JOB_ID` и `MIG_WORKER_JOB_TYPE` — в argv или через stdin, в зависимости от worker type;
- рабочий каталог — изолированный temp-каталог **попытки**: `storage/temp/jobs/<job-id>/attempt-<attempt-number>-<attempt-id>/`. Worker не получает доступа к каталогам других попыток и не знает финальных путей результата.

Первое сообщение worker — `hello`:

```json
{"protocolVersion":"1.0","workerId":"media-worker-1","attemptId":"<attempt-uuid>","fencingToken":42,"capabilities":["ffmpeg","piper"]}
```

Backend отвечает `hello-ack`:

```json
{"protocolVersion":"1.0","jobId":"<job-id>","attemptId":"<attempt-uuid>","fencingToken":42,"accepted":true}
```

Если `protocolVersion` worker не совпадает с поддерживаемой версией backend, backend отклоняет handshake и завершает процесс с кодом `2`: несовместимый worker не должен работать наполовину. Ошибка фиксируется в `job_logs` с `errorCode = 'WORKER_PROTOCOL_MISMATCH'`.

Backend отклоняет handshake и в двух других случаях (ADR-054):

- задача удалена до handshake — код `ATTEMPT_NOT_PUBLISHABLE`: worker не должен получать команду на несуществующую задачу;
- тип задачи не входит в реестр протокола `JOB_TYPE_VALUES` — код `WORKER_PROTOCOL_MISMATCH`: команда `run` на чужом типе была бы подменой, скрытой от компилятора.

В обоих случаях backend отвечает `hello-ack` с `accepted = false` и кодом отказа, записывает причину в `job_logs` и завершает процесс worker'а. Тип задачи в команде `run` всегда совпадает с типом в БД: значения по умолчанию нет.

#### 10.5.2. Backend → Worker

| Тип | Обязательные поля | Назначение |
|---|---|---|
| `run` | `protocolVersion`, `jobId`, `jobType`, `attempt`, `attemptId`, `fencingToken`, `attemptTempDir`, `payload`, `env` | запуск работы |
| `cancel` | `protocolVersion`, `jobId`, `attemptId`, `fencingToken`, `reason` | запрос graceful cancellation |
| `ping` | `protocolVersion`, `jobId`, `attemptId`, `fencingToken` | проверка живости |

`payload` — схема, определённая типом job; она валидируется Zod-схемой до отправки. `attempt` начинается с `1` и увеличивается при каждом повторе job. `attemptId` — UUID текущей попытки, `fencingToken` — глобально монотонный целочисленный токен попытки, `attemptTempDir` — относительный путь изолированного temp-каталога попытки внутри `storage`. Отдельный `cancelToken` больше не используется: отмена привязана к `attemptId` и `fencingToken`, поэтому устаревший `cancel` от предыдущей попытки не влияет на новую (ADR-043). `env` — allowlist параметров окружения (`PATH` к настроенным бинарникам, `MIG_STORAGE_ROOT`, лимиты), передаваемый как структура данных, а не как сырые shell-строки.

Worker не получает финального пути результата. Единственный доступный ему write target — `attemptTempDir`.

Большие данные (аудио, видео, манифесты, списки файлов) не передаются в `payload`: worker получает **ссылки на файлы** — относительные пути внутри `storage` плюс checksums. Это исключает переполнение stdin и держит БД единственным источником правды о результатах.

#### 10.5.3. Worker → Backend

| Тип | Обязательные поля | Назначение |
|---|---|---|
| `started` | `protocolVersion`, `jobId`, `attempt`, `attemptId`, `fencingToken`, `startedAt` | подтверждение начала работы |
| `heartbeat` | `protocolVersion`, `jobId`, `attempt`, `attemptId`, `fencingToken`, `timestamp` | признак живости |
| `progress` | `protocolVersion`, `jobId`, `attempt`, `attemptId`, `fencingToken`, `progress` (`0..100`), `stage` | промежуточный прогресс |
| `log` | `protocolVersion`, `jobId`, `attempt`, `attemptId`, `fencingToken`, `level`, `message` | сообщение в `job_logs` |
| `completed` | `protocolVersion`, `jobId`, `attempt`, `attemptId`, `fencingToken`, `output` | успешное завершение |
| `failed` | `protocolVersion`, `jobId`, `attempt`, `attemptId`, `fencingToken`, `errorCode`, `errorMessage` | нормализованная ошибка |
| `cancelled` | `protocolVersion`, `jobId`, `attempt`, `attemptId`, `fencingToken`, `reason` | подтверждение отмены |

Все сообщения worker'а содержат `attemptId` и `fencingToken`. В `completed` поле `output` содержит **только ссылки на файлы внутри `attemptTempDir`** — относительный путь и SHA-256, — и не содержит финального пути результата: перемещение результата выполняет backend (раздел 10.5.8).

Все входящие сообщения worker валидируются Zod-схемой соответствующего типа. Сообщение неизвестного типа, с чужим `jobId`, с неверным `protocolVersion`, с нарушенной схемой или с несовпадающим `attemptId`/`fencingToken` логируется в `job_logs` и игнорируется — оно не меняет состояние job. Backend никогда не доверяет полям `output` и `errorMessage` без проверки: `errorMessage` очищается от абсолютных путей и stack trace.

#### 10.5.4. Heartbeat, отмена и падение worker

- Heartbeat ожидается не реже одного раза в `15 s`. Таймаут — `60 s` без heartbeat. Значения конфигурируемы, но не могут быть нулевыми.
- `ping` отправляется не чаще интервала heartbeat: частота ограничена двумя отметками — последним heartbeat'ом worker'а и последним отправленным ping'ом (ADR-054). Молчащий worker получает одно сообщение `ping` за интервал, а не одно за каждый тик планировщика. Ответ worker'а на `ping` приходит как heartbeat и обновляет отметку активности.
- `POST /jobs/:jobId/cancel` выставляет `jobs.cancel_requested_at` и `job_attempts.cancel_requested_at` для текущей попытки, затем отправляет `cancel` worker с `attemptId` и `fencingToken` текущей попытки. Worker должен завершить текущий шаг, переместить незавершённые данные в свой temp-каталог и ответить `cancelled`.
- Если worker не подтвердил отмену за `30 s`, backend отправляет сигнал завершения процесса; при невозможности — снимает процесс принудительно. Job переводится в `cancelled`, а частичные файлы остаются в `storage/temp` и удаляются по temp-cleanup policy.
- Если worker исчез без heartbeat, job переводится в `failed` с `WORKER_LOST` либо, для повторяемых job, возвращается в `queued` согласно retry policy. `attempt` увеличивается, выделяется новая попытка с новым `attemptId` и большим `fencingToken`, worker запускается заново.
- `max_attempts` по умолчанию `1`; для повторяемых job может быть `2`. Превышение лимита переводит job в `failed` с `RETRY_LIMIT_EXCEEDED`.

#### 10.5.5. Поведение при рестарте backend

- `queued` jobs сохраняются в БД и подхватываются после старта.
- `running` jobs, чей worker не пережил рестарт backend, после heartbeat timeout возвращаются в `queued` (если `attempt < max_attempts`) или переводятся в `failed` с `WORKER_LOST`.
- Перед повторной попыткой backend удаляет temp-каталог старой попытки и выделяет новую попытку с новым `attemptId` и большим `fencingToken`: незавершённые файлы не переиспользуются, а поздние сообщения старого worker'а отклоняются как устаревшие.
- Если backend упал после перемещения результата в финальный путь, но до фиксации в БД, startup-recovery сверяет SHA-256 финального файла с checksum из `job_attempts.result_manifest_json` — durable-манифеста публикации, записанного до любого rename; при совпадении job завершается идемпотентно, при несовпадении файл переносится в карантин, а job переочередивается.
- Если backend упал после захвата публикации, но до перемещения файлов, попытка остаётся в состоянии `publishing` с заполненным `result_manifest_json`; startup-recovery доводит публикацию по сохранённому манифесту. Пока попытка в `publishing`, новые попытки для этого job'а не выделяются.

#### 10.5.6. Идемпотентность

- Каждый job имеет `idempotency_key`; уникальный индекс `uq_jobs_idempotency` запрещает создать две записи с одинаковой парой `(type, idempotency_key)`.
- Worker пишет результат **только** в temp-каталог своей попытки и сообщает backend'у ссылку на файл и его SHA-256. Финальное размещение результата выполняет backend (раздел 10.5.8).
- Повторная попытка никогда не переиспользует файлы предыдущей попытки: у каждой попытки собственный temp-каталог, который удаляется при завершении, отмене или признании попытки устаревшей.
- Повторная обработка озвучки не создаёт дублирующих аудиофайлов: имя выходного файла выводится из `jobId` и `attempt`-независимого идентификатора операции, а существующий файл переиспользуется.
- Запись в `jobs.output_json` выполняется backend'ом только после проверок fencing (раздел 10.5.8): backend перечитывает файл, сверяет checksum и только затем фиксирует результат в БД.

#### 10.5.7. Права worker

| Разрешение | Worker | Backend |
|---|---|---|
| Читать `storage` | да (только по ссылкам из payload) | да |
| Писать в `storage` | да, только в temp-каталог своей попытки | да |
| Записывать в SQLite | нет | да |
| Менять `projects`, `scenes`, `assets` | нет | да |
| Открыть сетевые соединения | нет (кроме отдельно настроенного локального ComfyUI endpoint) | да |

Ограничение «worker не пишет в SQLite» — не пожелание, а следствие ADR-002 и разделения ответственности: иначе две точки записи конфликтуют за write lock и обходят транзакционные инварианты.

Ограничение «worker не публикует результат» — следствие ADR-043: единственный write target worker'а — изолированный temp-каталог его попытки. Без этого правила устаревшая попытка могла бы перезаписать результат актуальной или опубликовать его в обход проверок backend'а.

#### 10.5.8. Публикация результата и fencing (ADR-043, ADR-047)

Результат публикует только backend. Worker не имеет write target вне temp-каталога своей попытки и не может изменить ни `jobs`, ни `job_attempts`, ни `audit_logs`.

Fencing защищает не только запись в БД, но и файловую систему. Последовательность «проверил токен → позже переименовал файл» недостаточна: между этими действиями попытка может перестать быть текущей, и устаревшая попытка перезапишет результат актуальной. Публикация поэтому двухфазная: сначала атомарный захват права в транзакции БД, затем файловые операции, затем фиксация результата.

**Фаза A — захват публикации** (одна транзакция БД, до любой файловой операции). Backend выполняет проверки строго в этом порядке:

1. job существует;
2. `attemptId` сообщения совпадает с текущей попыткой job'а — попыткой с максимальным `seq` **в пределах этого job'а**;
3. `fencingToken` сообщения совпадает с токеном текущей попытки; меньшее значение означает устаревшее сообщение, большее — нарушение протокола;
4. отмена не запрашивалась — ни для job'а, ни для попытки;
5. у попытки `status = 'running'` (иначе `ATTEMPT_NOT_PUBLISHABLE`) и задан `temp_dir` (иначе `ATTEMPT_NOT_STARTED`);
6. job находится в статусе `running` (иначе `ATTEMPT_NOT_PUBLISHABLE`);
7. все указанные результаты лежат внутри temp-каталога попытки, путь не выходит за его пределы;
8. SHA-256 каждого файла результата совпадает с указанным в сообщении;
9. предметные проверки результата пройдены (формат, размер, magic bytes, длительность, проверка композиции для адаптированных профилей);
10. backend вычисляет финальные пути результата из `job_id` и типа job — worker финальный путь не задаёт и не может задать;
11. durable-манифест публикации записывается в `job_attempts.result_manifest_json` — относительный путь внутри temp-каталога, размер, SHA-256 и вычисленный финальный относительный путь для каждого результата. Манифест сохраняется **до** любого rename;
12. попытка переводится в состояние `publishing` условным `UPDATE ... WHERE id = ? AND status = 'running' AND cancel_requested_at IS NULL`. Если обновление изменило 0 строк, право на публикацию не получено, результат отклоняется с `ATTEMPT_NOT_PUBLISHABLE`, файлы не трогаются.

**Порядок проверок и коды отказа.** Код отказа определяется первой неуспешной проверкой, и порядок закреплён намеренно: состояние попытки проверяется раньше состояния job'а, поэтому повторная доставка уже опубликованного `completed` отклоняется с `ATTEMPT_NOT_PUBLISHABLE` (попытка уже не в состоянии `running`), а не с кодом, зависящим от статуса job'а; внутри проверки попытки сначала проверяется её `status`, затем наличие `temp_dir`; проверка отмены идёт раньше проверок состояния, поэтому отменённый job всегда доходит до сценария отмены. Код `ATTEMPT_NOT_PUBLISHABLE` означает «публикация в текущем состоянии невозможна» и покрывает как состояние попытки, так и состояние job'а.

**Фаза B — перемещение и фиксация.** Backend перемещает каждый файл из temp-каталога попытки в вычисленный финальный путь атомарным rename в пределах одного тома; целевой путь не перезаписывает файл, созданный другой попыткой. Затем в одной транзакции фиксируются `jobs.status = 'completed'`, `jobs.output_json`, `jobs.finished_at`, `job_attempts.status = 'succeeded'`, `job_attempts.finished_at` и записи в `job_logs`/`audit_logs`.

Пока попытка в состоянии `publishing`, новая попытка для этого job'а не выделяется и job не переочередивается — это единственный способ закрыть окно между проверкой fencing token и перемещением файла.

Сценарии:

| Сценарий | Результат |
|---|---|
| Устаревшее сообщение от worker'а предыдущей попытки | отклонено, код `STALE_ATTEMPT_REJECTED` в `job_logs`; состояние job'а не меняется |
| Сообщение с `fencingToken` больше текущего | отклонено, код `ATTEMPT_FENCING_VIOLATION`; такое значение не может быть выдано backend'ом и означает подмену протокола |
| Повторная доставка того же `completed` | попытка уже не в состоянии `running` → `ATTEMPT_NOT_PUBLISHABLE`; результат не публикуется повторно |
| Попытка без выделенного temp-каталога | `ATTEMPT_NOT_STARTED`; публикация не выполняется |
| Отмена запрошена, пришло `completed` | результат не публикуется; job переводится в `cancelled`; temp-каталог попытки удаляется |
| Backend упал между проверкой и публикацией (до захвата) | job остаётся `running`; после heartbeat timeout выделяется новая попытка с большим токеном; позднее сообщение старой попытки отклоняется |
| Backend упал после захвата публикации, до перемещения | попытка в `publishing`, `result_manifest_json` заполнен; startup-recovery доводит публикацию по сохранённому манифесту |
| Backend упал после rename, до commit | startup-recovery сверяет SHA-256 финального файла с checksum из `job_attempts.result_manifest_json` и либо завершает job идемпотентно, либо переносит файл в карантин и переочередивает job |
| Технический сбой публикации до захвата права (БД, ФС, неожиданное исключение) | публикация возвращает исход `error`, а не исключение наружу; backend продолжает работать; задача возвращается в очередь при свободных попытках либо переводится в `failed` с `RETRY_LIMIT_EXCEEDED` и кодом причины `INTERNAL_ERROR`; в `job_logs` есть запись уровня `error` |
| Технический сбой публикации после захвата права | попытка остаётся в `publishing` с заполненным `result_manifest_json`, temp-каталог не удаляется, задача не переочередивается; публикацию доводит startup-recovery (§10.5.5) |

Публикация никогда не выбрасывает исключение наружу (ADR-054): сбой — это исход задачи, а не авария процесса. Стек, SQL и абсолютные пути остаются в серверном логе (`job_publication.failed`), а в `job_logs` попадает только код и безопасное сообщение. Переочередивание применяется только до захвата права на публикацию: после захвата манифест остаётся источником истины, а перемещённые файлы не должны остаться без владельца.

### 10.6. Производственный конвейер сцены (этап 12)

Этап 12 превращает задачу `render_scene` из manifest-only адаптера в настоящее производство: сцена описывается структурированной композицией, голос синтезируется локально, кадр собирается FFmpeg, а результатом задачи становится проверяемый MP4 1920×1080 (16:9) со звуком.

#### 10.6.1. Композиция сцены

Композиция — структурированный документ, который хранится в `scenes.metadata_json` под зарезервированным ключом `composition` и принадлежит доменному модулю `production`. Доступ к документу скрыт за портом `CompositionRepository` (`composition-repository.ts` — порт, `composition-repository.drizzle.ts` — реализация), поэтому переход на реляционную схему остаётся локальным изменением реализации.

```ts
type SceneComposition = {
  version: 1;
  layers: SceneLayer[];
  dialogue: SceneDialogueLine[];
};
```

Слои описывают вид (`background`, `character`, `prop`), источник (обычный ассет проекта либо утверждённая каноническая версия; для персонажа с профилем — части тела по ригу), размещение (нормализованные позиция и масштаб), порядок наложения (`zIndex`), шаблон анимации (`static`, `idle`, `talking`, `gesture_wave`, `gesture_point`, `gesture_nod`), сегменты анимационных клипов (`clips`: `clipId`, `startMs`, `endMs`, `speed`, `transitionMs`; раздел 9.7) и окно показа (`startMs`, `endMs`). Реплики описывают персонажа, текст, голосовую модель, аудиодорожку и тайминг.

Правила владения:

- ключ `composition` не принимается общим `PATCH /scenes/:sceneId`: пользовательские метаданные сцены и постановка хранятся в разных ветвях JSON;
- домен проверяет принадлежность материалов проекту, утверждённость голосовой модели, архивное состояние ассета и наличие файла в хранилище; проверки выполняются до записи;
- длительность реплики измеряется backend'ом по самому аудиофайлу (заголовок WAV, иначе `ffprobe`) один раз: при импорте аудио результат сохраняется в `assets.metadata_json` (блок `media`), а для файлов, импортированных до этого изменения, измерение выполняется при первом рендере — вне транзакции — и тоже сохраняется. Ручной импорт аудио не требует от клиента знать длительность, а повторный рендер не запускает `ffprobe` заново.

#### 10.6.2. Локальный голос

Голос синтезируется только локально; облачные и платные TTS не подключаются. Движки выбираются по фактической доступности, а не по записи в базе:

| Движок | Условие | Результат |
|---|---|---|
| `piper-python` | Python с пакетом `piper-tts` и локальная модель `.onnx` | WAV PCM |
| `piper-cli` | отдельная программа `piper` и совместимая модель | WAV |
| `sapi` | Windows и системный синтезатор `System.Speech` | WAV PCM |

Процесс Piper запускается с `PYTHONUTF8=1` и `PYTHONIOENCODING=utf-8`, текст передаётся в stdin: без явной кодировки Windows читает русскую реплику в кодировке консоли. SAPI получает текст по stdin в UTF-8 (`[Console]::InputEncoding = [System.Text.Encoding]::UTF8`). Ненулевой код возврата, отсутствие файла и пустой WAV считаются отказом `TTS_GENERATION_FAILED`: фиктивная дорожка в сцене появиться не может. Если ни один движок не доступен, API отвечает `409 TTS_ENGINE_UNAVAILABLE` со списком проверенных движков и машинными причинами.

Выбранная пользователем голосовая модель не подменяется: если Piper недоступен или файл модели не найден, синтез отказывает с `409 TTS_ENGINE_UNAVAILABLE` (для явно выбранной модели ответ содержит `details.requestedModel`). Системный синтезатор используется только тогда, когда модель не выбрана явно: для детского мультсериала другой голос персонажа — брак, а не деградация (ADR-055).

Кэш проверки движков живёт 30 секунд и сбрасывается явной командой: `POST /api/v1/production/engines/refresh` и `POST /api/v1/integrations/status/refresh` с ключом `piper`. Установка Piper не требует перезапуска студии, а чтение `GET /api/v1/production/engines` ничего не запускает и показывает момент последней проверки (`checkedAt`). Интерфейс композитора показывает и причину недоступности (`reason`), и время последней проверки: «готов» — это факт последней проверки, а не предположение о текущем состоянии инструмента.

Результат синтеза публикуется обычным ассетом категории `audio` через Asset Manager, поэтому он попадает под карантин, manifest и checksum. Альтернатива — ручной импорт аудио: реплика ссылается на тот же `audioAssetId`, и сцена не различает источник звука.

#### 10.6.3. Рендер сцены

Рендер выполняется в три шага с раздельной ответственностью:

1. **Снимок.** Backend собирает иммутабельный снимок композиции и кладёт его в `jobs.input_json`: абсолютные пути материалов внутри storage root, размещение слоёв, сегменты анимационных клипов с документами клипов (для слоя персонажа с профилем — версия профиля, части и пути к материалам), шаблоны анимации, тайминги реплик, растр профиля выдачи, частоту кадров из `production_settings` и длительность сцены. Длительность увеличивается до конца последней реплики: обрезанный диалог ломает воспроизводимость результата. Сборка идёт в две фазы: короткая транзакция на чтение сцены, композиции и ассетов, затем измерение недостающих длительностей вне транзакции, затем сборка снимка — внешний процесс никогда не выполняется при открытой базе. Снимок — не только вход worker'а, но и идентичность результата: отпечаток кадра вычисляется из него (раздел 9.10), поэтому проверка готовности и рендер идут одним и тем же путём сборки.
2. **Задача.** Снимок ставится в очередь только через `POST /scenes/:sceneId/render`. Публичный `POST /jobs` с типом `render_scene` и зарезервированными production-ключами отклоняется (`DOMAIN_VALIDATION_FAILED`): клиент не может подменить путь файла или длительность сцены.
3. **Сборка.** Worker (`workers/media-worker`) собирает кадр сам: FFmpeg декодирует фон и части слоёв в raw RGBA (`rawvideo`), worker складывает слои в порядке `zIndex` — фон, части персонажа по ригу и клипу (раздел 9.7), предметы и прочие слои; части с углом, отличным от нуля, рисуются обратной выборкой с билинейной интерполяцией, части без поворота копируются напрямую. Готовые кадры worker отдаёт FFmpeg через stdin (`rawvideo`), FFmpeg кодирует H.264 (`libx264`), `yuv420p`, звук AAC, `+faststart` и сводит реплики (`adelay` + `amix`; при отсутствии реплик — тишина). Шаблоны движения слоя (`idle`, `talking`, `gesture_*`) перенесены в `evaluateSceneLayerMotion` и считаются тем же кодом, что и клипы.

Доступность FFmpeg проверяется явно: при старте backend и по команде «Обновить» (`POST /api/v1/production/engines/refresh`). `POST /scenes/:sceneId/render` использует последний известный результат и не запускает процесс в пути запроса: недоступный движок — `409 RENDER_ENGINE_UNAVAILABLE`, ещё не проверенный — тот же код с `details.reason: 'not_checked'`. Смена пути к инструменту (`MIG_FFMPEG_PATH`, `app_settings.tool_paths.ffmpeg`) сбрасывает результат проверки: прежний факт относился к другому бинарнику.

Границы безопасности и проверка результата:

- worker повторно проверяет, что каждый путь снимка абсолютен, существует и лежит внутри storage root (ADR-048);
- FFmpeg пишет во временный файл `scene.partial.mp4`; готовый файл проверяется `ffprobe` (разрешение, видеопоток, аудиопоток, длительность с допуском 750 мс) и только потом переименовывается в `scene.mp4` — оборванный или пустой кадр результатом не считается;
- при отмене задачи активный процесс FFmpeg останавливается;
- результат публикуется штатным двухфазным механизмом (раздел 10.5): финальный путь вычисляет backend, повторный рендер создаёт новый каталог и не портит предыдущий файл;
- готовый MP4 отдаётся с поддержкой HTTP Range, чтобы браузер мог начать воспроизведение до полной загрузки;
- если файл исчез с диска (пользователь удалил результат, карантин очищен, файл перемещён), ответ — `404 NOT_FOUND`, а не `500`: это факт состояния хранилища, а не сбой сервера (ADR-058). Поддерживается один диапазон `Range` — осознанное ограничение текущего поведения.

Отсутствие FFmpeg не ломает студию: постановка рендера отклоняется с `409 RENDER_ENGINE_UNAVAILABLE`, а состав сцены и остальные задачи продолжают работать.

## 11. Архитектура интеграций

### 11.1. Контракты

`packages/integrations` определяет:

- `AiProviderAdapter`;
- `TtsProviderAdapter`;
- `AnimationAdapter`;
- `RenderAdapter`;
- `MediaProcessingAdapter`;
- `IntegrationDescriptor` и `IntegrationStatus`.

Общий интерфейс проверки:

```ts
interface ToolAdapter {
  readonly descriptor: IntegrationDescriptor;
  checkAvailability(): Promise<IntegrationAvailability>;
}
```

Каждый адаптер дополнительно реализует только свою предметную операцию.

`IntegrationStatus` содержит техническое состояние (`available`, `unavailable`, `misconfigured`, `error`, `not_checked`), detected version и краткий `licenseSummary`: идентификатор лицензии, источник проверки и режим redistribution (`local-only`, `review-required`, `not-reviewed`). Это техническая metadata, а не юридическое заключение; UI показывает её в Settings и около optional tool, но не блокирует core workflow.

### 11.2. Registry

`IntegrationRegistry` хранит зарегистрированные адаптеры и возвращает агрегированный статус. Проверка выполняется:

- по явной команде пользователя;
- при открытии dashboard с коротким TTL кеша, например 60 секунд;
- перед запуском задачи, использующей инструмент.

При старте приложения выполняется только локальная проверка файлов и версии приложения, без запуска FFmpeg, ComfyUI, OpenToonz, Piper или сетевых probe-запросов.

Реализация registry в backend'е следует этим правилам буквально (ADR-055):

- проверка инструментов выполняется асинхронно (`spawn` + промис) и параллельно, с общим дедлайном (15 секунд на набор, 5 секунд на инструмент): инструмент, не ответивший вовремя, получает статус `unavailable` с причиной `timeout`, а результаты завершившихся проверок сохраняются сразу, а не после всего набора;
- чтение реестра (`GET /api/v1/integrations/status`, `GET /api/v1/dashboard`) не пишет в БД: строки реестра создаются при сборке composition root, seed остаётся основным путём;
- пути инструментов (`app_settings.tool_paths`) читаются один раз на вызов проверки, а не на каждый ключ.

### 11.3. Реализации внешних инструментов

Таблица описывает политику доступности каждого инструмента. Реализованы
FFmpeg и Piper (этап 12), ComfyUI (этап 19, раздел 9.11); OpenToonz и
Remotion остаются следующими кандидатами.

| Инструмент | Адаптер | Политика доступности |
|---|---|---|
| FFmpeg | `FfmpegMediaProcessingAdapter` | отдельно установленная программа; путь задаётся пользователем; проверяются доступность, версия и необходимые capabilities; ожидается LGPL-compatible build |
| ComfyUI | `ComfyUiProviderAdapter` | локальный HTTP endpoint, только если явно настроен; адрес обязан быть loopback |
| Piper | `PiperTtsProviderAdapter` | отдельно установленная программа + одобренная локальная voice model с записанным MODEL_CARD |
| OpenToonz | `OpenToonzAnimationAdapter` | executable; headless capabilities проверяются прототипом |
| Remotion | `RemotionRenderAdapter` | opt-in renderer вне root npm workspaces; устанавливается отдельно после подтверждения лицензии; browser binary; отсутствие не блокирует запуск студии |

FFmpeg и Piper не встраиваются в приложение и не распространяются вместе с ним. Для обоих выполняется одинаковая последовательность проверок: доступность executable, получение версии, проверка необходимых capabilities и понятное сообщение об отсутствии или несовместимости. Для FFmpeg дополнительно сохраняются `ffmpeg -version` и `-buildconf`, чтобы состав сборки (LGPL/GPL/non-free) был виден в diagnostics. Путь к executable хранится в `app_settings.tool_paths` и может переопределяться переменной окружения.

Этап 12 реализовал фактический поиск и использование FFmpeg и Piper без изменения этой политики: `packages/media-core` (`external-tools.ts`) ищет исполняемые файлы в `MIG_FFMPEG_PATH`, `MIG_PIPER_PATH`, локальном каталоге `tools/` (вложенные дистрибутивы, глубина поиска ограничена 4) и `PATH`; каталог с именем инструмента (`tools/piper`) исполняемым файлом не считается. Тот же резолвер используется Integration Registry, каталогом voice-моделей (`resolveVoiceModelPath`) и производственным синтезом: UI показывает фактическую доступность того же инструмента, которым пользуется рендер. Доступность FFmpeg проверяется явно — при старте и по команде «Обновить», — и хранится с отметкой времени; проверка Piper — фактический импорт пакета `piper` выбранным Python, а не наличие файла.

Piper используется только через `TtsProviderAdapter`: код движка не импортируется и не связывается с backend. Для каждой voice ведётся реестр с названием, языком, версией, MODEL_CARD, лицензией датасета, происхождением базовой модели и цепочкой обучения; лицензия движка и лицензия модели учитываются раздельно. Для `ru_RU-denis-medium` подтверждена цепочка: собственный датасет CC0 и дообучение на CC0-базе `nl_BE-rdh-medium`, обученной с нуля.

Реестр voice-моделей имеет два scope: глобальный (`project_id IS NULL`) и проектный (`project_id IS NOT NULL`). Уникальность модели определяется тройкой `provider` + `name` + `version` в пределах scope. Так как SQLite не запрещает дубликаты строк с `NULL` в unique index, глобальный и проектной scope защищены отдельными partial unique index, а не одним составным индексом (ADR-036). Повторная регистрация той же модели в том же scope отклоняется с `409 VOICE_MODEL_DUPLICATE`; та же модель в другом проекте допускается; глобальная и проектная записи с одинаковым именем сосуществуют, и при выборе голоса проектная перекрывает глобальную.

Этап 19 реализовал ComfyUI как необязательный локальный источник изображений (ADR-065, раздел 9.11). Проверка инструмента переведена с «хардкод `127.0.0.1:8188`» на настроенный loopback-endpoint: адрес берётся из `app_settings.tool_paths` (`comfyui_endpoint`), затем из `MIG_COMFYUI_ENDPOINT`, затем из значения по умолчанию `http://127.0.0.1:8188`; версия читается из `comfyui_version.py` каталога установки (`comfyui_root`). Нелокальный адрес отвергается (`422 GENERATION_ENDPOINT_NOT_LOCAL`), недоступный сервер даёт `409 GENERATION_ENDPOINT_UNAVAILABLE` с причиной, а отсутствие ComfyUI не блокирует запуск студии и остальные задачи.

### 11.4. Безопасный запуск процесса

Process runner принимает только executable из server-side allowlist и массив аргументов. Используется `spawn` с `shell: false`. Пользовательские значения подставляются как отдельные аргументы или через stdin, не как строка команды. Для каждого процесса задаются timeout, working directory и максимальный размер вывода.

## 12. Remotion

Remotion — опциональный компонент. Он не входит в root npm workspaces и не устанавливается вместе с Foundation: `npm ci` в корне не должен тянуть React, Remotion и `@remotion/*` (ADR-031, ADR-024; детали — раздел 12.5).

До письменного подтверждения применимости Free License renderer остаётся optional-компонентом: `RenderAdapter` обязателен, но конкретная реализация может отсутствовать. `FakeRenderAdapter` входит в Foundation всегда и используется для тестов, dry-run и проверки контракта. Анализ применимости лицензии — `docs/research/REMOTION_LICENSE_ANALYSIS.md`, инженерное решение — ADR-024.

### 12.1. Входной контракт

```ts
interface SceneRenderInput {
  schemaVersion: 1;
  jobId: string;
  output: {
    width: number;
    height: number;
    fps: number;
  };
  composition: {
    id: string;
    durationInFrames: number;
    props: Record<string, unknown>;
  };
}
```

В `props` допускаются только схемой Remotion composition описанные поля. Демонстрационная композиция использует текст, цветные формы и тайминг, но не изображения персонажей.

### 12.2. Отдельный процесс

`optional/remotion-renderer` предоставляет CLI entrypoint:

```text
node optional/remotion-renderer/dist/render.mjs --input <job-json> --output <render-path>
```

Backend или media worker запускает этот entrypoint отдельным Node.js-процессом. Render result регистрируется в `jobs.output` и сохраняется в `storage/renders/<job-id>`.

### 12.3. Ресурсные ограничения

- Один render process одновременно.
- Preview по умолчанию 1280×720 при 30 fps; production quality задаётся явно.
- Remotion browser и шрифты кешируются локально; сетевой запрос во время render запрещён.
- Перед production render выполняется проверка свободного диска и лимита времени.
- FFmpeg, входящий в Remotion, не считается заменой системному FFmpeg adapter; версии документируются отдельно.

### 12.4. Границы использования

- Рендер выполняется только server-side; `Player` в студии не используется.
- Remotion Cloud, Remotion Lambda и другие внешние API не подключаются.
- Пользовательский Remotion-код на сервер не принимается: студия не предоставляет render service третьим лицам.
- Client-side telemetry не возникает, потому что client-side rendering не используется.

### 12.5. Граница установки (ADR-031)

Опциональность Remotion должна быть настоящей, а не только декларацией в тексте. Поэтому renderer вынесен из root npm workspaces в отдельный каталог `optional/remotion-renderer` со своим `package.json` и собственным lockfile.

Правила:

1. Root `package.json` не объявляет `optional/remotion-renderer` в `workspaces`. Следовательно, root `npm ci` не строит его dependency graph и не устанавливает `remotion`, `react`, `react-dom`, `@remotion/cli` и `@remotion/bundler`.
2. Каталог `optional/remotion-renderer` не входит в root `tsconfig.base.json` references и не попадает в typecheck и build основного приложения.
3. Backend **не импортирует** код renderer'а. Связь идёт только через `RenderAdapter` interface и через запуск отдельного процесса по CLI-контракту. Иначе bundler backend'а потянул бы React transitively.
4. Renderer устанавливается отдельно, явной командой, с own lockfile:

```text
cd optional/remotion-renderer
npm ci
```

5. Установка renderer'а выполняется **только после** письменного подтверждения применимости Remotion Free License для предполагаемого режима использования (ADR-024). До этого шага шаг 4 не выполняется.
6. Наличие renderer'а определяется detection'ом: `RenderAdapterRegistry` проверяет, существует ли `optional/remotion-renderer/dist/render.mjs` и доступен ли он для запуска. Результат — `IntegrationStatus` (`available`, `unavailable`, `misconfigured`).
7. Отсутствие renderer'а **не блокирует** запуск студии, запуск Foundation, CRUD, Job Manager и demo job. В UI показывается понятное состояние «Remotion integration not installed» со ссылкой на инструкцию; job типа `render_scene` при отсутствии renderer'а отклоняется с `409 RENDER_ADAPTER_UNAVAILABLE`, но не приводит к падению backend.
8. Smoke test реального Remotion render запускается **только** при явно включённой интеграции и не входит в acceptance criteria Foundation. Acceptance criteria Foundation проверяют контракт `RenderAdapter` через `FakeRenderAdapter`.
9. Отдельный каталог сам по себе не гарантирует отсутствие Remotion-зависимостей в dependency graph: проверяется именно состав root `package-lock.json` и root `npm ls`. Проверка — часть acceptance criteria Foundation (REQ-29).

Проверяемый критерий: после чистого `npm ci` в корне `node_modules` не содержит `remotion`, `@remotion/*`, `react` и `react-dom`, а `npm ls remotion` в корне завершается сообщением об отсутствии зависимости. Это проверяется в CI-скрипте, а не декларацией.

## 13. Хранилище и транзакции

- SQLite хранит только metadata и относительные пути.
- Все пользовательские файлы находятся под `storage/`.
- Запись файла выполняется через temp + atomic rename.
- SQLite работает в WAL mode; `foreign_keys=ON`, `busy_timeout` задаётся при открытии.
- Один backend является единственным владельцем write connection в первом этапе.
- Миграции применяются последовательно и фиксируются в `drizzle` metadata table.
- Перед миграцией создаётся backup SQLite; backup проверяется открытием.
- Удаление содержимого идёт через quarantine + журнал `deletion_operations` + построчный манифест `deletion_manifest_entries` (раздел 8.4): файл не исчезает раньше, чем БД зафиксировала безопасное состояние, а посторонние файлы не удаляются никогда.
- При старте выполняется recovery незавершённых deletion operations — идемпотентно и без вмешательства пользователя.
- Карантин имеет срок хранения и возможность восстановления до физического удаления; очистку запускает backend при старте и по расписанию (раздел 8.4.4, ADR-046).
- Каждая попытка job'а имеет собственный temp-каталог; публикацию результата выполняет backend после fencing-проверок (раздел 10.5.8).

### 13.1. Резервное копирование

Минимальный backup включает:

1. согласованную копию SQLite через SQLite backup API;
2. `storage/projects`, `storage/assets` и `storage/renders`;
3. manifest с checksums и версией schema.

Восстановление сначала проходит в отдельный каталог и проверяет checksums канонических файлов. Автоматическая перезапись рабочей студии при restore запрещена.

Фактическая реализация (этап 11):

| Процедура | Команда | Поведение |
|---|---|---|
| Backup | `npm run backup -- --out <каталог>` | SQLite backup API + `integrity_check` на копии; копирование `projects`, `assets`, `renders` с пропуском symlink; запись `manifest.json` |
| Проверка | `npm run verify:backup -- --backup <каталог>` | read-only сверка размера и SHA-256 каждого файла манифеста |
| Restore | `npm run restore -- --backup <каталог> --to <каталог>` | сверка checksum до и после копирования; цель — только новый или пустой каталог |
| Диагностика | `npm run diagnostics` | отчёт по storage и БД без изменения состояния |
| Setup | `npm run setup` | факты окружения для воспроизводимой установки |
| Offline-гейт | `npm run check:offline` | проверка предусловий `npm ci --offline` |

Ограничения:

- каталог backup не может находиться внутри рабочего storage root: backup
  пользовательских данных хранится отдельно от данных, которые он копирует;
- pre-migration копия SQLite из `scripts/migrate.mjs` остаётся отдельной
  процедурой и не подменяется production backup;
- `storage/cache`, `storage/temp` и `storage/quarantine` в backup не входят: это
  воспроизводимые и временные данные, карантин живёт по собственной политике
  хранения (ADR-046);
- manifest имеет формат `mig-studio-backup-v1`: время создания, версия схемы,
  результат `integrity_check`, счётчики и для каждого файла относительный путь,
  размер и SHA-256;
- offline-установка опирается на source + заранее подготовленный npm `_cacache` +
  `npm ci --offline`; portable single-file поставка не реализуется (раздел 16.1).

## 14. Безопасность локального приложения

### 14.1. Browser HTTP perimeter

Backend обслуживает две разные поверхности, и они не смешиваются:

| Поверхность | Транспорт | Кто обращается | Правила |
|---|---|---|---|
| Browser HTTP perimeter | HTTP на `127.0.0.1` | Vue UI в браузере, локальные CLI и тесты | Host allowlist, Origin allowlist, обязательный custom header на изменяющих методах |
| Internal worker IPC | stdin/stdout JSON Lines отдельного процесса | worker-процессы, запущенные backend | handshake-токен, версия протокола, вообще не HTTP |

Worker не обращается к HTTP API: он общается с backend по протоколу из раздела 10.5. Поэтому правила browser perimeter не применяются к worker-процессам, а HTTP-токены и cookies к worker не имеют отношения.

Правила browser perimeter:

1. **Привязка.** Backend слушает только `127.0.0.1`. `0.0.0.0` и `::` запрещены. Если включается IPv6 loopback `::1`, к нему применяются те же правила Host и Origin. Дополнительно проверяется, что адрес удалённого сокета — loopback: иначе `403 REMOTE_ADDRESS_NOT_ALLOWED`.
2. **Проверка Host.** Для каждого запроса заголовок `Host` обязан быть одним из: `127.0.0.1:<port>`, `localhost:<port>`, либо хостом explicitly configured dev-frontend. Иной Host — `403 HOST_NOT_ALLOWED`. Порт в Host обязан совпадать с фактическим портом прослушивания; dev-frontend в allowlist добавляется со своим собственным портом, и порт из allowlist'а не подставляется автоматически. Это основная защита от DNS rebinding: вредоносная страница может направить DNS на `127.0.0.1`, но её `Host` останется доменом атакующего и будет отклонён.
3. **Проверка Origin.** Если заголовок `Origin` присутствует, он обязан входить в allowlist: собственный origin приложения и explicitly configured dev-frontend origin. Origin вне allowlist — `403 ORIGIN_NOT_ALLOWED`. Значение `Origin: null` **никогда** не считается допустимым: оно означает opaque origin (sandboxed iframe, страница с `file://`, некоторые переходы) и не может быть проверено по allowlist, поэтому отклоняется с тем же кодом `ORIGIN_NOT_ALLOWED`.
4. **Fetch Metadata.** Если `Sec-Fetch-Site` присутствует, значение `cross-site` отклоняется с `403 CROSS_SITE_REQUEST_BLOCKED`, кроме одного случая: `Origin` присутствует и разрешён allowlist'ом. Это штатный dev-frontend, запущенный на другом порту или на `localhost` вместо `127.0.0.1` — такие origin считаются cross-site браузером, но доверены конфигурацией. Значения `same-origin`, `same-site` и `none` допускаются. Отсутствие `Sec-Fetch-Site` означает, что браузер не прислал Fetch Metadata, и **не является** доказательством ни безопасности, ни атаки: решение принимается по остальным правилам.
5. **Custom header.** Изменяющие методы (`POST`, `PUT`, `PATCH`, `DELETE`) обязаны содержать заголовок `X-Mig-Request: 1`. Отсутствие — `403 CSRF_HEADER_MISSING`. Неверное значение — `403 CSRF_HEADER_INVALID`. На безопасных методах заголовок игнорируется.
6. **Fetch Mode.** Если `Sec-Fetch-Mode: navigate` указан на изменяющем методе, запрос отклоняется с `403 CROSS_SITE_REQUEST_BLOCKED`: это форма, отправленная навигацией, то есть classic cross-site POST без preflight. Побочный эффект правила: same-origin form POST, отправленный навигацией, тоже отклоняется. Это сознательный размен — UI не использует навигационные form POST, а неоднозначность «navigate = classic cross-site POST» разрешается в сторону отказа. Код ошибки `CROSS_SITE_REQUEST_BLOCKED` описывает класс отказа (навигационный cross-site POST), а не утверждает, что запрос обязательно пришёл с чужого сайта.
7. **Запросы без Origin.** Отсутствие `Origin` само по себе ничего не доказывает. Запрос без `Origin` принимается, если метод безопасен (`GET`, `HEAD`) **или** клиент не-браузерный. Не-браузерный клиент определяется по одновременному отсутствию `Origin`, `Sec-Fetch-Site` и `Sec-Fetch-Mode`. Так работают локальные CLI-инструменты, `curl`, integration tests и внутренние process workers. Браузерный запрос без `Origin`, но с `Sec-Fetch-Site: cross-site`, отклоняется по пункту 4; с `Sec-Fetch-Mode: navigate` на изменяющем методе — по пункту 6. Важно: правило 8 не является защитой от не-браузерного клиента — посторонний локальный процесс подставляет заголовки сам, поэтому он проходит perimeter (см. §14.1.2).
8. **CORS.** CORS — не CSRF-защита и не механизм доступа. `Access-Control-Allow-Origin` выдаётся только для allowlisted dev-origin, preflight подтверждается только для него. Для production (same-origin) CORS-заголовки не выдаются. Preflight для недоверенного origin не подтверждается, поэтому cross-origin запрос с custom header до сервера не доходит.
9. **Отсутствие авторизации.** Пользовательская авторизация, логины и токены сессий не вводятся: приложение однопользовательское и слушает только loopback. Вместо этого действуют проверки perimeter. Появление multi-user режима потребует отдельного threat model и отдельного ADR.
10. **Filesystem через API.** API не принимает абсолютных путей, каталогов и имён файлов для чтения. Файл выдаётся только по asset ID, а путь разрешается на сервере внутри storage root. Эндпоинта «перечислить произвольный каталог» не существует. Все операции с файлами проходят через безопасные пути (раздел 8.3).
11. **Прочее.** Body limits для JSON и multipart, MIME/extension/magic-byte allowlist, лимиты импорта, Zod-валидация всех входных данных, safe error mapper без stack trace и абсолютных путей, `spawn` без shell, user data отдельно от application files.

Правила perimeter описывают запрос, а не работу клиента. Собственная часть
интерфейса описана в разделе 5.3.1 (ADR-059): предел ожидания запроса,
отмена тяжёлых операций, различение причин отказа и постраничное чтение
журнала задачи. Отмена HTTP-запроса не отменяет уже начатую серверную
операцию: если импорт уже пошёл, backend дочистит полученную часть и удалит
временный файл.

#### 14.1.1. Таблица решений perimeter

Проверки выполняются строго в указанном порядке; первая не пройденная проверка определяет ответ.

| # | `Host` | `Origin` | `Sec-Fetch-Site` | `Sec-Fetch-Mode` | Метод | Результат |
|---|---|---|---|---|---|---|
| 1 | не в allowlist | любой | любой | любой | любой | `403 HOST_NOT_ALLOWED` |
| 2 | в allowlist | `null` | любой | любой | любой | `403 ORIGIN_NOT_ALLOWED` |
| 3 | в allowlist | вне allowlist | любой | любой | любой | `403 ORIGIN_NOT_ALLOWED` |
| 4 | в allowlist | отсутствует или в allowlist | `cross-site` | любой | любой | `403 CROSS_SITE_REQUEST_BLOCKED` (кроме случая, когда `Origin` присутствует и разрешён) |
| 5 | в allowlist | отсутствует или в allowlist | любой | `navigate` | изменяющий | `403 CROSS_SITE_REQUEST_BLOCKED` |
| 6 | в allowlist | отсутствует или в allowlist | любой | любой | изменяющий, нет `X-Mig-Request` | `403 CSRF_HEADER_MISSING` |
| 7 | в allowlist | отсутствует или в allowlist | любой | любой | изменяющий, `X-Mig-Request` ≠ `1` | `403 CSRF_HEADER_INVALID` |
| 8 | в allowlist | отсутствует или в allowlist | любой | любой | изменяющий | допускается |
| 9 | в allowlist | отсутствует или в allowlist | любой | любой | безопасный | допускается |

Обращения к браузерной поддержке. Fetch Metadata (`Sec-Fetch-Site`, `Sec-Fetch-Mode`) поддерживается Chromium 76+, Firefox 90+ и Safari 16.4+. Для браузеров без Fetch Metadata заголовок отсутствует, и запрос попадает в строку 8 или 9: защита держится на проверке `Host`, проверке `Origin` и требовании custom header, а не на Fetch Metadata. Правило 8 (изменяющий метод без `Origin` и без Fetch Metadata) намеренно оставляет CLI и тестовый harness работоспособными; его безопасность основана на том, что браузер, умеющий отправлять custom header, всегда присылает Fetch Metadata, а браузер без Fetch Metadata всё равно обязан пройти preflight, который для недоверенного origin не подтверждается.

#### 14.1.2. Границы гарантий

Perimeter защищает от конкретных классов угроз и не защищает от остальных. Смешивать эти утверждения нельзя: ложное чувство защищённости опаснее отсутствия защиты.

| Класс угрозы | Покрыт perimeter'ом | Чем именно защищён | Чем не защищён |
|---|---|---|---|
| Cross-origin браузер (вредоносная страница в обычном браузере) | да | Origin allowlist, `Sec-Fetch-Site`, требование custom header и неподтверждённый preflight для недоверенного origin | случай, когда вредоносная страница обслуживается с allowlisted origin |
| DNS rebinding (страница обращается к `127.0.0.1` доменом атакующего) | да | проверка `Host` против allowlist: `Host` остаётся доменом атакующего | сценарий, где атакующий контролирует allowlisted origin |
| Посторонний локальный процесс | нет | ничего: процесс сам формирует `Host`, `Origin` и `X-Mig-Request` | локальный процесс с правами пользователя имеет полный доступ к API; perimeter для него не является барьером |
| Удалённый доступ к студии | да | привязка к `127.0.0.1` и проверка loopback адреса удалённого сокета (`REMOTE_ADDRESS_NOT_ALLOWED`) | прокси и port-forwarding, которые пользователь настроил сам, — вне модели |

`X-Mig-Request` — не самостоятельная защита. Это сигнал о том, что запрос сделан клиентом, который умеет отправлять custom header: именно такой клиент обязан пройти CORS-preflight, который для недоверенного origin не подтверждается. Заголовок можно подставить вручную любым не-браузерным клиентом, поэтому он не создаёт барьера против локального процесса и не заменяет Origin-проверку для браузера.

`Fastify.inject` проверяет логику обработчика perimeter, но не доказывает поведение настоящего браузера: браузер может не отправить preflight, может не прислать Fetch Metadata, может подменить поведение Same-Origin Policy. Поэтому browser-level проверки (Playwright) обязательны отдельно, а результаты `inject`-тестов не выдаются как доказательство браузерной защиты.

### 14.2. Ожидаемые ответы на отклонённые запросы

| Ситуация | HTTP | Код ошибки |
|---|---:|---|
| `Host` не соответствует allowlist | 403 | `HOST_NOT_ALLOWED` |
| `Origin` не соответствует allowlist | 403 | `ORIGIN_NOT_ALLOWED` |
| `Origin: null` | 403 | `ORIGIN_NOT_ALLOWED` |
| нет `X-Mig-Request` на изменяющем методе | 403 | `CSRF_HEADER_MISSING` |
| неверное значение `X-Mig-Request` | 403 | `CSRF_HEADER_INVALID` |
| `Sec-Fetch-Site: cross-site` | 403 | `CROSS_SITE_REQUEST_BLOCKED` |
| `Sec-Fetch-Mode: navigate` на изменяющем методе | 403 | `CROSS_SITE_REQUEST_BLOCKED` |
| удалённый адрес не loopback | 403 | `REMOTE_ADDRESS_NOT_ALLOWED` |
| попытка доступа к пути вне storage root | 400 | `PATH_OUTSIDE_STORAGE_ROOT` |
| body превышает лимит | 413 | `PAYLOAD_TOO_LARGE` |

Все ответы используют единый формат ошибки раздела 6.3: `{"error":{"code":"...","message":"...","requestId":"..."}}`. Отклонённые запросы логируются в backend log с `requestId`, но не попадают в `audit_logs`: пользовательских действий в них не было. Отказы самого HTTP-слоя (неизвестный маршрут, неподдерживаемый метод, ошибка валидации входа, превышение лимита тела, неожиданная внутренняя ошибка) используют транспортные коды раздела 6.3.

### 14.3. Security tests

Проверки perimeter разделены на два уровня. Уровни не взаимозаменяемы: `inject`-тест не может доказать поведение настоящего браузера, а browser-level тест не может заменить быстрые matrix-тесты правил.

#### 14.3.1. Уровень 1: unit и integration (Fastify `inject`)

Обязательны для Foundation. Покрывают таблицу решений 14.1.1 целиком и не требуют запущенного браузера:

- чужим `Host` на любом методе → `403 HOST_NOT_ALLOWED`;
- `Host` с неверным портом → `403 HOST_NOT_ALLOWED`;
- `Origin: null` → `403 ORIGIN_NOT_ALLOWED`;
- чужим `Origin` → `403 ORIGIN_NOT_ALLOWED`;
- `Sec-Fetch-Site: cross-site` без `Origin` → `403 CROSS_SITE_REQUEST_BLOCKED`;
- `Sec-Fetch-Site: cross-site` с разрешённым dev-origin → запрос допускается;
- `Sec-Fetch-Mode: navigate` на изменяющем методе → `403 CROSS_SITE_REQUEST_BLOCKED`;
- изменяющий запрос без `X-Mig-Request` → `403 CSRF_HEADER_MISSING`;
- изменяющий запрос с `X-Mig-Request: 0` → `403 CSRF_HEADER_INVALID`;
- безопасный GET без `Origin` и без Fetch Metadata → 200 (CLI и тесты работают);
- изменяющий запрос без `Origin` и без Fetch Metadata → 200 (CLI работает);
- preflight от недоверенного origin не подтверждается: в ответе нет `Access-Control-Allow-Origin`;
- отклонённый запрос не меняет состояние БД и не пишет `audit_logs`;
- правила perimeter сохраняются после рестарта backend.

#### 14.3.2. Уровень 2: browser-level (Playwright)

Обязательны для Foundation, минимальный набор:

- приложение работает в Chromium: страница загружается, `fetch` с `X-Mig-Request` проходит, состояние изменяется;
- страница, отданная с другого origin (cross-site), не может выполнить изменяющий запрос: браузер блокирует preflight, состояние не меняется;
- `fetch` с custom header без preflight-разрешения не доходит до сервера;
- DNS rebinding: запрос с `Host` домена атакующего, направленного на `127.0.0.1`, отклоняется с `403 HOST_NOT_ALLOWED`;
- sandboxed iframe (`Origin: null`) не может выполнить изменяющий запрос.

Этап выполнения browser-level проверок зафиксирован в `docs/IMPLEMENTATION_PLAN.md` §10.6 и `docs/TEST_SPECIFICATION.md` §26.3: TC-16-10…TC-16-12 — этап 6, TC-16-13 — этап 10, закрытие полного browser-level набора — этап 11. Уровень 1 (те же правила через `inject`) закрыт на этапе 3. Browser-level проверка требует изменяющего HTTP-endpoint'а и настоящего браузера, поэтому она не может быть выполнена раньше появления доменного API на этапе 4 и Playwright на этапе 6.

Дополнительны — не блокируют Foundation, выполняются на этапе Production Content:

- та же матрица в Firefox и Safari;
- полная эмуляция DNS rebinding с настоящей подменой DNS, а не только заголовка `Host`;
- `Sec-Fetch-Dest` в вариантах `iframe`, `object`, `embed`;
- поведение при `Sec-Fetch-Site: same-site` для dev-frontend на соседнем порту;
- сценарий «форма без custom header» с настоящей навигацией.

#### 14.3.3. Что проверка не покрывает

Ни один уровень не проверяет защиту от вредоносного локального процесса: он выполняет запросы напрямую и не ограничен perimeter'ом. Модель угроз ограничена удалённой web-страницей и сетевым доступом к loopback. Утверждение «API защищён» без этой оговорки некорректно. Границы гарантий по каждому классу угроз приведены в §14.1.2.

`Fastify.inject` не является доказательством поведения реального браузера: он проверяет обработчик perimeter, но не то, что браузер действительно отправил бы preflight или Fetch Metadata. Уровень 2 (Playwright) — единственный источник утверждений о поведении браузера.

### 14.4. Остальные меры

- MIME/extension allowlist ограничивает изображения, аудио, видео, шрифты и документы.
- Исполняемые файлы, скрипты и файлы с двойным расширением отклоняются.
- Все входные данные валидируются Zod; UUID, enum и path проверяются до repository call.
- Ошибки скрывают внутренние path и stack trace.
- Интеграции не получают ключи API по умолчанию.
- SQLite и пользовательские файлы отделены от системных файлов приложения.

## 15. Логирование и диагностика

Backend использует структурированный JSON log с полями:

- timestamp;
- level;
- requestId;
- method и route;
- projectId, если применимо;
- durationMs;
- errorCode.

Пользовательские действия записываются в `audit_logs`. Системные изменения job и статуса интеграций остаются в `job_logs` и `integrations`. На dashboard доступны:

- версия приложения и schema version — `GET /api/v1/version` (раздел 6.2.1, ADR-050);
- состояние backend и database — `GET /api/v1/health` (раздел 6.2.1, ADR-004);
- время последней проверки инструментов;
- путь к пользовательскому storage в виде относительного label, не абсолютного системного пути;
- ссылка на локальный diagnostic log.

### 15.1. Диагностика хранилища (ADR-057)

`GET /api/v1/diagnostics/storage` обходит дерево storage и сравнивает его с
метаданными. Обход асинхронный: `StorageDiagnosticsService.scan()` возвращает
`Promise` и использует `fs/promises.readdir` с `withFileTypes` вместо
`readdirSync`/`lstatSync`, поэтому event loop не блокируется на архиве с
десятками тысяч файлов. Исчезнувший во время обхода файл пропускается, а не
роняет диагностику.

Результат кэшируется на 30 секунд (`STORAGE_DIAGNOSTICS_CACHE_TTL_MS`):
повторное открытие страницы диагностики не обходит дерево заново. Кэш
сбрасывается после операций, меняющих состав storage: импорта ассета,
удаления, восстановления и очистки карантина. Осознанный компромисс — данные
могут отставать на TTL.

Публичный контракт ответа не меняется: `storageDiagnosticsResponseSchema`
остаётся прежним, меняется только внутренняя реализация.

### 15.2. Срок хранения журналов (ADR-057)

`job_logs` и `audit_logs` пополняются постоянно, поэтому у них есть срок
хранения: настройка `app_settings.log_retention_days` (по умолчанию 180 дней).
Процедура `prune(now)` удаляет записи старше срока обеих таблиц.

Журнал операций удаления и карантина ротации не подлежит: записи с
`action`, начинающимся с `deletion.`, хранятся бессрочно — по ним
восстанавливается история того, что было с содержимым пользователя
(`docs/DATABASE_SCHEMA.md` §4.20). Правило задано префиксом, поэтому новое
действие в этой группе не требует изменения кода очистки.

Процедура запускается планировщиком обслуживания раз в сутки; дата последнего
запуска хранится в `app_settings` (`log_retention_last_run`), поэтому
перезапуск студии не превращает ежедневную процедуру в ежеминутную. Удаляются
только журналы: содержимое пользователя процедура не трогает.

## 16. Автономность и переносимость

Для переноса на другой компьютер нужен один setup-процесс:

1. установить поддерживаемую версию Node.js и Python;
2. установить npm dependencies из lockfile;
3. подготовить локальные optional tools;
4. применить миграции;
5. скопировать `storage/database` и `storage/projects/assets/renders`;
6. выполнить проверку checksum и availability.

Архив проекта должен включать schema version и manifest. Пути конфигурации хранятся относительно корня студии или через переменные окружения. Первый этап не создаёт installer, Electron-оболочку или background service.

### 16.1. Полностью офлайн-установка

Поддерживается один воспроизводимый путь:

1. **Source + npm cache:** на connected machine той же OS/architecture выполняется `npm ci`, затем копируются `package-lock.json` и npm `_cacache`; на target выполняется `npm ci --offline --ignore-scripts` и отдельный контролируемый rebuild только для approved native dependencies.
2. **Опциональный Remotion (отдельный шаг):** renderer переносится отдельно — его каталог `optional/remotion-renderer`, его lockfile и его npm cache копируются независимо. Root install от Remotion не зависит, поэтому базовый offline install не требует лицензионного подтверждения и не тянет React.

Передача готового `node_modules` без lockfile и manifest не считается поддерживаемым переносом. Portable single-file поставка и prepared portable bundle не реализуются: набор собранных зависимостей должен проверяться на целевой машине.

### 16.2. Структура установки и пользовательские данные

- Приложение устанавливается обычной структурой: каталог с `apps/`, `packages/`, `node_modules` и скриптами.
- Пользовательские данные — SQLite, projects, assets, renders, quarantine, cache и temp — хранятся отдельно от исполняемых файлов приложения, в отдельном storage root, задаваемом `MIG_STORAGE_ROOT`.
- Обновление или переустановка приложения не затрагивает пользовательские данные.
- Перенос студии выполняется копированием storage root и lockfile; checksums проверяются при старте.

## 17. Этапность реализации

1. **Foundation**: workspace, database, REST contracts, projects, production settings, output profiles, episodes, scenes, assets, canonical workflow, jobs, worker protocol, diagnostics, базовый UI.
2. **Production content**: полноценный Project Bible editor, scene/shot editor, manifests, versioned export/import.
3. **Automation**: ComfyUI/Piper/FFmpeg adapters, process workers, retry/resume, реестр voice-моделей.
4. **Animation and render**: OpenToonz workflow, Remotion production compositions после подтверждения лицензии, episode assembly.
5. **Quality and scale**: QC checklist, archive/export, backup UI, multi-project workflows, performance profiling.

Этапы реализации Foundation (0—11) описаны в `docs/IMPLEMENTATION_PLAN.md` §7. Этап 12 закрывает первый производственный срез внутри пункта 4: композиция сцены, локальный голос и сборка кадра через FFmpeg в существующей студии (раздел 10.6). Remotion, episode assembly, OpenToonz round-trip и QC остаются в Roadmap «Animation and Render» и «Quality, Archive and Scale».

Полный перечень и критерии приёмки приведены в `ROADMAP.md`.
