# Спецификация 012: Закрытие открытых вопросов Stage 3 перед Stage 4

## Цель

Закрыть три открытых вопроса, оставшихся после Stage 3, и обязательный вопрос R-79 перед Stage 4:

1. R-81 — контракт version-endpoint'а `GET /api/v1/version`;
2. R-81 — транспортные коды ошибок API и единый машинный реестр;
3. R-82 — расхождение TC-02-04 и ADR-045 (browser perimeter);
4. R-79 — размещение доменных repositories.

Работа состоит только в документации: ADR, архитектура, план, test specification, реестр рисков,
roadmap и memory. Рабочий код Stage 2 и Stage 3 не изменяется; commit и push не выполняются;
Stage 4 не начинается.

## Источники

- `docs/reports/STAGE_03_REPORT.md` §20.1, §20.2;
- `docs/ARCHITECTURE.md` §4, §4.1, §6.1, §6.2, §6.3, §6.4, §14.1.1, §14.2, §15;
- `docs/TECHNICAL_DECISIONS.md` ADR-002, ADR-004, ADR-030, ADR-045, ADR-046;
- `docs/TEST_SPECIFICATION.md` TC-02-01…TC-02-11, TC-16-01…TC-16-14, §3, §21, §22;
- `docs/IMPLEMENTATION_PLAN.md` §1.3, §4.3, §4.8, §6.1, §7.5, §7.6;
- `docs/ROADMAP.md` §5.1, §5.5, §13;
- `docs/RISKS.md` R-30, R-50, R-51, R-52, R-70, R-79, R-81, R-82;
- фактическое расположение ADR-002: `docs/TECHNICAL_DECISIONS.md`, раздел 4 (ADR-002 «npm workspaces и границы приложений»); отдельного файла `docs/ADR-002` в проекте нет.

## Границы задачи

Входит в работу:

- `docs/TECHNICAL_DECISIONS.md`: ADR-050 (version API), ADR-051 (транспортные коды ошибок и единый реестр), ADR-052 (размещение доменных repositories), индекс ADR, сквозная перенумерация закрывающих разделов;
- `docs/ARCHITECTURE.md`: контракт health/version, транспортные коды ошибок, правило размещения repositories;
- `docs/IMPLEMENTATION_PLAN.md`: §4.3, §4.8, §7.5, §7.6, ссылки на ADR и реестр рисков;
- `docs/TEST_SPECIFICATION.md`: синхронизация TC-02-04 с ADR-045, карта покрытия, чек-лист полноты;
- `docs/RISKS.md`: закрытие R-79, R-81, R-82;
- `docs/ROADMAP.md`: статус Stage 3, статус подготовки к Stage 4, открытые вопросы;
- `docs/DATABASE_SCHEMA.md`: только ссылка на перенумерованный раздел решений;
- `memory.md`, `memory/07.12.2026.md`: запись принятых решений;
- `docs/reports/PRE_STAGE_04_DECISIONS_REPORT.md`.

Не входит в работу:

- изменение кода backend, contracts, database, frontend и тестов;
- реализация доменных модулей Stage 4;
- browser-level тесты (Playwright), этапы 6, 10, 11;
- production backup/restore (R-80), срок хранения карантина (ADR-046, открытый вопрос владельца);
- commit и push.

## Принятые решения

1. **Version API (ADR-050).** Контракт `GET /api/v1/version` фиксируется как
   `{ service, version, schemaVersion, build.nodeVersion }`: `service` — литерал
   `mig-studio-backend`, `version` — версия приложения из `apps/backend/package.json`,
   `schemaVersion` — тег применённой миграции или `null`, `build.nodeVersion` — версия Node.js.
   Контракт закрытый: расширение полей требует нового ADR. Endpoint всегда отвечает HTTP 200 при
   доступности, не пишет `audit_logs` и проходит правила perimeter как обычный GET.
   Единственный источник истины — `packages/contracts/src/version.ts`; backend проверяет ответ
   этой схемой, frontend использует ту же схему при появлении отображения версии в UI.
2. **Транспортные коды ошибок (ADR-051).** Утверждаются `VALIDATION_FAILED` (400), `NOT_FOUND` (404),
   `METHOD_NOT_ALLOWED` (405), `INTERNAL_ERROR` (500); `PAYLOAD_TOO_LARGE` (413) уже зафиксирован
   §14.2. Единственный машинный реестр — `packages/contracts/src/errors.ts`; второй реестр не
   создаётся, HTTP-статус выводится из кода, а не задаётся на стороне.
