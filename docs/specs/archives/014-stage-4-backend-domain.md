# Спецификация 014: Этап 4 «Доменное ядро: проекты, Bible, Production Settings, Output Profiles, персонажи, эпизоды, сцены»

## Цель

Реализовать Stage 4 из `docs/IMPLEMENTATION_PLAN.md` §7.6: доменное ядро backend'а —
REST-группы проектов, Project Bible, Production Settings, Output Profiles, персонажей,
эпизодов и сцен; архивирование и восстановление проекта; доменная защита от
межпроектных связей.

Этап реализует CRUD домена **без файловых операций, кроме каталогов проекта и
эпизода**. Job Manager, worker, render, импорт ассетов, canonical workflow, карантин и
UI не реализуются.

## Источники требований

- `docs/IMPLEMENTATION_PLAN.md` §6.1, §7.6 (нормативные границы этапа).
- `docs/ARCHITECTURE.md` §4, §6.2, §6.3, §7.1–7.6, §14.2, §14.4, §15.
- `docs/DATABASE_SCHEMA.md` §4.1–§4.3, §4.7–§4.11, §4.15, §4.17, §4.19, §5.1, §5.2,
  §6.1, §6.6, §6.7, §6.10.
- `docs/TEST_SPECIFICATION.md` TC-02-06, TC-04-01…TC-04-04, TC-04-09, TC-04-10,
  TC-05-10, TC-07-01…TC-07-07, TC-10-01…TC-10-04, TC-10-09, TC-11-01…TC-11-07,
  TC-11-09…TC-11-11, TC-15-01…TC-15-05.
- `docs/TECHNICAL_DECISIONS.md` ADR-020, ADR-022, ADR-030, ADR-032, ADR-033, ADR-035,
  ADR-038, ADR-039, ADR-041, ADR-044, ADR-045, ADR-051, ADR-052.

## Границы задачи

Входит в работу:

- `packages/contracts`: доменные коды ошибок в едином реестре, Zod-контракты проекта,
  Bible, Production Settings, Output Profiles, персонажей, эпизодов и сцен;
- `apps/backend/src/modules/projects`: проект, Bible, Production Settings, Output Profiles,
  архивирование/восстановление, startup-диагностика master-профиля;
- `apps/backend/src/modules/episodes`: эпизоды и сцены;
- `apps/backend/src/modules/characters`: CRUD персонажей;
- `apps/backend/src/infrastructure`: файловый адаптер каталогов проекта и эпизода;
- `apps/backend/src/bootstrap`: сборка доменных зависимостей (composition root);
- тесты `node:test` против собранного backend и реальной временной SQLite.

Не входит в работу:

- Job Manager, worker, render, snapshot профиля в job (этап 5);
- Asset Manager, импорт, карантин, удаление файлов (этап 7);
- canonical workflow и утверждение версий (этап 8);
- интеграции и диагностика инструментов (этап 9);
- frontend и browser-level тесты (этапы 6, 10, 11);
- commit и push — только по отдельной команде владельца.

## Принятые решения

1. **Границы модулей.** Модули `projects`, `episodes` (включая сцены) и `characters`
   соответствуют §7.6 и §4 `ARCHITECTURE.md`. Сцены живут в `modules/episodes`, потому
   что сцена — дочерняя единица производства эпизода, а отдельный модуль в плане
   этапа не предусмотрен.

2. **Repositories по таблице (ADR-052).** Для каждой доменной таблицы — свой порт
   `*-repository.ts` и своя реализация `*-repository.drizzle.ts` рядом с модулем.
   Repository не выходит за свою таблицу. Методы принимают `TransactionClient`:
   транзакцию открывает модуль, HTTP-слой транзакцию не открывает (§6.1).

3. **Транзакция — граница операции.** Каждая изменяющая операция домена выполняется в
   одной SQLite-транзакции: строки данных, связи и `audit_logs` фиксируются или
   откатываются вместе. Проверки блокирующих состояний (running/queued jobs) выполняются
   **до** открытия транзакции, поэтому блокирующее состояние не меняется частично.

4. **Файловые операции ограничены каталогами.** Создание проекта создаёт каталог
   `storage/projects/<project-id>` с подкаталогами `episodes`, `canonical`, `manifests`;
   создание эпизода — `storage/projects/<project-id>/episodes/<episode-id>`. Каталоги
   создаются до commit; при ошибке commit созданный пустой каталог удаляется. Файлы
   ассетов, canonical-версий и рендеров не создаются (этапы 7–8).

