# Stage 11 Report - Offline, backup, license gates и release gates

Дата: 2026-12-10

## Что реализовано

- **Production backup** (`scripts/backup.mjs`): согласованная копия SQLite через SQLite
  backup API (`packages/database/src/connection/backup-database.ts`) с `integrity_check`,
  каталоги `storage/projects`, `storage/assets`, `storage/renders` и
  `manifest.json` (checksum SHA-256, размер, версия схемы, время). Каталог backup
  обязан находиться вне рабочего storage root.
- **Restore** (`scripts/restore.mjs`): проверка checksum каждого файла до и после
  копирования, восстановление только в новый/пустой каталог, запрет цели внутри
  рабочего storage root - рабочая студия не перезаписывается никогда.
- **Проверка целостности backup** (`scripts/verify-backup.mjs`): read-only сверка
  размеров и SHA-256.
- **Диагностика** (`scripts/diagnostics.mjs`): отчёт по storage (projects, assets,
  renders, temp, quarantine) и по БД (версия схемы, `integrity_check`,
  `foreign_key_check`, число миграций, PRAGMA). Скрипт ничего не изменяет.
- **Setup-отчёт** (`scripts/setup.mjs`): факты окружения для воспроизводимой
  установки - Node.js, npm, путь npm cache, lockfile'ы, свободное место, режим
  offline-установки. Установку не выполняет и пакеты не скачивает.
- **Offline-гейт** (`scripts/check-offline-install.mjs`, `npm run check:offline`):
  блокирующая проверка предусловий `npm ci --offline` (lockfile, отсутствие
  Remotion/React в root lockfile и `node_modules`, собственный lockfile renderer'а,
  наличие `_cacache` в npm cache).
- **Тесты приёмки ресурсов** (`tests/stage11-resource-guard.test.mjs`): тяжёлые задачи
  выполняются по одной одновременно, а запуск при недостатке RAM/disk блокируется
  resource guard'ом (`RESOURCE_GUARD_FAILED`). Это закрывает acceptance criterion 20,
  который до этапа 11 был реализован, но не имел отдельной проверки.

Механизмы Stage 1-10 не дублируются: pre-migration копия `scripts/migrate.mjs`
осталась отдельной, карантин/восстановление/cleanup не менялись, схема БД и
применённые миграции не редактировались.

## Acceptance matrix Foundation (53 критерия `docs/ROADMAP.md` §5.3)