3. **Синхронизация TC-02-04 (ADR-045 как нормативное решение).** ADR-045 — более позднее
   нормативное решение, уточняющее ADR-030, и §14.1.1 (строка 4) соответствует ему. TC-02-04
   переписывается: `cross-site` без разрешённого Origin отклоняется с
   `403 CROSS_SITE_REQUEST_BLOCKED`; `cross-site` с разрешённым Origin допускается (TC-16-04).
   Реализация perimeter не меняется.
4. **Размещение repositories (ADR-052).** `packages/database` — инфраструктура хранения: схема,
   миграции, lifecycle подключения, transaction helpers, диагностика, низкоуровневые DB-примитивы.
   Доменные repositories — в `apps/backend/src/modules/<domain>/` рядом с доменным модулем:
   порт (`*-repository.ts`) и реализация поверх Drizzle (`*-repository.drizzle.ts`).
   Сборка реализаций — в composition root; модуль получает repository явно; HTTP-слой
   не обращается к repository напрямую; worker не имеет доступа к repository.
   Это решение совпадает с ADR-002 и устраняет противоречие `IMPLEMENTATION_PLAN.md` §4.3/§7.6.

## Карта файлов

```text
docs/
├── TECHNICAL_DECISIONS.md     # ADR-050…ADR-052, индекс, перенумерация разделов
├── ARCHITECTURE.md            # контракт health/version, транспортные коды, repositories
├── IMPLEMENTATION_PLAN.md     # §4.3, §4.8, §7.5, §7.6, ссылки
├── TEST_SPECIFICATION.md      # TC-02-04, карта покрытия, чек-лист полноты
├── RISKS.md                   # закрытие R-79, R-81, R-82
├── ROADMAP.md                 # §5.5, §5.6, §13
├── DATABASE_SCHEMA.md         # ссылка на перенумерованный раздел
├── reports/PRE_STAGE_04_DECISIONS_REPORT.md
└── specs/archives/012-pre-stage-04-decisions.md
memory.md
memory/07.12.2026.md
```

## Порядок работы

1. Создать эту спецификацию до правок документов.
2. `docs/TECHNICAL_DECISIONS.md`: ADR-050, ADR-051, ADR-052, индекс, перенумерация закрывающих
   разделов 52/53 → 55/56 и обновление внутренних ссылок.
3. Обновить ссылки на перенумерованные разделы в `docs/ARCHITECTURE.md`, `docs/RISKS.md`,
   `docs/ROADMAP.md`, `docs/DATABASE_SCHEMA.md`, `docs/TEST_SPECIFICATION.md`.
4. `docs/ARCHITECTURE.md`: контракт health/version, таблица транспортных кодов ошибок, правило
   размещения repositories.
5. `docs/IMPLEMENTATION_PLAN.md`: §4.3, §4.8, §7.5, §7.6, §1.3.
6. `docs/TEST_SPECIFICATION.md`: TC-02-04, карта покрытия, чек-лист §22.
7. `docs/RISKS.md`: закрыть R-79, R-81, R-82.
8. `docs/ROADMAP.md`: §5.5, новый §5.6, §13.
9. Обновить `memory.md` и `memory/07.12.2026.md`.
10. Выполнить проверки: `npm test`, `npm run typecheck`, `npm run build`, `npm run check:deps`,
    `npm run check:sqlite`, `npm audit`; проверить целостность документации и непрерывность
    R-01…R-82 и ADR-001…ADR-052.
11. Создать `docs/reports/PRE_STAGE_04_DECISIONS_REPORT.md`, перенести спецификацию в архив.

## Критерии приёмки

- [x] Контракт version-endpoint'а зафиксирован в ADR и в архитектурном разделе; указаны типы,
      nullable-поля и поведение при недоступной БД; подтверждено, что backend и frontend берут
      контракт из одного пакета.
- [x] Транспортные коды ошибок зафиксированы в архитектурной документации; машинный реестр
      остаётся единственным (`packages/contracts/src/errors.ts`).
- [x] TC-02-04 синхронизирован с ADR-045; реализация perimeter не менялась; R-82 закрыт.
- [x] R-79 закрыт ADR-052; противоречие `IMPLEMENTATION_PLAN.md` §4.3/§7.6 устранено; правила
      зависимостей, расположение портов и реализаций и способ доступа модулей зафиксированы.
- [x] Риски R-79, R-81, R-82 закрыты со ссылками на ADR; остальные риски не изменены.
- [x] Рабочий код Stage 2 и Stage 3 не изменён; `npm test`, `npm run typecheck`, `npm run build`,
      `npm run check:deps`, `npm run check:sqlite`, `npm audit` проходят.
- [x] Реестры непрерывны: R-01…R-82, ADR-001…ADR-052; в документации нет U+FFFD и CJK.
- [x] Создан `docs/reports/PRE_STAGE_04_DECISIONS_REPORT.md`; спецификация перенесена в
      `docs/specs/archives/012-pre-stage-04-decisions.md`; memory синхронизирован.