5. **Граница Bible проверяется Zod-схемой секции (ADR-035).** Секция Bible — JSON-объект.
   Запрещены: (а) ключи коллекций нормализованных сущностей (`characters`,
   `canonicalVersions`, `canonicalAssets`, `assets`, `episodes`, `scenes`, `jobs`);
   (б) технические параметры производства (`fps`, `width`, `height`, `resolution`,
   `aspectRatio`, `masterWidth`, `masterHeight`, `masterAspectRatio`, `codec`, `bitrate`,
   `container`, `renderSettings`, `exportSettings`, `productionSettings`, `outputProfile`,
   `subtitleSettings`, `reframePolicy`, `safeArea`, `durationSeconds`); (в) массивы
   объектов в любом месте секции — это скрытые структурированные данные сущностей.
   Разрешены правила для всех персонажей (`characterRenderingRules`,
   `characterInteractionRules`), скаляры, массивы скаляров и вложенные объекты того же
   вида. Нарушение — `422 DOMAIN_VALIDATION_FAILED` со списком отклонённых полей;
   применяется целиком, ни одна секция не обновляется частично.

6. **Доменная валидация отделяется от транспортной.** Синтаксическая проверка тела,
   query и params остаётся за Fastify (`400 VALIDATION_FAILED`). Доменные ограничения
   (границы Bible, роли профилей, соотношение сторон, master-растр, архивный проект)
   проверяет доменный слой и возвращает собственные коды: `422 DOMAIN_VALIDATION_FAILED`
   для границы Bible и `409` с конкретным кодом — для остальных доменных отказов.

7. **Единый реестр кодов (ADR-051).** Все новые доменные коды добавляются в
   `packages/contracts/src/errors.ts` и одновременно в таблицу `ARCHITECTURE.md` §6.3:
   перечень в документации и реестр в коде — две проекции одного набора.

8. **Идемпотентность архивирования.** Повторный `archive` уже архивного проекта
   возвращает текущее состояние, не пишет новых audit-записей и не отменяет jobs.
   `unarchive` возвращает `active` и не меняет содержимое проекта.

9. **Запрет изменений в архивном проекте.** Все изменяющие доменные операции
   (project, bible, production settings, output profiles, characters, episodes, scenes)
   отклоняются `409 PROJECT_ARCHIVED`. Чтение остаётся разрешённым.

10. **Роли профиля и растр.** Роль жёстко связана с соотношением сторон: `master` — только
    `16:9`, `adapted` — только `9:16` (`409 OUTPUT_PROFILE_ASPECT_MISMATCH`). Растр
    master-профиля обязан совпадать с `production_settings.master_*`
    (`409 OUTPUT_PROFILE_MASTER_MISMATCH`). Master-холст `1920×1080`/`16:9` неизменяем:
    `409 MASTER_FORMAT_IMMUTABLE`, иное соотношение — `409 MASTER_ASPECT_RATIO_NOT_ALLOWED`.

11. **Startup-диагностика master-профиля.** После миграций backend проверяет, что растр
    активного master-профиля каждого проекта совпадает с `production_settings`.
    Расхождение фиксируется в логе как диагностика, но не ломает старт: данные
    принадлежат пользователю, а повреждённая строка не должна превращаться в
    невозможность открыть студию.

12. **Инъекция отказов через реальную БД.** TC-04-09 и TC-11-10 требуют сбоя внутри
    транзакции. Отказ создаётся тестом через SQLite-триггер (`RAISE(ABORT, ...)`) на
    вставке в `audit_logs`: строка данных успешно обновляется, затем запись журнала
    падает, транзакция откатывается целиком. Тестовый seam в production-коде не
    вводится; проверяется настоящий откат.

13. **Фикстуры jobs.** Сценарии TC-10-01…TC-10-04, TC-10-09, TC-11-01…TC-11-05 создают
    строки `jobs` и `job_logs` напрямую в тестовой БД: Job Manager появляется на этапе 5.

14. **Время и идентификаторы.** Модули используют инфраструктурный `Clock` и
    `crypto.randomUUID()`; детерминированный генератор передаётся явно для тестов.

15. **Ответы API.** JSON в camelCase, timestamps — ISO-8601 строки. `details` ошибок
    содержит только безопасные машинные данные (`blockingJobIds`, список отклонённых
    полей), без stack trace, SQL и абсолютных путей.

