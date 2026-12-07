# Отчёт: решения перед Stage 4 — закрытие открытых вопросов Stage 3

**Мера:** документационная (ADR, архитектура, план, test specification, реестр рисков, roadmap, memory); рабочий код Stage 2 и Stage 3 не изменялся
**Дата выполнения:** 07.12.2026
**Спецификация:** `docs/specs/archives/012-pre-stage-04-decisions.md`
**Исходное состояние:** Git `main`, HEAD `64633b0` (`feat: restore sqlite driver dependency and close setup gate decisions`); рабочее дерево содержало незакоммиченные изменения Stage 2 и Stage 3
**Итоговый статус:** **READY FOR STAGE 4**

Легенда статусов: **PASS** — проверка выполнена и прошла; **FAIL** — проверка выполнена и не прошла; **N/A** — проверка неприменима; **DEFERRED** — проверка отложена до этапа, где существует её функциональная предпосылка.

---

## 0. Сводка результатов

| # | Решение | Статус | Раздел |
|---:|---|---|---|
| 1 | R-81: контракт version-endpoint'а `GET /api/v1/version` (ADR-050) | закрыто | 2 |
| 2 | R-81: транспортные коды ошибок и единый машинный реестр (ADR-051) | закрыто | 3 |
| 3 | R-82: синхронизация TC-02-04 с ADR-045 | закрыто | 4 |
| 4 | R-79: размещение доменных repositories (ADR-052) | закрыто | 5 |
| 5 | `npm test` (130/130) | PASS | 8 |
| 6 | `npm run typecheck` (9/9) | PASS | 8 |
| 7 | `npm run build` (9/9) | PASS | 8 |
| 8 | `npm run check:deps` (11/11) | PASS | 8 |
| 9 | `npm run check:sqlite` (17/17) | PASS | 8 |
| 10 | `npm audit` (0 уязвимостей) | PASS | 8 |
| 11 | Непрерывность реестров R-01…R-82 и ADR-001…ADR-052 | PASS | 8 |
| 12 | Отсутствие U+FFFD и CJK в документации | PASS | 8 |

Итог: все четыре открытых вопроса закрыты, все обязательные проверки пройдены. Stage 4 не начинался.

---

## 1. Окружение и исходное состояние

| Параметр | Значение | Источник |
|---|---|---|
| Node.js | `v24.23.0` (portable, `D:\tools\node-v24.23.0-win-x64`) | ADR-003, ROADMAP §3 |
| npm | `11.21.3` | `packageManager` в root `package.json` |
| ОС | Windows 11 x64 | окружение проекта |
| npm cache | `D:\npm-cache` | setup-отчёт §5 |
| Git | `main`, HEAD `64633b0`, синхронизирован с `origin/main` | git log |

Команды выполнялись с префиксом PATH:

```powershell
$env:PATH="D:\tools\node-v24.23.0-win-x64;$env:PATH"
$env:npm_config_cache="D:\npm-cache"
```

Системный Node.js `24.11.0` остаётся по умолчанию и не использовался. Commit и push не выполнялись: изменения Stage 2, Stage 3 и настоящей меры остаются в рабочем дереве, решение о фиксации — за владельцем.

### 1.1. Первичные документы, прочитанные перед решением

- `docs/reports/STAGE_03_REPORT.md` — разделы 12, 17, 18, 19, 20 (version-контракт, отклонения, открытые вопросы);
- `docs/ARCHITECTURE.md` — §4, §4.1, §6.1, §6.2, §6.3, §6.4, §14.1.1, §14.1.2, §14.2, §15;
- `docs/TECHNICAL_DECISIONS.md` — ADR-002 (раздел 4), ADR-030, ADR-041…ADR-049, ADR-045 (раздел 47), формат и нумерация ADR;
- `docs/TEST_SPECIFICATION.md` — §1, §2, TC-02-01…TC-02-11, TC-16-01…TC-16-14, §21, §22;
- `docs/IMPLEMENTATION_PLAN.md` — §1.3, §2.3, §3.2, §4.3, §4.8, §5.2, §5.3, §7.5, §7.6, §10, §12;
- `docs/ROADMAP.md` — §5.1, §5.4, §5.5, §13, §14;
- `docs/RISKS.md` — §4 (R-01…R-82), §8, §10;
- `docs/DATABASE_SCHEMA.md` — §6.11 (ссылка на раздел решений);
- фактическое расположение ADR-002: `docs/TECHNICAL_DECISIONS.md`, раздел 4 «ADR-002: npm workspaces и границы приложений»; отдельного файла `docs/ADR-002` в проекте нет.