| # | Критерий (кратко) | Реализация | Проверка | Статус |
|---:|---|---|---|---|
| 1 | `npm ci` воспроизводит установку | root `package-lock.json` | `npm run check:offline` (OFFLINE-LOCKFILE), `npm run check:deps` | закрыт |
| 2 | `npm run migrate` создаёт чистую схему | `scripts/migrate.mjs`, `packages/database/src/connection` | `packages/database/tests/migrations.test.mjs`, `npm run check:sqlite` | закрыт |
| 3 | `npm run db:seed` создаёт только дефолты | `scripts/db-seed.mjs`, `scripts/lib/db-seed-data.mjs` | `packages/database/tests/seed.test.mjs` | закрыт |
| 4 | Backend и frontend: dev-команда и production server | `scripts/dev.mjs`, `npm run start`, `apps/backend/src/http/static-assets.ts` | `tests/backend-lifecycle.test.mjs`, `tests/e2e/vertical-slice.spec.ts` | закрыт |
| 5 | Проект и эпизод переживают restart | `apps/backend/src/bootstrap/bootstrap.ts` | `tests/backend-restart-persistence.test.mjs` | закрыт |
| 6 | Ассет импортируется, ищется, виден в metadata | `modules/assets` | `tests/backend-assets.test.mjs` | закрыт |
| 7 | Дубликат SHA-256 без второго файла | `modules/assets/asset-import-service.ts` | `tests/backend-assets.test.mjs` | закрыт |
| 8 | Удаление ассета: карантин + журнал + манифест | `modules/deletion` | `tests/backend-quarantine.test.mjs` (TC-13-*, TC-17-*) | закрыт |
| 9 | Canonical approved не перезаписывается asset endpoint'ом | `modules/characters/canonical-service.ts` | `tests/backend-canonical.test.mjs`, `tests/backend-assets.test.mjs` | закрыт |
| 10 | Новая версия не меняет предыдущий файл | `modules/characters/canonical-storage.ts` | `tests/backend-canonical.test.mjs` (TC-11-06) | закрыт |
| 11 | Approval повторно проверяет checksum | `modules/characters/canonical-service.ts` | `tests/backend-canonical.test.mjs` (TC-01-04, TC-01-05) | закрыт |
| 12 | Job виден в UI и имеет logs | `modules/jobs`, `apps/frontend/src/modules/jobs` | `tests/backend-jobs.test.mjs` | закрыт |
| 13 | Отсутствие FFmpeg/ComfyUI/OpenToonz/Piper не ломает startup | `modules/integrations` | `tests/backend-integrations-voices.test.mjs`, `tests/backend-lifecycle.test.mjs` | закрыт |
| 14 | Выключенная сеть не мешает CRUD, поиску и demo job | локальный стек без внешних API | `tests/e2e/offline.spec.ts` | закрыт |
| 15 | Root `npm ci` без Remotion/React | `optional/remotion-renderer` вне root workspaces | `tests/dependency-boundaries.test.mjs` (TC-03-01…04), `npm run check:offline` | закрыт |
| 16 | Unit/API/migration/asset/canonical/project/episode/job тесты | весь набор | `npm test` - 311/312 (1 skipped) | закрыт |
| 17 | Desktop baseline и keyboard focus | `apps/frontend/src/shared/ui/ui.css` | `npm test --workspace @mig-studio/frontend` - 17/17 | закрыт |
| 18 | Нет stack trace и абсолютных path в UI/ответах | `modules/http/error-mapper.ts` | `tests/backend-error-and-logging.test.mjs` | закрыт |
| 19 | Offline source install через `_cacache` + `npm ci --offline` | `scripts/setup.mjs`, `scripts/check-offline-install.mjs` | `tests/stage11-scripts.test.mjs`, `npm run check:offline` | закрыт |
| 20 | Heavy concurrency = 1, resource check блокирует запуск | `modules/jobs/resource-guard.ts`, `modules/jobs/job-manager.ts` | `tests/stage11-resource-guard.test.mjs` | закрыт |
| 21 | Версии Node.js/npm зафиксированы в setup-отчёте | `scripts/setup.mjs`, `docs/reports/SETUP_GATE_DECISIONS_REPORT.md` | `tests/stage11-scripts.test.mjs` | закрыт |
| 22 | `better-sqlite3` прошёл проверку под Node.js `24.23.0` | `scripts/verify-sqlite-driver.mjs` | `npm run check:sqlite` - 17/17 | закрыт |
| 23 | Typecheck на TypeScript `6.0.3` и `vue-tsc 3.4.0` | root `tsconfig`, workspace tsconfig | `npm run typecheck` - 9/9 | закрыт |
| 24 | Потоковый импорт, лимиты 1 GB / 5 GB | `modules/assets/asset-import-service.ts` | `tests/backend-assets.test.mjs` | закрыт |
| 25 | Отказы импорта по месту/MIME/размеру, SHA по потоку | `modules/assets`, `packages/media-core/src/hashing.ts` | `tests/backend-assets.test.mjs` | закрыт |
| 26 | Production Settings отдельно от Bible | `packages/contracts/src/projects.ts`, `modules/projects` | `tests/backend-project-defaults.test.mjs` | закрыт |
| 27 | Физическое удаление проекта недоступно, archive сохраняет данные | `modules/projects/project-service.ts` | `tests/backend-projects.test.mjs` (TC-10-06…09) | закрыт |
| 28 | FFmpeg/Piper: доступность, версия, сообщение, настраиваемый путь | `modules/integrations` | `tests/backend-integrations-voices.test.mjs` | закрыт |
| 29 | Remotion вне обязательного dependency set, fake-адаптер | `packages/integrations`, `optional/remotion-renderer` | `npm run check:deps` (TC-03-05/06) | закрыт |
| 30 | Пользовательские данные вне каталога установки | `MIG_STORAGE_ROOT`, `packages/database/src/connection/database-config.ts` | `scripts/lib/storage-config.mjs`, `tests/backend-lifecycle.test.mjs` | закрыт |
| 31 | Атомарный approval archive-old → approve-new | `modules/characters`, partial unique index | `tests/backend-canonical.test.mjs` (TC-01-01…03), `packages/database/tests/partial-indexes.test.mjs` | закрыт |
| 32 | Perimeter: коды отказов | `apps/backend/src/http/perimeter.ts` | `tests/backend-perimeter.test.mjs` (TC-16-01…09, TC-02-*) | закрыт |
| 33 | CLI без Origin и Fetch Metadata проходит | `apps/backend/src/http/perimeter.ts` | `tests/backend-perimeter.test.mjs` (TC-16-02/07, TC-02-05) | закрыт |
| 34 | API не принимает абсолютный путь и `..` | `packages/media-core/src/paths.ts` | `tests/backend-assets.test.mjs` | закрыт |
| 35 | Межпроектные связи отклоняются SQLite | `packages/database/src/schema` (composite FK) | `packages/database/tests/referential-integrity.test.mjs` | закрыт |
| 36 | Worker Protocol: handshake, heartbeat, retry, отмена | `modules/jobs`, `workers/media-worker` | `tests/backend-job-worker.test.mjs` (TC-06-01…12) | закрыт |
| 37 | Project Bible хранит только правила | `packages/contracts/src/bible.ts` | `tests/backend-bible.test.mjs` | закрыт |
| 38 | Voice-модели: scope и уникальность | `modules/integrations/voice-model-service.ts` | `tests/backend-integrations-voices.test.mjs` | закрыт |
| 39 | Quarantine, журнал, манифест, startup recovery | `modules/deletion/deletion-service.ts` | `tests/backend-quarantine.test.mjs` (TC-13-*, TC-17-*) | закрыт |
| 40 | Архивирование проекта и отмена queued jobs | `modules/projects/project-service.ts` | `tests/backend-projects.test.mjs` (TC-10-01…04) | закрыт |
| 41 | Удаление сцены не теряет jobs/audit/canonical | `modules/episodes/scene-service.ts` | `tests/backend-episodes-scenes.test.mjs` (TC-11-01…07) | закрыт |
| 42 | Output Profiles отдельно, snapshot в `jobs.input_json` | `modules/projects/output-profile-service.ts`, `modules/jobs/job-service.ts` | `tests/backend-jobs.test.mjs` (TC-04-05…08) | закрыт |
| 43 | 11 замечаний ревью имеют test case | `docs/TEST_SPECIFICATION.md` §21.3 | полный прогон `npm test` | закрыт |
| 44 | Реестр nullability совпадает со схемой | `packages/database/src/schema`, `docs/DATABASE_SCHEMA.md` §2.5.1 | `packages/database/tests/schema.test.mjs` | закрыт |
| 45 | Manifest-модель `file`/`tree`, индивидуальные checksum | `packages/media-core/src/manifest.ts` | `tests/backend-quarantine.test.mjs` | закрыт |
| 46 | `job_attempts.seq`, fencing, изоляция temp | `modules/jobs/job-manager.ts` | `tests/backend-job-fencing.test.mjs` (TC-14-01…11) | закрыт |
| 47 | Master-холст `1920x1080`/`16:9`, роли профилей | `modules/projects/production-settings-service.ts`, `output-profile-service.ts` | `tests/backend-projects.test.mjs` (TC-15-01…05), `tests/backend-job-publication.test.mjs` (TC-15-06/07) | закрыт |
| 48 | Browser perimeter: unit + browser-level | `apps/backend/src/http/perimeter.ts` | `tests/backend-perimeter.test.mjs`, `tests/e2e/perimeter.spec.ts` (TC-16-10…13) | закрыт |
| 49 | Карантин: restore, cleanup, гонка, место, payload | `modules/deletion/deletion-service.ts` | `tests/backend-quarantine.test.mjs` (TC-17-01…12) | закрыт |
| 50 | Атомарная публикация результата | `modules/jobs/job-manager.ts`, `job-publication.ts` | `tests/backend-job-publication.test.mjs` (TC-14-09…18) | закрыт |
| 51 | Канонизация путей, no-follow, allowlist корней | `packages/media-core/src/paths.ts`, `modules/deletion/deletion-roots.ts` | `tests/backend-quarantine.test.mjs` (TC-13-10…12) | закрыт |
| 52 | Владелец состояния операции удаления | `modules/deletion/deletion-service.ts` | `tests/backend-quarantine.test.mjs` (TC-13-*, TC-17-*) | закрыт |
| 53 | Удаление проекта при живых jobs - отказ по FK | `packages/database/src/schema` (`ON DELETE NO ACTION`) | `packages/database/tests/triggers-and-checks.test.mjs`, `tests/backend-projects.test.mjs` | закрыт |

