# Отчёт Stage 3: Backend kernel — composition root, perimeter, health

**Этап:** 3 «Backend kernel: composition root, perimeter, health» (`docs/IMPLEMENTATION_PLAN.md` §7.5, подэтапы Roadmap 1.4, 1.18 и 1.27 частично)
**Дата выполнения:** 07.12.2026
**Спецификация:** `docs/specs/archives/011-stage-3-backend-kernel.md`
**Исходное состояние:** Git `main`, HEAD `64633b0` (`feat: restore sqlite driver dependency and close setup gate decisions`); рабочее дерево содержало незакоммиченные изменения Stage 2
**Итоговый статус этапа:** **READY FOR STAGE 4**

Легенда статусов: **PASS** — проверка выполнена и прошла; **FAIL** — проверка выполнена и не прошла; **N/A** — проверка неприменима к этапу; **DEFERRED** — проверка отложена до этапа, где существует её функциональная предпосылка.

---

## 1. Окружение и исходное состояние

| Параметр | Значение | Источник |
|---|---|---|
| Node.js | `v24.23.0` (portable, `D:\tools\node-v24.23.0-win-x64`) | ADR-003, ROADMAP §3 |
| npm | `11.21.3` | `packageManager` в root `package.json` |
| ОС | Windows 11 x64 | окружение этапа |
| npm cache | `D:\npm-cache` | setup-отчёт §5 |
| SQLite | `3.54.1` (встроенная в better-sqlite3) | `PRAGMA` на реальном файле |
| `better-sqlite3` | `13.2.0` | ADR-023, `packages/database/package.json` |
| Fastify | `5.12.8` | `apps/backend/package.json` |
| pino | `10.4.0` | `apps/backend/package.json` |
| Git | `main`, HEAD до начала работ `64633b0` | git log |

Все npm- и node-команды выполнялись с префиксом PATH:

```powershell
$env:PATH="D:\tools\node-v24.23.0-win-x64;$env:PATH"
$env:npm_config_cache="D:\npm-cache"
```

Системный Node.js `24.11.0` остаётся по умолчанию и не использовался. Commit и push не выполнялись: изменения Stage 2 и Stage 3 остаются в рабочем дереве, решение о фиксации — за владельцем.

---

## 2. Границы этапа

Вошли в работу:

- `apps/backend/src/bootstrap` — composition root: `bootstrap()`, `shutdown(runtime)`, `buildApp()`;
- `apps/backend/src/http` — сборка Fastify, request id, perimeter `onRequest`, error mapper, not-found handler, request logging, CORS для доверенного dev-origin;
- `apps/backend/src/infrastructure` — JSON-логгер, clock, граница запуска внешнего процесса;
- `apps/backend/src/modules/health` — `GET /api/v1/health` и `GET /api/v1/version`;
- `apps/backend/src/modules/audit` — типизированная запись в `audit_logs`;
- `apps/backend/src/config.ts` — проверяемая конфигурация host/port/storage/dev-origin/log level;
- `packages/contracts` — единый реестр кодов ошибок, расширенный health-контракт, version-контракт;
- тесты `node:test` поверх собранного backend и реальной временной SQLite.

Не входили в работу (сознательно, по границам §7.5):

- доменный CRUD: проекты, Project Bible, Production Settings, Output Profiles, персонажи, эпизоды, сцены;
- Asset Manager, canonical workflow, Job Manager, Worker Protocol, очередь, recovery, retry;
- импорт, удаление, карантин, файловые операции, backup/restore (R-80);
- frontend API client и UI; browser-level тесты (Playwright) — этапы 6, 10, 11;
- размещение доменных repositories (R-79) — решение принимается до Stage 4;
- commit и push — только по отдельному разрешению владельца.

Отсутствие этих возможностей не является дефектом этапа: Stage 3 создаёт ядро, а не домен.

---

## 3. Composition root и жизненный цикл процесса

Единственная точка сборки зависимостей — `apps/backend/src/bootstrap`. Глобальных singleton, скрытых импортов и модульного изменяемого состояния нет.

Файлы:

| Файл | Назначение |
|---|---|
| `bootstrap/bootstrap.ts` | `bootstrap()`, `shutdown(runtime)`, порядок старта и shutdown |
| `bootstrap/build-app.ts` | `buildApp()` — сборка Fastify без listener и без открытия БД |
| `bootstrap/app-info.ts` | чтение версии приложения из `apps/backend/package.json` |
| `bootstrap/index.ts` | публичная граница пакета bootstrap |
| `src/backend-app.ts` | тип `BackendApp` (`FastifyInstance` с `pino.Logger`) |
| `src/index.ts` | entrypoint: запуск, SIGINT/SIGTERM, идемпотентное завершение |

Порядок старта зафиксирован в коде и соответствует §7.5:

1. чтение и валидация конфигурации;
2. открытие storage root и подключения к SQLite;
3. применение миграций (`runMigrations`);
4. создание clock и JSON-логгера;
5. сборка Fastify: request logging → perimeter → error handling → health/version routes;
6. создание audit-модуля;
7. `listen` на `127.0.0.1:<port>`.