### 1.2. Границы меры

Вошли в работу: ADR и связанные документы (`docs/TECHNICAL_DECISIONS.md`, `docs/ARCHITECTURE.md`, `docs/IMPLEMENTATION_PLAN.md`, `docs/TEST_SPECIFICATION.md`, `docs/RISKS.md`, `docs/ROADMAP.md`, `docs/DATABASE_SCHEMA.md`), `memory.md`, `memory/07.12.2026.md`, настоящий отчёт и спецификация.

Не вошли: изменение кода backend, contracts, database, frontend и тестов; реализация доменных модулей Stage 4; browser-level тесты (Playwright); production backup/restore (R-80); продуктовые решения владельца из `docs/ROADMAP.md` §13; commit и push.

---

## 2. R-81: контракт version-endpoint'а (ADR-050)

### 2.1. Решение

Контракт `GET /api/v1/version` зафиксирован в закрытом виде:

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

| Поле | Тип | Nullable | Источник значения |
|---|---|---|---|
| `service` | литерал `mig-studio-backend` | нет | константа сервиса, совпадает с health |
| `version` | непустая строка (semver) | нет | поле `version` в `apps/backend/package.json`, читается при старте |
| `schemaVersion` | непустая строка | да: `null` | тег последней применённой миграции |
| `build.nodeVersion` | непустая строка | нет | `process.versions.node` |

Правила поведения:

- endpoint всегда отвечает HTTP 200, когда доступен: недоступность базы не превращается в отказ, `schemaVersion` становится `null`, остальные поля остаются заполненными;
- endpoint не является пользовательским действием и не пишет `audit_logs`;
- запрос проходит общие правила browser perimeter как обычный безопасный GET;
- абсолютные пути, параметры запуска, имена каталогов и идентификаторы хоста не выдаются: `build.nodeVersion` — единственная информация о сборке;
- контракт закрытый: добавление полей (git-ревизия, время сборки) требует отдельного ADR;
- единственный источник истины — `packages/contracts/src/version.ts` (`versionResponseSchema`).

### 2.2. Сверка с архитектурой и кодом

| Проверка | Результат |
|---|---|
| §15 требует показывать версию приложения и schema version | соответствует: оба значения в ответе |
| §6.2 перечисляет REST-группы | `GET /version` в группе health; тело ответа ранее не задавалось — теперь задано в §6.2.1 |
| Реализация `apps/backend/src/modules/health/health-service.ts` | `getVersion()` собирает ответ и проверяет его `versionResponseSchema.parse(...)`; `schemaVersion` берётся из `readDatabaseState`, при недоступной БД — `null` |
| `apps/backend/src/bootstrap/app-info.ts` | `version` читается из манифеста пакета; непустое значение обязательно, иначе отказ старта |
| `packages/contracts/src/version.ts` | схема совпадает с зафиксированным контрактом: `service` — литерал, `version` и `build.nodeVersion` — непустые строки, `schemaVersion` — nullable |
| Frontend `apps/frontend/src/shared/api/client.ts` | использует тот же пакет `@mig-studio/contracts`; клиент версии появится вместе с UI-этапом и обязан разбирать ответ `versionResponseSchema` — дублирующая схема не создаётся |

Расхождений между документацией, контрактом и реализацией не обнаружено: код Stage 3 уже соответствует принятому контракту, изменять его не потребовалось.

### 2.3. Отклонённые альтернативы

- не публиковать version-endpoint — отклонено: собранный frontend и запущенный backend могут быть разных сборок, а schema version известен только у backend'а;
- отдельный endpoint `/build` — отклонено: лишняя поверхность API без добавления полезных данных;
- включать git-ревизию, время сборки, абсолютные пути или имя машины — отклонено: это данные окружения, а не о версии, и они раскрывают лишние детали локальной машины;
- plain text вместо JSON — отклонено: frontend и логи разбора ошибок работают с JSON.

---

## 3. R-81: транспортные коды ошибок и единый реестр (ADR-051)

### 3.1. Решение

Транспортные коды утверждены и внесены в `docs/ARCHITECTURE.md` §6.3:

| Код | HTTP | Когда применяется |
|---|---:|---|
| `VALIDATION_FAILED` | 400 | входные данные не прошли валидацию (body, query, params) либо иной клиентский отказ 4xx |
| `NOT_FOUND` | 404 | маршрут не найден либо запрошенный ресурс не существует |
| `METHOD_NOT_ALLOWED` | 405 | маршрут существует, но метод не поддерживается |
| `PAYLOAD_TOO_LARGE` | 413 | тело запроса превышает лимит (уже зафиксирован §14.2) |
| `INTERNAL_ERROR` | 500 | неожиданная внутренняя ошибка сервера |

Правила:

- **единственный машинный реестр** — `packages/contracts/src/errors.ts`: `API_ERROR_CODE_VALUES`, `API_ERROR_HTTP_STATUS`, `apiErrorResponseSchema`. Второй реестр — в backend, frontend или отдельном документе — не создаётся;
- HTTP-статус выводится из кода по реестру, а не задаётся вызывающим кодом;
- перечень §6.3 и машинный реестр — две проекции одного набора: изменение выполняется в обоих местах одновременно;
- доменные коды добавляются в тот же реестр на том этапе, который вводит доменный отказ;
- `details` допускает только безопасные машинные данные; stack trace, SQL, абсолютные пути, текст исключения и секреты в ответе отсутствуют;
- неизвестная внутренняя ошибка отдаёт нейтральное сообщение и код `INTERNAL_ERROR`; в лог пишутся только `errorName` и `errorCode`.

### 3.2. Сверка с реестром и error mapper

| Код | `packages/contracts/src/errors.ts` | `apps/backend/src/http/error-mapper.ts` | §14.2 | §6.3 (до меры) |
|---|---|---|---|---|
| `VALIDATION_FAILED` | 400 | 4xx → код | — | отсутствовал |
| `NOT_FOUND` | 404 | `statusCode === 404`; `setNotFoundHandler` | — | отсутствовал |
| `METHOD_NOT_ALLOWED` | 405 | `statusCode === 405` | — | отсутствовал |
| `PAYLOAD_TOO_LARGE` | 413 | `FST_ERR_CTP_BODY_TOO_LARGE` или 413 | присутствовал | отсутствовал |
| `INTERNAL_ERROR` | 500 | всё остальное | — | отсутствовал |

Расхождений нет: машинный реестр и error mapper уже совпадали с утверждаемыми кодами и статусами; не хватало только отражения в документации. Коды perimeter'а (`HOST_NOT_ALLOWED`, `ORIGIN_NOT_ALLOWED`, `CSRF_HEADER_MISSING`, `CSRF_HEADER_INVALID`, `CROSS_SITE_REQUEST_BLOCKED`, `REMOTE_ADDRESS_NOT_ALLOWED`) и `PATH_OUTSIDE_STORAGE_ROOT` в §14.2 уже были зафиксированы и в реестре присутствуют. Всего в машинном реестре 13 кодов; второго реестра в проекте нет — проверено чтением `packages/contracts/src/errors.ts`, `apps/backend/src/http/error-mapper.ts` и `apps/frontend/src/shared/api/client.ts`.

---

## 4. R-82: TC-02-04 против ADR-045

### 4.1. Что признано нормативным

ADR-045 («Границы browser security perimeter», `docs/TECHNICAL_DECISIONS.md` раздел 47) — более позднее нормативное решение, уточняющее ADR-030. `docs/ARCHITECTURE.md` §14.1.1, строка 4 формулирует правило в соответствии с ADR-045:

> `Sec-Fetch-Site: cross-site` отклоняется с `403 CROSS_SITE_REQUEST_BLOCKED`, кроме одного случая: `Origin` присутствует и разрешён allowlist'ом.

Прежняя формулировка TC-02-04 требовала отклонять `cross-site` даже при доверенном Origin и, таким образом, противоречила и ADR-045, и §14.1.1: она заблокировала бы работоспособность явно настроенного dev-frontend на соседнем порту (`localhost:5173` → `127.0.0.1:3210` — для браузера это cross-site).

### 4.2. Что изменено

`docs/TEST_SPECIFICATION.md`, TC-02-04 переписан:

- название: «Запрос с `Sec-Fetch-Site: cross-site` без разрешённого Origin отклоняется»;
- исходное состояние: Origin запроса отсутствует;
- ожидаемый результат: HTTP 403, код `CROSS_SITE_REQUEST_BLOCKED`;
- проверяемый инвариант: cross-site признак блокируется, когда подтвердить доверенный origin невозможно; отсутствие `Origin` не считается доказательством безопасности;
- добавлено примечание о синхронизации с ADR-045 и о том, что случай «cross-site с разрешённым Origin» проверяется TC-16-04;
- ссылки ADR дополнены: ADR-030, ADR-045; REQ-28, REQ-42.

### 4.3. Что не изменено

Реализация perimeter (`apps/backend/src/http/perimeter.ts`) не менялась — она уже соответствовала ADR-045. Фактическое поведение подтверждено тестами Stage 3:

- `TC-16-03: cross-site без Origin отклоняется` — PASS;
- `TC-16-04: cross-site с доверенным dev-origin допускается` — PASS.

### 4.4. Трассировка

В `docs/TEST_SPECIFICATION.md` добавлен §21.1 «Трассировка решений, закрытых 07.12.2026» (ADR-045/ADR-050/ADR-051/ADR-052 → затронутые кейсы) и §21.2 «Статус кейсов»; §22 дополнен пунктами 11–13 (соответствие TC-02-04 ADR-045, наличие транспортных кодов в §6.3 и в машинном реестре, совпадение version-контракта с `packages/contracts/src/version.ts`).

---

## 5. R-79: размещение доменных repositories (ADR-052)

### 5.1. Противоречие, которое было

`docs/IMPLEMENTATION_PLAN.md` §4.3 относил доменные repositories к `packages/database` («Drizzle-схема, миграции, DB client, transaction helpers, repositories», публичный интерфейс — «типизированные repository-функции по доменам»), а §7.6 Stage 4 — «repositories в `packages/database`». ADR-002 фиксирует обратное: `packages/database` — «Drizzle schema, migrations, DB client», а «domain repositories — рядом с backend module». План появился позже ADR-002, но не был с ним сверен, и расхождение оставалось нерешённым до Stage 4.

Сверка первичных документов не выявила иных противоречий: §4.1 архитектуры, §6.1 («Repository скрывает SQL-выражения и не выходит за свою доменную таблицу») и §6.4 архитектуры, §5.2/§5.3 плана, §4.7 плана (HTTP-слой не обращается к репозиториям напрямую) — все они согласуются с позицией ADR-002. Решение принято без дополнительного согласования владельца, в соответствии с его предварительной позицией.

### 5.2. Принятое решение

- **`packages/database` — инфраструктура хранения:** Drizzle-схема, миграции, lifecycle подключения (`openStorageConnection`), transaction helpers (`withTransaction`), диагностика, низкоуровневые DB-примитивы и тестовые помощники. Доменные repositories пакет не содержит, generic repository framework в нём не создаётся;
- **доменные repositories живут в `apps/backend/src/modules/<domain>/`** рядом с доменным модулем: порт (`*-repository.ts`) и реализация поверх Drizzle (`*-repository.drizzle.ts`);
- **порт** — интерфейс операций домена, объявленный в модуле-потребителе; он не знает про SQL и не выдаёт Drizzle-типы наружу;
- **реализация** — адаптер, переводящий операции порта в запросы Drizzle; принимает клиент или открытую транзакцию явно;
- **сборка реализаций** выполняется в composition root (`apps/backend/src/bootstrap`): модули получают готовые экземпляры через параметры, скрытых импортов и глобальных singleton нет;
- **доступ модулей:** доменный сервис получает repository через конструктор или фабрику модуля; HTTP-слой не обращается к repository напрямую; worker-процессы не имеют доступа к repository (ADR-002, ADR-034);
- **транзакции:** транзакцию открывает доменный сервис через `withTransaction` из `@mig-studio/database` и передаёт её в repository явно; repository не открывает собственных транзакций и не полагается на глобальное соединение;
- **границы repository:** repository не выходит за свою доменную таблицу и не содержит бизнес-правил; правила вроде «архивирование проекта при живых jobs запрещено» остаются в доменных сервисах;
- **направление зависимостей** не меняется: `apps/backend → @mig-studio/database` разрешено (ADR-002), обратное — нет; граф workspace остаётся ациклическим, проверка `npm run check:deps` сохраняет силу;
- журнал действий остаётся в backend-модуле `modules/audit`: запись в `audit_logs` — часть backend, а не доменная функция пакета базы данных.

### 5.3. Что изменено в документации

