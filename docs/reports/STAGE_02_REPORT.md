# Отчёт Stage 2: Data foundation

**Этап:** 2 «Data foundation» (`docs/IMPLEMENTATION_PLAN.md` §7.4, подэтапы Roadmap 1.3 и 1.23)
**Дата выполнения:** 07.12.2026
**Спецификация:** `docs/specs/archives/010-stage-2-database-foundation.md`
**Исходное состояние:** Git `main`, HEAD `64633b0` (`feat: restore sqlite driver dependency and close setup gate decisions`), рабочее дерево чистое
**Итоговый статус этапа:** **READY FOR STAGE 3**

Легенда статусов: **PASS** — проверка выполнена и прошла; **FAIL** — проверка выполнена и не прошла; **N/A** — проверка неприменима к этапу; **DEFERRED** — проверка отложена до этапа, где существует её функциональная предпосылка.

---

## 0. Сводка результатов

| # | Проверка | Статус | Раздел |
|---:|---|---|---|
| 1 | `npm ci` по lockfile | PASS | 10 |
| 2 | Граф зависимостей: `npm ls --all`, `npm run check:deps` (11/11) | PASS | 10 |
| 3 | `npm run typecheck` для девяти workspace | PASS | 10 |
| 4 | `npm run build` для девяти workspace | PASS | 10 |
| 5 | Существующие тесты Stage 1 (13/13) | PASS | 9, 10 |
| 6 | Новые database-тесты (82/82) | PASS | 9, 10 |
| 7 | `npm run check:sqlite` (17/17) | PASS | 10 |
| 8 | Миграции на чистой БД | PASS | 3, 10 |
| 9 | Повторный запуск миграций | PASS | 3, 10 |
| 10 | Реальный файл БД в `storage/` | PASS | 4, 10 |
| 11 | Закрытие и повторное открытие БД | PASS | 4, 10 |
| 12 | `PRAGMA integrity_check` | PASS | 7, 10 |
| 13 | `PRAGMA foreign_key_check` | PASS | 7, 10 |
| 14 | `npm audit` (0 уязвимостей) | PASS | 10, 11.1 |

Итог: 14 из 14 обязательных проверок пройдены. Общий прогон `npm test` — 95 тестов, 95 pass, 0 fail. Схема соответствует `docs/DATABASE_SCHEMA.md`: 22 таблицы, 236 колонок, 37 nullable, 199 `NOT NULL`, 58 индексов, 9 триггеров, 33 внешних ключа.

Доменные CRUD-сервисы, HTTP-слой, Worker Protocol, UI и файловые операции в этап не входили и не реализовывались.

---

## 1. Окружение и исходное состояние

| Параметр | Значение | Источник |
|---|---|---|
| Node.js | `v24.23.0` (portable, `D:\tools\node-v24.23.0-win-x64`) | ADR-003, ROADMAP §3 |
| npm | `11.21.3` | ADR-017, `packageManager` |
| ОС | Windows 11 x64 | окружение этапа |
| npm cache | `D:\npm-cache` | setup-отчёт §5 |
| SQLite | `3.54.1` (встроенная в better-sqlite3) | `PRAGMA` на реальном файле |
| `better-sqlite3` | `13.2.0` | ADR-023, `packages/database/package.json` |
| Drizzle ORM | `0.45.4` | ADR-005, baseline |
| `drizzle-kit` | `0.31.11` (dev) | решение этапа, RISKS R-77 |
| Git | `main`, HEAD до начала работ `64633b0`, синхронизирован с `origin/main` | git log |

Все npm- и node-команды выполнялись с префиксом PATH:

```powershell
$env:PATH="D:\tools\node-v24.23.0-win-x64;$env:PATH"
$env:npm_config_cache="D:\npm-cache"
```

Системный Node.js `24.11.0` остаётся по умолчанию; он не использовался. Commit и push не выполнялись: рабочее дерево содержит изменения этапа, решение о фиксации остаётся за владельцем.

