# Отчёт Stage 4: Backend domain — проекты, Bible, Production Settings, Output Profiles, персонажи, эпизоды, сцены

**Этап:** 4 «Доменное ядро backend» (`docs/IMPLEMENTATION_PLAN.md` §7.6; подэтапы Roadmap 1.5, 1.6, 1.16, 1.19 и 1.26 частично)
**Дата выполнения:** 08.12.2026
**Спецификация:** `docs/specs/archives/014-stage-4-backend-domain.md`
**Исходное состояние:** Git `main`, HEAD `0cfcd7e` (`docs: resolve test case distribution contradictions before stage 4`); рабочее дерево содержало только незакоммиченные изменения документационного этапа D-1…D-6
**Итоговый статус этапа:** **READY FOR STAGE 5**

Легенда статусов: **PASS** — проверка выполнена и прошла; **FAIL** — проверка выполнена и не прошла; **N/A** — проверка неприменима к этапу; **DEFERRED** — проверка отложена до этапа, где существует её функциональная предпосылка.

---

## 1. Окружение и исходное состояние

| Параметр | Значение | Источник |
|---|---|---|
| Node.js | `v24.23.0` (portable, `D:\tools\node-v24.23.0-win-x64`) | ADR-003, ROADMAP §3 |
| npm | `11.21.3` | `packageManager` в root `package.json` |
| ОС | Windows 11 x64 | окружение этапа |
| SQLite | `3.54.1` (better-sqlite3) | `PRAGMA` на реальном файле |
| `better-sqlite3` | `13.2.0` | ADR-023 |
| Fastify | `5.12.8` | `apps/backend/package.json` |
| Zod | `4.6.7` | `packages/contracts/package.json` |
| Git | `main`, HEAD до начала работ `0cfcd7e` | git log |

Новые зависимости на этапе не добавлялись: доменный код использует только уже объявленные `@mig-studio/contracts`, `@mig-studio/database`, `@mig-studio/shared`, `zod` и стандартную библиотеку Node.js.

Commit и push не выполнялись: изменения Stage 4 остаются в рабочем дереве, решение о фиксации — за владельцем.

---

## 2. Границы этапа

Вошли в работу:

- `apps/backend/src/modules/projects` — проект, Project Bible, Production Settings, Output Profiles;
- `apps/backend/src/modules/episodes` — эпизоды и сцены;
- `apps/backend/src/modules/characters` — CRUD персонажей;
- `apps/backend/src/modules/jobs` — узкий read-only порт зависимостей домена от задач (Job Manager появляется на этапе 5);
- `apps/backend/src/infrastructure/storage-layout.ts` — каталоги проекта и эпизода;
- `apps/backend/src/http/domain-input.ts` — разбор доменного входа и маппинг Zod-ошибок;
- `apps/backend/src/bootstrap/composition.ts` — сборка доменного ядра;
- `packages/contracts` — доменные контракты и 19 новых кодов ошибок в едином реестре;
- тесты `node:test` поверх собранного backend и реальной временной SQLite.

Не входили в работу (сознательно, по границам §7.6):

- Job Manager, Worker Protocol, очередь, попытки, fencing, публикация результата — этап 5;
- Asset Manager, импорт файлов, карантин, манифест удаления, recovery — этап 7;
- canonical workflow (submit/approve, версии) — этап 8;
- integration registry и диагностика инструментов — этап 9;
- frontend API client и UI, browser-level тесты (Playwright) — этапы 6, 10, 11;
- экспорт проекта — вне Foundation;
- commit и push — только по отдельному разрешению владельца.

Отсутствие этих возможностей не является дефектом этапа: Stage 4 реализует доменное ядро без файловых операций, кроме каталогов проекта и эпизода.

---

## 3. Контракты и единый реестр кодов

### 3.1. Реестр кодов

Все коды добавлены в единственный машинный реестр `packages/contracts/src/errors.ts` (ADR-051): второй реестр не создавался, HTTP-статус выводится из кода. Реестр вырос с 13 до 32 кодов.