Итого: 53 из 53 критериев имеют реализацию и проверяемую проверку; новых критериев
не появилось, существующие не менялись.

## Release-гейты `docs/ROADMAP.md` §12

| Гейт | Результат |
|---|---|
| нет критических failing test | `npm test` - 311 pass / 0 fail / 1 skipped (312) |
| build/typecheck проходит | `npm run typecheck` 9/9, `npm run build` 9/9 |
| startup не требует сети или optional tool | `tests/backend-lifecycle.test.mjs`, `tests/backend-integrations-voices.test.mjs` |
| canonical file не изменяется обычным API | `tests/backend-canonical.test.mjs` |
| абсолютный path/stack trace не попадают в UI | `tests/backend-error-and-logging.test.mjs` |
| тяжёлый процесс не стартует вместе с backend | `tests/backend-resource-guard`/`tests/stage11-resource-guard.test.mjs`, `modules/jobs` |
| документация соответствует реализации | этот отчёт, `docs/specs/archives/021-stage-11-offline-backup-release.md`, `README.md` |
| lockfile воспроизводит установку | `npm run check:offline` - 6/6, `npm run check:deps` - 11/11 |
| backup проходит проверку checksum | `tests/stage11-backup-restore.test.mjs`, `npm run verify:backup` |
| платная лицензия не требуется | Remotion не в root dependency set; renderer - opt-in |
| Remotion не стал обязательной зависимостью | `npm run check:deps` (TC-03-01…06) |
| технические параметры не вернулись в Bible | `tests/backend-bible.test.mjs` |
| импорт потоковый и с лимитами | `tests/backend-assets.test.mjs` |
| root `npm ci` не ставит Remotion/React | `npm run check:offline` (OFFLINE-LOCK-NO-RENDERER, OFFLINE-NODE-MODULES-CLEAN) |
| perimeter проверяет Host/Origin/custom header, слушает только `127.0.0.1` | `tests/backend-perimeter.test.mjs`, `tests/e2e/perimeter.spec.ts` |
| межпроектные связи запрещены | `packages/database/tests/referential-integrity.test.mjs` |
| approval атомарен, порядок archive/approve сохранён | `tests/backend-canonical.test.mjs` (TC-01-01/02) |
| удаление идёт через карантин, журнал и манифест | `tests/backend-quarantine.test.mjs` |
| файл вне манифеста не удаляется | `tests/backend-quarantine.test.mjs` (TC-13-*, TC-17-*) |
| публикация принадлежит backend, устаревшая попытка отклоняется | `tests/backend-job-fencing.test.mjs`, `tests/backend-job-publication.test.mjs` |
| master-холст не настраивается, роли связаны с соотношением | `tests/backend-projects.test.mjs` (TC-15-01…05) |
| browser perimeter проверяет `Origin: null`, `Sec-Fetch-Mode`, адрес сокета | `tests/backend-perimeter.test.mjs`, `tests/e2e/perimeter.spec.ts` |
| карантин не безвозвратная корзина | `tests/backend-quarantine.test.mjs` (TC-17-02, TC-17-11, TC-17-12) |
| архивирование не отменяет `running` job | `tests/backend-projects.test.mjs` (TC-10-01…04) |
| удаление сцены не теряет результаты и audit logs | `tests/backend-episodes-scenes.test.mjs` (TC-11-04/05) |
| публикация захватывается атомарно, durable-манифест до `rename` | `tests/backend-job-publication.test.mjs` (TC-14-10, TC-14-13) |
| пути манифеста канонизированы, symlink не следуются | `tests/backend-quarantine.test.mjs` (TC-13-10…12) |
| операция удаления имеет терминальное состояние | `tests/backend-quarantine.test.mjs` (TC-13-15, TC-17-*) |
| восстановление не перезаписывает файл, сверяет checksum | `tests/backend-quarantine.test.mjs` (TC-17-11, TC-17-12) |
| удаление проекта - отказ по внешнему ключу | `packages/database/tests/triggers-and-checks.test.mjs` |
| для замечаний ревью есть test case | `docs/TEST_SPECIFICATION.md` §21.3 |

