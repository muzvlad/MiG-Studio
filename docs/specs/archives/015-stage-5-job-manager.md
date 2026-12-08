# Спецификация 015: Этап 5 «Job Manager и Worker Protocol»

## Цель

Реализовать Stage 5 из `docs/IMPLEMENTATION_PLAN.md` §7.7: рабочий механизм
жизненного цикла производственных задач — постановка в очередь, выделение
попытки, запуск worker-процесса, обмен по Worker Protocol, fencing, отмена,
retry, heartbeat и двухфазная публикация результата по ADR-043/ADR-047.

Этап даёт backend'у владение задачей: единственная точка записи в SQLite,
единственный write target для worker'а (изолированный temp-каталог попытки) и
проверяемая последовательность «проверки → захват права → перемещение → фиксация».

## Источники требований

- `docs/IMPLEMENTATION_PLAN.md` §4.4, §4.5, §4.8, §4.10, §7.7 (нормативные границы этапа).
- `docs/ARCHITECTURE.md` §6.2 (маршруты), §6.3 (коды ошибок), §10 (Job Manager,
  §10.5 Worker Protocol, §10.5.8 fencing), §7.6, §7.6.1 (Output Profile, адаптация).
- `docs/DATABASE_SCHEMA.md` §4.12, §4.12.1, §4.13, §4.21, §4.21.1, §6.8, §6.9.
- `docs/TEST_SPECIFICATION.md` TC-04-05…TC-04-08, TC-06-01…TC-06-12, TC-10-05,
  TC-10-08, TC-14-01…TC-14-18, TC-15-06, TC-15-07.
- `docs/TECHNICAL_DECISIONS.md` ADR-009, ADR-024, ADR-031, ADR-032, ADR-034,
  ADR-043, ADR-044, ADR-047, ADR-051, ADR-052.

## Границы задачи

Входит в работу:

- `packages/shared`: перечень типов задач (`JOB_TYPE_VALUES`) как value type.
- `packages/contracts`: DTO задач, попыток и журнала; Zod-схемы сообщений
  Worker Protocol; коды ошибок этапа 5 в едином реестре.
- `packages/media-core`: `hashFile`, `hashStream`, `resolveStoragePath`,
  `canonicalizeRelativePath`, `atomicMove`, `assertNoFollow`.
- `apps/backend/src/modules/jobs`: Job Manager — постановка, чтение, отмена,
  попытки, журнал, планировщик, worker-сессия, публикация результата, recovery.
- `apps/backend/src/modules/integrations`: минимальный registry worker-процессов
  (allowlist executable, `shell: false`, массив аргументов).
- `workers/media-worker`: реальный worker-процесс (JSON Lines), выполняющий
  `diagnostic.demo` и manifest-only render `render_scene`.
- `apps/backend/src/bootstrap`: сборка зависимостей, запуск/остановка Job Manager,
  startup-recovery.
- тесты `node:test` против собранного backend и реальной временной SQLite.

Не входит в работу:

- Asset Manager, импорт, карантин как домен, реестр операций удаления (этап 7);
- canonical workflow и утверждение версий (этап 8);
- полноценный Integration registry, lazy probing, tool diagnostics (этап 9);
- реальный видеокодек (FFmpeg/Remotion) — ADR-024/ADR-031, Roadmap «Animation and Render»;
- frontend и browser-level тесты (этапы 6, 10, 11);
- commit и push — только по отдельной команде владельца.

## Принятые решения

1. **Единый реестр кодов (ADR-051).** Все коды этапа 5 добавляются одновременно в
   `packages/contracts/src/errors.ts` и в таблицу `docs/ARCHITECTURE.md` §6.3.
   Коды отказа публикации и ошибок worker'а — машинные значения в
   `jobs.error_code` и `job_logs.data_json`.

2. **Попытка — адресуемая сущность.** `job_attempts.seq` (`INTEGER PRIMARY KEY
   AUTOINCREMENT`) — глобально монотонный fencing token и никогда не
   переиспользуется. Текущая попытка job'а — строка с максимальным `seq`
   **в пределах этого job'а**; глобальный `MAX(seq)` по базе не используется
   (TC-14-18). `jobs.attempts` равно числу строк `job_attempts` и меняется в той
   же транзакции, что и вставка попытки.

