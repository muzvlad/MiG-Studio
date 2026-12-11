# Код-ревью M&G Studio — 10.12.2026

Ревью всей кодовой базы после этапа 12 (первый реальный MP4-рендер) и с учётом
незакоммиченного этапа 13 (`start.bat`, `scripts/start.mjs`).

Задача ревью: корректность кода, корректность логики, мёртвый код и мусор,
возможности улучшения и оптимизации, итоговый вердикт.

---

## 1. Объём и методика

Прочитано целиком или по существу:

- `apps/backend`: bootstrap/composition, config, build-app, http-слой
  (perimeter, error-mapper, domain-input, file-response, static-assets),
  jobs (manager, service, publisher, recovery, protocol, session, resource-guard,
  layout, adaptation-check, routes, репозитории), production (service,
  render-snapshot, voice-generation), deletion (service, roots, storage-diagnostics,
  repositories, handlers), characters/canonical, episodes/scenes, projects,
  assets, dashboard, integrations;
- `packages`: contracts, shared, database (схемы, транзакции, подключение,
  миграции, backup), media-core (paths, filesystem, manifest, hashing);
- `workers/media-worker`, `workers/python-worker`;
- `apps/frontend`: client, errors, use-resource, studio store, EpisodePage,
  SceneComposer, SettingsPage, CanonicalPage, JobPage;
- `scripts/*`, `tests/*` (выборочно, по релевантным сценариям), документация
  `docs/ARCHITECTURE.md`, `docs/DATABASE_SCHEMA.md`, `docs/TECHNICAL_DECISIONS.md`,
  `memory/*`.

Автоматические проверки в этой сессии:

| Проверка | Результат |
|---|---|
| `npm run typecheck` | 9/9 workspace, PASS |
| `npm test` | 322 pass, 0 fail, 1 skipped |
| `npm test --workspace @mig-studio/frontend` | 17/17 pass |
| `npm run check:deps` | 11/11 PASS |
| `npm audit` | 0 vulnerabilities |

Статические зачистки (grep по `.ts`, `.vue`, `.mjs`):

- `any` — нет;
- `TODO / FIXME / HACK / XXX` — нет;
- `@ts-ignore / @ts-expect-error / eslint-disable` — нет;
- `console.log / console.debug` в прикладном коде — нет.

Вывод по гигиене: код чистый, мёртвого кода почти нет, мусор локализован в
нескольких конкретных местах (см. 5.5).

---

## 2. Вердикт

**Качество: высокое для проекта такого масштаба.** Архитектурные границы
соблюдаются не на словах: контракты — единственный источник форм запроса и
ответа, ошибки — единый реестр, backend — единственный писатель SQLite,
worker не знает финальных путей, renderer изолирован, зависимости проверяются
скриптом. Документация и код совпадают по ключевым инвариантам, тесты закрывают
доменные правила, а не только happy path.

**Риски: не в архитектуре, а в отдельных реализациях.** Найдены два дефекта,
которые могут привести к потере данных или остановке студии, и группа
«синхронный вызов в request path», из-за которой интерфейс замирает на секунды
и десятки секунд при проверке внешних инструментов. Это ровно тот класс
проблем, который не видно на тестах и который проявляется в реальной работе
на Windows с антивирусом, заблокированным файлом или большим storage.

**Вердикт: пригодно к локальной эксплуатации, но не «поставил и забыл».**
Перед выдачей владельцу (гейт этапа 13) нужно закрыть P0, желательно P1.
P2 можно вынести в отдельный технический этап.

---

## 3. Находки

Severity: **P0** — потеря данных/остановка; **P1** — заметный дефект поведения
или производительности; **P2** — неправильное поведение в редком сценарии,
деградация на объёме; **P3/NIT** — косметика и запах.

### 3.1. P0-1. Откат удаления уничтожает файлы, которые не удалось вернуть

`apps/backend/src/modules/deletion/deletion-service.ts:331-371`

```ts
function rollback(operationId: string): readonly string[] {
  // ... файл не удалось вернуть -> stuck.push(row.relativePath)
  return stuck;
}

function abortOperation(operationId, projectId, errorCode): void {
  const stuck = rollback(operationId);
  removeQuarantineDirectory(operationId);        // rm -rf по всему карантину
  // ...
  ...rollbackBlockedPaths: stuck
}
```