| Документ | Изменение |
|---|---|
| `docs/ARCHITECTURE.md` | §4 — из комментария дерева каталогов убрано «repositories»; §4.1 — в границу `packages/database` добавлено «доменными repositories (ADR-052)»; §6.1 — добавлен абзац о размещении repository, порте, реализации, сборке и транзакциях |
| `docs/IMPLEMENTATION_PLAN.md` | §3.2 — граница `packages/database` дополнена; §4.3 — переписаны ответственность, публичный интерфейс, граница и запреты пакета; §4.8 — добавлен абзац о размещении repository в модулях; §5.2 — добавлено правило 9 о размещении repository; §5.3 — добавлены запреты «доменные repositories в `packages/database`» и «второй реестр кодов ошибок API»; §7.6 — Stage 4 перечисляет порты и реализации внутри backend-модулей; §2.3 — принятые решения внесены в «что уже решено» |
| `docs/RISKS.md` | R-79 закрыт со ссылкой на ADR-052 |
| `docs/TECHNICAL_DECISIONS.md` | ADR-052 (раздел 54) |

### 5.4. Проверка зависимостей

`npm run check:deps` — 11/11 PASS, включая `ADR-002-MATRIX` (внутренние зависимости соответствуют матрице ADR-002, проверено 9 пакетов) и `ADR-002-CYCLES` (в графе workspace-зависимостей нет циклов, узлов 9). Новых направлений зависимостей не появилось.

---

## 6. Добавленные и обновлённые ADR

| ADR | Раздел `docs/TECHNICAL_DECISIONS.md` | Статус | Закрывает |
|---|---|---|---|
| ADR-050 «Контракт version-endpoint'а `GET /api/v1/version`» | 52 | принято 07.12.2026 | R-81 |
| ADR-051 «Транспортные коды ошибок API и единый машинный реестр» | 53 | принято 07.12.2026 | R-81 |
| ADR-052 «Размещение доменных repositories» | 54 | принято 07.12.2026 | R-79, соответствует ADR-002 |

Сопутствующие изменения `docs/TECHNICAL_DECISIONS.md`:

- §1 — статус документа дополнен абзацем про ADR-050…ADR-052;
- §2 — индекс ADR дополнен тремя строками;
- разделы «Плановые direct dependencies» и «Решения, требующие явного согласования» перенумерованы из 52/53 в 55/56 (ADR-050…ADR-052 вставлены как разделы 52…54, чтобы сохранить правило «ADR-N находится в разделе N+2»);
- добавлен §56.5 «Решения, закрытые 07.12.2026 при подготовке к Stage 4» — таблица «вопрос → решение → ADR»;
- обновлены все перекрёстные ссылки на перенумерованные разделы в `docs/ARCHITECTURE.md`, `docs/RISKS.md`, `docs/ROADMAP.md`, `docs/DATABASE_SCHEMA.md`, `docs/TEST_SPECIFICATION.md`.

ADR-045 не изменялся: он признан нормативным и применён к TC-02-04.

---

## 7. Изменённые документы

| Файл | Изменения |
|---|---|
| `docs/TECHNICAL_DECISIONS.md` | ADR-050…ADR-052, индекс ADR, §1, перенумерация 52/53 → 55/56, новый §56.5, обновлённые перекрёстные ссылки |
| `docs/ARCHITECTURE.md` | §4, §4.1 (границы `packages/database`), §6.1 (размещение repository), новый §6.2.1 «Health и version», §6.3 (таблица транспортных кодов и правило единого реестра), §14.2 (отсылка к транспортным кодам), §15 (ссылка на version API) |
| `docs/IMPLEMENTATION_PLAN.md` | §1.3, §2.3, §3.2, §4.3, §4.8, §5.2, §5.3, §7.5 (статус), §7.6 |
| `docs/TEST_SPECIFICATION.md` | §1 (число кейсов и статус), TC-02-04, §21.1, §21.2, §22 (пункты 11–13) |
| `docs/RISKS.md` | R-79, R-81, R-82 — закрыты со ссылками на ADR; §8 (release gates Foundation); §10 (ссылки на разделы 56.1…56.5) |
| `docs/ROADMAP.md` | §5.5 (уточнение по открытым вопросам), новый §5.6 «Статус подготовки к Stage 4», §13 (отметка о закрытых решениях) |
| `docs/DATABASE_SCHEMA.md` | §6.11 — ссылка на перенумерованный раздел решений (53 → 56) |
| `memory.md` | Архитектурные решения (границы слоёв, version-контракт, транспортные коды, уточнение perimeter), раздел «Решения перед Stage 4», актуальный статус |
| `memory/07.12.2026.md` | Новый раздел «Решения перед Stage 4» |
| `docs/specs/012-pre-stage-04-decisions.md` → `docs/specs/archives/012-pre-stage-04-decisions.md` | Спецификация работы: создана до правок, перенесена в архив после завершения, критерии приёмки закрыты |
| `docs/reports/PRE_STAGE_04_DECISIONS_REPORT.md` | Настоящий отчёт |