Нарушенных гейтов нет.

## Результаты проверок

| Команда | Результат |
|---|---|
| `npm test` | 311 pass / 0 fail / 1 skipped (312) |
| `npm test --workspace @mig-studio/frontend` | 17/17 |
| `npm run typecheck` | 9/9 workspace |
| `npm run build` | 9/9 workspace |
| `npm run check:deps` | 11/11 |
| `npm run check:sqlite` | 17/17 |
| `npm run check:offline` | 6/6 (новый гейт) |
| `npm audit` | 0 уязвимостей |
| `npm run test:e2e` (порты 3231/4341) | 14/14 |

## API и UI

Новых HTTP-эндпоинтов и UI-изменений этап не добавляет: backup, restore, диагностика
и setup - локальные CLI-процедуры владельца, а не сетевые сервисы. Существующий
`GET /api/v1/diagnostics/storage` (orphan-файлы) не менялся: его семантика закреплена
тестом Stage 8 «диагностика не считает файлы canonical и manifests orphan-файлами».
Обзор диагностики storage расширен отдельным CLI-отчётом `scripts/diagnostics.mjs`,
который не меняет состояние студии.

## Ограничения

- Offline-установка требует заранее подготовленного `_cacache`; гейт проверяет
  предусловия, сам `npm ci --offline` в автоматическом прогоне не выполняется.