`removeQuarantineDirectory` вызывает `removeDirectory` из
`packages/media-core/src/filesystem.ts`, а это
`rmSync(directory, { recursive: true, force: true })`.

Сценарий: перенос в карантин сорвался на одном файле (например, исходный путь
занят посторонним файлом или `rename` вернул `EPERM`/`EEXIST` не из-за блокировки).
`moveAndVerify` возвращает ошибку, вызывается `abortOperation`, `rollback`
возвращает ранее перемещённые файлы, но «застрявшие» остаются в карантине —
и немедленно удаляются вместе с каталогом. Документация `rollback` прямо
обещает обратное: «он остаётся в карантине, а факт фиксируется в журнале».
Затем строка операции удаляется из `deletion_operations`, то есть следов
исходного файла не остаётся вообще.

Почему это критично: это единственный путь в системе, где байты уничтожаются
без явного решения пользователя. Весь остальной workflow построен на
противоположном инварианте (карантин, журнал, восстановление).

Как исправить:

- `abortOperation` не должен удалять каталог карантина, если `stuck.length > 0`;
- операцию не удалять, а переводить в терминальное `aborted` с сохранением
  манифеста и `rollbackBlockedPaths` (иначе журнал «Удаление отменено, файлы
  возвращены на место» врёт);
- удалять карантин разрешено только при `stuck.length === 0` и после успешной
  записи аудита;
- добавить регрессионный тест: «откат с занятым исходным путём оставляет файл
  в карантине и запись в журнале» (сейчас такого теста нет, есть только
  recovery-тест TC-09-06).

Оценка: 0.5–1 день с тестом. Приоритет — до любого показа владельцу.

### 3.2. P0-2. Необработанный reject при публикации результата останавливает backend

`apps/backend/src/modules/jobs/job-manager.ts:669-673, 949-971`

```ts
const completion = this.handleCompleted(session, message.output);
session.completion = completion;
void completion;                       // нет .catch
...
void completion.then(() => {           // нет .catch
  this.resolveExit(session, result);
});
```

`handleCompleted` (`job-manager.ts:874-901`) вызывает `publishAttemptResult`,
а `job-publisher.ts:301, 355` открывает транзакции и делает `atomicMove` без
внешнего `try/catch`. Любая ошибка SQLite (`SQLITE_BUSY` после 5 с, диск заполнен,
ошибка записи аудита) или файловой системы пробрасывается наружу.

На Node 24 необработанный reject — это падение процесса по умолчанию.
Последствия: студия останавливается в момент публикации, все остальные задачи
теряют worker'ов, пользователь видит «backend недоступен». После рестарта
операция восстановится (есть durable manifest), но это не оправдание.

Дополнительно: при падении между `atomicMove` и `jobs.complete` часть файлов
уже в `renders/`, а job/attempt остаются в `publishing`. Recovery это разбирает,
но только при следующем запуске.

Как исправить:

- обернуть `handleCompleted` в `try/catch`: любое исключение → `failJob(jobId,
  attemptId, 'INTERNAL_ERROR', ...)` + запись в журнал, `finishSession`;
- на `handleExit` использовать `completion.then(..., ...)` или `.catch`;
- в `publishAttemptResult` добавить внешний `try/catch`, который возвращает
  `PublicationOutcome` вместо throw: публикация — это доменный исход, а не
  авария процесса;
- добавить тест «ошибка БД во время публикации не роняет менеджер и переводит
  задачу в failed».

Оценка: 0.5–1 день.

### 3.3. P1-1. `ffprobe` через `spawnSync` внутри транзакции и в request path

`apps/backend/src/modules/production/production-service.ts:565-604`,
`apps/backend/src/modules/production/render-snapshot.ts`

`renderScene` собирает снимок внутри `withTransaction` (правильно — снимок
атомарен), но `buildRenderSnapshot` для каждой реплики без WAV-длительности
вызывает `measureAudioDurationMs` → `spawnSync('ffprobe', ..., timeout 30s)`.
Это:

- блокирует event loop на всё время probing'а (HTTP, планировщик задач,
  heartbeat других worker'ов обрабатываются в том же процессе);
- держит открытую транзакцию SQLite, пока внешний процесс отвечает;
- на сцене с 20 репликами даёт 20 последовательных spawn'ов.