## Фактический результат

Выполнено 07.12.2026. Итоговый статус: **READY FOR STAGE 4**.

### Принятые решения

1. **R-81, version API (ADR-050, `docs/TECHNICAL_DECISIONS.md` раздел 52).** Контракт
   `GET /api/v1/version` зафиксирован как `{ service, version, schemaVersion, build.nodeVersion }`:
   `service` — литерал `mig-studio-backend`, `version` — semver из `apps/backend/package.json`,
   `schemaVersion` — тег применённой миграции (nullable, `null` при недоступной БД), `build.nodeVersion` —
   версия Node.js. Endpoint всегда отвечает HTTP 200 при доступности, не пишет `audit_logs`, не раскрывает
   пути и параметры запуска; контракт закрытый — расширение требует нового ADR. Источник истины —
   `packages/contracts/src/version.ts`: backend проверяет ответ `versionResponseSchema.parse(...)`,
   frontend использует тот же пакет `@mig-studio/contracts`.
2. **R-81, транспортные коды (ADR-051, раздел 53).** Утверждены `VALIDATION_FAILED` (400),
   `NOT_FOUND` (404), `METHOD_NOT_ALLOWED` (405), `INTERNAL_ERROR` (500); `PAYLOAD_TOO_LARGE` (413)
   уже был зафиксирован в §14.2. Единственный машинный реестр — `packages/contracts/src/errors.ts`;
   второй реестр не создаётся; HTTP-статус выводится из кода. Сверено с
   `apps/backend/src/http/error-mapper.ts`: расхождений нет.
3. **R-82.** Нормативным признано более позднее ADR-045; TC-02-04 переписан («cross-site без разрешённого
   Origin отклоняется»), случай «cross-site с разрешённым dev-origin допускается» проверяется TC-16-04.
   Реализация perimeter (`apps/backend/src/http/perimeter.ts`) не менялась — она уже соответствовала ADR-045.
4. **R-79 (ADR-052, раздел 54).** `packages/database` — инфраструктура хранения (схема, миграции, lifecycle
   подключения, transaction helpers, диагностика); доменные repositories — в
   `apps/backend/src/modules/<domain>/` (порт `*-repository.ts`, реализация `*-repository.drizzle.ts`),
   сборка — в composition root, транзакцию открывает доменный сервис и передаёт в repository явно;
   HTTP-слой к repository не обращается, worker-процессы не имеют к нему доступа; generic repository
   framework в `packages/database` не создаётся. ADR-002 нормативен, противоречие
   `IMPLEMENTATION_PLAN.md` §4.3/§7.6 устранено правкой плана.

### Изменённые документы

`docs/TECHNICAL_DECISIONS.md` (ADR-050…ADR-052, индекс, §1, перенумерация 52/53 → 55/56, новый §56.5),
`docs/ARCHITECTURE.md` (§4, §4.1, §6.1, новый §6.2.1, §6.3, §14.2, §15),
`docs/IMPLEMENTATION_PLAN.md` (§1.3, §2.3, §3.2, §4.3, §4.8, §5.2, §5.3, §7.5, §7.6),
`docs/TEST_SPECIFICATION.md` (§1, TC-02-04, §21.1, §21.2, §22),
`docs/RISKS.md` (R-79, R-81, R-82, §8, §10), `docs/ROADMAP.md` (§5.5, новый §5.6, §13),
`docs/DATABASE_SCHEMA.md` (§6.11 — ссылка на раздел 56), `memory.md`, `memory/07.12.2026.md`,
`docs/reports/PRE_STAGE_04_DECISIONS_REPORT.md`.

### Результаты проверок

`npm test` — 130/130 (48 root + 82 database); `npm run typecheck` — 9/9; `npm run build` — 9/9;
`npm run check:deps` — 11/11; `npm run check:sqlite` — 17/17; `npm audit` — 0 уязвимостей.
Реестры непрерывны: R-01…R-82 (82 ID), ADR-001…ADR-052 (52 ID), разделы 1…56 без пропусков.
U+FFFD и CJK не найдены; из Unicode-символов присутствуют только стрелки `→`, `↘`, `↔` в стиле
существующих документов.

### Остатки вне предметной меры

R-80 (production backup не реализуется), R-70 (browser-level perimeter, этапы 6/10/11),
TC-02-06/08/09 (доменные части, этапы 4/5/7), R-77/R-78, продуктовые вопросы владельца из
`docs/ROADMAP.md` §13.

### Ограничения меры

Рабочий код Stage 2 и Stage 3 не изменялся; Stage 4 не начинался; commit и push не выполнялись.