- Backup не включает `storage/cache`, `storage/temp` и `storage/quarantine`: это
  воспроизводимые и временные данные; карантин живёт по собственной политике хранения.
- Порог свободного места для backup (2 GB по умолчанию в resource guard) и требуемый
  объём под backup считаются на машине владельца; целевой каталог выбирается вручную.
- Числовой срок хранения карантина не назначен (ADR-046) - автоочистка остаётся
  выключенной, это вопрос владельца.
- `npm ci` в этой среде выполняется системным npm `11.6.1`; эталонный npm `11.21.3`
  зафиксирован в `package.json` (`packageManager`).

## Открытые вопросы владельцу

1. Куда штатно складывать production backup: по умолчанию каталог не задаётся, скрипт
   требует явный `--out` вне рабочего storage root (нужна политика хранения копий и
   их ротация).
2. Входит ли `storage/quarantine` в периодический backup или остаётся только
   восстановление из локального карантина.
3. Срок хранения и квота карантина (ADR-046) - без решения автоочистка не включается.
4. Подтверждение, что offline-поставка остаётся «source + `_cacache` + `npm ci --offline`»
   без portable single-file.

## Артефакты

- `scripts/backup.mjs`, `scripts/restore.mjs`, `scripts/verify-backup.mjs`,
  `scripts/diagnostics.mjs`, `scripts/setup.mjs`,
  `scripts/check-offline-install.mjs`, `scripts/lib/backup-utils.mjs`.
- `tests/stage11-backup-restore.test.mjs`, `tests/stage11-scripts.test.mjs`,
  `tests/stage11-resource-guard.test.mjs`, `tests/fixtures/workers/heavy-worker.mjs`.
- `package.json`: скрипты `backup`, `restore`, `verify:backup`, `diagnostics`, `setup`,
  `check:offline`.
- `docs/specs/archives/021-stage-11-offline-backup-release.md`,
  `docs/ARCHITECTURE.md` §13.1, `docs/IMPLEMENTATION_PLAN.md` §7.13,
  `docs/ROADMAP.md` §5.3/§12, `README.md`.