Порядок shutdown: остановка HTTP (`app.close()`) → закрытие SQLite → `logger.flush()`. Повторный вызов `shutdown(runtime)` и `runtime.shutdown()` безопасен: флаг `shuttingDown` делает операцию идемпотентной (проверено тестом, три вызова подряд).

Освобождение ресурсов при ошибке старта:

- ошибка миграции — подключение закрывается, ошибка пробрасывается;
- ошибка сборки приложения — подключение закрывается;
- ошибка `listen` (например, занятый порт) — выполняется полный shutdown, затем ошибка пробрасывается; тест `startup: занятый порт освобождает БД и не ломает повторный запуск` подтверждает, что после отказа повторный запуск на том же storage root проходит.

`buildApp()` принимает зависимости явно (`config`, `connection`, `logger`, `clock`, `startedAt`, `appVersion`), не занимает порт и не открывает БД: тесты используют тот же код, что и production-запуск.

Entrypoint (`src/index.ts`) отвечает только за запуск и сигналы: `process.once('SIGINT')` и `process.once('SIGTERM')` вызывают общий `stop()`, который пишет `backend.stopping` с полем `signal` и затем `shutdown(runtime)`. Ошибка shutdown логируется как `backend.shutdown_failed` с `errorName` и устанавливает `process.exitCode = 1`. Стартовые события `backend.started` и `backend.stopping` пишутся в тот же JSON-лог.

---

## 4. Конфигурация и storage root

`apps/backend/src/config.ts` читает только известные ключи; неизвестные переменные окружения не влияют на поведение, некорректное значение приводит к ошибке конфигурации, а не к неожиданному запуску.

| Переменная | Назначение | По умолчанию | Проверка |
|---|---|---|---|
| `MIG_BACKEND_PORT` | порт прослушивания | `3210` | целое число 1…65535 |
| `MIG_STORAGE_ROOT` | корень пользовательских данных | `<repo>/storage` | абсолютный путь; относительный разрешается от каталога запуска |
| `MIG_DEV_ORIGIN` | доверенные dev-origin через запятую | `http://127.0.0.1:5173`, `http://localhost:5173` | только http(s)-origin без пути, запроса, фрагмента и credentials |
| `MIG_LOG_LEVEL` | уровень JSON-лога | `info` | `fatal`, `error`, `warn`, `info`, `debug`, `trace`, `silent` |

Адрес прослушивания фиксирован константой `BACKEND_HOST = '127.0.0.1'` и переменной окружения не переопределяется: `0.0.0.0` и `::` недостижимы.

Путь к базе: `<storageRoot>/database/mig-studio.db`. Пакет `@mig-studio/database` не читает `process.env` — путь приходит из composition root явно. Backend остаётся единственным владельцем SQLite в приложении.

---

## 5. Browser HTTP perimeter: правила

`apps/backend/src/http/perimeter.ts` реализует правила `docs/ARCHITECTURE.md` §14.1 (пп. 1–8) и таблицу §14.1.1 целиком, в зафиксированном порядке. Хук зарегистрирован на `onRequest`, то есть выполняется до маршрутизации: отклонённый запрос не достигает обработчика, не меняет БД и не пишет `audit_logs`.

Проверки выполняются строго последовательно; первая не пройденная определяет ответ:

1. **Адрес удалённого сокета** — принимаются только `127.0.0.1`, `::1`, `::ffff:127.0.0.1`; иной адрес или отсутствие адреса → `403 REMOTE_ADDRESS_NOT_ALLOWED`.
2. **`Host`** — обязан входить в allowlist: `127.0.0.1:<port>`, `localhost:<port>` и хост явно настроенного dev-frontend с его собственным портом; иной Host или несколько значений заголовка → `403 HOST_NOT_ALLOWED`. Порт из allowlist'а не подставляется автоматически: `localhost:5174` отклоняется, а `localhost:5173` допускается только при явно настроенном dev-origin.
3. **`Origin`** — `Origin: null` отклоняется всегда (`403 ORIGIN_NOT_ALLOWED`); Origin вне allowlist отклоняется тем же кодом; отсутствие Origin само по себе не блокирует.
4. **Fetch Metadata** — `Sec-Fetch-Site: cross-site` отклоняется с `403 CROSS_SITE_REQUEST_BLOCKED`, кроме случая, когда Origin присутствует и разрешён allowlist'ом (штатный dev-frontend на соседнем порту или на `localhost`).
5. **Fetch Mode** — `Sec-Fetch-Mode: navigate` на изменяющем методе (`POST`, `PUT`, `PATCH`, `DELETE`) отклоняется с `403 CROSS_SITE_REQUEST_BLOCKED`, включая same-origin form POST, отправленный навигацией.
6. **Custom header** — на изменяющем методе отсутствие `X-Mig-Request` → `403 CSRF_HEADER_MISSING`; значение, отличное от `1`, → `403 CSRF_HEADER_INVALID`; на безопасных методах заголовок игнорируется.

