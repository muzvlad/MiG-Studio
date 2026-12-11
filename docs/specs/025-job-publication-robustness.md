# Спецификация 025: Надёжность планировщика и публикации результатов задач

Статус: к выполнению (10.12.2026).

Основание: код-ревью `docs/reports/CODE_REVIEW_2026-12-10.md` §3.2 (P0), §3.18
(три находки). Требования: `docs/ARCHITECTURE.md` §10 (Job Manager), §10.2,
§10.5, `docs/DATABASE_SCHEMA.md` §6.9 (публикация результата job'а), §6.9.1–§6.9.3,
ADR-043 (fencing), ADR-047 (recovery).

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

## Границы

- Публикация остаётся двухфазной: durable-манифест в `job_attempts.result_manifest_json`
  → перенос файлов → фиксирование результата. Порядок и fencing-инварианты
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
  стек, SQL и абсолютные пути наружу не выходят.
- Уже начатые действия не откатываются насильно: если часть файлов перенесена,
  операция остаётся в состоянии `publishing` с durable-манифестом, и её
  разбирает recovery — это уже зафиксированное поведение
  (`docs/DATABASE_SCHEMA.md` §6.9.1).

### Решение 2. Ошибка публикации переводит задачу в `failed`

`handleCompleted` (`:874-901`) обрабатывает `kind: 'error'`:

- задача переводится в `failed` с кодом `INTERNAL_ERROR`
  (`packages/contracts/src/errors.ts:26`) и сообщением без внутренних деталей;
- попытка закрывается в терминальном состоянии;
- сессия завершается, временный каталог попытки очищается
  (`cleanupTempDir`), как при других терминальных исходах (`:889-890`);
- при наличии свободных попыток действует общая retry-политика: задача
  возвращается в очередь через `requeueJob` (`:1044-1069`), иначе — `failed`
  с `RETRY_LIMIT_EXCEEDED`.

Обработчики отклонённых промисов добавляются в двух местах:

- `session.completion = completion; void completion;` (`:670-672`) →
  `void completion.catch((error: unknown) => this.handleCompletionFailure(session, error));`
- `void completion.then(...)` (`:962-968`) →
  `void completion.then(() => this.resolveExit(session, result), (error: unknown) => { this.handleCompletionFailure(session, error); this.resolveExit(session, result); });`

`handleCompletionFailure` — единая точка: логирование, перевод задачи в
`failed`, завершение сессии. Она вызывается и из обработчика отказа, и из
`catch` в `handleCompleted`, чтобы поведение не расходилось.

### Решение 3. Тик планировщика изолирует подзадачи

`tick` (`:313-323`) разбивается на три независимых блока с собственными
`try/catch`:

```ts
private tick(): void {
  this.runSafely('ping_workers', () => this.pingWorkers());
  this.runSafely('reap_lost_workers', () => this.reapLostWorkers());
  this.runSafely('start_queued_jobs', () => this.startQueuedJobs());
}
```

`runSafely` пишет в лог событие с именем подзадачи и текстом ошибки. Логика
тиков не меняется: частота, порядок вызовов и условия внутри каждой подзадачи
остаются прежними.

### Решение 4. Частота `ping` ограничена интервалом heartbeat

В `ActiveSession` (`:123-144`) добавляется поле `lastPingAt: number`, инициализируемое нулём. Условие отправки (`:339`) учитывает оба отметчика:

```ts
const lastActivity = Math.max(session.lastHeartbeatAt, session.lastPingAt);
if (now - lastActivity < this.timeouts.heartbeatIntervalMs) {
  continue;
}
session.lastPingAt = now;
```

Ответ worker'а на `ping` приходит как `heartbeat` и обновляет
`lastHeartbeatAt` (`:740`), поэтому живой worker не попадает в таймаут.

### Решение 5. Тип задачи не подставляется молча

В `handleHello` (`:751-763`):

- если задача не найдена — handshake отклоняется с кодом
  `ATTEMPT_NOT_PUBLISHABLE` (`:767-794`), worker завершается, попытка
  переводится в `failed`;
- если `job.type` не входит в `JOB_TYPE_VALUES` — handshake отклоняется с
  кодом `WORKER_PROTOCOL_MISMATCH`;
- утверждение типа `as JobType` удаляется: значение приводится проверкой
  `toApiErrorCode`/`JOB_TYPE_VALUES`, а не подавлением типа.

Значение `'diagnostic.demo'` как fallback больше не используется.

## Проверки

- `tests/job-publication-failure.test.mjs` (новый):
  - ошибка записи в БД во время публикации не приводит к падению процесса:
    задача получает `failed`, в `job_logs` есть запись об ошибке, backend
    продолжает обслуживать следующий запрос;
  - `unhandledRejection` не возникает: тест навешивает обработчик
    `process.on('unhandledRejection')` и проверяет, что он не сработал;
  - при свободных попытках задача возвращается в очередь, при исчерпанных —
    `failed` с `RETRY_LIMIT_EXCEEDED`.
- `tests/job-scheduler-isolation.test.mjs` (новый): сбой в `pingWorkers` не
  мешает `reapLostWorkers` и `startQueuedJobs` в том же тике; в лог пишется
  событие с именем упавшей подзадачи.
- `tests/job-heartbeat-ping-rate.test.mjs` (новый): при молчащем worker'е за
  интервал heartbeat отправляется ровно одно сообщение `ping`, а не одно в
  секунду.
- `tests/job-handshake-type.test.mjs` (новый): handshake для удалённой задачи
  отклоняется, worker получает `hello-ack` с `accepted: false`; тип задачи
  `run` совпадает с типом в БД.
- Регрессия: `npm test` (backend), `npm run typecheck`, `npm run check:deps`.

## Ограничения

- Технический сбой публикации после частичного переноса файлов по-прежнему
  разбирается при следующем запуске backend: изменить это без переработки
  двухфазной модели нельзя, а модель менять нельзя.
- Новая ветка `kind: 'error'` в `PublicationOutcome` — внутренний тип
  `job-publisher`, публичные контракты API не меняются.
- Тесты на падение процесса ограничены рамками процесса тестов: отдельный
  e2e-сценарий «worker завершился во время публикации» проверяет поведение
  через API, а не через kill процесса.

## Открытые вопросы

1. Сколько попыток публикации должно быть у задачи с `maxAttempts = 1`:
    текущая политика запрещает повтор, и после сбоя публикации пользователь
    запускает новую задачу вручную. Это оставляет результат в карантине
    публикации до следующего запуска.
2. Нужен ли пользователю видимый статус «публикация не завершена» в интерфейсе
    задачи, если recovery разбирает её только при следующем старте.
