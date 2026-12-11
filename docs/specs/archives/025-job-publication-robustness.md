# Спецификация 025: Надёжность планировщика и публикации результатов задач

Статус: выполнена, архивирована (10.12.2026).

Основание: код-ревью `docs/reports/CODE_REVIEW_2026-12-10.md` §3.2 (P0), §3.18
(три находки). Требования: `docs/ARCHITECTURE.md` §10 (Job Manager), §10.2,
§10.5, `docs/DATABASE_SCHEMA.md` §6.9 (публикация результата job'а), §6.9.1–§6.9.3,
ADR-034 (Worker Protocol), ADR-043 (fencing), ADR-047 (recovery), ADR-054.

## Контекст

Job Manager — единственный владелец очереди задач. Worker сообщает о завершении
сообщением `completed`, после чего backend публикует результат: проверяет
допустимость попытки по fencing-токену, сверяет checksum файлов, переносит их в
`storage/renders/<job-id>/` и фиксирует состояние задачи. Публикация — самая
рискованная точка модуля: она работает с файловой системой и БД одновременно.

### Находка 1 (P0). Необработанный reject при публикации останавливает backend

`apps/backend/src/modules/jobs/job-manager.ts:669-673`:

```ts
case 'completed': {
  const completion = this.handleCompleted(session, message.output);
  session.completion = completion;
  void completion;                       // отклонённый промис не наблюдается
  return;
}
```

`apps/backend/src/modules/jobs/job-manager.ts:962-968`:

```ts
if (session.completion !== null) {
  const completion = session.completion;
  void completion.then(() => {
    this.resolveExit(session, result);
  });                                   // обработчик отказа отсутствует
  return;
}
```

`handleCompleted` (`:874-901`) вызывает `publishAttemptResult`
(`apps/backend/src/modules/jobs/job-publisher.ts:82-123`), а тот открывает
транзакции (`:135`, `:301`, `:355`, `:401`, `:431`) и переносит файлы
(`:322`). Ошибка SQLite (`SQLITE_BUSY`, заполненный диск, ошибка записи
аудита) или файловой системы выходит из `publishAttemptResult` как исключение.

На Node 24 необработанный reject приводит к падению процесса по умолчанию:
студия останавливается в момент публикации, все активные worker'ы теряются,
пользователь видит «backend недоступен». Частично перенесённые файлы
разбирает startup-recovery (`apps/backend/src/modules/jobs/job-recovery.ts`),
но это следующий запуск, а не текущая сессия.

### Находка 2 (P2). Один сбой в тике останавливает весь тик

`apps/backend/src/modules/jobs/job-manager.ts:313-323`:

```ts
private tick(): void {
  try {
    this.pingWorkers();
    this.reapLostWorkers();
    this.startQueuedJobs();
  } catch (error: unknown) {
    this.logError({ event: 'job_manager.tick_failed' }, 'тик планировщика не выполнен');
    void error;
  }
}
```

Три независимые обязанности делят один `catch`: сбой в `pingWorkers` не даёт
проверить потерянных worker'ов, сбой в `reapLostWorkers` — запустить новые
задачи. Тик повторяется через `schedulerIntervalMs = 1000` мс (`:70`, `:203-205`),
поэтому отказ повторяется каждый секунду.

### Находка 3 (P2). `ping` отправляется чаще, чем обещает контракт

`apps/backend/src/modules/jobs/job-manager.ts:325-351` сравнивает
`now - session.lastHeartbeatAt` с `heartbeatIntervalMs` (15 000 мс, `:67`), но
не обновляет `lastHeartbeatAt` при отправке `ping`. Между последним heartbeat
worker'а и таймаутом `workerTimeoutMs` (60 000 мс, `:68`) условие выполняется
на каждом тике, то есть за интервал отправляется до 45 сообщений `ping` вместо
одного. Докстринг `:328-331` обещает «не чаще интервала heartbeat».

### Находка 4 (P2). Тихий подстанов типа задачи

`apps/backend/src/modules/jobs/job-manager.ts:751-763`:

```ts
const job = this.readJob(session.jobId);
session.session.send({
  type: 'run',
  // ...
  jobType: (job?.type ?? 'diagnostic.demo') as JobType,
```

Если задача удалена или тип не соответствует `JobType`, worker получает команду
на чужой тип задачи, а утверждение типа скрывает расхождение от компилятора.

### Находка 5 (P2, найдена при реализации). Отказ worker'а в журнале задачи роняет обработчик

`rejectHandshake` писал в `job_logs` напрямую (`appendStandaloneJobLog`). Если
задача удалена (её журнал удалён каскадом) или база занята, запись журнала
выбрасывала исключение прямо из обработчика handshake — тот же класс дефекта,
что и находка 1, только на более узком пути.

## Границы

- Публикация остаётся двухфазной: durable-манифест в `job_attempts.result_manifest_json`
  → перенос файлов → фиксация результата. Порядок и fencing-инварианты
  (`docs/DATABASE_SCHEMA.md` §6.9.1) не меняются.
- Ошибка публикации — доменный исход задачи, а не авария процесса: backend
  продолжает работать, задача получает терминальное состояние `failed` с
  понятным кодом, а остальные задачи в очереди не затрагиваются.
- Recovery остаётся страховкой для падения процесса: он не заменяет
  обработку ошибок, но продолжает работать как раньше.
- Планировщик не меняет свою частоту и не меняет модель heartbeat: значения
  `schedulerIntervalMs`, `heartbeatIntervalMs`, `workerTimeoutMs` остаются
  прежними.
- Публичные контракты API не меняются: коды ошибок задач уже есть в реестре
  (`packages/contracts/src/errors.ts:47-53`).

## Решения

### Решение 1. Публикация не выбрасывает исключение наружу

`publishAttemptResult` оборачивает всё тело в `try/catch` и возвращает новый
исход `error`:

```ts
type PublicationOutcome =
  | { readonly kind: 'published'; readonly outputJson: string }
  | { readonly kind: 'rejected'; readonly code: string; readonly reason: string }
  | { readonly kind: 'cancelled' }
  | { readonly kind: 'failed'; readonly code: string; readonly message: string }
  | { readonly kind: 'error'; readonly code: string; readonly message: string };
```

- `kind: 'error'` означает технический сбой публикации (БД, ФС, неожиданное
  исключение), а не отказ по правилам (`failed` — это отказ композиции,
  `rejected` — отказ проверок публикации).
- В `job_logs` пишется запись уровня `error` с кодом и безопасным сообщением;
  стек, SQL и абсолютные пути наружу не выходят — они остаются в серверном
  логе событием `job_publication.failed`.
- Если недоступна и запись в журнал (база занята), сбой всё равно не
  превращается в исключение: процесс backend'а продолжает работать.
- Уже начатые действия не откатываются насильно: если часть файлов перенесена,
  операция остаётся в состоянии `publishing` с durable-манифестом, и её
  разбирает recovery — это уже зафиксированное поведение
  (`docs/DATABASE_SCHEMA.md` §6.9.1).

Реализация: `apps/backend/src/modules/jobs/job-publisher.ts` — тело вынесено в
`runPublication`, обёртка пишет `job_publication.failed` и возвращает исход
`error`; `reportPublicationFailure` отдельно переживает отказ записи в журнал.
Логгер подключается через `BackendCompositionOptions.logger`
(`apps/backend/src/bootstrap/composition.ts`), иначе события тика и сбоев
публикации писать было бы некуда.

### Решение 2. Ошибка публикации переводит задачу в `failed`

`handleCompleted` обрабатывает `kind: 'error'`, а отклонённые промисы
обрабатываются обработчиками отказа — обе точки ведут в один обработчик
`handleCompletionFailure` → `handlePublicationFailure`:

- задача переводится в `failed` с кодом `RETRY_LIMIT_EXCEEDED` и кодом причины
  `INTERNAL_ERROR` (`packages/contracts/src/errors.ts:26,54`), либо возвращается
  в очередь через `requeueJob`, если попытки ещё остались;
- попытка закрывается в терминальном состоянии;
- сессия завершается, временный каталог попытки очищается
  (`cleanupTempDir`), как при других терминальных исходах;
- остальные задачи в очереди не затрагиваются: backend продолжает обслуживать
  запросы.

Обработчики отклонённых промисов добавлены в двух местах:

- `session.completion = completion; void completion;` →
  `void completion.catch((error: unknown) => this.handleCompletionFailure(session, error));`
- `void completion.then(...)` →
  `void completion.then(() => this.resolveExit(session, result), (error: unknown) => { this.handleCompletionFailure(session, error); this.resolveExit(session, result); });`

### Решение 3. Захваченное право на публикацию не отдаётся

`handlePublicationFailure` сначала проверяет, захвачено ли право публикации:
попытка в состоянии `publishing` означает, что durable-манифест уже сохранён,
а часть файлов могла быть перемещена. В этом случае:

- задача **не переочередивается** — иначе recovery потерял бы манифест, а
  перемещённые файлы остались бы без владельца;
- temp-каталог не удаляется — recovery использует его как источник
  неперемещённых файлов;
- попытка остаётся в `publishing`, задача — в `running`; публикацию доводит
  startup-recovery (`docs/DATABASE_SCHEMA.md` §6.9.1).

Тот же признак используется при исходе `rejected`: если право уже захвачено,
результат не отклоняется, а остаётся на восстановление.

### Решение 4. Тик планировщика изолирует подзадачи

`tick` разбит на три независимых блока с собственными `try/catch`:

```ts
private tick(): void {
  this.runSafely('ping_workers', () => this.pingWorkers());
  this.runSafely('reap_lost_workers', () => this.reapLostWorkers());
  this.runSafely('start_queued_jobs', () => this.startQueuedJobs());
}
```

`runSafely` пишет в лог событие `job_manager.tick_step_failed` с именем
подзадачи и текстом ошибки. Логика тиков не меняется: частота, порядок вызовов и
условия внутри каждой подзадачи остаются прежними.

### Решение 5. Частота `ping` ограничена интервалом heartbeat

В `ActiveSession` добавлено поле `lastPingAt: number`, инициализируемое нулём.
Условие отправки учитывает обе отметки:

```ts
const lastActivity = Math.max(session.lastHeartbeatAt, session.lastPingAt);
if (now - lastActivity < this.timeouts.heartbeatIntervalMs) {
  continue;
}
session.lastPingAt = now;
```

Ответ worker'а на `ping` приходит как `heartbeat` и обновляет
`lastHeartbeatAt`, поэтому живой worker не попадает в таймаут.

### Решение 6. Тип задачи не подставляется молча

В `handleHello`:

- если задача не найдена — handshake отклоняется с кодом
  `ATTEMPT_NOT_PUBLISHABLE`, worker завершается, попытка переводится в
  `failed`;
- если `job.type` не входит в `JOB_TYPE_VALUES` — handshake отклоняется с
  кодом `WORKER_PROTOCOL_MISMATCH`;
- утверждение типа `as JobType` удалено: значение приводится проверкой
  `isJobType` (сверка с `JOB_TYPE_VALUES`), а не подавлением типа.

Значение `'diagnostic.demo'` как fallback больше не используется.

### Решение 7. Сбой обработки сообщения worker'а не останавливает backend

Обработка входящей строки (`handleLine`) обёрнута в `try/catch`: сбой
фиксируется событием `job_manager.message_failed` в серверном логе и записью
уровня `error` в журнал задачи, а сессия worker'а продолжает работу. Запись в
журнал задачи выполняется через `logJobEntrySafely` — она не бросает
исключение, потому что журнал может быть недоступен (задача удалена каскадом,
база занята).

## Проверки

- `tests/job-publication-failure.test.mjs` (новый):
  - сбой захвата права публикации возвращает исход `error` с кодом
    `INTERNAL_ERROR`, попытка остаётся в `running`, в `job_logs` есть запись
    об ошибке;
  - сбой публикации не роняет backend: задача переходит в `failed` с
    `RETRY_LIMIT_EXCEEDED` и кодом причины `INTERNAL_ERROR`, `unhandledRejection`
    не возникает, следующий HTTP-запрос обрабатывается штатно;
  - при свободных попытках задача возвращается в очередь и выполняется повторно
    (`attempts = 2`, первая попытка `superseded`, вторая `succeeded`);
  - сбой после захвата права публикации оставляет попытку в `publishing` с
    манифестом, файл результата не теряется, а startup-recovery доводит
    публикацию после перезапуска.
- `tests/job-scheduler-isolation.test.mjs` (новый): сбой в `pingWorkers` не
  мешает `reapLostWorkers` и `startQueuedJobs` в том же тике — задача
  переочередивается и получает вторую попытку; в лог пишется событие
  `job_manager.tick_step_failed` с `step = 'ping_workers'`, а планировщик
  продолжает работать.
- `tests/job-heartbeat-ping-rate.test.mjs` (новый): молчащему worker'у за
  интервал heartbeat отправляется не больше одного `ping`, а не одно
  сообщение за тик (проверяется и общее число, и интервал между соседними
  ping'ами).
- `tests/job-handshake-type.test.mjs` (новый): handshake для удалённой задачи
  отклоняется с `ATTEMPT_NOT_PUBLISHABLE`, для типа вне `JOB_TYPE_VALUES` — с
  `WORKER_PROTOCOL_MISMATCH`; worker получает `hello-ack` с `accepted: false`;
  тип задачи в команде `run` совпадает с типом в БД.
- Новые fixture-worker'ы: `tests/fixtures/workers/ping-count-worker.mjs`,
  `tests/fixtures/workers/delayed-hello-worker.mjs`,
  `tests/fixtures/workers/run-type-dump-worker.mjs`; каркас
  `tests/fixtures/workers/worker-kit.mjs` получил отложенный handshake
  (`helloGate`) и вызов `onHelloAck` до завершения процесса.
- Регрессия: `npm test` — 349 тестов (348 pass, 1 skipped), `npm run typecheck`
  — 9/9, `npm run check:deps` — 11/11, `npm run build` — 9/9.

## Ограничения

- Технический сбой публикации после частичного переноса файлов по-прежнему
  разбирается при следующем запуске backend: изменить это без переработки
  двухфазной модели нельзя, а модель менять нельзя.
- Новая ветка `kind: 'error'` в `PublicationOutcome` — внутренний тип
  `job-publisher`, публичные контракты API не меняются.
- Тесты на падение процесса ограничены рамками процесса тестов: отдельный
  e2e-сценарий «worker завершился во время публикации» проверяет поведение
  через API, а не через kill процесса.
- Логгер публикатора опционален (`JobPublisherOptions.logger`): модульные
  тесты подставляют тестовый, а composition root — серверный.

## Открытые вопросы

1. ~~Сколько попыток публикации должно быть у задачи с `maxAttempts = 1`?~~
   Решено реализацией: действует общая retry policy. При исчерпанных
   попытках задача переходит в `failed` с `RETRY_LIMIT_EXCEEDED` и кодом
   причины `INTERNAL_ERROR`; при свободных — возвращается в очередь.
2. ~~Нужен ли пользователю видимый статус «публикация не завершена» в интерфейсе
   задачи, если recovery разбирает её только при следующем старте?~~ Остаётся
   открытым: в текущем срезе задача остаётся в `running` с попыткой в
   `publishing`, и интерфейс не показывает отдельного статуса «публикация не
   завершена». Требуется решение владельца о представлении этого состояния.