---

## 2. Схема данных

Схема реализована в `packages/database/src/schema` и сгруппирована по доменным областям; публичная точка — `schema/index.ts`.

| Файл | Таблицы |
|---|---|
| `project-scope.ts` | `projects`, `project_bible`, `production_settings`, `output_profiles`, `app_settings` |
| `character-scope.ts` | `characters`, `voice_models` |
| `content-scope.ts` | `episodes`, `scenes`, `assets`, `canonical_assets`, `canonical_asset_versions`, `scene_characters`, `scene_assets`, `scene_canonical_references` |
| `production-scope.ts` | `jobs`, `job_attempts`, `job_logs`, `integrations` |
| `deletion-scope.ts` | `deletion_operations`, `deletion_manifest_entries`, `audit_logs` |

Фактические счётчики на реальной БД:

| Показатель | Факт | Документ |
|---|---:|---:|
| Таблицы | 22 | 22 |
| Колонки | 236 | 236 |
| Nullable | 37 | 37 |
| `NOT NULL` | 199 | 199 |
| Индексы (явные, без autoindex) | 58 | 58 |
| Триггеры | 9 | 9 |
| Внешние ключи (декларации) | 33 | 33 |

`PRAGMA foreign_key_list` возвращает 47 строк: составные внешние ключи раскрываются построчно по колонкам. Деклараций при этом 33, что и проверяет `schema.test.mjs`. Все составные FK опираются на parent unique-индексы `(project_id, id)` и эквивалентные; межпроектные связи отклоняются SQLite, а не service layer (TC-05-01…TC-05-09).

Nullability сверена с реестром `docs/DATABASE_SCHEMA.md` §2.5.1 автоматическим тестом: реестр и `PRAGMA table_info` совпадают поимённо, включая 37 nullable-колонок. `MATCH SIMPLE` реализован естественной семантикой SQLite: составные FK с nullable-колонками не проверяются, если любая колонка `NULL`.

CHECK-ограничения:

- закрытые перечни enum-полей соответствуют §2.1; сами перечни вынесены в `packages/shared/src/enums.ts` и используются одновременно как SQL CHECK и TypeScript union-типы;
- JSON-поля проверяются `json_valid(...)`;
- `assets.checksum_sha256` и `canonical_asset_versions.checksum_sha256` требуют длину 64;
- `assets.size_bytes` и `canonical_asset_versions.size_bytes` требуют `>= 0`;
- `updated_at >= created_at` для таблиц, где обе колонки обязательны;
- отдельные CHECK для `assets`, `jobs`, `output_profiles` (роль `master` — только 16:9, роль `adapted` — только 9:16).

Осознанно оставлены без CHECK: `deletion_operations.state`, `jobs.type`, `episodes.primary_profile_role` и `episodes.secondary_profile_role`. Документ не задаёт для них закрытый перечень значений; введение произвольного списка было бы новым ограничением, а не переносом схемы.

Partial unique indexes реализованы и проверены исполняемыми тестами:

- `uq_canonical_one_approved`;
- `uq_jobs_idempotency`;
- `uq_voice_models_global_identity`;
- `uq_voice_models_project_identity`;
- `uq_output_profiles_project_role`;
- `uq_output_profiles_project_name`.

`uq_scene_canonical_references_scene_version` (`scene_id`, `version_id`) присутствует в документе §4.11; в отчёте имя индекса указано явно для трассировки. Это не новое ограничение.

---

## 3. Миграции

Миграционный контур:

- `packages/database/drizzle/0000_foundation.sql` — единственная версионируемая миграция этапа (22 таблицы, индексы, CHECK, FK, 9 триггеров);
- `packages/database/drizzle/meta/0000_snapshot.json` и `meta/_journal.json` — снимок схемы и журнал порядка;
- `packages/database/scripts/finalize-foundation-migration.mjs` — дописывает DDL триггеров, переставляет таблицы в порядке `docs/IMPLEMENTATION_PLAN.md` §9.2 и переименовывает сгенерированный файл;
- `packages/database/src/schema/triggers.sql` — единственный источник DDL триггеров, которые Drizzle ORM не выражает;
- `packages/database/src/migrations/run-migrations.ts` — `runMigrations`, `listAppliedMigrations`, `resolveAppliedSchemaVersion`, `resolveMigrationsFolder`.

Применение выполняет Drizzle migrator: каждая миграция идёт в транзакции, применённые версии фиксируются в `__drizzle_migrations`. Ошибка миграции откатывает текущую транзакцию; тест `миграции: ошибка миграции обрабатывается без повреждения базы` подтверждает, что БД остаётся пригодной. Повторный запуск не выполняет применённые миграции заново: `listAppliedMigrations` и `runMigrations` возвращают то же состояние, данные не меняются.

Проверено на реальном файле:

- чистая БД: применённых миграций `0 → 1`, версия схемы `0000_foundation`;
- повторный запуск: `1 → 1`, создаётся страховочная копия, данные сохраняются;
- `drizzle-kit push` не используется как замена миграциям;
- применённая миграция не редактировалась после применения.

---

## 4. Подключение и жизненный цикл SQLite

Путь к БД: `<storageRoot>/database/mig-studio.db`. Storage root задаётся `MIG_STORAGE_ROOT`; преобразование переменной сосредоточено в `scripts/lib/storage-config.mjs`, пакет `packages/database` не читает `process.env` и не создаёт глобальный singleton. Явный `databasePath` поддерживается для изолированных проверок.

`openStorageConnection` при каждом открытии:

1. создаёт storage root и документированную раскладку каталогов (идемпотентно);
2. открывает файл через `better-sqlite3`;
3. применяет PRAGMA строго по `docs/DATABASE_SCHEMA.md` §1:
   - `foreign_keys = ON`;
   - `journal_mode = WAL`;
   - `busy_timeout = 5000`;
   - `synchronous = NORMAL`;
4. возвращает управляемое соединение с `close()` и относительной меткой БД.

Ошибки открытия и применения PRAGMA оборачиваются в `DatabaseConnectionError` с cause; путь и детали не теряются. `close()` идемпотентен, после закрытия соединение не используется. WAL-файлы создаются рядом с базой и удаляются после закрытия; тест `persistence: WAL-файлы создаются рядом с базой и удаляются после закрытия` проверяет оба состояния.

Диагностическая метка `toDatabaseLabel` возвращает относительный POSIX-путь внутри storage root, а для файла вне корня — только имя файла. Абсолютный путь пользователя в диагностику и интерфейс не попадает.

Страховочная копия создаётся через SQLite backup API, а не копированием `.db`. Копия проверяется отдельным readonly-открытием и `integrity_check`; при ошибке файл удаляется. После проверки удаляются служебные `-wal`/`-shm`, чтобы копия оставалась одним самодостаточным файлом. Это локальная страховка перед миграцией, а не production backup (см. §11.4).

---

## 5. Транзакции

`withTransaction(executor, operation)` принимает либо клиент БД, либо уже открытую транзакцию:

- COMMIT фиксирует изменения;
- исключение откатывает транзакцию и пробрасывается наружу;
- вложенный вызов получает внешнюю транзакцию и не открывает независимую;
- Drizzle/better-sqlite3 в текущей конфигурации не используют `SAVEPOINT`, поэтому ошибка во вложенном вызове откатывает всю внешнюю транзакцию. Это поведение зафиксировано тестом и комментарием, чтобы доменный слой не строил на ложном предположении о частичном rollback;
- составная операция остаётся одной транзакцией, частично применённых изменений не остаётся.

Тесты транзакций: 6/6 PASS.

---

## 6. Seed

