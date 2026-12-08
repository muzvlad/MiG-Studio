# Отчёт Stage 5: Job Manager и Worker Protocol — очередь задач, попытки, fencing, публикация результата

Дата: 08.12.2026. Спецификация: `docs/specs/archives/015-stage-5-job-manager.md`.

## 1. Окружение и исходное состояние

- Ветка `main`, исходный HEAD `a205ba8` (`feat(backend): complete stage 4 domain`), синхронизирован с `origin/main`.
- Рабочее дерево содержало незакоммиченные изменения этапа 5; commit и push до завершения этапа не выполнялись.
- Node.js `24.23.0` (portable в `D:\tools\node-v24.23.0-win-x64`), npm workspaces, SQLite `better-sqlite3` 13.2.0, Drizzle ORM.

## 2. Границы этапа

Реализовано по `docs/IMPLEMENTATION_PLAN.md` §7.7: постановка задач, выделение попыток, запуск worker-процесса, обмен по Worker Protocol (ADR-034), fencing (ADR-043), отмена, retry, heartbeat, resource guard, двухфазная публикация результата (ADR-047), startup-recovery, проверка композиции адаптированного кадра (ADR-044).

Вне этапа остаются: Asset Manager и карантин как домен (ADR-042/048), canonical-защита (ADR-024), рендерер и видеокодек, UI задач, integration registry этапа 9.

## 3. Контракты и единый реестр кодов

- `packages/shared/src/enums.ts`: перечень типов задач `JOB_TYPE_VALUES` (CHECK-constraint на `jobs.type` отсутствует намеренно — тип проверяется registry при постановке).
- `packages/contracts/src/jobs.ts`: DTO задачи, попытки и журнала; `packages/contracts/src/worker-protocol.ts`: схемы сообщений протокола и `WORKER_PROTOCOL_VERSION = '1.0'`.
- `packages/contracts/src/errors.ts`: реестр вырос с 32 до 42 кодов. Добавлены `STALE_ATTEMPT_REJECTED` 409, `ATTEMPT_FENCING_VIOLATION` 409, `ATTEMPT_NOT_PUBLISHABLE` 409, `ATTEMPT_NOT_STARTED` 409, `ADAPTATION_CHECK_FAILED` 422, `WORKER_PROTOCOL_MISMATCH` 409, `WORKER_LOST` 409, `RETRY_LIMIT_EXCEEDED` 409, `RENDER_ADAPTER_UNAVAILABLE` 409, `RESOURCE_GUARD_FAILED` 409.
- Таблица кодов `docs/ARCHITECTURE.md` §6.3 синхронизирована с реестром в одном изменении; безопасные сообщения добавлены в `apps/backend/src/http/error-mapper.ts`.

## 4. Структура модулей и сборка

- Домен задач: `apps/backend/src/modules/jobs/` — реестр типов, порты и Drizzle-реализации `jobs`/`job_attempts`/`job_logs` (ADR-052), раскладка каталогов, доменный сервис, планировщик, worker-сессии, ресурс-guard, проверка композиции, публикатор, recovery, REST-маршруты.
- Registry worker-процессов: `apps/backend/src/modules/integrations/worker-registry.ts` (allowlist исполняемых файлов, запуск без shell).
- Worker-процесс: `workers/media-worker/src/{index,protocol,tasks}.ts` — handshake, чтение и запись JSON Lines, задачи `diagnostic.demo` и manifest-only `render_scene` (создаётся реальный файл `render-manifest.json`).
- Примитивы публикации: `packages/media-core/src/{hashing,paths,filesystem,storage-path}.ts` — SHA-256 потоком, безопасные относительные пути, атомарное перемещение без перезаписи существующего файла.
- Сборка: `bootstrap/composition.ts` (сборка репозиториев, сервиса, registry и Job Manager), `bootstrap/build-app.ts` (маршруты), `bootstrap/bootstrap.ts` (старт/стоп Job Manager и startup-recovery).

### 4.1. Зарегистрированные маршруты

| Метод | Путь | Назначение |
|---|---|---|
| POST | `/api/v1/jobs` | постановка задачи (201; 200 при идемпотентном повторе) |
| GET | `/api/v1/jobs` | список задач с фильтрами по проекту и статусу |
| GET | `/api/v1/jobs/:jobId` | карточка задачи |
| GET | `/api/v1/jobs/:jobId/logs` | журнал задачи |
| GET | `/api/v1/jobs/:jobId/attempts` | попытки задачи (свежие первыми) |
| POST | `/api/v1/jobs/:jobId/cancel` | отмена задачи |