Код Stage 2 и Stage 3 не изменялся. Изменения в `apps/`, `packages/`, `workers/`, `scripts/`, `tests/` и `package.json` в рабочем дереве относятся к Stage 2 и Stage 3 и не затрагивались настоящей мерой.

---

## 8. Результаты проверок

Все команды выполнены 07.12.2026 на Node.js `v24.23.0` / npm `11.21.3`.

| Проверка | Команда | Результат | Статус |
|---|---|---|---|
| Тесты | `npm test` | 130/130 pass, 0 fail (48 root + 82 database) | PASS |
| Типы | `npm run typecheck` | 9/9 workspace | PASS |
| Сборка | `npm run build` | 9/9 workspace | PASS |
| Границы зависимостей | `npm run check:deps` | 11/11 PASS | PASS |
| Драйвер SQLite | `npm run check:sqlite` | 17/17 PASS | PASS |
| Уязвимости | `npm audit` | found 0 vulnerabilities | PASS |
| Непрерывность реестра рисков | сверка `docs/RISKS.md` | R-01…R-82, 82 уникальных ID, пропусков нет | PASS |
| Непрерывность реестра ADR | сверка `docs/TECHNICAL_DECISIONS.md` | ADR-001…ADR-052, 52 уникальных ID, пропусков нет; разделы 1…56 без пропусков | PASS |
| Целостность текста | поиск U+FFFD и CJK по `docs/` и `memory/` | совпадений нет | PASS |
| Символы Unicode | поиск emoji по `docs/` и `memory/` | найдены только стрелки `→` (U+2192), `↘` (U+2198), `↔` (U+2194) в стиле существующих документов | PASS |

`npm test` подтвердил работоспособность Stage 2 и Stage 3: тесты схемы, миграций, подключения, seed, perimeter'а, error mapper'а, request ID, JSON-логирования, health/version и audit — все проходят. Ни один тест не менялся.

### 8.1. Сохранность Stage 2 и Stage 3

- Stage 2 (Data foundation): 82 database-теста проходят, `integrity_check` и `foreign_key_check` — без нарушений, схема 22 таблицы / 236 колонок / 37 nullable / 199 `NOT NULL` / 58 индексов / 9 триггеров / 33 FK;
- Stage 3 (Backend kernel): 48 root-тестов проходят, включая `TC-16-03`, `TC-16-04`, `version отвечает по зафиксированному контракту без путей`, `404 использует конверт §6.3`, `внутренняя ошибка не раскрывает stack trace, путь и текст исключения`, `тело больше лимита даёт 413 PAYLOAD_TOO_LARGE`;
- runtime-прогон Stage 3 не повторялся: код не менялся, поведение покрыто тестами и не изменилось.

---

## 9. Закрытые риски

| Риск | Было | Стало | Основание |
|---|---|---|---|
| R-79 | размещение repositories расходится между `IMPLEMENTATION_PLAN.md` §4.3 и ADR-002; решение до Stage 4 | закрыт 07.12.2026 | ADR-052: `packages/database` — инфраструктура хранения; доменные repositories — в `apps/backend/src/modules/<domain>/`; §4.3, §4.8, §7.6 плана приведены в соответствие |
| R-81 | version-контракт и транспортные коды введены без утверждения владельцем и не отражены в §6.3/§14.2 | закрыт 07.12.2026 | ADR-050 и ADR-051: контракт зафиксирован, коды утверждены и внесены в §6.3; единственный машинный реестр — `packages/contracts/src/errors.ts` |
| R-82 | TC-02-04 противоречит ADR-045 | закрыт 07.12.2026 | ADR-045 признан нормативным; TC-02-04 переписан, реализация perimeter не менялась; трассировка — §21.1 |