## Новые коды ошибок

| Код | HTTP | Источник |
|---|---:|---|
| `DOMAIN_VALIDATION_FAILED` | 422 | нарушение доменной границы входных данных (граница Bible) |
| `CROSS_PROJECT_REFERENCE` | 409 | ссылка пересекает границу проекта |
| `PROJECT_ARCHIVED` | 409 | изменяющая операция в архивном проекте |
| `PROJECT_ARCHIVE_BLOCKED` | 409 | архивирование при `running` job |
| `EPISODE_NUMBER_CONFLICT` | 409 | `episode_number` уже занят в проекте |
| `EPISODE_DELETE_BLOCKED` | 409 | удаление эпизода при `queued`/`running` job |
| `EPISODE_DELETE_FAILED` | 500 | отказ транзакции удаления эпизода |
| `SCENE_DELETE_BLOCKED` | 409 | удаление сцены при `queued`/`running` job |
| `SCENE_DELETE_FAILED` | 500 | отказ транзакции удаления сцены |
| `SCENE_ORDER_CONFLICT` | 409 | `sort_order` уже занят в эпизоде |
| `CHARACTER_NAME_CONFLICT` | 409 | имя персонажа уже занято в проекте |
| `OUTPUT_PROFILE_ROLE_CONFLICT` | 409 | активный профиль той же роли уже существует |
| `OUTPUT_PROFILE_NAME_CONFLICT` | 409 | имя активного профиля уже занято в проекте |
| `OUTPUT_PROFILE_MASTER_MISMATCH` | 409 | растр master-профиля разошёлся с Production Settings |
| `OUTPUT_PROFILE_ASPECT_MISMATCH` | 409 | соотношение сторон не соответствует роли |
| `OUTPUT_PROFILE_ROLE_MISSING` | 409 | в проекте нет активного профиля требуемой роли |
| `OUTPUT_PROFILE_WRITE_FAILED` | 500 | отказ записи профиля, транзакция откатывается |
| `MASTER_FORMAT_IMMUTABLE` | 409 | master-холст не настраивается |
| `MASTER_ASPECT_RATIO_NOT_ALLOWED` | 409 | master — только `16:9` |

## Карта файлов

```text
apps/backend/src/
├── bootstrap/
│   ├── build-app.ts               # подключение доменных маршрутов
│   ├── composition.ts             # сборка доменных зависимостей
│   └── bootstrap.ts
├── http/
│   └── domain-input.ts            # разбор доменного входа
├── infrastructure/
│   └── storage-layout.ts          # каталоги проекта и эпизода
├── modules/
│   ├── domain-error.ts            # доменный отказ с кодом реестра
│   ├── projects/
│   │   ├── project-defaults.ts    # DEFAULT_OUTPUT_PROFILES и defaults секций
│   │   ├── project-repository.ts / .drizzle.ts
│   │   ├── bible-repository.ts / .drizzle.ts
│   │   ├── production-settings-repository.ts / .drizzle.ts
│   │   ├── output-profile-repository.ts / .drizzle.ts
│   │   ├── project-service.ts
│   │   ├── bible-service.ts
│   │   ├── production-settings-service.ts
│   │   ├── output-profile-service.ts
│   │   ├── output-profile-diagnostics.ts
│   │   ├── project-access.ts
│   │   ├── project-routes.ts
│   │   └── index.ts
│   ├── episodes/
│   │   ├── episode-repository.ts / .drizzle.ts
│   │   ├── episode-asset-repository.ts / .drizzle.ts
│   │   ├── scene-repository.ts / .drizzle.ts
│   │   ├── scene-character-repository.ts / .drizzle.ts
│   │   ├── episode-service.ts
│   │   ├── scene-service.ts
│   │   ├── episode-routes.ts
│   │   ├── scene-routes.ts
│   │   └── index.ts
│   ├── characters/
│   │   ├── character-repository.ts / .drizzle.ts
│   │   ├── character-service.ts
│   │   ├── character-routes.ts
│   │   └── index.ts
│   └── jobs/
│       ├── job-dependency-repository.ts / .drizzle.ts
│       └── index.ts
packages/contracts/src/
├── errors.ts                      # доменные коды
├── bible.ts                       # граница Bible
├── projects.ts                    # проект, Bible, Production Settings, профили
├── content.ts                     # персонажи, эпизоды, сцены
└── index.ts
tests/
├── backend-projects.test.mjs
├── backend-bible.test.mjs
├── backend-episodes-scenes.test.mjs
├── backend-characters.test.mjs
└── backend-project-defaults.test.mjs
```