Для локальной студии это выглядит как «нажал Рендер — интерфейс завис».
Аналогично `isFfmpegAvailable()` (`production-service.ts:665+`) делает
`spawnSync('ffmpeg', ['-version'], timeout 10s)` прямо в `renderScene` и в
`GET /production/engines`; частично спасает TTL-кэш в 60 с, но первый вызов
после старта (или после установки FFmpeg) блокирует процесс, а установка
инструмента в течение сессии кэшем не замечается.

Как исправить:

- длительности аудио измерять один раз при импорте/генерации и хранить в
  метаданных ассета, а не при каждом рендере;
- если измерение всё же нужно, вынести его из транзакции и из синхронного
  метода: сделать `renderScene` асинхронным, собрать снимок в транзакции
  только на чтение, а внешние проверки выполнить до неё;
- `isFfmpegAvailable` вызывать при старте и по кнопке «Обновить», а не в
  request path; результат кэшировать с явной инвалидацией.

Оценка: 1–2 дня (аккуратно из-за сигнатуры сервиса и тестов).

### 3.4. P1-2. Проверка интеграций блокирует сервер до 25 секунд

`apps/backend/src/modules/integrations/integration-service.ts:203-270`

`probeExecutable` использует `spawnSync` с таймаутом 5000 мс (плюс повтор с
`fallbackArgs`), а `probeOne` вызывается последовательно для ffmpeg, piper,
opentoonz, comfyui и remotion. `POST /integrations/status/refresh` без списка
ключей может держать event loop до ~25–50 с. Для пользователя это «страница не
открывается», для планировщика — пропущенные тики. `GET /dashboard` проб не
делает, но вызывает `tools.list()` → `ensureDefaults()` и пишет в БД (см.
P2-4).

Как исправить: `spawn` + `Promise.allSettled` с общим дедлайном; запись
статусов в БД по завершении; в request path возвращать последний известный
статус и флаг `stale`. Это же снимает необходимость в `ensureDefaults` при
чтении.

### 3.5. P1-3. Манифест падает с `INTERNAL_ERROR`, если файл исчез

`packages/media-core/src/manifest.ts:79, 96`

```ts
const rootStats = lstatSync(rootAbsolute);   // ENOENT -> throw
...
const stats = lstatSync(fileAbsolute);       // ENOENT -> throw
```

Вызывающий код рассчитывает на другое поведение:
`deletion-service.ts:941-946` возвращает `FILE_ALREADY_MISSING` для пустого
манифеста, а `quarantineOrphanFiles` (`deletion-service.ts:1113-1116`) прямо
комментирует: «Файл исчез между проверкой и переносом: операция не нужна».
Но до этого `buildDeletionManifest` бросает сырой `ENOENT`, который
`error-mapper` превращает в `INTERNAL_ERROR` 500.

Сценарий реалистичен: пользователь удаляет файл из проводника, антивирус
карантинит его, параллельный orphan-scan успел перенести файл. Вместо
понятного `409 FILE_ALREADY_MISSING` пользователь получает «внутренняя ошибка».

Как исправить: в `onlyFiles`-режиме проверять существование
(`existsSync`/`try lstat`), пропускать отсутствующие файлы (не добавлять в
`skippedSpecialEntries`); для корня — отдельная ошибка
`InvalidManifestRootError` уже есть, её нужно использовать вместо сырого
`ENOENT`. Добавить тест на «файл исчез между preflight и манифестом».

### 3.6. P1-4 снят при повторной проверке: `.part` удаляется в `finally`

Первичная редакция ревью утверждала, что ветка дубликата
(`asset-import-service.ts:230-242`) возвращает результат до удаления
временного файла. Повторное чтение всего метода `importSingleFile`
(`:176-331`) показало обратное: ветка записи обёрнута в `try`, а в
`:328-330` стоит `finally { rmSync(tempPath, { force: true }) }`. `return`
из ветки дубликата также проходит через `finally`, поэтому временный файл
удаляется всегда.

Снят и второй довод: `batchBytes += imported.sizeBytes` для дубликата
учитывает размер уже существующего файла, но лимит пакета (`maxBatchBytes`)
описывает объём загруженных данных, а не прирост storage. Поведение
корректно.

Пункт исключён из плана работ. Это не отменяет наблюдение, что
`storage/temp/assets` не входит в диагностику orphan'ов: для временных
файлов это осознанное решение, но каталог стоит упомянуть в документации
по обслуживанию storage.

### 3.7. P2-1. Кэши движков озвучки не инвалидируются

