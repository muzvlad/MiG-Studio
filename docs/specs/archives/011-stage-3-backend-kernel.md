# Спецификация 011: Этап 3 «Backend kernel: composition root, perimeter, health»

## Цель

Реализовать Stage 3 из `docs/IMPLEMENTATION_PLAN.md` §7.5: backend, который безопасно
принимает HTTP-запросы на `127.0.0.1`, имеет единственную точку сборки зависимостей,
единый формат ошибок, структурированное JSON-логирование, проверяемую конфигурацию,
реальный health-статус базы данных, version-endpoint и модуль audit.

Этап создаёт ядро backend, а не домен: CRUD проектов, эпизодов, сцен, ассетов, jobs,
Worker Protocol, файловые операции и UI не реализуются.

## Источники требований

- `docs/ARCHITECTURE.md` §4, §6.2, §6.3, §6.4, §14.1.1, §14.1.2, §14.2, §14.3, §15.
- `docs/IMPLEMENTATION_PLAN.md` §4.6–4.9, §7.5, §9.7, §10.
- `docs/TEST_SPECIFICATION.md` TC-02-01…TC-02-11, TC-16-01…TC-16-14.
- `docs/TECHNICAL_DECISIONS.md` ADR-004, ADR-013, ADR-030, ADR-045.
- `docs/ROADMAP.md` подэтапы 1.4, 1.18, 1.27.
- `docs/RISKS.md` R-30, R-50, R-51, R-52, R-70, R-79, R-80.
- `docs/reports/STAGE_02_REPORT.md`, спецификация `010-stage-2-database-foundation.md`.

## Границы задачи

Входит в работу:

- `apps/backend/src/bootstrap`: `bootstrap()`, `shutdown(runtime)`, `buildApp()`;
- `apps/backend/src/http`: Fastify-сборка, request id, perimeter `onRequest`, error mapper,
  not-found handler, request logging, минимальный CORS для allowlisted dev-origin;
- `apps/backend/src/infrastructure`: JSON-логгер, clock, process runner как граница;
- `apps/backend/src/modules/health`: `GET /api/v1/health` и `GET /api/v1/version`;
- `apps/backend/src/modules/audit`: типизированная запись в `audit_logs`;
- `apps/backend/src/config.ts`: проверяемая конфигурация host/port/storage/dev-origin;
- `packages/contracts`: расширение health-контракта, новый version-контракт и единый
  реестр кодов ошибок API с конвертом §6.3;
- тесты backend-ядра на `node:test` и `Fastify.inject` с реальной временной SQLite;
- `docs/reports/STAGE_03_REPORT.md`, синхронизация ROADMAP/RISKS/IMPLEMENTATION_PLAN,
  memory-файлы, архивная спецификация.

Не входит в работу:

- доменный CRUD, Project Bible, Production Settings, Output Profiles, Character modules,
  Asset Manager, Canonical workflow, Job Manager, Worker Protocol, очередь, recovery,
  импорт, удаление, карантин, интеграции, медиапайплайн;
- frontend API client и UI;
- browser-level тесты Playwright (уровень 2, этапы 6, 10, 11);
- production backup/restore (R-80), решение о размещении repositories (R-79) остаётся
  до Stage 4;
- commit и push — только по отдельному разрешению владельца.

## Принятые решения

1. **Composition root без глобальных singleton.** `bootstrap()` создаёт конфигурацию,
   storage layout, подключение к БД, применяет миграции, создаёт logger, clock, audit,
   Fastify-приложение и listener. Возвращается `BackendRuntime`; `shutdown(runtime)`
   идемпотентно закрывает HTTP и БД. Модульного изменяемого состояния с зависимостями нет.
   `buildApp()` собирает приложение без listener и без открытия БД: тесты передают готовые
   зависимости явно.
2. **Порядок старта:** конфигурация → storage root → открытие SQLite → миграции →
   logger/clock → audit → Fastify (error mapper, request id, perimeter, маршруты) →
   `listen` на `127.0.0.1`. При ошибке на любом шаге уже созданные ресурсы закрываются.
3. **Порядок shutdown:** остановка HTTP → закрытие SQLite → освобождение ресурсов.
   Повторный вызов безопасен. SIGINT/SIGTERM обрабатываются entrypoint'ом; на Windows
   сигналы эмулируются ОС, поэтому graceful shutdown дополнительно проверяется in-process
   вызовом runtime.
4. **Perimeter** реализуется одним глобальным `onRequest`-хуком в фиксированном порядке:
   remote address loopback → `Host` → `Origin: null` → `Origin` вне allowlist →
   `Sec-Fetch-Site: cross-site` без разрешённого `Origin` → `Sec-Fetch-Mode: navigate`
   на изменяющем методе → `X-Mig-Request` отсутствует → `X-Mig-Request` не равен `1`.
   Первая неудача определяет ответ. `Sec-Fetch-Dest`, `X-Forwarded-*`, `0.0.0.0`
   и ослабление правил не добавляются.