`scripts/db-seed.mjs` — отдельная идемпотентная команда; seed не смешан с миграциями. Создаются только:

- проект «Мирон и Гера» (`6d9b0f1e-0000-4000-8000-000000000001`);
- Project Bible defaults;
- Production Settings defaults;
- два Output Profile по умолчанию;
- реестр интеграций (5 строк);
- `app_settings` (6 строк);
- одна запись `audit_logs` о выполнении seed.

Не создаются персонажи, биографии, изображения, episode/job data и фиктивные связи. `quarantine_policy` намеренно не создаётся: числовое значение срока и квоты не утверждено владельцем (ADR-046, ROADMAP §13 вопрос 9).

Первый запуск на чистой БД: `project=1, bible=1, production_settings=1, output_profiles=2, integrations=5, app_settings=6, audit_logs=1`. Повторный запуск: все счётчики `0`, данные не дублируются и не перезаписываются.

---

## 7. Диагностика, целостность и persistence

`collectDatabaseDiagnostics(sqlite, { databaseLabel })` возвращает:

- относительную метку БД;
- версию SQLite;
- версию схемы и число применённых миграций;
- состояние соединения (`open`/`closed`);
- значения PRAGMA: `foreign_keys`, `journal_mode`, `busy_timeout`, `synchronous`;
- результат `PRAGMA integrity_check`;
- список нарушений `PRAGMA foreign_key_check`;
- итоговый признак `healthy`.

Диагностика не раскрывает значения строк, пользовательские данные и абсолютные пути. Повреждение БД не приводит к необработанному исключению: проблема отражается в результате. Тесты проверяют состав полей, отсутствие абсолютного пути и пользовательских данных, соответствие PRAGMA и отсутствие версии схемы до миграций.

На реальном файле `storage/database/mig-studio.db`:

```text
schemaVersion: 0000_foundation
appliedMigrations: 1
sqliteVersion: 3.54.1
connectionState: open
pragmas: foreign_keys=1, journal_mode=wal, busy_timeout=5000, synchronous=1
integrityCheck: ok
foreignKeyViolations: []
healthy: true
```

Persistence проверен на реальном временном файле: данные переживают `close()` и повторное открытие; WAL-режим сохраняется; копия БД открывается и проходит `integrity_check`.

---

## 8. Публичная граница пакета и границы workspace

- Публичная точка `packages/database/src/index.ts` экспортирует схему, типы, конфигурацию, lifecycle, транзакции, миграции, диагностику и тестовые помощники.
- Другие workspace не импортируют внутренние файлы пакета: импорт идёт только через `@mig-studio/database`.
- `packages/database` не содержит HTTP, бизнес-правил, CRUD-сервисов домена и файловых операций.
- Зависимости пакета: `better-sqlite3`, `drizzle-orm`, `@mig-studio/shared`; dev — `drizzle-kit`, `@types/better-sqlite3`.
- `packages/shared` не зависит от database; направление зависимостей соответствует ADR-002.
- `check:deps` проверяет матрицу ADR-002, отсутствие циклов, изоляцию renderer и отсутствие Remotion/React в root; 11/11 PASS.

---

## 9. Тесты и соответствие TEST_SPECIFICATION

Новые тесты: 82, все проходят. Используется `node:test`, как и в существующем наборе Stage 1; SQLite-файлы реальные временные, mock-подмена БД отсутствует.