## Порядок работы

1. Контракты: коды ошибок, Zod-схемы домена, граница Bible.
2. Инфраструктура каталогов и доменные repositories.
3. Модуль `projects`: сервисы и маршруты.
4. Модуль `episodes`: эпизоды и сцены.
5. Модуль `characters`: персонажи и связь сцены с персонажем.
6. Сборка зависимостей, подключение маршрутов, startup-диагностика.
7. Тесты по блокам; после каждого блока — `npm test`, `npm run typecheck`,
   `npm run build`, `npm run check:deps`, `npm run check:sqlite`.
8. Отчёт владельцу без commit/push.

## Критерии приёмки

- [x] Создание проекта — одна транзакция (`projects`, `project_bible`,
      `production_settings`, два `output_profiles`, `audit_logs`); при ошибке commit
      удаляется созданный пустой каталог.
- [x] Production Settings отделены от Bible; технические параметры производства
      не принимаются в Bible (Zod-схема, `422`).
- [x] Master-холст `1920×1080`/`16:9` неизменяем; роль `master` требует `16:9`,
      роль `adapted` — `9:16`.
- [x] `episode_number` уникален внутри проекта и повторяем в другом проекте.
- [x] `DELETE /episodes/:episodeId` разрешён только для статуса `idea`.
- [x] `DELETE /scenes/:sceneId` отклоняется при `queued`/`running` job с
      `SCENE_DELETE_BLOCKED` и списком `blockingJobIds`; завершённые jobs сохраняются
      с обнулённым `scene_id`.
- [x] Архивирование при `running` job отклоняется; `queued` jobs отменяются в той же
      транзакции; изменяющие операции в архивном проекте запрещены; `unarchive`
      возвращает `active` без потери данных.
- [x] Межпроектная ссылка через API отклоняется кодом `CROSS_PROJECT_REFERENCE`.
- [x] Typecheck, build, тесты, `check:deps`, `check:sqlite` проходят; этапы 1–3 не
      сломаны.
- [x] Спецификация перенесена в `docs/specs/archives/014-stage-4-backend-domain.md`.

## Фактический результат

### Реализовано

- `packages/contracts`:
  - `errors.ts` — 19 доменных кодов и их HTTP-статусы в едином реестре;
  - `bible.ts` — граница Bible (Zod-схема секции, сборщик нарушений);
  - `projects.ts` — контракты проекта, Production Settings, Output Profiles;
  - `content.ts` — контракты персонажей, эпизодов, сцен и связи сцены с персонажем.
- `apps/backend/src/modules/projects` — сервисы проекта, Bible, Production Settings,
  Output Profiles и startup-диагностика master-профиля; репозитории по таблице
  (порт + Drizzle-реализация).
- `apps/backend/src/modules/episodes` — сервисы эпизодов и сцен; удаление эпизода
  (только `idea`) и сцены (с проверкой блокирующих jobs).
- `apps/backend/src/modules/characters` — CRUD персонажей.
- `apps/backend/src/modules/jobs` — узкий read-only порт зависимостей домена от задач.
- `apps/backend/src/infrastructure/storage-layout.ts` — каталоги проекта и эпизода.
- `apps/backend/src/http/domain-input.ts` — разбор доменного входа и маппинг
  Zod-ошибок в `422 DOMAIN_VALIDATION_FAILED`.
- `apps/backend/src/bootstrap/composition.ts` — сборка доменного ядра; маршруты
  подключены в `build-app.ts`, startup-диагностика — в `bootstrap.ts`.

### Реализованные доменные правила

- Создание проекта — одна транзакция (`projects`, `project_bible`,
  `production_settings`, два `output_profiles`, `audit_logs`); при ошибке commit
  созданный каталог удаляется.
- Изменяющие операции в архивном проекте запрещены (`409 PROJECT_ARCHIVED`);
  чтение разрешено.
- Архивирование идемпотентно; `running` job блокирует архивирование
  (`409 PROJECT_ARCHIVE_BLOCKED` + `blockingJobIds`), `queued` job отменяется в
  той же транзакции с audit-записью `job.cancelled`.
