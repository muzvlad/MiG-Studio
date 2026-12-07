# Спецификация 010: Этап 2 «Data foundation» — инфраструктура хранения данных

## Цель

Реализовать Stage 2 из `docs/IMPLEMENTATION_PLAN.md` §7.4: согласованную схему 22 таблиц,
версионируемый миграционный контур, единый управляемый жизненный цикл подключения к SQLite,
transaction helpers, безопасную диагностику и тестовую инфраструктуру на реальных временных
файлах SQLite.

Этап создаёт инфраструктуру хранения, а не студию: доменные сервисы, HTTP-слой и бизнес-логика
не реализуются.

## Границы задачи

Входит в работу:

- `packages/database`: Drizzle-схема 22 таблиц, CHECK-constraints, 58 индексов (включая partial
  unique), внешние ключи, 9 триггеров, миграция `0000_foundation`, DB client, connection lifecycle,
  transaction helpers, диагностика, тестовые помощники;
- `packages/shared`: закрытые перечни значений (enum'ы), используемые одновременно как CHECK-constraints
  в БД и как TypeScript-типы;
- `scripts/migrate.mjs` и `scripts/db-seed.mjs`, команды `npm run migrate` и `npm run db:seed`;
- тесты `packages/database/tests` на реальных временных SQLite-файлах;
- `docs/reports/STAGE_02_REPORT.md`.

Не входит в работу:

- CRUD API Fastify, сервисы проектов/эпизодов/сцен, UI базы данных, авторизация, очередь задач,
  worker protocol, файловая публикация, backup/restore UI, система логирования, медиапайплайн,
  интеграция Remotion, Python workers;
- политика резервного копирования (целевой диск и срок хранения не утверждены владельцем);
- commit и push — выполняются только по отдельному разрешению владельца.

## Принятые решения

1. **Драйвер и ORM** — `better-sqlite3@13.2.0` + `drizzle-orm@0.45.4` (ADR-023, ADR-005).
   Генерация миграций — `drizzle-kit@0.31.11` как dev-зависимость пакета `database`.
2. **Путь к БД** — `<storageRoot>/database/mig-studio.db` (`ARCHITECTURE.md` §4). Storage root
   задаётся `MIG_STORAGE_ROOT`, путь к файлу передаётся в пакет явной конфигурацией; пакет не
   читает `process.env` и не создаёт глобальный singleton.
3. **PRAGMA** — ровно значения `docs/DATABASE_SCHEMA.md` §1: `foreign_keys = ON`,
   `journal_mode = WAL`, `busy_timeout = 5000`, `synchronous = NORMAL`. Устанавливаются при каждом
   открытии соединения.
4. **Одна миграция** — `0000_foundation` (22 таблицы, индексы, checks, FK, триггеры), как требует
   `DATABASE_SCHEMA.md` §7.1 и `IMPLEMENTATION_PLAN.md` §9.1. Триггеры, которые Drizzle ORM не
   умеет выражать, дописываются в сгенерированный DDL вручную до первого применения.
5. **`ON UPDATE`** — документ не задаёт поведение при обновлении ключей; для всех внешних ключей
   явно указывается `ON UPDATE NO ACTION` (идентификаторы — неизменяемые UUID).
6. **`MATCH SIMPLE`** — SQLite не поддерживает `MATCH` в FK-декларации; семантика `MATCH SIMPLE`
   является единственным режимом SQLite и достигается конструкцией составных FK с nullable-колонками.
7. **Backup перед миграцией** — локальная страховочная копия в `storage/database/` через SQLite
   backup API с проверкой открытия. Это не политика production-backup: целевой диск и срок хранения
   не утверждены и остаются открытым решением владельца.
8. **Seed** — отдельная идемпотентная команда. Создаёт только проект «Мирон и Гера», Bible defaults,
   Production Settings defaults, два Output Profile по умолчанию, строки registry интеграций и
   `app_settings`. Персонажей, биографий, изображений и фиктивных episode/job не создаёт.
9. **Границы пакета** — `packages/database` не содержит HTTP, бизнес-правил и файловых операций;
   внутренние файлы не импортируются из других workspace (публичная граница — `src/index.ts`).

## Порядок работы

1. Карта соответствия: сущности `DATABASE_SCHEMA.md` §4 → таблицы Drizzle, связи, индексы,
   ограничения, миграции, тесты `TEST_SPECIFICATION.md`.
2. `packages/shared`: закрытые перечни значений.
3. `packages/database/src/schema`: 22 таблицы, CHECK-constraints, индексы, внешние ключи.
4. Генерация миграции `0000_foundation` и дополнение её триггерами.
5. Connection lifecycle, DB client, transaction helpers, миграционный раннер, диагностика,
   тестовые помощники, публичная граница пакета.
6. `scripts/migrate.mjs`, `scripts/db-seed.mjs`, команды npm.
7. Тесты: подключение, схема, миграции, транзакции, persistence, referential integrity, nullability,
   partial unique indexes, canonical triggers.
8. Проверки: `npm ci`, `check:deps`, typecheck, build, тесты, `check:sqlite`, миграции на чистой БД,
   повторный запуск миграций, реальный файл БД, закрытие/повторное открытие, `integrity_check`,
   `foreign_key_check`, `npm audit`.
9. Отчёт `docs/reports/STAGE_02_REPORT.md`, синхронизация RISKS/ROADMAP/IMPLEMENTATION_PLAN,
   обновление memory-файлов, перенос спецификации в архив.

## Критерии приёмки

- [x] Реализована схема согласно `DATABASE_SCHEMA.md` §4: 22 таблицы, 236 колонок, 37 nullable,
      199 `NOT NULL`, 58 индексов, 9 триггеров; состав сверен с документом автоматическим тестом.
- [x] Все внешние ключи работают; составные FK запрещают межпроектные связи (TC-05-01…TC-05-11).
- [x] Partial unique indexes реализованы: `uq_canonical_one_approved`, `uq_jobs_idempotency`,
      `uq_voice_models_global_identity`, `uq_voice_models_project_identity`,
      `uq_output_profiles_project_role`, `uq_output_profiles_project_name`.
- [x] CHECK-constraints соответствуют документу; nullability сверена с реестром §2.5.1
      (TC-12-01…TC-12-09).
- [x] Миграции применяются к чистой БД; повторный запуск безопасен; версия схемы отслеживается;
      ошибка миграции обрабатывается без повреждения БД.
- [x] Реальная SQLite-База сохраняет данные после перезапуска.
- [x] Транзакции проверены: COMMIT, ROLLBACK, вложенные вызовы, поведение при исключениях.
- [x] Диагностика реализована и не раскрывает абсолютные пути и пользовательские данные.
- [x] `integrity_check` возвращает `ok`, `foreign_key_check` пуст.
- [x] Typecheck, build, все тесты и `npm ci` проходят; Stage 1 не сломан.
- [x] Создан `docs/reports/STAGE_02_REPORT.md`.

## Фактический результат

Этап завершён 07.12.2026. Созданы: схема 22 таблиц (236 колонок, 37 nullable, 199 `NOT NULL`, 58 индексов, 9 триггеров, 33 внешних ключа), миграция `0000_foundation`, lifecycle подключения с PRAGMA из `DATABASE_SCHEMA.md` §1, transaction helpers, миграционный раннер, диагностика, seed и 82 теста на реальных временных SQLite-файлах.

Проверки: `npm ci` — 0 уязвимостей; typecheck и build девяти workspace; `npm test` — 95/95; `npm run check:deps` — PASS; `npm run check:sqlite` — 17/17; миграции на чистой БД и повторный запуск; `integrity_check = ok`; `foreign_key_check` без нарушений; `npm audit` — 0.

Отклонения и ограничения зафиксированы в `docs/reports/STAGE_02_REPORT.md` §11: `drizzle-kit` advisory закрыт через npm `overrides`; регистронезависимая уникальность `voice_models.name` обеспечивается доменным слоем; локальная страховочная копия не является production backup; размещение repositories будет определено до Stage 4.