3. **Тип задачи проверяется registry при enqueue.** Реестр типов живёт в
   `modules/jobs/job-types.ts`: тип, требуемая роль профиля выдачи, признак
   тяжёлого типа, признак повторяемости. Неизвестный тип отклоняется
   `422 DOMAIN_VALIDATION_FAILED`; тип, который на этом этапе не исполняется
   (нет адаптера), — `409 RENDER_ADAPTER_UNAVAILABLE`.

4. **Snapshot профиля выдачи в `jobs.input_json` (ADR-032, §6.8).** В момент
   постановки job'а профиль читается из `output_profiles`, его значения
   копируются в `input_json` как `outputProfileSnapshot` вместе с
   `outputProfileId` и `outputProfileRevision` — в той же транзакции, что и
   вставка job. Изменение профиля после постановки не влияет на job
   (TC-04-05…TC-04-07). Отсутствие активного профиля требуемой роли блокирует
   постановку `409 OUTPUT_PROFILE_ROLE_MISSING` (TC-04-08).

5. **Идемпотентность постановки.** `idempotency_key` уникален в паре с типом
   (`uq_jobs_idempotency`). Повторный запрос с тем же ключом возвращает
   существующую задачу (HTTP 200) и не создаёт вторую строку.

6. **Единственный исполнитель — процесс worker.** Встроенный executor не
   выполняет тяжёлые типы (`render_scene`, `assemble_episode`, `export_video`),
   heavy concurrency равен 1 (критерий 9 этапа). Фактически любой исполняемый
   тип проходит через один и тот же путь: попытка → процесс worker → протокол →
   публикация. Это делает проверяемыми fencing, heartbeat, отмену и retry.

7. **Worker — отдельный процесс, JSON Lines.** Транспорт: stdin/stdout, одно
   сообщение — одна строка JSON, пустые строки игнорируются. Backend запускает
   процесс через `spawn` с `shell: false`, массивом аргументов и allowlist
   executable (`modules/integrations/worker-registry.ts`). Worker получает
   `MIG_WORKER_TOKEN`, `MIG_WORKER_PROTOCOL_VERSION`, `MIG_WORKER_JOB_ID`,
   `MIG_WORKER_JOB_TYPE`, `MIG_WORKER_ATTEMPT_ID`, `MIG_WORKER_FENCING_TOKEN`
   и `MIG_STORAGE_ROOT`; рабочим каталогом процесса является temp-каталог
   попытки. Финальный путь результата worker'у неизвестен.

8. **Handshake.** Первое сообщение worker'а — `hello` (`protocolVersion`,
   `workerId`, `attemptId`, `fencingToken`, `capabilities`, `token`). Backend
   отвечает `hello-ack`. Несовпадение версии протокола → backend отклоняет
   handshake, отправляет `hello-ack` с `accepted = false`, worker завершается с
   кодом выхода `2`; в `job_logs` пишется `WORKER_PROTOCOL_MISMATCH`, job
   переводится в `failed` (или возвращается в `queued` по retry policy),
   `jobs.protocol_version` не заполняется (TC-06-02).

9. **Валидация входящих сообщений.** Каждое сообщение worker'а проверяется
   Zod-схемой своего типа. Сообщение неизвестного типа, с чужим `jobId`, с
   неверной версией протокола, с нарушенной схемой или с несовпадающей парой
   `attemptId`/`fencingToken` логируется в `job_logs` и игнорируется — состояние
   job не меняется (TC-06-03, TC-06-04).

10. **Heartbeat, таймаут, retry.** Heartbeat ожидается не реже одного раза в
    15 s, таймаут — 60 s, окно подтверждения отмены — 30 s; значения
    конфигурируемы и не могут быть нулевыми. Потеря worker'а: если
    `attempts < max_attempts` — job возвращается в `queued` (старая попытка
    становится `superseded`, её temp-каталог удаляется), иначе job переводится в
    `failed` с `WORKER_LOST` (TC-06-05, TC-06-06). Превышение лимита при
    повторяемой ошибке worker'а — `RETRY_LIMIT_EXCEEDED`.