Что сознательно не сделано:

- `Sec-Fetch-Dest` не используется как сигнал допуска;
- `X-Forwarded-*` не доверяются: `trustProxy: false`, адрес берётся напрямую из сокета;
- `0.0.0.0` и `::` не используются как bind;
- новые заголовки, токены, CORS-эвристики и исключения не вводились;
- bind ради тестов не менялся: тест передаёт loopback-адрес явно.

Не-браузерный клиент (одновременное отсутствие `Origin`, `Sec-Fetch-Site` и `Sec-Fetch-Mode`) проходит: это штатный режим для локальных CLI, integration-тестов и будущих process workers. Отсутствие Origin не считается ни доказательством безопасности, ни признаком атаки.

---

## 6. Порядок проверок: матрица решений §14.1.1

| # | `Host` | `Origin` | `Sec-Fetch-Site` | `Sec-Fetch-Mode` | Метод | Результат по §14.1.1 | Реализация | Тест |
|---|---|---|---|---|---|---|---|---|
| 1 | не в allowlist | любой | любой | любой | любой | `403 HOST_NOT_ALLOWED` | `perimeter.ts`, шаг 2 | `TC-16-09`, `TC-02-02`, `TC-02-07` |
| 2 | в allowlist | `null` | любой | любой | любой | `403 ORIGIN_NOT_ALLOWED` | `perimeter.ts`, шаг 3 | `TC-16-01` |
| 3 | в allowlist | вне allowlist | любой | любой | любой | `403 ORIGIN_NOT_ALLOWED` | `perimeter.ts`, шаг 3 | `TC-02-01` |
| 4 | в allowlist | отсутствует или в allowlist | `cross-site` | любой | любой | `403 CROSS_SITE_REQUEST_BLOCKED` (кроме разрешённого Origin) | `perimeter.ts`, шаг 4 | `TC-16-03`, `TC-16-04` |
| 5 | в allowlist | отсутствует или в allowlist | любой | `navigate` | изменяющий | `403 CROSS_SITE_REQUEST_BLOCKED` | `perimeter.ts`, шаг 5 | `TC-16-05` |
| 6 | в allowlist | отсутствует или в allowlist | любой | любой | изменяющий, нет `X-Mig-Request` | `403 CSRF_HEADER_MISSING` | `perimeter.ts`, шаг 6 | `TC-02-03` |
| 7 | в allowlist | отсутствует или в allowlist | любой | любой | изменяющий, `X-Mig-Request` ≠ `1` | `403 CSRF_HEADER_INVALID` | `perimeter.ts`, шаг 7 | `TC-16-06` |
| 8 | в allowlist | отсутствует или в allowlist | любой | любой | изменяющий | допускается | `perimeter.ts` | `TC-16-02`, `TC-16-07`, `TC-02-06` (частично) |
| 9 | в allowlist | отсутствует или в allowlist | любой | любой | безопасный | допускается | `perimeter.ts` | `TC-02-05`, `TC-02-11` |

Отдельные тесты подтверждают, что порядок соблюдён: не-loopback адрес отклоняется раньше Host (`REMOTE_ADDRESS_NOT_ALLOWED`), неверный Host — раньше Origin (`HOST_NOT_ALLOWED`).

---

## 7. CORS и preflight

CORS реализован вручную, без новой зависимости, и не считается CSRF-защитой (§14.1, п. 8).

- `Access-Control-Allow-Origin` выдаётся только для origin из allowlist dev-origin; вместе с ним ставится `Vary: Origin`.
- Preflight (`OPTIONS`) подтверждается только для доверенного dev-origin: `204`, `Access-Control-Allow-Methods: GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS`, `Access-Control-Allow-Headers: accept, content-type, x-mig-request`.
- Для недоверенного origin CORS-заголовки не выдаются, preflight не подтверждается: запрос с custom header до сервера не доходит.
- Для same-origin (production) CORS-заголовки не выдаются.

---

## 8. Единый формат ошибок

Формат ответа — `docs/ARCHITECTURE.md` §6.3:

```json
{
  "error": {
    "code": "HOST_NOT_ALLOWED",
    "message": "Заголовок Host не входит в список разрешённых.",
    "requestId": "0f4b1b0e-6f1a-4b1f-9a1c-6f0b2c8f1d22"
  }
}
```

`details` присутствует только когда вызывающий код передал безопасные машинные данные. Конверт проверяется Zod-схемой `apiErrorResponseSchema` перед отправкой.

Единый машинный реестр кодов и HTTP-статусов живёт в `packages/contracts/src/errors.ts`; второй реестр не создавался:

| Код | HTTP | Источник |
|---|---:|---|
| `REMOTE_ADDRESS_NOT_ALLOWED` | 403 | §14.1, §14.2 |
| `HOST_NOT_ALLOWED` | 403 | §14.1, §14.2 |
| `ORIGIN_NOT_ALLOWED` | 403 | §14.1, §14.2 |
| `CROSS_SITE_REQUEST_BLOCKED` | 403 | §14.1, §14.2 |
| `CSRF_HEADER_MISSING` | 403 | §14.1, §14.2 |
| `CSRF_HEADER_INVALID` | 403 | §14.1, §14.2 |
| `PATH_OUTSIDE_STORAGE_ROOT` | 400 | §14.1, п. 10 |
| `PAYLOAD_TOO_LARGE` | 413 | §14.2 |
| `VALIDATION_FAILED` | 400 | транспортный код (предложение, §20) |
| `NOT_FOUND` | 404 | транспортный код (предложение, §20) |
| `METHOD_NOT_ALLOWED` | 405 | транспортный код (предложение, §20) |
| `INTERNAL_ERROR` | 500 | транспортный код (предложение, §20) |

Маппинг: `ApiError` отдаёт свой код и статус из реестра; ошибки Fastify отображаются в транспортные коды по статусу и машинному коду (`FST_ERR_CTP_BODY_TOO_LARGE` → `PAYLOAD_TOO_LARGE`, 404 → `NOT_FOUND`, 405 → `METHOD_NOT_ALLOWED`, прочие 4xx → `VALIDATION_FAILED`, остальное → `INTERNAL_ERROR`).

Безопасность ответа:

- сообщения берутся из закрытого списка безопасных текстов и не содержат значений из запроса;
- stack trace, SQL, абсолютные пути, внутренние имена файлов, текст исключения и секреты наружу не попадают;
- неизвестная ошибка логируется как `request.failed` с `errorName` и `errorCode` — без message и stack, потому что stack содержит абсолютные пути;
- тест `внутренняя ошибка не раскрывает stack trace, путь и текст исключения` проверяет и тело ответа, и содержимое лога.

---

## 9. Request ID

- Идентификатор генерируется сервером через `crypto.randomUUID()` (`http/request-id.ts`).
- Входящий `X-Request-Id` игнорируется: в Fastify установлено `requestIdHeader: false`, поэтому подделать идентификатор нельзя.
- Один и тот же идентификатор попадает в запись лога `request.completed` и в конверт ошибки — корреляция «ответ ↔ лог» работает.
- Тест `requestId генерируется сервером и игнорирует входящий заголовок` подставляет `X-Request-Id: forged-request-id` и убеждается, что в конверте стоит UUID сервера.

---

## 10. JSON-логирование

Логгер — `pino` (`apps/backend/src/infrastructure/logger.ts`), объявлен прямой зависимостью backend, чтобы не опираться на транзитивный пакет.

Обязательные поля каждой записи: `timestamp` (ISO-8601), `level`, `service = mig-studio-backend`, `requestId`, `event`, `method`, `route`, `status`, `durationMs`. Значения `pid` и `hostname` не добавляются: локальному однопроцессному приложению они не нужны и раскрывают окружение.

Правила безопасности:

- тело запроса, query-значения, cookies, заголовки авторизации и абсолютные пути не пишутся;
- `route` — шаблон маршрута, а не URL с query;
- redaction настроена как страховка для `req.headers.cookie`, `req.headers.authorization`, `res.headers["set-cookie"]`;
- запись `request.completed` формируется вручную в `http/request-logging.ts`: в Fastify 5 верхнеуровневая опция `disableRequestLogging` устарела (`FSTDEP023`), поэтому используется `new LogController({ disableRequestLogging: true })`.

Проверка тестом `JSON-лог содержит обязательные поля и не содержит query-значений`: запрос с `?token=super-secret` не оставляет в логе ни значения, ни подстроки `token=`, ни полей `body`, `cookie`, `authorization`.

---

## 11. Health: реальное состояние backend и БД

`GET /api/v1/health` (ADR-004, §6.2) отвечает всегда HTTP 200, когда endpoint доступен, и разделяет два разных факта:

```json
{
  "status": "ok",
  "service": "mig-studio-backend",
  "uptimeSeconds": 12.345,
  "database": {
    "status": "ok",
    "schemaVersion": "0000_foundation"
  }
}
```

| Состояние БД | `status` | `database.status` | `database.schemaVersion` |
|---|---|---|---|
| БД открыта, `SELECT 1` проходит | `ok` | `ok` | тег применённой миграции |
| БД закрыта или запрос к БД падает | `degraded` | `unavailable` | `null` |

Фиктивный `healthy` при закрытой или сломанной БД не выдаётся: тест `health при закрытой БД: backend работает, БД недоступна` закрывает подключение и получает `degraded` / `unavailable` / `null`.

Проверка дешёвая: `SELECT 1` и `resolveAppliedSchemaVersion`. Полный `PRAGMA integrity_check` в каждый запрос не входит — это диагностика, а не health. Абсолютный путь к файлу БД, текст SQL и причины отказа наружу не выдаются.