| Файл | Тестов | Что проверяет |
|---|---:|---|
| `connection.test.mjs` | 7 | создание каталогов, PRAGMA при каждом открытии, ошибки, конфигурация пути, метка БД, закрытие |
| `schema.test.mjs` | 9 | таблицы, колонки, nullability, реестр §2.5.1, индексы, триггеры, FK, CHECK, типы |
| `migrations.test.mjs` | 7 | чистая БД, повторный запуск, версия схемы, повторное открытие, ошибка миграции, наличие SQL, DDL триггеров |
| `transactions.test.mjs` | 6 | COMMIT, ROLLBACK, вложенные вызовы, исключения, сериализация записи |
| `referential-integrity.test.mjs` | 15 | TC-05-01…TC-05-09, TC-05-11, CASCADE, SET NULL, RESTRICT, ADR-049, монотонность `job_attempts.seq` |
| `partial-indexes.test.mjs` | 12 | TC-01-01…TC-01-03, TC-01-08, TC-08-01…TC-08-05, TC-08-08, три partial unique index профилей и jobs |
| `triggers-and-checks.test.mjs` | 15 | 9 триггеров, canonical projection, approval/restore, enum-, JSON-, checksum- и profile-CHECK |
| `diagnostics-and-persistence.test.mjs` | 7 | диагностика, отсутствие абсолютного пути и данных, PRAGMA, persistence, WAL, backup |
| `seed.test.mjs` | 4 | состав seed, отсутствие фиктивных данных, идемпотентность, сохранение правок Bible |

Сопоставление с `docs/TEST_SPECIFICATION.md`:

| Группа | Реализованные кейсы |
|---|---|
| TC-01 (canonical approval) | TC-01-01, TC-01-02, TC-01-03, TC-01-08 |
| TC-05 (межпроектная целостность) | TC-05-01…TC-05-09, TC-05-11 |
| TC-08 (voice models) | TC-08-01…TC-08-05, TC-08-08 |
| TC-12 (nullability) | поимённая сверка 37 nullable-колонок и всех 236 колонок |
| ADR-049 | удаление проекта при живых jobs отклоняется внешним ключом |

TC-08-08 зафиксирован как ограничение: SQLite не обеспечивает регистронезависимую уникальность `voice_models.name`; нормализация выполняется в доменном слое при записи (см. §11.2). Тест проверяет фактическое поведение БД и не выдаёт ограничение за реализованную защиту.

Общий прогон: `npm test` — 95 тестов (82 database + 13 Stage 1), 95 pass, 0 fail.

---

## 10. Обязательные проверки

| # | Команда | Результат |
|---:|---|---|
| 1 | `npm ci` | PASS: 131 пакет добавлен, всего 141, 0 уязвимостей |
| 2 | `npm ls --all`; `npm run check:deps` | PASS: граф без конфликтов; 11/11 проверок |
| 3 | `npm run typecheck` | PASS: 9 workspace, TypeScript `6.0.3`, `vue-tsc 3.4.0` |
| 4 | `npm run build` | PASS: 9 workspace, frontend Vite build |
| 5 | `npm test` (Stage 1) | PASS: 13/13 |
| 6 | `node --test "packages/database/tests/**/*.test.mjs"` | PASS: 82/82 |
| 7 | `npm run check:sqlite` | PASS: 17/17 |
| 8 | `npm run migrate` на чистой БД | PASS: `0 → 1`, версия `0000_foundation` |
| 9 | `npm run migrate` повторно | PASS: `1 → 1`, данные сохранены, резервная копия проверена |
| 10 | Реальный файл `storage/database/mig-studio.db` | PASS: 462 848 байт, схема применяется |
| 11 | `close()` + повторное открытие | PASS: данные и PRAGMA сохраняются |
| 12 | `PRAGMA integrity_check` | PASS: `ok` |
| 13 | `PRAGMA foreign_key_check` | PASS: нарушений нет |
| 14 | `npm audit` | PASS: 0 уязвимостей |

`npm run migrate` и `npm run db:seed` выполнены на реальном storage. Обе команды повторяемы: миграции не применяются заново, seed не дублирует записи.

---

## 11. Отклонения, ограничения и риски

### 11.1. `drizzle-kit` и advisory `esbuild` (R-77)