11. **Отмена.** `POST /jobs/:jobId/cancel` фиксирует `jobs.cancel_requested_at`
    и `job_attempts.cancel_requested_at` текущей попытки **до** отправки
    `cancel` worker'у, затем ждёт подтверждения в пределах окна отмены. Ответ
    worker'а `cancelled` переводит job в `cancelled`; отсутствие подтверждения
    приводит к принудительному завершению процесса и статусу `cancelled`
    (TC-06-07, TC-06-08). Отмена `queued` job'а выполняется сразу. Повторный
    вызов на терминальной задаче идемпотентен.

12. **Двухфазная публикация (ADR-047).** Порядок проверок Phase A зафиксирован
    `docs/DATABASE_SCHEMA.md` §6.9.1 и не переставляется: job существует →
    `attemptId` совпадает с текущей попыткой → `fencingToken` совпадает с токеном
    текущей попытки (меньше — `STALE_ATTEMPT_REJECTED`, большеше —
    `ATTEMPT_FENCING_VIOLATION`) → отмена не запрашивалась → `status = 'running'`
    (иначе `ATTEMPT_NOT_PUBLISHABLE`) → задан `temp_dir` (иначе
    `ATTEMPT_NOT_STARTED`) → job в статусе `running` (иначе
    `ATTEMPT_NOT_PUBLISHABLE`) → результаты внутри temp-каталога → SHA-256
    совпадает → предметные проверки → вычисление финальных путей →
    durable-манифест в `job_attempts.result_manifest_json` → условный
    `UPDATE ... WHERE id = ? AND status = 'running' AND cancel_requested_at IS NULL`.
    Обновление 0 строк → `ATTEMPT_NOT_PUBLISHABLE`, файлы не трогаются
    (TC-14-10). Пока попытка в `publishing`, новая попытка не выделяется и job
    не переочередивается (TC-14-11).

13. **Финальный путь вычисляет backend.** Результат публикуется в
    `storage/renders/<job-id>/`, имя файла — basename из temp-каталога, проверенный
    на отсутствие разделителей и `..`. Поле назначения в сообщении worker'а
    игнорируется (TC-14-12). Существующий файл другой попытки не перезаписывается.

14. **Отказ предметной проверки проваливает job.** Нарушение safe area
    адаптированного профиля — `422 ADAPTATION_CHECK_FAILED`: job переходит в
    `failed`, результат не публикуется, temp-каталог удаляется (TC-15-06). При
    успешной проверке `jobs.output_json` содержит snapshot профиля, раздел
    перекадрирования (`policy`) и результат проверки композиции (TC-15-07).

15. **Manifest-only render на этапе 5.** Foundation не содержит видеокодека
    (ADR-024, ADR-031). `render_scene` на этом этапе исполняет manifest-only
    адаптер: worker'ом создаётся реальный файл `render-manifest.json` с
    описанием композиции и применённой политики перекадрирования, а не видео.
    Публикуется именно этот файл; проверка композиции выполняется backend'ом
    по данным job (ADR-044). Реальное кодирование — Roadmap «Animation and Render».

16. **Startup-recovery (ADR-047).** При старте Job Manager:
    - попытка в `publishing` с заполненным манифестом доводится до публикации
      по сохранённому манифесту (TC-14-14);
    - если финальные файлы уже созданы, их SHA-256 сверяется с манифестом: при
      совпадении job завершается идемпотентно (TC-14-09), при несовпадении файл
      переносится в `storage/quarantine/` и job переочередивается (TC-14-15);
    - `running` job'ы, чей worker не пережил рестарт, разрешаются по
      heartbeat-логике: `queued` при `attempts < max_attempts`, иначе `failed` с
      `WORKER_LOST` (TC-06-11). Позднее сообщение старой попытки отклоняется с
      `STALE_ATTEMPT_REJECTED` (TC-14-08).

17. **Изоляция попыток проверяется на backend'е.** Worker получает ровно один
    путь для записи — temp-каталог своей попытки; финальные пути и пути других
    попыток ему не передаются. Backend не публикует ни один файл вне
    temp-каталога текущей попытки (TC-14-03, TC-14-04). OS-изоляция прав
    (ACL/chmod) не реализуется: она не переносима на Windows, а инвариант
    проверяется на стороне backend'а и тестом протокола.

18. **Фикстуры активных задач.** Сценарии доменного ядра (этап 4) продолжают
    создавать строки `jobs` напрямую в тестовой БД. Планировщик Job Manager
    выбирает только задачи типов из реестра, поэтому такие фикстуры (тип
    `render`) не подхватываются исполнителем.