5. **Remote address.** Принимаются только `127.0.0.1`, `::1` и `::ffff:127.0.0.1`.
   Отсутствие адреса (возможно только у in-process `inject`) отклоняется: тестовый harness
   обязан явно передавать loopback-адрес. Это исключает скрытый тестовый обход.
6. **Allowlist** следует `docs/ARCHITECTURE.md` §14.1 (пп. 2–3) буквально:
   - Host: `127.0.0.1:<port>`, `localhost:<port>` и хост явно настроенного dev-frontend
     с его собственным портом; порт из allowlist'а не подставляется автоматически;
   - Origin: собственные origin `http://127.0.0.1:<port>`, `http://localhost:<port>` и
     dev-origins из `MIG_DEV_ORIGIN` (по умолчанию `http://127.0.0.1:5173`,
     `http://localhost:5173`). `Origin: null` отклоняется всегда.
7. **CORS.** Реализуется вручную, без новой зависимости: `Access-Control-Allow-Origin`
   выдаётся только для allowlisted dev-origin; preflight подтверждается только для него;
   для production/same-origin CORS-заголовки не выдаются. CORS не считается CSRF-защитой.
8. **Request ID.** Генерируется на сервере через `crypto.randomUUID()`; входящий
   `X-Request-Id` игнорируется и не может подменить идентификатор (`requestIdHeader: false`).
   `requestId` попадает в каждую запись лога и в конверт ошибки.
9. **Логирование.** Используется pino (тот же логгер, что внутри Fastify; добавляется
   прямой зависимостью, чтобы не опираться на транзитивный пакет). В Fastify 5 верхнеуровневая
   опция `disableRequestLogging` устарела (`FSTDEP023`), поэтому используется
   `new LogController({ disableRequestLogging: true })`, а запись `request.completed`
   формируется вручную: timestamp, level, service, requestId, event, method, route, status,
   durationMs. Тело, cookies, authorization, query-значения и абсолютные пути не логируются.
   Для неизвестной 500-ошибки пишутся `errorName` и `errorCode`, но не message и не stack:
   stack содержит абсолютные пути.
10. **Единый реестр ошибок.** `packages/contracts/src/errors.ts` становится единственным
    машинным реестром кодов и HTTP-статусов. В него входят все коды §6.3 и §14.2, плюс
    минимальные транспортные коды Framework: `VALIDATION_FAILED` (400), `NOT_FOUND` (404),
    `METHOD_NOT_ALLOWED` (405), `PAYLOAD_TOO_LARGE` (413), `INTERNAL_ERROR` (500).
    Доменные коды добавляются в тот же файл на своих этапах; второй реестр не создаётся.
11. **Health.** HTTP 200 выдаётся всегда, когда endpoint доступен: ответ разделяет
    «backend работает» и «БД доступна». `status = 'ok' | 'degraded'`,
    `database.status = 'ok' | 'unavailable'`, `database.schemaVersion` — тег миграции
    или `null`. Проверка дешёвая (`SELECT 1` + версия схемы), без полного
    `integrity_check` на каждый запрос. Абсолютный путь к БД не выдаётся.
12. **Version.** Контракта в документации нет, поэтому фиксируется предложение:
    `{ service, version, schemaVersion, build: { nodeVersion } }`. `version` читается из
    `apps/backend/package.json` при старте, `schemaVersion` — из БД, `nodeVersion` — из
    `process.versions.node`. Публичный API не расширяется молча: предложение описано в
    спецификации и отчёте и вынесено владельцу.
13. **Audit.** Модуль принимает типизированное событие и executor транзакции, пишет строку
    `audit_logs` через `@mig-studio/database`, использует `clock` и `randomUUID`. Ошибка
    записи не проглатывается: вызывающая транзакция откатывается. Perimeter не вызывает
    audit; health и version не являются пользовательскими действиями и audit не пишут.
14. **Process runner.** Реализуется только граница запуска процесса: `spawn` с массивом
    аргументов, `shell: false`, таймаут, сбор stdout/stderr с ограничением, возврат кода.
    Worker Protocol, очереди и обработка сообщений не реализуются.
15. **Конфигурация.** Читаются только известные ключи: `MIG_BACKEND_PORT`,
    `MIG_STORAGE_ROOT`, `MIG_DEV_ORIGIN`, `MIG_LOG_LEVEL`. Значения валидируются;
    секретов в репозитории нет; неизвестные переменные не влияют на поведение.
    Storage root по умолчанию — `<repo>/storage`, как у корневых скриптов.

## Обнаруженные противоречия и отложенные проверки