| Код | HTTP | Источник |
|---|---:|---|
| `DOMAIN_VALIDATION_FAILED` | 422 | нарушение доменной границы входных данных (граница Bible, ADR-035) |
| `CROSS_PROJECT_REFERENCE` | 409 | ссылка пересекает границу проекта (ADR-033) |
| `PROJECT_ARCHIVED` | 409 | изменяющая операция в архивном проекте (ADR-038) |
| `PROJECT_ARCHIVE_BLOCKED` | 409 | архивирование при `running` job (ADR-038) |
| `EPISODE_NUMBER_CONFLICT` | 409 | `episode_number` уже занят в проекте |
| `EPISODE_DELETE_BLOCKED` | 409 | удаление эпизода при `queued`/`running` job |
| `EPISODE_DELETE_NOT_ALLOWED` | 409 | удаление эпизода в статусе, отличном от `idea` |
| `EPISODE_DELETE_FAILED` | 500 | отказ транзакции удаления эпизода |
| `SCENE_DELETE_BLOCKED` | 409 | удаление сцены при `queued`/`running` job (ADR-039) |
| `SCENE_DELETE_FAILED` | 500 | отказ транзакции удаления сцены (ADR-039) |
| `SCENE_ORDER_CONFLICT` | 409 | `sort_order` уже занят в эпизоде |
| `CHARACTER_NAME_CONFLICT` | 409 | имя персонажа уже занято в проекте |
| `OUTPUT_PROFILE_ROLE_CONFLICT` | 409 | активный профиль той же роли уже существует (ADR-032) |
| `OUTPUT_PROFILE_NAME_CONFLICT` | 409 | имя активного профиля уже занято в проекте (ADR-032) |
| `OUTPUT_PROFILE_MASTER_MISMATCH` | 409 | растр master-профиля разошёлся с Production Settings (ADR-032) |
| `OUTPUT_PROFILE_ASPECT_MISMATCH` | 409 | привязка роли профиля к соотношению сторон (ADR-044) |
| `OUTPUT_PROFILE_ROLE_MISSING` | 409 | нет активного профиля требуемой роли (ADR-032) |
| `OUTPUT_PROFILE_WRITE_FAILED` | 500 | отказ записи профиля, транзакция откатывается |
| `MASTER_FORMAT_IMMUTABLE` | 409 | master-холст не настраивается (ADR-044) |
| `MASTER_ASPECT_RATIO_NOT_ALLOWED` | 409 | master — только `16:9` (ADR-044) |

`MASTER_FORMAT_IMMUTABLE`, `MASTER_ASPECT_RATIO_NOT_ALLOWED` и `OUTPUT_PROFILE_ASPECT_MISMATCH` уже были описаны в §6.3 как решения ADR-041…ADR-046; этап 4 реализовал их и синхронизировал реестр с таблицей.

Ответы API — camelCase, timestamps ISO-8601. В `details` передаются только безопасные машинные данные: `blockingJobIds` (список идентификаторов блокирующих задач) и `issues` (список отклонённых полей доменной валидации). Stack trace, SQL, абсолютные пути и текст исключения наружу не попадают.

### 3.2. Доменные контракты

| Файл | Содержание |
|---|---|
| `packages/contracts/src/errors.ts` | единый реестр кодов и HTTP-статусов, конверт ошибки §6.3 |
| `packages/contracts/src/bible.ts` | схема секций Bible и проверка границы секции (ADR-035) |
| `packages/contracts/src/projects.ts` | проект, Bible, Production Settings, Output Profiles (create/update/response) |
| `packages/contracts/src/content.ts` | персонажи, эпизоды, сцены, связь сцены с персонажем |

Граница Bible проверяется Zod-схемой секции, а не списком запрещённых ключей верхнего уровня:

- запрещены ключи коллекций сущностей (`characters`, `canonicalVersions`, `canonicalAssets`, `assets`, `episodes`, `scenes`, `jobs`);
- запрещены технические параметры производства (`fps`, `width`, `height`, `resolution`, `aspectRatio`, `masterWidth`/`masterHeight`/`masterAspectRatio`, `codec`, `bitrate`, `container`, `renderSettings`, `exportSettings`, `productionSettings`, `outputProfile(s)`, `subtitleSettings`, `reframePolicy`, `safeArea`, `durationSeconds`);
- запрещены массивы объектов в любом месте секции;
- правила работы с персонажами (`characterRenderingRules`, `characterInteractionRules`) разрешены.

Синтаксическая валидация тела, query и params остаётся за Fastify (`400 VALIDATION_FAILED`); доменные границы возвращают собственные коды (`422 DOMAIN_VALIDATION_FAILED` для границы Bible).

---

## 4. Структура модулей и сборка

Модули следуют ADR-052: репозиторий по таблице — порт (`*-repository.ts`) и реализация поверх Drizzle (`*-repository.drizzle.ts`) рядом с модулем-потребителем; транзакцию открывает доменный сервис и передаёт в репозиторий явно.

```text
apps/backend/src/
├── bootstrap/
│   ├── build-app.ts               # подключение доменных маршрутов
│   ├── composition.ts             # сборка доменного ядра
│   └── bootstrap.ts               # startup + диагностика master-профиля
├── http/
│   ├── domain-input.ts            # разбор доменного входа
│   └── error-mapper.ts            # маппинг DomainError в конверт §6.3
├── infrastructure/
│   └── storage-layout.ts          # каталоги проекта и эпизода
└── modules/
    ├── domain-error.ts            # доменный отказ с кодом реестра
    ├── projects/                  # project, bible, production-settings, output-profiles
    ├── episodes/                  # episode, scene, scene-character, episode-asset
    ├── characters/                # character
    └── jobs/                      # узкий порт зависимостей домена от задач
```

`createBackendComposition({ client, clock, storageRoot })` — единственное место, где собираются вместе репозитории и сервисы. Композиция не открывает транзакции и ничего не знает про HTTP. `buildApp()` принимает необязательный `composition` и собирает её сам, если она не передана; `bootstrap.ts` собирает композицию один раз и печатает startup-диагностику master-профиля в лог, не ломая старт.

HTTP-слой только разбирает вход и вызывает один use case; доменные правила живут в сервисах модуля.

### 4.1. Зарегистрированные маршруты

| Группа | Маршруты |
|---|---|
| Проекты | `GET/POST /projects`, `GET/PATCH /projects/:projectId`, `POST /projects/:projectId/archive`, `POST /projects/:projectId/unarchive` |
| Bible | `GET/PUT /projects/:projectId/bible` |
| Production Settings | `GET/PUT /projects/:projectId/production-settings` |
| Output Profiles | `GET/POST /projects/:projectId/output-profiles`, `GET/PATCH /projects/:projectId/output-profiles/:profileId`, `POST /projects/:projectId/output-profiles/:profileId/archive` |
| Эпизоды | `GET/POST /projects/:projectId/episodes`, `GET/PATCH /episodes/:episodeId`, `POST /episodes/:episodeId/archive`, `DELETE /episodes/:episodeId` |
| Сцены | `GET/POST /episodes/:episodeId/scenes`, `GET/PATCH /scenes/:sceneId`, `DELETE /scenes/:sceneId`, `POST /scenes/:sceneId/characters` |
| Персонажи | `GET/POST /projects/:projectId/characters`, `GET/PATCH /characters/:characterId` |

---

## 5. Доменные правила

### 5.1. Проект