`drizzle-kit@0.31.11` через `@esbuild-kit/esm-loader` тянет `@esbuild-kit/core-utils`, который фиксирует `esbuild ~0.18.20`. Эта версия попадает под GHSA-67mh4wv8-2f99 (4 moderate). `npm audit fix --force` предлагает откат на `drizzle-kit@0.18.1`, что неприемлемо.

Принято решение: root `overrides` поднимает `esbuild` до `0.25.12` только внутри `@esbuild-kit/core-utils`. Проверено: `npm ci` проходит, `npm audit` — 0, `drizzle-kit --version` работает, `drizzle-kit generate` отрабатывает на схеме. Уязвимый esbuild в runtime не используется: `drizzle-kit` — dev-инструмент генерации. Override не является upstream-поддерживаемой конфигурацией; при обновлении `drizzle-kit` его нужно перепроверить и снять, если зависимость перейдёт на поддерживаемую версию (RISKS R-77).

`npm ci` предупреждает, что postinstall `esbuild` не покрыт `allowScripts` (политика Setup Gate расширена только на `better-sqlite3`). Платформенные бинарники поставляются optional-зависимостями; после чистого `npm ci` проверены `npm run build` (Vite) и `drizzle-kit generate`, поэтому предупреждение не является блокером. `allowScripts` намеренно не расширялся без отдельного решения владельца.

### 11.2. Регистронезависимая уникальность `voice_models.name` (R-78)

`docs/TEST_SPECIFICATION.md` TC-08-08 требует отклонять повторную регистрацию имени без учёта регистра. SQLite-схема хранит текст как есть, а unique index сравнивает байты; `Voice` и `voice` проходят как разные значения. В Stage 2 нет доменных сервисов, поэтому нормализация к нижнему регистру будет выполняться при записи на этапе Production Content. Ограничение зафиксировано тестом и RISKS R-78; считать его закрытым на уровне БД нельзя.

### 11.3. Размещение repositories (R-79)

`docs/IMPLEMENTATION_PLAN.md` §4.3 и ADR-002 расходятся в том, где размещаются repositories: в backend-модулях или в `packages/database`. На Stage 2 repositories не создавались, поэтому расхождение не влияет на результат. Решение принимается до Stage 4 и фиксируется одним ADR либо правкой плана.

### 11.4. Локальная копия не является production backup (R-80)

Страховочная копия создаётся в `storage/database/backups` на том же диске, что и рабочая БД. Она защищает от ошибки миграции, но не от отказа диска. Целевой диск, срок хранения и расписание не утверждены (ROADMAP §13 вопрос 5). Production backup остаётся отдельным решением; текущая реализация не выдаётся за него.

### 11.5. Явно принятые решения схемы

- `ON UPDATE NO ACTION` для всех FK: документ не задаёт поведение при обновлении ключей, а идентификаторы — неизменяемые UUID.
- `MATCH SIMPLE`: SQLite не поддерживает `MATCH` в декларации FK и всегда использует простую семантику; составные FK с nullable-колонками дают требующееся поведение.
- Отсутствие CHECK для `deletion_operations.state`, `jobs.type`, `episodes.primary/secondary_profile_role`: документ не задаёт закрытый перечень, произвольный список был бы новым ограничением.
- `quarantine_policy` не создаётся seed-командой: числовые значения не утверждены (ADR-046).
- `uq_scene_canonical_references_scene_version` задокументирован в `DATABASE_SCHEMA.md` §4.11; в документ добавлено только имя индекса.

### 11.6. Что не входило в этап

CRUD Fastify, доменные сервисы, UI базы данных, авторизация, очередь задач, Worker Protocol, файловая публикация, backup/restore UI, полное логирование, медиапайплайн, Remotion, Python workers. Их отсутствие не является дефектом Stage 2.

---

## 12. Итог и готовность к Stage 3

Stage 2 выполнен в заявленных границах:

- схема 22 таблиц создана, сверена с документом автоматическими тестами;
- миграция воспроизводима на чистой БД, безопасна при повторном запуске, версия отслеживается;
- подключение имеет единый lifecycle, документированные PRAGMA и корректное закрытие;
- transaction helpers проверены, включая ограничение вложенного rollback;
- диагностика не раскрывает пользовательские данные и абсолютные пути;
- seed идемпотентен и не создаёт фиктивных сущностей;
- 95 тестов проходят, обязательные проверки 14/14 PASS, `npm audit` — 0.

Открытые вопросы зафиксированы как риски R-77…R-80 и не блокируют Stage 3: они относятся к dependency maintenance, доменной нормализации, размещению repositories и production backup. Stage 3 (Backend kernel: composition root, perimeter, health) может начинаться на этой базе.

**Статус: READY FOR STAGE 3.**

Commit и push не выполнялись: изменения остаются в рабочем дереве до отдельного разрешения владельца.

---

## Приложение A. Изменённые и новые файлы

Изменены:

- `package.json`, `package-lock.json` — зависимости database, скрипты `migrate`/`db:seed`/`test`, override `esbuild`;
- `packages/database/package.json`, `packages/database/tsconfig.json`, `packages/database/src/index.ts` — пакет database и публичная граница;
- `packages/shared/src/index.ts` — re-export enum'ов;
- `docs/DATABASE_SCHEMA.md` — имя unique index §4.11;
- `docs/IMPLEMENTATION_PLAN.md`, `docs/ROADMAP.md`, `docs/RISKS.md` — статус и риски Stage 2.

Новые:

- `docs/specs/archives/010-stage-2-database-foundation.md`;
- `packages/shared/src/enums.ts`;
- `packages/database/drizzle.config.ts`, `packages/database/drizzle/**`;
- `packages/database/scripts/finalize-foundation-migration.mjs`;
- `packages/database/src/schema/**`, `src/connection/**`, `src/client/**`, `src/migrations/**`, `src/transactions/**`, `src/diagnostics/**`, `src/testing/**`;
- `packages/database/tests/**`;
- `scripts/migrate.mjs`, `scripts/db-seed.mjs`, `scripts/lib/storage-config.mjs`, `scripts/lib/db-seed-data.mjs`.

## Приложение B. Команды воспроизведения

```powershell
$env:PATH="D:\tools\node-v24.23.0-win-x64;$env:PATH"
$env:npm_config_cache="D:\npm-cache"

npm ci
npm run typecheck
npm run build
npm run check:deps
npm run check:sqlite
npm test
npm run migrate
npm run db:seed
npm audit
```

## Приложение C. Трассировка требований

| Требование §7.4 | Реализация | Проверка |
|---|---|---|
| Схема 22 таблиц по §4 | `src/schema/*.ts` | `schema.test.mjs` |
| Nullability по §2.5.1 | колонки Drizzle, `nullable()` только по реестру | `schema.test.mjs` |
| Индексы, включая partial unique | `index()`/`uniqueIndex()` с `where` | `schema.test.mjs`, `partial-indexes.test.mjs` |
| Внешние ключи и каскады | `references()` с `onDelete` | `schema.test.mjs`, `referential-integrity.test.mjs` |
| 9 триггеров | `triggers.sql` + миграция | `schema.test.mjs`, `triggers-and-checks.test.mjs` |
| Версионируемые миграции | `drizzle/0000_foundation.sql`, `run-migrations.ts` | `migrations.test.mjs` |
| Единый lifecycle и PRAGMA | `open-connection.ts` | `connection.test.mjs` |
| Transaction helpers | `with-transaction.ts` | `transactions.test.mjs` |
| Диагностика | `collect-diagnostics.ts` | `diagnostics-and-persistence.test.mjs` |
| Seed без фиктивных данных | `scripts/db-seed.mjs` | `seed.test.mjs` |
| Публичная граница пакета | `src/index.ts` | `check:deps`, typecheck |
| Отчёт этапа | этот документ | — |