Frontend синхронизирован с контрактом: `apps/frontend/src/modules/health/HealthPanel.vue` различает «backend недоступен» и «backend работает, база данных недоступна» и показывает версию схемы.

---

## 12. Version: контракт и безопасная информация о сборке

`GET /api/v1/version` отвечает по предложенному контракту:

```json
{
  "service": "mig-studio-backend",
  "version": "0.1.0",
  "schemaVersion": "0000_foundation",
  "build": {
    "nodeVersion": "24.23.0"
  }
}
```

- `version` читается из `apps/backend/package.json` при старте;
- `schemaVersion` берётся из БД (`null`, если БД недоступна);
- `build.nodeVersion` — единственная информация о сборке: пути, параметры запуска и имена каталогов не выдаются.

Документированного формата тела version-ответа в архитектуре нет: §15 требует показывать версию приложения и schema version, но не задаёт JSON-контракт. Контракт зафиксирован в `packages/contracts/src/version.ts` как предложение и вынесен владельцу (§20) — публичный API не расширяется молча.

---

## 13. Audit-модуль

Модуль `apps/backend/src/modules/audit` записывает пользовательские действия в `audit_logs` через `@mig-studio/database`.

| Свойство | Реализация |
|---|---|
| Типизация | `AuditEvent`: `projectId?`, `actor`, `action`, `entityType` (значение из закрытого списка `audit_logs.entity_type`), `entityId?`, `summary`, `details?` |
| Явный вызов | `audit.record(event, executor?)`; вызов только из кода домена, побочных эффектов нет |
| Executor транзакции | по умолчанию DB-клиент модуля; передача открытой транзакции включает запись в составную операцию вызывающего кода |
| Ошибка записи | пробрасывается наружу: транзакция вызывающего откатывается, частичных записей не остаётся |
| Время и идентификатор | `clock.now()` и `randomUUID` (в тестах — подменяемые) |
| Валидация деталей | `details` обязан быть JSON-объектом; массив или примитив отклоняются |

Perimeter-отклонения, health и version в `audit_logs` не пишутся: отклонённый запрос не является действием пользователя, а health/version — технический опрос. Тест `отклонённый запрос не вызывает обработчик и не пишет audit_logs` фиксирует: после отказа `audit_logs` пуста (0 строк), а разрешённый запрос с тем же обработчиком пишет ровно 1 строку.

Тест `audit: запись в транзакции откатывается вместе с операцией` подтверждает: исключение внутри транзакции откатывает и запись журнала (0 строк), успешная транзакция фиксирует её (1 строка).

---

## 14. Инфраструктурные границы: clock и process runner

- `infrastructure/clock.ts` — порт `Clock.now()`; модули не вызывают `Date.now()` напрямую, поэтому audit-записи и будущие доменные операции проверяются детерминированно.
- `infrastructure/process-runner.ts` — граница запуска внешнего процесса: `spawn` с массивом аргументов, `shell: false`, таймаут 30 с, сбор stdout/stderr с ограничением 1 MiB на поток, возврат кода завершения. Пользовательские данные в строку команды не попадают, потому что строка команды не формируется. Worker Protocol, очереди, retry и разбор сообщений не реализуются — это Stage 5.

---

## 15. Публичные контракты и границы workspace

- `packages/contracts` содержит единый реестр кодов ошибок (`errors.ts`), health-контракт (`health.ts`) и version-контракт (`version.ts`); backend и frontend используют одну схему ответа.
- `apps/backend` зависит только от `@mig-studio/contracts`, `@mig-studio/database`, `@mig-studio/shared`, `fastify`, `pino`. Доменные repositories не создавались: решение R-79 отложено до Stage 4.
- `check:deps` (11/11) подтверждает матрицу ADR-002, отсутствие циклов, изоляцию renderer и отсутствие Remotion/React в root.
- Backend не содержит импортов renderer-кода (TC-03-04), второй реестр кодов ошибок не появился.

---

## 16. Тесты backend-ядра

Фреймворк — `node:test`, как и в наборе Stage 1. Тесты работают со собранным backend (`apps/backend/dist`) и с реальной временной SQLite; подмена БД не используется. Root-скрипт `npm test` сначала собирает `@mig-studio/database` и `@mig-studio/backend`, затем запускает набор.

| Файл | Тестов | Что проверяет |
|---|---:|---|
| `tests/backend-perimeter.test.mjs` | 20 | матрицу §14.1.1, порядок проверок, CORS, Host allowlist, cross-site/navigate, CSRF-заголовок, не-браузерный клиент, отсутствие `audit_logs` при отказе, границы гарантий (TC-16-14) |
| `tests/backend-error-and-logging.test.mjs` | 12 | конверт §6.3, safe error mapper, requestId, JSON-логи, 413, health ok/degraded, version, audit-модуль |
| `tests/backend-lifecycle.test.mjs` | 3 | startup на пустой и существующей БД, bind только loopback, health/version по HTTP, идемпотентный shutdown, сохранность данных после повторного запуска, освобождение ресурсов при ошибке startup |
| `tests/lib/backend-harness.mjs` | — | общий harness: временная БД, сбор JSON-логов, `inject` с явным loopback-адресом, разбор конверта ошибки |
| `tests/dependency-boundaries.test.mjs` | 13 | Stage 1: границы зависимостей и renderer-изоляция |
| `packages/database/tests/**` | 82 | Stage 2: схема, миграции, транзакции, индексы, триггеры, диагностика, seed |