`apps/backend/src/modules/production/voice-generation.ts:86-88, 124-176`

`statusCache`, `pythonCommandCache`, `piperPackageCache` живут до перезапуска
процесса. Пользователь устанавливает Piper, нажимает «Обновить» в настройках —
`GET /production/engines` продолжает отвечать «piper_not_found», пока студия
не перезапустится. Это прямо противоречит сценарию «поставил инструмент и
продолжил работу», который заложен в документации этапа.

Как исправить: `refresh()` на сервисе, вызываемый из `POST
/integrations/status/refresh` и из настроек; TTL (например, 30 с) для
`statusCache`.

### 3.8. P2-2. Тихий откат на SAPI вместо выбранной модели

`voice-generation.ts:192-207`, `packages/contracts/src/production.ts:138-146`

Если пользователь выбрал voice-модель (Piper недоступен), `selectProvider`
молча возвращает `sapi`, и реплика озвучивается системным голосом. В ответе
есть `provider`, но фронтенд его нигде не показывает (`SceneComposer.vue`
выводит только список движков). Для детского мультсериала подмена голоса
персонажа — это не «деградация», а брак.

Как исправить: при `modelPath !== null` и недоступном Piper — отказ
`TTS_ENGINE_UNAVAILABLE` с причиной, а не fallback; либо явное подтверждение
в UI («Piper недоступен, озвучить системным голосом?»).

### 3.9. P2-3. Пользователь не может выйти из состояний `deleting` и `restoring`

`deletion-service.ts:606-707, 795-906`

`purgeOperation` при ошибке оставляет операцию в `deleting`, `restore` — в
`restoring`. Повторный вызов из UI получает `409 QUARANTINE_STATE_CHANGED`,
потому что переход разрешён только из `metadata_deleted`. Разрешает ситуацию
только перезапуск backend (recovery). В локальной студии это выглядит как
«кнопка больше не работает».

Как исправить: разрешить повторный вход в `deleting`/`restoring` для той же
операции (idempotent resume), либо добавить действие «Повторить очистку»,
которое переводит состояние в исходное при отсутствии активного исполнителя.

### 3.10. P2-4. Чтение дашборда пишет в БД

`integration-service.ts` (`list()` → `ensureDefaults()`), `dashboard-service.ts:89, 143`

`GET /dashboard` документирован как чтение, но `ensureDefaults` делает INSERT
недостающих строк `integrations`. На локальной SQLite это дешёво, но нарушает
принцип «GET не меняет состояние» и мешает будущему read-only режиму/бэкапу
«на лету».

Как исправить: seed интеграций в миграции/`db:seed`/`setup`, а `list()`
только читает.

### 3.11. P2-5. `moveAndVerify` перечитывает манифест на каждой строке

`deletion-service.ts:519-527`

```ts
for (const row of rows) {
  const current = manifestRows(operationId).find((entry) => entry.id === row.id);
```

На `n` файлов это `n` транзакций и `n` полных чтений таблицы — O(n²). Для
эпизода с сотнями кадров удаление превращается в тысячи запросов.

Как исправить: прочитать манифест один раз после цикла перемещений, сверять
по Map; обновления `moveState` батчить.

### 3.12. P2-6. `GET /jobs?limit=N` читает всю таблицу

`apps/backend/src/modules/jobs/job-repository.drizzle.ts:47-54`

```ts
const rows = query.all();
return filter.limit === undefined ? rows : rows.slice(0, filter.limit);
```

Лимит применяется в JS. Таблица `jobs` растёт с каждым рендером и озвучкой;
`GET /jobs?limit=N` и дашборд (`RECENT_JOBS_LIMIT`) каждый раз читают всю
таблицу с сортировкой, чтобы отдать несколько строк. Нужен `.limit(...)` в SQL
(и `.offset` при необходимости).

### 3.13. P2-7. Диагностика storage синхронно обходит всё дерево

`storage-diagnostics.ts:94-122`, `storage-diagnostics-routes.ts:26-33`

`GET /diagnostics/storage` вызывает `scan()` → `listStorageFiles` (рекурсивный
`readdirSync` + `lstatSync` на каждый файл) прямо в обработчике. На архиве с
десятками тысяч файлов это блокировка event loop на секунды; при параллельном
удалении `lstatSync` может бросить `ENOENT`.

Как исправить: асинхронный обход (`fs.promises`), обработка исчезнувших файлов,
кеш результата с TTL и фоновая перепроверка.