## 5. Ключевые правила

### 5.1. Постановка и идемпотентность

- Тип задачи проверяется registry: неизвестный тип — 422 `DOMAIN_VALIDATION_FAILED`, отсутствие исполнителя — 409 `RENDER_ADAPTER_UNAVAILABLE`.
- Snapshot профиля выдачи (`outputProfileSnapshot`, `outputProfileId`, `outputProfileRevision`) пишется в `jobs.input_json` в той же транзакции, что и задача.
- Повтор с тем же `(type, idempotency_key)` возвращает существующую задачу и не создаёт вторую строку.

### 5.2. Попытки и fencing

- `job_attempts.seq` (`INTEGER PRIMARY KEY AUTOINCREMENT`) — глобально монотонный токен; текущая попытка задачи — строка с максимальным `seq` **в пределах job'а** (глобальный `MAX(seq)` запрещён).
- Строка попытки создаётся со статусом `assigned` (`temp_dir` = NULL) в одной транзакции с `jobs.attempts + 1`; после успешного handshake попытка переходит в `running` с temp-каталогом, задача — в `running` с `worker_id` и `protocol_version`.
- Worker получает единственный write target — изолированный `attemptTempDir`; финальный путь `storage/renders/<job-id>/<basename>` вычисляет backend, поле назначения worker'а игнорируется.

### 5.3. Worker Protocol

- Handshake `hello` (с токеном запуска) → `hello-ack`; несовпадение версии — `accepted = false`, выход worker'а с кодом `2`, запись `WORKER_PROTOCOL_MISMATCH` в `job_logs`, `jobs.protocol_version` не заполняется.
- Неизвестный тип сообщения, нарушение схемы и неверная версия фиксируются как `WORKER_PROTOCOL_MISMATCH`; чужой `jobId`/`attemptId` — `STALE_ATTEMPT_REJECTED`; токен впереди текущего — `ATTEMPT_FENCING_VIOLATION`. Состояние задачи при отклонении не меняется.
- Heartbeat не реже 1 раза в 15 s, таймаут 60 s, окно отмены 30 s, интервал планировщика 1 s — конфигурируемые через composition options.

### 5.4. Публикация результата (ADR-047)

- Порядок проверок зафиксирован `docs/DATABASE_SCHEMA.md` §6.9.1: результат вне temp-каталога попытки и несовпадение SHA-256 → сообщение отклоняется (`ATTEMPT_NOT_PUBLISHABLE` с причиной), задача и попытка остаются `running`, worker не убивается.
- Durable-манифест публикации записывается в `job_attempts.result_manifest_json` до любого rename; право публикации захватывается условным `UPDATE ... WHERE status = 'running' AND cancel_requested_at IS NULL` — ровно один победитель; пока попытка в `publishing`, новые попытки не выделяются.
- Нарушение safe area переводит задачу в `failed` с `ADAPTATION_CHECK_FAILED`; проверку композиции выполняет backend по `payload.composition.keyObjects` (ADR-044).
- Startup-recovery: попытка в `publishing` доводится по манифесту; несовпадение checksum переносит файл в `storage/quarantine/` и переочередивает задачу; `running` без worker'а разрешается как `queued` либо `failed` с `WORKER_LOST`.

### 5.5. Отмена, retry и ресурсы

- Отмена фиксируется в БД до отправки `cancel` worker'у; HTTP-вызов ждёт терминального состояния в пределах окна отмены, на терминальной задаче идемпотентна.
- Потеря worker'а — `WORKER_LOST`, ошибка, сообщённая worker'ом, при исчерпании повторов — `RETRY_LIMIT_EXCEEDED` (исходный код в `job_logs.data_json.causeCode`).
- Resource guard (только тяжёлые типы): свободное место в storage root ≥ 2 GB и доступная память ≥ 4 GB; пороги конфигурируемы, результат пишется в `job_logs`.

## 6. Тесты

47 новых сценариев в четырёх файлах и 18 fixture-worker'ов (`tests/fixtures/workers/`):

| Файл | Сценарии |
|---|---|
| `tests/backend-jobs.test.mjs` | постановка, идемпотентность, snapshot, чтение, фильтры, отмена (TC-04-05…08, TC-10-05) |
| `tests/backend-job-worker.test.mjs` | handshake, версия протокола, heartbeat, retry, отмена, повторная попытка, потеря worker'а (TC-06-01…12) |
| `tests/backend-job-fencing.test.mjs` | уникальность попыток, монотонность токена, изоляция temp-каталога, устаревшее и постороннее сообщение, отмена (TC-14-01…08, 11) |
| `tests/backend-job-publication.test.mjs` | захват права публикации, финальный путь, durable-манифест, reconciliation, карантин, повторная доставка, попытка без temp-каталога, локальность `MAX(seq)`, safe area (TC-14-09…18, TC-15-06/07) |