1. **TC-02-04 против ADR-045 / TC-16-04.** TC-02-04 требует отклонять
   `Sec-Fetch-Site: cross-site` даже при доверенном Origin; ADR-045 и таблица §14.1.1
   разрешают такой запрос, если Origin в allowlist (иначе ломается dev-frontend на
   `localhost:5173`). Нормативным считается более поздний ADR-045; тест TC-02-04
   реализуется в редакции «cross-site без разрешённого Origin отклоняется» (TC-16-03),
   а случай с разрешённым dev-origin допускается (TC-16-04). Отклонение фиксируется
   в отчёте и в RISKS R-82.
2. **TC-02-06, TC-16-02, TC-16-07** ожидают создание проекта через
   `POST /api/v1/projects`. Модуль projects появляется на Stage 4. На Stage 3
   проверяется решение perimeter и факт вызова изменяющего обработчика на тестовом
   маршруте; состояние домена и audit-запись проекта проверяются на Stage 4.
3. **TC-02-08** требует файлового API; он появляется на Stage 7. На Stage 3
   path traversal проверить не на чем; проверка откладывается.
4. **TC-02-09** требует worker-процесса; Worker Protocol появляется на Stage 5.
   На Stage 3 проверяется, что не-браузерный клиент с чужим Host или без
   `X-Mig-Request` получает отказ.
5. **TC-02-11** в части «правила восстанавливаются из persistence»: allowlist задаётся
   конфигурацией, а не пользовательскими данными. Проверяется детерминированность правил
   после пересборки приложения и повторного открытия БД.
6. **Version-контракт** и **транспортные коды ошибок** отсутствовали в документации.
   Предложения зафиксированы в §«Принятые решения» и выносятся владельцу в отчёте
   и в RISKS R-81.
7. **TC-16-10…TC-16-13** — browser-level сценарии; `Fastify.inject` доказывает логику
   обработчика, но не поведение браузера (§14.1.2). Проверки остаются на этапах 6, 10, 11.

## Карта файлов

```text
apps/backend/src/
├── bootstrap/
│   ├── bootstrap.ts          # bootstrap(), shutdown(runtime)
│   ├── build-app.ts          # buildApp() без listener
│   ├── app-info.ts           # чтение version из package.json
│   └── index.ts
├── http/
│   ├── request-id.ts         # генерация UUID
│   ├── perimeter.ts          # таблица решений §14.1.1 и CORS
│   ├── error-mapper.ts       # ApiError, error handler, not-found
│   ├── request-logging.ts    # onResponse / onError
│   └── index.ts
├── infrastructure/
│   ├── logger.ts             # pino JSON logger
│   ├── clock.ts              # подменяемое время
│   ├── process-runner.ts     # spawn без shell
│   └── index.ts
├── modules/
│   ├── audit/
│   │   ├── audit-events.ts   # типы событий
│   │   ├── audit-module.ts   # record()
│   │   └── index.ts
│   └── health/
│       ├── health-service.ts
│       ├── health-routes.ts  # /health и /version
│       └── index.ts
├── backend-app.ts            # тип Fastify-приложения backend
├── config.ts
└── index.ts                  # entrypoint: bootstrap + сигналы
packages/contracts/src/
├── errors.ts                 # реестр кодов и конверт ошибки
├── health.ts                 # расширенный health
├── version.ts                # предложенный version-контракт
└── index.ts
tests/
├── lib/backend-harness.mjs
├── backend-perimeter.test.mjs
├── backend-error-and-logging.test.mjs
└── backend-lifecycle.test.mjs
```

## Порядок работы

1. Создать эту спецификацию до правок кода.
2. Обновить `packages/contracts`: реестр ошибок, health, version, экспорт.
3. Реализовать infrastructure: logger, clock, process runner.
4. Реализовать http: request id, perimeter, error mapper, request logging.
5. Реализовать модули health и audit.
6. Реализовать config, buildApp, bootstrap, entrypoint.
7. Подключить backend к `@mig-studio/database` в package.json и tsconfig.
8. Написать тесты и тестовый harness; обновить root `npm test`.
9. Выполнить проверки: `npm ci`, typecheck, build, тесты, `check:deps`, `check:sqlite`,
   `npm audit`, runtime-запуск.
10. Создать отчёт, обновить документы и memory, перенести спецификацию в архив.

## Критерии приёмки

- [x] Backend слушает только `127.0.0.1`; non-loopback remote address даёт
      `403 REMOTE_ADDRESS_NOT_ALLOWED`.
- [x] Таблица решений §14.1.1 реализована целиком и в зафиксированном порядке.
- [x] `Origin: null` отклоняется; не-браузерный клиент без Origin и Fetch Metadata
      проходит; `Sec-Fetch-Mode: navigate` на изменяющем методе отклоняется.