Итог общего прогона: **130 тестов, 130 pass, 0 fail** (48 root + 82 database). Stage 1 и Stage 2 не сломаны.

---

## 17. Соответствие TEST_SPECIFICATION и границы уровней

| Группа | Кейсы | Статус |
|---|---|---|
| TC-16 | TC-16-01, TC-16-02, TC-16-03, TC-16-04, TC-16-05, TC-16-06, TC-16-07, TC-16-08, TC-16-09 | PASS (уровень 1, `inject`) |
| TC-16 | TC-16-14 | PASS (документационная проверка границ гарантий + поведение не-браузерного клиента) |
| TC-16 | TC-16-10, TC-16-11, TC-16-12, TC-16-13 | DEFERRED — browser-level (Playwright), этапы 6, 10, 11 |
| TC-02 | TC-02-01, TC-02-02, TC-02-03, TC-02-04 (в редакции ADR-045), TC-02-05, TC-02-07, TC-02-10, TC-02-11 | PASS |
| TC-02 | TC-02-06, TC-02-09 | PASS частично: проверяется прохождение perimeter и отказ для не-браузерного клиента с чужим Host или без `X-Mig-Request`; доменное состояние проекта и worker-процесс появляются на Stage 4 и Stage 5 |
| TC-02 | TC-02-08 | DEFERRED — файловый API появляется на Stage 7, проверять path traversal не на чем |

Честность уровней проверок: `Fastify.inject` проверяет логику обработчика perimeter, но не доказывает поведение настоящего браузера (ADR-045, §14.1.2). Результаты уровня 1 не выдаются за browser-level доказательства; TC-16-10…TC-16-13 остаются обязательными на своих этапах.

Противоречие в тест-документе: **TC-02-04** требует отклонять `Sec-Fetch-Site: cross-site` даже при доверенном Origin, тогда как ADR-045 и §14.1.1 (строка 4) разрешают такой запрос, если Origin присутствует и разрешён allowlist'ом — иначе dev-frontend на `localhost:5173` перестаёт работать. Нормативным считается более поздний ADR-045: реализовано «cross-site без разрешённого Origin отклоняется» (TC-16-03), а запрос с разрешённым dev-origin допускается (TC-16-04). Расхождение зафиксировано в RISKS R-82 и требует синхронизации `docs/TEST_SPECIFICATION.md`.

---

## 18. Runtime-проверки на реальном listener

Проверки выполнены на собранном backend с реальным HTTP-клиентом и временным storage root (не `inject`).

| # | Проверка | Результат |
|---:|---|---|
| 1 | Bind listener | `address = 127.0.0.1`, порт из `MIG_BACKEND_PORT`; других адресов нет |
| 2 | `GET /api/v1/health` | `200`, `status = ok`, `database.status = ok`, `database.schemaVersion = 0000_foundation` |
| 3 | `GET /api/v1/version` | `200`, `version = 0.1.0`, `schemaVersion = 0000_foundation`, `build.nodeVersion = 24.23.0` |
| 4 | `Host: attacker.example:<port>` | `403 HOST_NOT_ALLOWED` |
| 5 | `Origin: null` на изменяющем методе | `403 ORIGIN_NOT_ALLOWED` |
| 6 | `Sec-Fetch-Mode: navigate` на POST | `403 CROSS_SITE_REQUEST_BLOCKED` |
| 7 | POST без `X-Mig-Request` | `403 CSRF_HEADER_MISSING` |
| 8 | POST с `X-Mig-Request: 1` и без Origin | perimeter пропускает запрос; ответ `404 NOT_FOUND` (маршрута проектов ещё нет) |
| 9 | Неизвестный маршрут | `404 NOT_FOUND`, `requestId` — UUID |
| 10 | Shutdown | БД закрыта, `connection.isOpen = false`, повторный shutdown безопасен |
| 11 | Повторный запуск на той же БД | `health = ok`, `schemaVersion = 0000_foundation`, данные сохранены |
| 12 | Состояние файла БД | `PRAGMA integrity_check = ok`; 24 таблицы (22 доменные, `__drizzle_migrations`, `sqlite_sequence`) |
| 13 | Graceful shutdown по сигналу | обработчик `SIGINT` пишет `backend.stopping` с `signal = SIGINT` и завершает процесс с кодом 0 |

Ограничение проверки №13: в неинтерактивной Windows-сессии доставка настоящего Ctrl+C не воспроизводится, поэтому обработчик сигнала проверялся внутри процесса (`process.emit('SIGINT')`); поведение самого завершения проверено отдельно (пункты 10–11).