Тесты выполняются против настоящего Job Manager, настоящих процессов worker'ов и реальной SQLite; тестовых обходов и фиктивных реализаций в production-коде нет.

## 7. Обязательные проверки

| Команда | Результат |
|---|---|
| `npm test` | 228/228 (было 181 на этапе 4) |
| `npm run typecheck` | 9/9 workspace |
| `npm run build` | 9/9 workspace |
| `npm run check:deps` | 11/11 |
| `npm run check:sqlite` | 17/17 |
| `npm audit` | 0 уязвимостей |

## 8. Отклонения, ограничения и открытые вопросы

### 8.1. Ограничения

- `render_scene` на этапе 5 — manifest-only адаптер: Foundation не содержит видеокодека (ADR-024, ADR-031), реальное кодирование относится к Roadmap «Animation and Render».
- Изоляция попыток проверяется на backend'е: OS-ACL и chmod не реализуются — механизм непереносим на Windows.
- `withTransaction` не использует SAVEPOINT: ошибка во вложенном вызове откатывает всю внешнюю транзакцию.

### 8.2. Вопросы, требующие решения владельца

Перенесены с этапа 4 и не блокируют результат этапа 5: этап Roadmap для экспорта проекта (часть TC-10-07); подтверждение закрытия browser-level TC-16-10…TC-16-12 на этапе 6.

## 9. Итог

Этап 5 реализован полностью: очередь задач, попытки с fencing-токеном, worker-процесс на JSON Lines, heartbeat, retry, отмена, resource guard, startup-recovery и двухфазная публикация результата. Этапы 1–4 не сломаны, 228 тестов проходят. Commit и push выполняются отдельной командой владельца.

## Приложение A. Новые файлы

- `apps/backend/src/modules/integrations/{worker-registry.ts,index.ts}`.
- `apps/backend/src/modules/jobs/`: `adaptation-check.ts`, `job-attempt-repository.ts`, `job-attempt-repository.drizzle.ts`, `job-layout.ts`, `job-log-repository.ts`, `job-log-repository.drizzle.ts`, `job-manager.ts`, `job-publisher.ts`, `job-recovery.ts`, `job-repository.ts`, `job-repository.drizzle.ts`, `job-routes.ts`, `job-service.ts`, `job-types.ts`, `resource-guard.ts`, `worker-protocol.ts`, `worker-session.ts`.
- `packages/contracts/src/{jobs.ts,worker-protocol.ts}`; `packages/media-core/src/{filesystem.ts,hashing.ts,paths.ts,storage-path.ts}`.
- `workers/media-worker/src/{protocol.ts,tasks.ts}`.
- `tests/backend-jobs.test.mjs`, `tests/backend-job-worker.test.mjs`, `tests/backend-job-fencing.test.mjs`, `tests/backend-job-publication.test.mjs`, `tests/lib/worker-fixtures.mjs`, `tests/fixtures/workers/*.mjs` (18 fixture-worker'ов и общий `worker-kit.mjs`).
- `docs/specs/archives/015-stage-5-job-manager.md`, `docs/reports/STAGE_05_REPORT.md`.

## Приложение B. Изменённые файлы

`apps/backend/package.json`, `apps/backend/tsconfig.json`, `apps/backend/src/bootstrap/{bootstrap.ts,build-app.ts,composition.ts}`, `apps/backend/src/http/error-mapper.ts`, `apps/backend/src/modules/jobs/index.ts`, `apps/backend/src/modules/jobs/{job-dependency-repository.ts,job-dependency-repository.drizzle.ts}`, `docs/ARCHITECTURE.md`, `package.json`, `package-lock.json`, `packages/contracts/src/{errors.ts,index.ts}`, `packages/media-core/src/index.ts`, `packages/shared/src/{enums.ts,index.ts}`, `tests/lib/backend-harness.mjs`, `workers/media-worker/{package.json,tsconfig.json,src/index.ts}`.

## Приложение C. Команды воспроизведения

```bash
npm ci --strict-allow-scripts
npm test
npm run typecheck
npm run build
npm run check:deps
npm run check:sqlite
npm audit
```