- [x] Ответы об ошибках соответствуют §6.3; stack trace, SQL, абсолютные пути,
      внутренние имена и секреты отсутствуют.
- [x] `audit_logs` не получает записей об отклонённых perimeter-запросах.
- [x] Каждый запрос имеет requestId; он есть в логе и в конверте ошибки.
- [x] JSON-лог содержит timestamp, level, requestId, event, method, route, status,
      durationMs и не содержит тело, cookies, auth-заголовки, секреты и пути.
- [x] `GET /api/v1/health` отражает реальное состояние БД и не выдаёт фиктивный
      `healthy` при закрытой или сломанной БД.
- [x] `GET /api/v1/version` отвечает по зафиксированному предложению без путей и секретов.
- [x] Audit-модуль пишет типизированные события через database package, поддерживает
      транзакцию и не проглатывает ошибку.
- [x] Startup применяет миграции, не требует сети и optional tools; shutdown
      идемпотентен; повторный запуск сохраняет БД.
- [x] TC-16-01…TC-16-09, TC-16-14 и TC-02-01…TC-02-11 покрыты в применимой части;
      отложенные части явно зафиксированы.
- [x] Typecheck, build, тесты, `check:deps`, `check:sqlite`, `npm audit` проходят;
      Stage 1 и Stage 2 не сломаны.
- [x] Создан `docs/reports/STAGE_03_REPORT.md`; документы и memory синхронизированы;
      спецификация перенесена в `docs/specs/archives/011-stage-3-backend-kernel.md`.

## Фактический результат

Этап выполнен 07.12.2026 в заявленных границах. Отчёт: `docs/reports/STAGE_03_REPORT.md`.

Реализовано:

- composition root `apps/backend/src/bootstrap` с единственной точкой сборки зависимостей:
  конфигурация → storage root → SQLite → миграции → logger/clock → Fastify → audit →
  listener на `127.0.0.1`; `buildApp()` собирает приложение без listener; `shutdown(runtime)`
  идемпотентен; при ошибке старта ресурсы освобождаются (проверено на занятом порте);
- perimeter по §14.1.1 целиком и в зафиксированном порядке, включая проверку адреса
  удалённого сокета, точный `Host` с портом, `Origin: null`, Origin allowlist,
  `Sec-Fetch-Site: cross-site`, `Sec-Fetch-Mode: navigate` и `X-Mig-Request`;
  `Sec-Fetch-Dest`, `X-Forwarded-*` и `0.0.0.0` не используются;
- ручной CORS: заголовки только для доверенного dev-origin, preflight подтверждается
  только для него;
- единый формат ошибок §6.3 и единственный машинный реестр кодов
  `packages/contracts/src/errors.ts`; safe error mapper без stack trace, SQL, абсолютных
  путей и секретов;
- server-side `requestId` (`crypto.randomUUID()`), входящий `X-Request-Id` игнорируется;
  идентификатор коррелирует лог и конверт ошибки;
- JSON-логирование на pino: timestamp, level, service, requestId, event, method, route,
  status, durationMs; тело, cookies, authorization, query-значения и пути не пишутся;
- `GET /api/v1/health` разделяет состояние backend и БД (`ok`/`degraded`,
  `database.status`, `schemaVersion`), дешёвая проверка `SELECT 1`;
- `GET /api/v1/version` по предложенному контракту `{ service, version, schemaVersion,
  build.nodeVersion }`;
- audit-модуль с типизированным событием, executor'ом транзакции и непроглатываемой
  ошибкой; perimeter, health и version не пишут `audit_logs`;
- clock как инфраструктурный порт и граница запуска внешнего процесса (`spawn`,
  `shell: false`, таймаут, лимит вывода) без Worker Protocol;
- тесты на `node:test` против собранного backend и реальной временной SQLite.

Проверки: `npm test` — 130/130 (48 root + 82 database), `npm run typecheck` — 9/9,
`npm run build` — 9/9, `npm run check:deps` — 11/11, `npm run check:sqlite` — 17/17,
`npm audit` — 0 уязвимостей; runtime-прогон на реальном listener подтвердил bind
`127.0.0.1`, health/version, отказы perimeter'а, идемпотентный shutdown, повторный запуск
с сохранностью БД и `integrity_check = ok`.

Открытые вопросы, вынесенные владельцу: version-контракт и транспортные коды ошибок
(RISKS R-81), расхождение TC-02-04 с ADR-045 (RISKS R-82). Отложено: TC-16-10…TC-16-13
(browser-level), доменные части TC-02-06/08/09, R-79 (размещение repositories — до
Stage 4), R-80 (production backup не реализуется).

Статус этапа: **READY FOR STAGE 4**. Commit и push не выполнялись.