- Создание проекта — одна транзакция: `projects`, `project_bible`, `production_settings`, два `output_profiles`, `audit_logs`. Каталог проекта создаётся в той же операции; при ошибке commit транзакция откатывается, а созданный пустой каталог удаляется.
- Изменяющие операции в архивном проекте запрещены (`409 PROJECT_ARCHIVED`); чтение разрешено.
- Архивирование идемпотентно. При `running` job архивирование отклоняется (`409 PROJECT_ARCHIVE_BLOCKED`, `details.blockingJobIds`); `queued` jobs отменяются в той же транзакции с audit-записью `job.cancelled` и `reason = project_archived`.
- `unarchive` возвращает статус `active` без потери данных: ассеты, сцены, персонажи, задачи и журнал действий сохраняются, добавляется одна запись `project.unarchived`.

### 5.2. Project Bible

- Bible хранит только творческие разделы и правила работы с персонажами; структурированные данные персонажей живут в таблице `characters` (ADR-035).
- Нарушение границы возвращает `422 DOMAIN_VALIDATION_FAILED` со списком отклонённых путей; ни одна секция не применяется частично, запись в журнале действий не появляется.
- `audit_logs.entity_type` не содержит `bible`, поэтому изменения Bible пишутся с `entityType = 'project'` и действием `project_bible.updated`.

### 5.3. Production Settings

- Master-холст зафиксирован: `1920×1080`, `16:9`. Изменение растра — `409 MASTER_FORMAT_IMMUTABLE`, иное соотношение сторон — `409 MASTER_ASPECT_RATIO_NOT_ALLOWED`. Значение `9:16` для master отклоняется и сервисом, и CHECK-ограничением схемы.
- Production Settings — самостоятельная проектная сущность, а не раздел Bible.

### 5.4. Output Profiles

- Роль жёстко связана с соотношением сторон: `master` — только `16:9`, `adapted` — только `9:16`; любое другое значение, включая `4:3`, отклоняется `409 OUTPUT_PROFILE_ASPECT_MISMATCH`.
- Растр профиля должен соответствовать объявленному соотношению сторон (сокращённая дробь совпадает): несоответствие — тот же код `409 OUTPUT_PROFILE_ASPECT_MISMATCH`.
- Растр master-профиля обязан совпадать с рабочим холстом `production_settings` — иначе `409 OUTPUT_PROFILE_MASTER_MISMATCH`.
- В проекте не бывает двух активных профилей одной роли (`409 OUTPUT_PROFILE_ROLE_CONFLICT`); архивирование профиля освобождает роль. Имя активного профиля уникально в проекте (`409 OUTPUT_PROFILE_NAME_CONFLICT`).
- `revision` — счётчик изменений, увеличивается при каждом обновлении. Отказ записи (например, сбой журнала действий) откатывает операцию целиком и возвращается как `500 OUTPUT_PROFILE_WRITE_FAILED`.
- `aspectRatio` в контракте — свободная строка с проверкой длины: недопустимое соотношение отклоняется доменным кодом `409`, а не транспортной схемой с `400`.

### 5.5. Эпизод

- `episode_number` уникален внутри проекта и повторяем в другом проекте (`409 EPISODE_NUMBER_CONFLICT`).
- Эпизод ссылается только на существующие активные роли профиля выдачи; если нужная роль недоступна — `409 OUTPUT_PROFILE_ROLE_MISSING`.
- Удаление разрешено только для статуса `idea`; иначе `409 EPISODE_DELETE_NOT_ALLOWED`. При `queued`/`running` job удаление блокируется (`409 EPISODE_DELETE_BLOCKED`). Отказ транзакции возвращается как `500 EPISODE_DELETE_FAILED`, операция откатывается целиком.
- При удалении ссылки `episode_id` у задач обнуляются в той же транзакции (FK `ON DELETE NO ACTION` не позволяет удалить строку до обнуления), сами задачи и их журналы сохраняются.

### 5.6. Сцена