### 3.14. P2-8. N+1 при чтении канонических материалов

`apps/backend/src/modules/characters/canonical-service.ts:141-180, 265-272`

`buildResponse` для каждого материала делает `listVersionsByAsset` и
`findIdByCanonicalVersion` на версию, `readCharacterName` — отдельный запрос.
На проекте с 20 персонажами и 10 версиями это ~200 запросов на один
`GET /canonical-assets`. SQLite терпит, но это лишняя работа и лишние
транзакции.

Как исправить: один запрос версий по `canonical_asset_id IN (...)` и один
запрос персонажей, сборка ответа в памяти.

### 3.15. P2-9. Загрузка файлов в UI без отмены и прогресса

`apps/frontend/src/shared/api/client.ts:366-419`

`uploadAssets` не принимает `AbortSignal` и не сообщает прогресс. При лимитах
импорта по умолчанию (1 ГБ на файл, 5 ГБ на пакет,
`apps/backend/src/modules/assets/import-limits-repository.ts:17, 20`) и медленном
диске пользователь не может отменить импорт и не видит, что происходит.
Остальные запросы отменяемы через `useResource`, а самая тяжёлая операция — нет.

Как исправить: `AbortSignal` в `uploadAssets`, `XMLHttpRequest.upload.onprogress`
или `ReadableStream` с прогрессом, отображение в `AssetsPage`.

### 3.16. P2-10. `episode-service.update` валидирует профили всегда

`apps/backend/src/modules/episodes/episode-service.ts:185-188`

```ts
const primaryProfileRole = input.primaryProfileRole ?? episode.primaryProfileRole;
requireActiveProfile(...primaryProfileRole);
requireActiveProfile(...secondaryProfileRole);
```

Если профиль роли был архивирован, любое редактирование эпизода (например,
названия) отклоняется `OUTPUT_PROFILE_ROLE_MISSING` — даже если роли не
меняются. При этом `output-profile-service.archive` (`:294-323`) разрешает
архивировать активный профиль, не проверяя, ссылаются ли на него эпизоды.

Как исправить: валидировать роль только когда она передана и изменилась;
в `archive` либо запрещать архивацию используемого профиля, либо разрешать
и оставлять эпизод в явно помеченном состоянии «профиль отсутствует».

### 3.17. P2-11. Ответ `PATCH /scenes/:id` расходится с БД

`apps/backend/src/modules/episodes/scene-service.ts:219-265`

В БД сохраняется `mergeSceneMetadata(scene.metadataJson, input.metadata)`, а в
ответе возвращается `metadata: input.metadata`. Уточнение после повторной
проверки: пользовательские метаданные **заменяются целиком** — это
задокументированное поведение (`scene-service.ts:580-584`). Расхождение уже:
зарезервированный ключ `composition` при слиянии сохраняется
(`scene-service.ts:590-594`), а в ответе его нет, потому что ответ собирается
из `input.metadata`. Клиент, который применит ответ как состояние сцены,
потеряет постановку в локальном состоянии.

Как исправить: вернуть ответ из фактически записанного значения (повторное
чтение или reuse результата слияния). Там же `changedFields` считает поля
изменёнными по факту передачи, а не по различию значений — аудит шумит.

### 3.18. P3 и NIT

- `deletion-service.ts:986-991`: проверка свободного места требует
  `totalBytes` свободно, хотя `rename` в пределах тома места не требует;
  при заполненном диске удаление блокируется ровно тогда, когда оно нужно.
  Оставить резерв только для случая разных томов (`EXDEV`), а для `rename`
  проверять лишь `spaceReserve`.
- `deletion-service.ts:1057-1085`: `cleanup()` без id прерывает пакет
  на первой ошибке; `quarantineOrphanFiles` (`:1096-1130`) бросает посреди
  списка, оставляя предыдущие операции выполненными, а следующую — нет.
  Нужен отчёт «обработано / пропущено / ошибки» вместо fail-fast.
- `job-manager.ts:332-351`: `pingWorkers` сравнивает с `lastHeartbeatAt`, а не
  с временем последнего ping, поэтому после 15 с тишины отправляет `ping`
  каждый тик (1 с) — до ~45 сообщений до таймаута. Докстринг обещает
  «не чаще интервала heartbeat». Нужно поле `lastPingAt`.