Риски, не относящиеся к предмету меры, не изменялись: R-80 (production backup не реализуется), R-77/R-78 (dependency maintenance и нормализация имени voice-модели), R-70 (browser-level perimeter), R-30 (safe error mapper — мера остаётся).

---

## 10. Оставшиеся открытые вопросы

### 10.1. Вне предметной меры

- **R-80** — production backup/restore не реализуется; локальная копия перед миграцией остаётся единственной страховкой;
- **R-70** — browser-level perimeter (TC-16-10…TC-16-13, Playwright): этапы 6, 10, 11;
- **TC-02-06/08/09** — доменные части: этапы 4, 5, 7;
- **R-77** — предупреждение npm о неподтверждённых install-скриптах `esbuild` (`0.25.12`, `0.28.2`): не блокер;
- **R-78** — регистронезависимая уникальность `voice_models.name`: нормализация в доменном слое на этапе Production Content.

### 10.2. Продуктовые решения владельца (`docs/ROADMAP.md` §13, `docs/RISKS.md` §10)

FFmpeg build и codec patents; письменное подтверждение Remotion Free License; срок хранения и квота карантина (ADR-046); storage root и внешний backup target; первая партия voice-моделей Piper; allowlist ролей Output Profile; поведение `Sec-Fetch-Dest`; поведение restore при конфликте по исходному пути; удаление непустого исходного каталога; формат истории Production Settings; тип задачи `diagnostic.publish`; порядок объектов внутри `0000_foundation`; разделение тестов на «обязательно для среза» и прочее; формат распространения студии.

Ни один из этих вопросов не блокирует Stage 4.

---

## 11. Итоговый статус

Мера выполнена в заявленных границах:

- R-81 закрыт двумя ADR: контракт version-endpoint'а зафиксирован как `{ service, version, schemaVersion, build.nodeVersion }` с nullable `schemaVersion` и поведением при недоступной БД; транспортные коды утверждены, внесены в §6.3, единственный машинный реестр сохранён;
- R-82 закрыт: ADR-045 признан нормативным, TC-02-04 синхронизирован, реализация perimeter не менялась;
- R-79 закрыт: размещение repositories определено, противоречие плана устранено, правила зависимостей, расположение портов и реализаций и способ доступа модулей зафиксированы;
- реестры непрерывны (R-01…R-82, ADR-001…ADR-052), все документы синхронизированы между собой;
- `npm test` 130/130, typecheck и build 9/9, `check:deps` 11/11, `check:sqlite` 17/17, `npm audit` 0;
- рабочий код Stage 2 и Stage 3 не изменён, Stage 4 не начинался, commit и push не выполнялись.

**Статус: READY FOR STAGE 4.**

---

## Приложение A. Команды воспроизведения

```powershell
$env:PATH="D:\tools\node-v24.23.0-win-x64;$env:PATH"
$env:npm_config_cache="D:\npm-cache"

npm test
npm run typecheck
npm run build
npm run check:deps
npm run check:sqlite
npm audit
```

## Приложение B. Трассировка разделов отчёта

| Раздел отчёта | Раздел документа |
|---|---|
| 2. R-81, version-контракт | `docs/TECHNICAL_DECISIONS.md` §52 (ADR-050); `docs/ARCHITECTURE.md` §6.2.1, §15 |
| 3. R-81, транспортные коды | `docs/TECHNICAL_DECISIONS.md` §53 (ADR-051); `docs/ARCHITECTURE.md` §6.3, §14.2; `packages/contracts/src/errors.ts` |
| 4. R-82 | `docs/TECHNICAL_DECISIONS.md` §47 (ADR-045); `docs/ARCHITECTURE.md` §14.1.1, строка 4; `docs/TEST_SPECIFICATION.md` TC-02-04, TC-16-03, TC-16-04, §21.1 |
| 5. R-79 | `docs/TECHNICAL_DECISIONS.md` §54 (ADR-052) и §4 (ADR-002); `docs/ARCHITECTURE.md` §4, §4.1, §6.1; `docs/IMPLEMENTATION_PLAN.md` §4.3, §4.8, §5.2, §5.3, §7.6 |
| 9. Закрытые риски | `docs/RISKS.md` R-79, R-81, R-82; `docs/TECHNICAL_DECISIONS.md` §56.5 |
| 10. Открытые вопросы | `docs/ROADMAP.md` §13; `docs/RISKS.md` §10; `docs/IMPLEMENTATION_PLAN.md` §12 |