- `unarchive` возвращает `active` без потери данных.
- Граница Bible проверяется Zod-схемой: нарушение → `422 DOMAIN_VALIDATION_FAILED`
  со списком отклонённых полей, ни одна секция не применяется частично.
- Master-холст `1920×1080`/`16:9` неизменяем (`409 MASTER_FORMAT_IMMUTABLE`,
  `409 MASTER_ASPECT_RATIO_NOT_ALLOWED`); роль `master` требует `16:9`, роль
  `adapted` — `9:16`, растр соответствует соотношению сторон
  (`409 OUTPUT_PROFILE_ASPECT_MISMATCH`); растр master-профиля сверяется с
  Production Settings (`409 OUTPUT_PROFILE_MASTER_MISMATCH`).
- `episode_number` уникален внутри проекта и повторяем в другом проекте;
  эпизод ссылается только на существующие активные роли профиля выдачи
  (`409 OUTPUT_PROFILE_ROLE_MISSING`).
- `DELETE /episodes/:episodeId` — только для статуса `idea`
  (`409 EPISODE_DELETE_NOT_ALLOWED`), при активных job — `409 EPISODE_DELETE_BLOCKED`.
- `DELETE /scenes/:sceneId` — при `queued`/`running` job `409 SCENE_DELETE_BLOCKED`
  со списком `blockingJobIds`; завершённые jobs сохраняются с обнулённым
  `scene_id`, связи сцены удаляются каскадом, сами связанные сущности — нет.
- Межпроектная ссылка через API отклоняется `409 CROSS_PROJECT_REFERENCE`.

### Тесты

Добавлены пять файлов (`tests/backend-projects.test.mjs`,
`backend-bible.test.mjs`, `backend-episodes-scenes.test.mjs`,
`backend-characters.test.mjs`, `backend-project-defaults.test.mjs`) — 51 сценарий
против собранного backend и реальной временной SQLite.

| Файл | Покрытые кейсы |
|---|---|
| `backend-projects.test.mjs` | TC-02-06, TC-04-01…04, TC-04-09, TC-04-10, TC-10-01…04, TC-10-06, TC-10-07, TC-10-09, TC-15-01…05 |
| `backend-bible.test.mjs` | TC-07-01…TC-07-07 |
| `backend-episodes-scenes.test.mjs` | TC-11-01…TC-11-07, TC-11-09…TC-11-11, уникальность номера эпизода и порядка сцены |
| `backend-characters.test.mjs` | TC-05-10, уникальность имени персонажа, запрет правок в архивном проекте |
| `backend-project-defaults.test.mjs` | согласованность defaults backend-модуля и seed-команды |

Инъекция отказов (TC-04-09, TC-11-10) выполнена настоящими SQLite-триггерами на
вставке в `audit_logs`: тестовый seam в production-коде не вводится.

### Проверки

`npm test` — 181/181 (130 baseline этапов 1–3 + 51 новых), `npm run typecheck` —
9/9, `npm run build` — 9/9, `npm run check:deps` — 11/11, `npm run check:sqlite` —
17/17.

### Незавершённое и перенесённое на следующие этапы

- TC-04-05…TC-04-08 (snapshot профиля в job, отсутствие роли при постановке job) —
  этап 5, Job Manager.
- TC-10-05 (новый job для архивного проекта), TC-10-08 (worker не меняет
  содержимое архивного проекта) — этап 5.
- TC-11-08 (перенос файлов сцены в карантин) — этап 7, Asset Manager.
- TC-12…TC-14, TC-16-10…TC-16-12, TC-15-06, TC-15-07 — этапы 5, 6, 7, 8.

### Открытые вопросы владельца

1. TC-15-06/TC-15-07 (проверка композиции адаптации и render manifest) — этап 5
   через fake render adapter или этап Roadmap «Animation and Render».
2. Этап Roadmap для экспорта проекта (TC-10-07).
3. Подтверждение закрытия browser-level TC-16-10…TC-16-12 на этапе 6.

### Изменения документации

- `docs/ARCHITECTURE.md` §6.2 — добавлены `POST /projects/:projectId/output-profiles`
  и `POST /scenes/:sceneId/characters` с описанием доменных правил.
- `docs/ARCHITECTURE.md` §6.3 — добавлена таблица доменных кодов этапа 4.
- `docs/specs/014-stage-4-backend-domain.md` — перенесён в архив.