---

## 19. Обязательные проверки

| # | Команда | Результат |
|---:|---|---|
| 1 | `npm ci` | PASS: 131 пакет добавлен, 141 всего, 0 уязвимостей; предупреждение о неподтверждённых install-скриптах `esbuild` сохраняется (R-77) |
| 2 | `npm test` | PASS: 130/130 (48 root + 82 database) |
| 3 | `npm run typecheck` | PASS: 9 workspace, TypeScript `6.0.3`, `vue-tsc 3.4.0` |
| 4 | `npm run build` | PASS: 9 workspace, включая frontend Vite build |
| 5 | `npm run check:deps` | PASS: 11/11 проверок |
| 6 | `npm run check:sqlite` | PASS: 17/17 проверок, SQLite `3.54.1` |
| 7 | `npm audit` | PASS: 0 уязвимостей |
| 8 | Runtime-прогон | PASS: см. §18 |
| 9 | Graceful shutdown по сигналу | PASS: см. §18, пункт 13 |
| 10 | Повторный запуск на существующей БД | PASS: данные и схема сохранены |

Прогон выполнялся после чистой установки `npm ci`, поэтому результат тестов соответствует состоянию, воспроизводимому по lockfile.

---

## 20. Отклонения, ограничения, открытые вопросы и итог

### 20.1. Предложения, требующие решения владельца

1. **Version-контракт** `{ service, version, schemaVersion, build.nodeVersion }` не зафиксирован в документации. Реализован как минимальное предложение в `packages/contracts/src/version.ts`; требуется утверждение (ADR или правка §15). Зафиксировано в RISKS R-81.
2. **Транспортные коды ошибок** `VALIDATION_FAILED`, `NOT_FOUND`, `METHOD_NOT_ALLOWED`, `PAYLOAD_TOO_LARGE`, `INTERNAL_ERROR` введены в единый реестр для маппинга отказов Fastify; в §6.3/§14.2 они не перечислены. Реализованы, чтобы не создавать второй реестр; требуется подтверждение и внесение в документацию. Зафиксировано в RISKS R-81.
3. **Расхождение TC-02-04 и ADR-045** (см. §17): реализация следует ADR-045; `docs/TEST_SPECIFICATION.md` требует синхронизации. Зафиксировано в RISKS R-82.

### 20.2. Отложенные части

- TC-16-10…TC-16-13 — browser-level (Playwright): этапы 6, 10, 11.
- TC-02-06 (доменное состояние проекта), TC-02-09 (worker-процесс), TC-02-08 (файловый API) — этапы 4, 5, 7.
- **R-79**: размещение repositories (модули backend против `packages/database`) не решено; на Stage 3 repositories не создавались, решение принимается до Stage 4 одним ADR либо правкой плана.
- **R-80**: production backup/restore не реализуется; локальная копия перед миграцией остаётся единственной страховкой и не выдаётся за production backup.

### 20.3. Границы меры рисков

| Риск | Мера на этапе | Остаточный риск |
|---|---|---|
| R-70 (perimeter не покрывает реальные браузерные сценарии) | уровень 1 реализован полностью и покрыт тестами; уровень 2 отложен | закрывается browser-level тестами этапов 6, 10, 11 |
| R-50 (cross-site POST к localhost API) | Origin allowlist, Fetch Metadata, обязательный custom header, неподтверждённый preflight | зависит от поведения браузера, проверяется на browser-level |
| R-51 (DNS rebinding) | строгая проверка `Host` с точным портом, `trustProxy: false` | настоящая подмена DNS проверяется browser-level |
| R-52 (ужесточение perimeter ломает CLI и harness) | не-браузерный клиент проходит; harness передаёт loopback-адрес явно | — |
| R-30 (error handler показывает stack trace или абсолютный путь) | safe error mapper, закрытые сообщения, тесты на тело ответа и лог | — |

### 20.4. Итог

Stage 3 выполнен в заявленных границах:

- создан единственный composition root с явным порядком старта, идемпотентным shutdown и освобождением ресурсов при ошибке startup;
- bind только `127.0.0.1`; таблица решений §14.1.1 реализована целиком и в зафиксированном порядке;
- единый формат ошибок §6.3 с единственным машинным реестром кодов, без stack trace, SQL, абсолютных путей и секретов;
- server-side `requestId` коррелирует ответ и лог; JSON-логи содержат только безопасные поля;
- health отражает реальное состояние БД и не выдаёт фиктивный `ok`; version отвечает по зафиксированному предложению;
- audit-модуль пишет типизированные события через database package, поддерживает транзакцию и не проглатывает ошибку;
- 130 тестов проходят, обязательные проверки пройдены, `npm audit` — 0 уязвимостей.

Открытые вопросы (version-контракт, транспортные коды ошибок, синхронизация TC-02-04) не блокируют Stage 4: они касаются формы публичного контракта и формулировки тест-документа, а не безопасности или поведения API.

**Статус: READY FOR STAGE 4.**