19. **Журналирование.** Жизненный цикл задачи пишется в `job_logs`
    (append-only). Пользовательские действия (`job.created`, `job.cancelled`)
    дополнительно пишутся в `audit_logs`; системные события (потеря worker'а,
    несовпадение протокола, отклонение сообщения) остаются в `job_logs` и не
    смешиваются с действиями пользователя.

20. **Конфигурация таймаутов.** Значения heartbeat/timeout/окна отмены/интервала
    планировщика задаются при сборке композиции; значения по умолчанию — из
    `docs/ARCHITECTURE.md` §10.5.4. Тесты передавают уменьшенные значения явно.

## Новые коды ошибок

| Код | HTTP | Источник |
|---|---:|---|
| `STALE_ATTEMPT_REJECTED` | 409 | сообщение устаревшей попытки (ADR-043, §10.5.8) |
| `ATTEMPT_FENCING_VIOLATION` | 409 | подмена fencing token в протоколе (ADR-043) |
| `ATTEMPT_NOT_PUBLISHABLE` | 409 | попытка или job не в состоянии `running` (ADR-047) |
| `ATTEMPT_NOT_STARTED` | 409 | у попытки не выделен temp-каталог (ADR-047) |
| `ADAPTATION_CHECK_FAILED` | 422 | проверка композиции адаптированного кадра (ADR-044) |
| `WORKER_PROTOCOL_MISMATCH` | 409 | нарушение протокола worker'а: несовпадение версии в handshake, неизвестный тип сообщения или нарушение схемы (ADR-034) |
| `WORKER_LOST` | 409 | worker не подтвердил heartbeat и исчез (ADR-034) |
| `RETRY_LIMIT_EXCEEDED` | 409 | исчерпан лимит попыток повторяемой задачи (ADR-034) |
| `RENDER_ADAPTER_UNAVAILABLE` | 409 | для типа задачи нет исполнителя (ADR-034, §4.5 плана) |
| `RESOURCE_GUARD_FAILED` | 409 | не пройден preflight ресурсов перед тяжёлой задачей (§10.4) |

## Карта файлов

```text
apps/backend/src/
├── bootstrap/
│   ├── build-app.ts               # подключение маршрутов задач
│   ├── composition.ts             # сборка Job Manager и registry worker'ов
│   └── bootstrap.ts               # старт/стоп Job Manager, recovery
├── modules/
│   ├── integrations/
│   │   ├── worker-registry.ts     # allowlist worker-процессов
│   │   └── index.ts
│   └── jobs/
│       ├── job-types.ts           # реестр типов задач
│       ├── job-repository.ts / .drizzle.ts
│       ├── job-attempt-repository.ts / .drizzle.ts
│       ├── job-log-repository.ts / .drizzle.ts
│       ├── job-layout.ts          # temp-каталоги и финальные пути
│       ├── job-service.ts         # доменный API задач
│       ├── job-manager.ts         # планировщик, worker-сессии, retry
│       ├── job-publisher.ts       # двухфазная публикация (ADR-047)
│       ├── job-recovery.ts        # startup-recovery
│       ├── resource-guard.ts      # preflight ресурсов (§10.4)
│       ├── adaptation-check.ts    # проверка композиции (ADR-044)
│       ├── worker-protocol.ts     # разбор сообщений worker'а
│       ├── worker-session.ts      # запуск worker-процесса, JSON Lines
│       ├── job-routes.ts
│       └── index.ts
packages/contracts/src/
├── errors.ts                      # коды этапа 5
├── jobs.ts                        # DTO задач, попыток, журнала
├── worker-protocol.ts             # схемы сообщений протокола
└── index.ts
packages/media-core/src/
├── hashing.ts                     # hashFile, hashStream
├── paths.ts                       # resolveStoragePath, canonicalizeRelativePath
├── filesystem.ts                  # atomicMove, removeDirectory, assertNoFollow
├── storage-path.ts                # тип относительного пути внутри storage root
└── index.ts
packages/shared/src/
├── enums.ts                       # JOB_TYPE_VALUES
workers/media-worker/src/
├── index.ts                       # процесс worker'а
├── protocol.ts                    # чтение/запись JSON Lines
└── tasks.ts                       # diagnostic.demo, manifest-only render_scene
tests/
├── backend-jobs.test.mjs          # постановка, чтение, отмена, snapshot
├── backend-job-worker.test.mjs    # протокол, heartbeat, retry, отмена
├── backend-job-fencing.test.mjs   # попытки, fencing, изоляция temp-каталога
├── backend-job-publication.test.mjs # публикация, recovery, reconciliation
└── fixtures/
    └── workers/*.mjs              # fixture-worker'ы для негативных сценариев
```