- `job-manager.ts:314-323`: `tick()` ловит все ошибки общим `catch`; одна
  упавшая задача прекращает запуск остальных в этом тике. Разделить
  `pingWorkers`, `reapLostWorkers`, `startQueuedJobs` на независимые
  try/catch.
- `job-manager.ts:756`: `(job?.type ?? 'diagnostic.demo') as JobType` — тихий
  fallback на чужой тип задачи плюс утверждение типа. Лучше явная ошибка
  протокола.
- `integration-service.ts:217-219`: мёртвая ветка `if (ENOENT && fallbackArgs)
  { /* no-op */ }`; следующий `if` делает то же самое. Удалить.
- `integration-service.ts:101-104`: `probeOne` перечитывает `tool_paths` на
  каждый ключ; при последовательной проверке это лишние транзакции.
- `production-settings-service.ts:158-160`: `PATCH` с теми же
  `masterWidth`/`masterHeight` отклоняется `MASTER_FORMAT_IMMUTABLE`;
  идемпотентный PATCH с полным объектом невозможен.
- `scene-service.ts:115-125`: `listByEpisode`/`get` не проверяют
  `requireActiveProject`, в отличие от canonical и profiles — несогласованная
  политика чтения архивного проекта.
- `asset-import-service.ts:200-204`: при ошибке `output.destroy()` и сразу
  `rmSync` на Windows может дать `EPERM/EBUSY`, пока поток не закрылся, и
  замаскировать исходную ошибку. Нужен `await finished(stream)` перед
  удалением.
- `asset-import-service.ts:445-474`: `normalizeStoredFileName` не отсекает
  зарезервированные имена Windows с расширением (`con.png`, `aux.mp4`):
  `canonicalizeRelativePath` проверяет только точное имя. На Windows создание
  такого файла падает непонятной ошибкой. Сравнивать stem без расширения.
  Там же длина расширения не ограничена — имя может превысить лимит.
- `voice-generation.ts:453-470`: `readWavDurationMs` читает весь файл
  (`readFileSync`), чтобы разобрать 44-байтовый заголовок. Читать первые
  64 КБ.
- `voice-generation.ts:404-411`: таймаут убивает только прямой процесс
  (`child.kill()`), не дерево; на Windows зависший PowerShell/Python может
  продолжить писать в файл после «таймаута». Нужен `taskkill /T` или Job
  Object.
- `apps/frontend/src/shared/api/client.ts:312-357`: у запросов нет таймаута;
  при зависшем backend UI ждёт неопределённо долго. Ввести общий таймаут
  (например, 30 с) с отменой.
- `apps/frontend/src/shared/api/errors.ts:85-95`: любая не-`ApiError` (в том
  числе `TypeError` в коде страницы) маскируется под «Backend недоступен» —
  диагностика усложняется.
- `apps/frontend/src/modules/jobs/JobPage.vue:73-78, 94-96`: страница каждые
  1.5 с перезагружает задачу вместе со всеми попытками и журналом; журнал не
  ограничен, поэтому при активном worker'е ответ растёт. Стоит опрашивать
  только задачу, а журнал — по кнопке/с большим интервалом.
- `apps/frontend/src/modules/canonical/CanonicalPage.vue:229-238`:
  `formatBytes` не знает гигабайт.
- `apps/backend/src/http/error-mapper.ts:66`: две записи реестра в одной
  строке — нарушение стиля «одна запись на строку», легко пропустить при
  ревью.
- `apps/backend/src/http/file-response.ts`: `statSync` на отсутствующем файле
  даёт 500 вместо 404; поддержан только один диапазон (для `<video>` этого
  достаточно, но стоит зафиксировать).
- `packages/database/src/schema/content-scope.ts:226-247, 267-289`: у
  `scene_characters` и `scene_assets` по два FK на `scenes` (composite и
  простой). Не ошибка (нужны для каскадов и проверки границ), но стоит
  прокомментировать, чтобы не выглядело дублированием.
- `worker-registry.resolveMediaWorkerEntry` бросает обычный `Error`, а не
  `DomainError`; наружу это выходит как `RENDER_ADAPTER_UNAVAILABLE`, но
  внутренняя типологизация ломается.
- `audit_logs` и `job_logs` растут без ротации: каждый прогресс и каждая
  реплика пишут строки. Для локальной студии это годы, но бэкап и индексы
  будут расти. Стоит добавить политику хранения (например, 180 дней для
  `job_logs`) или сжатие старых записей.