Commit и push не выполнялись: изменения остаются в рабочем дереве до отдельного разрешения владельца.

---

## Приложение A. Изменённые и новые файлы

Изменены (Stage 3):

- `apps/backend/package.json` — зависимости `@mig-studio/contracts`, `@mig-studio/database`, `@mig-studio/shared`, `fastify@5.12.8`, `pino@10.4.0`;
- `apps/backend/tsconfig.json` — ссылки на workspace-пакеты;
- `apps/backend/src/config.ts` — конфигурация backend;
- `apps/backend/src/index.ts` — entrypoint: bootstrap, сигналы, идемпотентный shutdown;
- `apps/frontend/src/modules/health/HealthPanel.vue` — отображение `degraded` и состояния БД;
- `packages/contracts/src/health.ts`, `packages/contracts/src/index.ts` — контракты health/version/errors;
- `package.json`, `package-lock.json` — сборка backend в `npm test`, новые зависимости;
- `docs/IMPLEMENTATION_PLAN.md`, `docs/ROADMAP.md`, `docs/RISKS.md` — статус Stage 3, риски R-81, R-82.

Удалены:

- `apps/backend/src/server.ts` — прежний серверный entrypoint, заменён composition root;
- `apps/backend/src/modules/health/health-route.ts` — прежний route-заглушка, заменён модулем health.

Новые (Stage 3):

- `apps/backend/src/backend-app.ts`;
- `apps/backend/src/bootstrap/{bootstrap,build-app,app-info,index}.ts`;
- `apps/backend/src/http/{request-id,perimeter,error-mapper,request-logging,index}.ts`;
- `apps/backend/src/infrastructure/{logger,clock,process-runner,index}.ts`;
- `apps/backend/src/modules/audit/{audit-events,audit-module,index}.ts`;
- `apps/backend/src/modules/health/{health-service,health-routes,index}.ts`;
- `packages/contracts/src/errors.ts`, `packages/contracts/src/version.ts`;
- `tests/lib/backend-harness.mjs`;
- `tests/backend-perimeter.test.mjs`, `tests/backend-error-and-logging.test.mjs`, `tests/backend-lifecycle.test.mjs`;
- `docs/reports/STAGE_03_REPORT.md`;
- `docs/specs/archives/011-stage-3-backend-kernel.md`.

## Приложение B. Команды воспроизведения

```powershell
$env:PATH="D:\tools\node-v24.23.0-win-x64;$env:PATH"
$env:npm_config_cache="D:\npm-cache"

npm run typecheck
npm run build
npm test
npm run check:deps
npm run check:sqlite
npm audit

# ручной запуск backend
$env:MIG_BACKEND_PORT="3210"
$env:MIG_STORAGE_ROOT="D:\Projects\MiG-Studio\storage"
npm run start:backend
```

## Приложение C. Трассировка требований §7.5

| Требование §7.5 | Реализация | Проверка |
|---|---|---|
| Единственная точка сборки | `bootstrap/bootstrap.ts` | `backend-lifecycle.test.mjs` |
| `buildApp()` без listener | `bootstrap/build-app.ts` | `tests/lib/backend-harness.mjs` |
| Bind только `127.0.0.1` | `config.ts`, `bootstrap.ts` | `backend-lifecycle.test.mjs`, §18 |
| Таблица решений §14.1.1 | `http/perimeter.ts` | `backend-perimeter.test.mjs` |
| `Origin: null` отклоняется | `http/perimeter.ts`, шаг 3 | TC-16-01 |
| Не-браузерный клиент проходит | `http/perimeter.ts`, шаги 3–7 | TC-16-02, TC-16-07, TC-02-06 |
| `Sec-Fetch-Mode: navigate` отклоняется | `http/perimeter.ts`, шаг 5 | TC-16-05 |
| Формат ошибок §6.3 | `http/error-mapper.ts`, `packages/contracts/src/errors.ts` | `backend-error-and-logging.test.mjs` |
| `audit_logs` без отклонённых perimeter-запросов | `modules/audit`, perimeter без audit | `backend-perimeter.test.mjs` |
| Startup без сети и optional tools | `bootstrap/bootstrap.ts` | `backend-lifecycle.test.mjs` |
| JSON-логирование | `infrastructure/logger.ts`, `http/request-logging.ts` | `backend-error-and-logging.test.mjs` |
| Health отражает состояние БД | `modules/health/health-service.ts` | `backend-error-and-logging.test.mjs`, §18 |
| Version-endpoint | `modules/health/health-service.ts` | `backend-error-and-logging.test.mjs`, §18 |
| Audit-модуль с транзакцией | `modules/audit/audit-module.ts` | `backend-error-and-logging.test.mjs` |
| TC-16-01…09, TC-16-14 | `tests/backend-perimeter.test.mjs` | §17 |
| TC-02-01…11 (применимая часть) | `tests/backend-perimeter.test.mjs` | §17 |
| Отчёт этапа | этот документ | — |