## Порядок работы

1. Контракты и коды ошибок: `packages/shared`, `packages/contracts`, `docs/ARCHITECTURE.md` §6.3.
2. `packages/media-core`: хеширование, безопасные пути, атомарное перемещение.
3. `modules/jobs`: repositories, доменный сервис, маршруты.
4. `modules/integrations` и `workers/media-worker`: registry и процесс worker'а.
5. Job Manager: планировщик, worker-сессия, heartbeat, retry, отмена.
6. Публикация результата и startup-recovery.
7. Сборка зависимостей, маршруты, bootstrap, harness.
8. Тесты по блокам; после каждого блока — `npm test`, `npm run typecheck`,
   `npm run build`, `npm run check:deps`, `npm run check:sqlite`.
9. Отчёт владельцу без commit/push.

## Критерии приёмки

- [x] Handshake `hello`/`hello-ack` с проверкой версии протокола; несовпадение →
      код выхода `2` и запись `WORKER_PROTOCOL_MISMATCH` в `job_logs`.
- [x] Каждая попытка хранится в `job_attempts` с уникальным `attemptId` и
      глобально монотонным `seq`; текущая попытка выбирается по максимальному
      `seq` в пределах job'а.
- [x] Worker получает единственный write target — изолированный
      `attemptTempDir`; финальный путь результата worker'у неизвестен.
- [x] Backend отклоняет сообщение с несовпадающим `attemptId` или
      `fencingToken`: `STALE_ATTEMPT_REJECTED` / `ATTEMPT_FENCING_VIOLATION`;
      состояние job'а не меняется.
- [x] Публикация двухфазная: durable-манифест записывается до любого rename;
      условный `UPDATE` в `publishing` даёт ровно одного победителя; пока
      попытка в `publishing`, новые попытки не выделяются.
- [x] Повторная доставка того же `completed` отклоняется с
      `ATTEMPT_NOT_PUBLISHABLE`; попытка без `temp_dir` — `ATTEMPT_NOT_STARTED`.
- [x] Heartbeat не реже 1 раза в 15 s, таймаут 60 s; graceful cancellation
      подтверждается worker'ом, force termination переводит job в `cancelled`.
- [x] Worker не пишет в SQLite: worker-процесс не импортирует пакет базы
      данных и не получает путь к файлу БД.
- [x] Тяжёлые типы задач встроенный executor не выполняет; heavy concurrency
      равен 1.
- [x] `npm test`, `npm run typecheck`, `npm run build`, `npm run check:deps`,
      `npm run check:sqlite`, `npm audit` проходят; этапы 1–4 не сломаны.
- [x] Спецификация перенесена в `docs/specs/archives/015-stage-5-job-manager.md`.

## Факт выполнения

- Контракты: `packages/shared/src/enums.ts`, `packages/contracts/src/errors.ts`,
  `packages/contracts/src/jobs.ts`, `packages/contracts/src/worker-protocol.ts`.
- Примитивы публикации: `packages/media-core/src/{hashing,paths,filesystem,storage-path}.ts`.
- Домен задач: `apps/backend/src/modules/jobs/` (20 файлов), registry worker'ов —
  `apps/backend/src/modules/integrations/worker-registry.ts`.
- Worker-процесс: `workers/media-worker/src/{index,protocol,tasks}.ts`.
- Тесты: 47 новых сценариев в `tests/backend-jobs.test.mjs`,
  `tests/backend-job-worker.test.mjs`, `tests/backend-job-fencing.test.mjs`,
  `tests/backend-job-publication.test.mjs` и 18 fixture-worker'ов в
  `tests/fixtures/workers/`.
- Всего в репозитории 228 тестов (было 181 на этапе 4).