Сняты при повторной проверке (в план работ не входят): `scripts/start.mjs`
уже валидирует `MIG_BACKEND_PORT` в `resolveBackendPort` (`:71-84`) и
обрабатывает `error` у `openBrowser` (`:245-247`); `SceneComposer.refreshJob`
останавливает polling при ошибке (`:438-441`); `mkdir` в
`project-service.create` и `episode-service.create` отсутствует.

---

## 4. Что сделано хорошо (не для галочки)

- **Контракты как единственный источник истины.** Один пакет Zod-схем для
  backend и frontend; клиент валидирует ответ и падает `CONTRACT_MISMATCH`
  вместо тихого расхождения. Это сильнее, чем принято в большинстве
  локальных проектов.
- **Ошибки.** Единый реестр кодов, статус выводится из кода, наружу не
  утекают stack/SQL/пути, `requestId` в конверте. Проверено выборочно по
  всем маршрутам.
- **Границы модулей.** `check:deps` реально проверяет матрицу ADR-002 и
  отсутствие renderer в lockfile; worker физически не может выбрать финальный
  путь; backend не импортирует Remotion.
- **Модель задач.** Персистентная очередь, fencing через `job_attempts.seq`,
  двухфазная публикация с durable-манифестом, heartbeat и recovery — это
  взрослая реализация, а не «setTimeout на рендер».
- **Модель удаления.** Карантин, журнал операций, манифест с checksums,
  идемпотентное восстановление, запрет удаления канонического хранилища.
  Найденный P0-1 — это дыра в одном переходе, а не в модели.
- **Документация.** `ARCHITECTURE.md`, `DATABASE_SCHEMA.md`,
  `TECHNICAL_DECISIONS.md` совпадают с кодом по проверенным инвариантам;
  ADR-номера проставлены в комментариях там, где решение неочевидно.
- **Тесты.** 322 backend/database + 17 frontend + 15 e2e; тесты проверяют
  доменные отказы и файловые инварианты, а не только 200 OK.

---

## 5. Оптимизации

### 5.1. Убрать синхронный внешний ввод-вывод из request path

Правило на будущее: в обработчике HTTP и в транзакции нельзя вызывать
`spawnSync`, `readdirSync` по большому дереву, `readFileSync` целых файлов.
Сейчас нарушают: `isFfmpegAvailable`, `probeExecutable`, `measureAudioDurationMs`,
`scan()` диагностики, `readWavDurationMs`. Это самый большой выигрыш по
отзывчивости при минимальном изменении архитектуры.

### 5.2. SQL вместо памяти

- `jobs.list` — `LIMIT` в SQL;
- канонические материалы — join/`IN` вместо N+1;
- `moveAndVerify` — один `SELECT` манифеста, обновления батчем;
- `probeOne` — `tool_paths` читать один раз.

### 5.3. Индексы

Схема уже хорошо покрыта индексами (проверены все 22 таблицы): статусы,
владельцы, composite-FK, unique для идемпотентности. Явных пропусков не
найдено. Единственное, что стоит проверить на реальных данных — план
`GET /jobs?limit` после исправления 3.12 и запрос `assets` по `search`
(`idx_assets_name` есть, но `LIKE '%...%'` его не использует; при росте
библиотеки понадобится FTS5).

### 5.4. Файловые операции

- не хешировать один и тот же файл дважды в рамках одной операции
  (`collectForeignEntries` после `collectDirectory` снова обходит дерево);
- не требовать свободное место под `rename` в пределах тома.

### 5.5. Мусор и мёртвый код

- мёртвая ветка в `probeExecutable`;
- двойное чтение `tool_paths`;
- дублирующийся код сборки ответа `scene-service.update`;
- `formatBytes` без ГБ;
- неиспользуемые ветки в `toErrorCode`, если есть (стоит прогнать
  `knip`/`ts-prune` — вручную мусора почти нет).

---

## 6. Приоритизированный план