- `sort_order` уникален внутри эпизода (`409 SCENE_ORDER_CONFLICT`); при создании без явного номера сцене назначается следующий свободный номер.
- Удаление сцены при `queued`/`running` job отклоняется: `409 SCENE_DELETE_BLOCKED`, `details.blockingJobIds`.
- При успешном удалении: связи `scene_characters`, `scene_assets`, `scene_canonical_references` удаляются каскадом, сами персонажи, обычные ассеты, canonical-материалы, версии, audit logs и завершённые jobs сохраняются; у завершённых jobs обнуляется `scene_id`.
- Отказ транзакции (например, сбой записи в журнал действий) возвращается как `500 SCENE_DELETE_FAILED`, сцена и её связи восстанавливаются.
- Связь сцены с персонажем: персонаж другого проекта отклоняется `409 CROSS_PROJECT_REFERENCE`; повторная связь с тем же персонажем идемпотентна и не создаёт дублей.

### 5.7. Персонаж

- Персонаж — нормализованная сущность: имя, описание, возраст, рост, особенности внешности и характера, стиль речи, статус одобрения, дополнительные метаданные.
- Имя уникально в пределах проекта (`409 CHARACTER_NAME_CONFLICT`) и повторяемо в другом проекте.
- Изменение персонажа в архивном проекте запрещено (`409 PROJECT_ARCHIVED`).

---

## 6. Файловые операции

Этап 4 выполняет только операции над каталогами:

- `storage/projects/<project-id>/` с корневыми подкаталогами `episodes`, `canonical`, `manifests`;
- `storage/projects/<project-id>/episodes/<episode-id>/`.

Адаптер `infrastructure/storage-layout.ts` строит пути только из UUID, дополнительно проверяет, что путь остаётся внутри `storage/projects`, и удаляет каталог только если он пуст. Файлы ассетов, canonical-версий и рендеров появляются на этапах 7–8; адаптер о них ничего не знает.

---

## 7. Тесты

Фреймворк — `node:test`, как и на этапах 1–3. Тесты работают со собранным backend (`apps/backend/dist`) и с реальной временной SQLite; подмена БД не используется. Root-скрипт `npm test` сначала собирает `@mig-studio/contracts`, `@mig-studio/database` и `@mig-studio/backend`, затем запускает набор.

| Файл | Тестов | Что проверяет |
|---|---:|---|
| `tests/backend-projects.test.mjs` | 19 | TC-02-06, TC-04-01…04, TC-04-09, TC-04-10, TC-10-01…04, TC-10-06, TC-10-07, TC-10-09, TC-15-01…05 |
| `tests/backend-bible.test.mjs` | 7 | TC-07-01…TC-07-07 (граница Bible) |
| `tests/backend-episodes-scenes.test.mjs` | 17 | TC-11-01…TC-11-07, TC-11-09…TC-11-11, уникальность номера эпизода и порядка сцены |
| `tests/backend-characters.test.mjs` | 5 | TC-05-10, уникальность имени персонажа, запрет правок в архивном проекте |
| `tests/backend-project-defaults.test.mjs` | 3 | согласованность defaults backend-модуля и seed-команды |
| `tests/lib/backend-harness.mjs` | — | harness: временная БД, `createProject`, `insertJobFixture`, `selectRow(s)`, `countRows`, `parseError`, `MUTATION_HEADERS` |

Итог общего прогона: **181 тест, 181 pass, 0 fail** (99 root + 82 database). Этапы 1–3 не сломаны.

### 7.1. Техника проверки отказов

- Сценарии с активными задачами (TC-10-01…04, TC-10-09, TC-11-02…04) создают строки `jobs` и `job_logs` напрямую в тестовой БД: Job Manager и worker появляются на этапе 5, поэтому проверяется доменное правило, а не протокол worker'а.
- Инъекция отказов транзакции (TC-04-09, TC-11-10) выполнена настоящими SQLite-триггерами `RAISE(ABORT, …)` на вставке в `audit_logs`: тестовый seam в production-коде не вводится.
- Отсутствие утечки внутренних деталей проверяется по телу ответа: в 500-ответах нет stack trace, текста исключения, SQL и имён триггеров.

---

## 8. Соответствие TEST_SPECIFICATION