| Приоритет | Работа | Спецификация | Оценка |
|---|---|---|---|
| P0 | 3.1 карантин при abort + тест | `docs/specs/024-deletion-quarantine-safety.md` | 0.5–1 д |
| P0 | 3.2 обработка ошибок публикации + тест | `docs/specs/025-job-publication-robustness.md` | 0.5–1 д |
| P1 | 3.3 ffprobe/ffmpeg вне транзакции и request path | `docs/specs/026-external-tools-integrations.md` | 1–2 д |
| P1 | 3.4 асинхронная проверка интеграций | `docs/specs/026-external-tools-integrations.md` | 0.5–1 д |
| P1 | 3.5 ENOENT в манифесте + тест | `docs/specs/027-asset-import-manifest-integrity.md` | 0.25 д |
| P2 | 3.7–3.9 инвалидация кэшей, отказ от тихого SAPI, resume удаления | 026, 024 | 1–2 д |
| P2 | 3.10–3.14 чтение без записи, SQL-лимиты, асинхронная диагностика, N+1 | 026, 028 | 2–3 д |
| P2 | 3.15–3.17 отмена импорта, профили эпизода, ответ сцены | 030, 029 | 1–2 д |
| P3 | 3.18 и раздел 5 | 024–030 | по мере |

Порядок важен: P0-1 и P0-2 не требуют переработки архитектуры, только
локальных правок и тестов. P1-1/P1-2 — самые заметные для владельца по
ощущению («студия тормозит»), их стоит сделать до этапа 13.

---

## 7. Открытые вопросы к владельцу (перенесены из memory)

Без ответов на них нельзя закрывать часть P2/P3 осознанно:

1. Куда и как ротировать бэкапы, входит ли карантин в бэкап.
2. Срок хранения карантина и что делать с операциями старше срока.
3. Политика распространения FFmpeg/Piper/voice-моделей: `tools/` в поставке
   или ручная установка.
4. Нужен ли `assemble_episode` как отдельный тип задачи.
5. 9:16 и preview-рендер: этап 13 или позже.
6. Ротация `audit_logs`/`job_logs`: сколько хранить.

---

## 8. Приложение: что проверялось автоматически

```text
npm run typecheck                         9/9 PASS
npm test                                  322 pass / 0 fail / 1 skipped
npm test --workspace @mig-studio/frontend 17/17 PASS
npm run check:deps                        11/11 PASS
npm audit                                 0 vulnerabilities
```

Регрессионные пробелы, которые стоит закрыть вместе с исправлениями:

- откат удаления при занятом исходном пути (P0-1);
- ошибка БД во время публикации (P0-2);
- исчезнувший файл между preflight и манифестом (3.5);
- `GET /jobs?limit` не читает лишние строки (3.12);
- диагностика storage на дереве с параллельным удалением (3.13).

---

## 9. Спецификации по находкам

Каждая находка отчёта закреплена ровно одной спецификацией в `docs/specs`.
Спецификации описывают целевое поведение, проверки и ограничения; код по ним
не менялся.

| Спецификация | Находки отчёта |
|---|---|
| `024-deletion-quarantine-safety.md` | 3.1 (P0), 3.9, 3.18 (свободное место под `rename`; fail-fast в `cleanup` и `quarantineOrphanFiles`) |
| `025-job-publication-robustness.md` | 3.2 (P0), 3.18 (единый `catch` в тике; частота `ping`; подстанов типа задачи) |
| `026-external-tools-integrations.md` | 3.3, 3.4, 3.7, 3.8, 3.10, 3.18 (мёртвая ветка `probeExecutable`; повторное чтение `tool_paths`; чтение WAV целиком; убийство только прямого процесса) |
| `027-asset-import-manifest-integrity.md` | 3.5, 3.18 (двойной обход дерева; `EPERM` при очистке `.part`; зарезервированные имена Windows; длина расширения) |
| `028-query-performance-data-growth.md` | 3.11, 3.12, 3.13, 3.14, 3.18 (ротация `audit_logs`/`job_logs`; постраничное чтение ассетов) |
| `029-backend-api-correctness.md` | 3.16, 3.17, 3.18 (политика чтения архивного проекта; `MASTER_FORMAT_IMMUTABLE` при неизменном растре; `statSync` на отсутствующем файле; реестр ошибок; `DomainError` в worker-реестре; пояснение внешних ключей) |
| `030-frontend-resilience.md` | 3.15, 3.18 (таймаут запросов; маскирование ошибок под «Backend недоступен»; полный опрос журнала задачи; формат размера без гигабайт) |

Находки, снятые при повторной проверке, в спецификации не попали:
`.part` при дубликате импорта (3.6), polling в `SceneComposer`, порт и
`openBrowser` в `scripts/start.mjs`, `mkdir` в `project-service.create` и
`episode-service.create`, поведение `useResource` при отмене.