| Группа | Кейсы | Статус |
|---|---|---|
| TC-02 | TC-02-06 | PASS — изменяющий запрос без `Origin` и `Sec-Fetch-Site` проходит, проект архивируется, `audit_logs` содержит `project.archived` |
| TC-04 | TC-04-01…TC-04-04, TC-04-09, TC-04-10 | PASS — дефолты, одна активная роль, сверка с Production Settings, откат, startup-диагностика |
| TC-05 | TC-05-10 | PASS — межпроектная ссылка через API отклоняется `CROSS_PROJECT_REFERENCE` |
| TC-07 | TC-07-01…TC-07-07 | PASS — граница Bible |
| TC-10 | TC-10-01…TC-10-04, TC-10-09 | PASS — политика архивирования |
| TC-10 | TC-10-06, TC-10-07 (доменные части) | PASS — изменяющие операции в архивном проекте запрещены, чтение разрешено |
| TC-11 | TC-11-01…TC-11-07, TC-11-09…TC-11-11 | PASS — удаление сцены и связанные инварианты |
| TC-15 | TC-15-01…TC-15-05 | PASS — master-формат и роли профилей |
| TC-04 | TC-04-05…TC-04-08 | DEFERRED — этап 5: snapshot профиля в job, запрет job без активного профиля нужной роли |
| TC-10 | TC-10-05, TC-10-08 | DEFERRED — этап 5: Job Manager и worker |
| TC-11 | TC-11-08, файловая часть TC-11-07 | DEFERRED — этап 7: Asset Manager и карантин |
| TC-10 | TC-10-06 (import assets), TC-10-07 (чтение assets), TC-11-06 (файловая часть) | DEFERRED — этапы 7 и 8 |
| TC-15 | TC-15-06, TC-15-07 | DEFERRED — этап 5 (fake render adapter) либо этап Roadmap «Animation and Render» |
| TC-16 | TC-16-10…TC-16-12 | DEFERRED — browser-level, этап 6 |

Честность уровней проверок: `Fastify.inject` проверяет логику обработчиков, но не доказывает поведение настоящего браузера (ADR-045, §14.1.2). Результаты уровня 1 не выдаются за browser-level доказательства.

---

## 9. Обязательные проверки

| # | Команда | Результат |
|---:|---|---|
| 1 | `npm test` | PASS: 181/181 (99 root + 82 database) |
| 2 | `npm run typecheck` | PASS: 9 workspace |
| 3 | `npm run build` | PASS: 9 workspace, включая frontend Vite build |
| 4 | `npm run check:deps` | PASS: 11/11 проверок |
| 5 | `npm run check:sqlite` | PASS: 17/17 проверок, SQLite `3.54.1` |
| 6 | `npm audit` | PASS: 0 уязвимостей |

---

## 10. Отклонения, ограничения и открытые вопросы

### 10.1. Отклонения от буквального текста плана

1. **Граница Bible проверяется Zod-схемой секции, а не только списком верхнеуровневых запрещённых ключей.** Причина: ключи коллекций и технические параметры могут находиться внутри любой секции, а не только в корне. Проверка запрещает массивы объектов в любом месте секции и сохраняет разрешённые правила работы с персонажами.
2. **`aspectRatio` в контракте профиля выдачи — свободная строка с проверкой длины, а не enum.** Причина: недопустимое соотношение (`4:3`) должно отклоняться доменным кодом `409 OUTPUT_PROFILE_ASPECT_MISMATCH`, а не транспортной схемой с `400`; домен остаётся единственным местом, где живёт правило ADR-044.
3. **Порт зависимостей домена от задач создан в модуле `jobs` до появления Job Manager'а.** Это узкий read-only срез (проверка блокирующих задач, отмена `queued`, обнуление ссылок), а не реализация очереди: этап 5 расширяет модуль, не переписывая доменные правила.

### 10.2. Ограничения

- Каталог проекта и каталог эпизода — единственные файловые операции этапа. Файлы ассетов, canonical-версий и рендеров не создаются.
- Startup-диагностика master-профиля только сообщает о расхождении в лог; исправление данных автоматически не выполняется.
- Пересчёт `revision` профиля при смене Production Settings не выполняется: расхождение фиксируется диагностикой, а не скрытой мутацией.

### 10.3. Вопросы, требующие решения владельца

1. **TC-15-06/TC-15-07** (проверка композиции адаптации и render manifest): этап 5 через fake render adapter или этап Roadmap «Animation and Render»? Сейчас правило зафиксировано как обязанность этапа 5, но реальный рендер в Foundation не входит (ADR-024, ADR-031).
2. **Экспорт проекта** (часть TC-10-07): какой этап Roadmap закрепляет за экспортом? Сейчас он считается вне Foundation.
3. **Browser-level TC-16-10…TC-16-12**: подтвердить закрытие на этапе 6.

Вопросы не блокируют этап 5: они касаются распределения кейсов по этапам и не влияют на поведение реализованного домена.

---

## 11. Итог

Stage 4 выполнен в заявленных границах:

- доменное ядро backend реализовано: проекты, Project Bible, Production Settings, Output Profiles, персонажи, эпизоды, сцены;
- создание проекта — одна транзакция с откатом и уборкой каталога при ошибке; доменные отказы возвращают собственные коды из единого реестра;
- граница Bible, неизменяемость master-формата, привязка ролей профилей к соотношению сторон, уникальность номера эпизода и порядка сцены, политика архивирования и блокировки удаления реализованы и проверены на реальной временной SQLite;
- 51 новый тест, 181/181 в общем прогоне, обязательные проверки пройдены, `npm audit` — 0 уязвимостей.

**Статус: READY FOR STAGE 5.**

Commit и push не выполнялись: изменения остаются в рабочем дереве до отдельного разрешения владельца.

---

## Приложение A. Новые файлы

- `apps/backend/src/bootstrap/composition.ts`;
- `apps/backend/src/http/domain-input.ts`;
- `apps/backend/src/infrastructure/storage-layout.ts`;
- `apps/backend/src/modules/domain-error.ts`;
- `apps/backend/src/modules/projects/*` — defaults, четыре репозитория (порт + Drizzle), четыре сервиса, диагностика, доступ к проекту, маршруты;
- `apps/backend/src/modules/episodes/*` — четыре репозитория (порт + Drizzle), сервис эпизодов, сервис сцен, маршруты;
- `apps/backend/src/modules/characters/*` — репозиторий, сервис, маршруты;
- `apps/backend/src/modules/jobs/*` — порт зависимостей домена от задач и его Drizzle-реализация;
- `packages/contracts/src/{bible,projects,content}.ts`;
- `tests/backend-{projects,bible,episodes-scenes,characters,project-defaults}.test.mjs`;
- `docs/reports/STAGE_04_REPORT.md`;
- `docs/specs/archives/014-stage-4-backend-domain.md`.

## Приложение B. Изменённые файлы

- `apps/backend/src/bootstrap/{bootstrap,build-app,index}.ts` — подключение композиции и доменных маршрутов, startup-диагностика;
- `apps/backend/src/http/{error-mapper,index}.ts` — маппинг `DomainError`, безопасные сообщения доменных кодов;
- `apps/backend/src/infrastructure/{clock,index}.ts` — `toIsoTimestamp`;
- `packages/contracts/src/{errors,index}.ts` — реестр кодов и экспорт доменных контрактов;
- `tests/lib/backend-harness.mjs` — фикстуры jobs, выборка строк, заголовки изменяющих запросов;
- `docs/ARCHITECTURE.md` §6.2, §6.3 — маршруты домена и таблица доменных кодов.

## Приложение C. Команды воспроизведения

```powershell
$env:PATH="D:\tools\node-v24.23.0-win-x64;$env:PATH"
$env:npm_config_cache="D:\npm-cache"

npm run typecheck
npm run build
npm test
npm run check:deps
npm run check:sqlite
npm audit
```
