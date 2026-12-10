# Спецификация 021: Этап 11 «Offline, backup, license gates и release gates»

Статус: выполнена (10.12.2026), архивирована.

## Контекст

Этап 11 закрывает Foundation целиком: acceptance criteria `docs/ROADMAP.md` §5.3,
offline-установку из исходников, production backup/restore, диагностику окружения и
release-гейты. Требования этапа: `docs/IMPLEMENTATION_PLAN.md` §7.13, подэтапы
1.15, 1.22, 1.14; архитектурные ограничения: `docs/ARCHITECTURE.md` §13.1, §14,
§16; перечень проверок: `docs/TEST_SPECIFICATION.md` (TC-09-10, TC-13-*, TC-14-*,
TC-16-*, TC-17-*).

Границы этапа:

- production backup/restore — отдельный механизм, не подмена pre-migration копии из
  `scripts/migrate.mjs`;
- offline source install через перенесённый npm `_cacache` и `npm ci --offline`;
  portable single-file поставка не реализуется;
- механизмы Stage 1–10 (backend, домен, Job Manager, Asset Manager, карантин,
  canonical workflow, Integration Registry, production UI, browser perimeter) не
  дублируются и не меняются;
- схема БД и применённые миграции не редактируются;
- тяжёлые операции при старте не выполняются.

## Решение 1. Production backup (`scripts/backup.mjs`)

Backup собирается в каталог **вне** рабочего storage root и состоит из:

1. согласованной копии SQLite через SQLite backup API
   (`packages/database/src/connection/backup-database.ts`, `createDatabaseBackup`) —
   WAL-safe snapshot, `integrity_check` выполняется на копии;
2. `storage/projects`, `storage/assets`, `storage/renders` — файлы копируются с
   сохранением структуры, symlink пропускаются;
3. `manifest.json` — формат `mig-studio-backup-v1`: время создания, версия схемы,
   результат `integrity_check`, счётчики и для каждого файла путь, размер и SHA-256.

Копия БД сохраняется под каноническим именем `storage/database/mig-studio.db`, чтобы
restore не зависел от timestamp-имени файла.

Отказ: каталог backup внутри storage root; непустой каталог назначения; отсутствующая
БД (backup БД пропускается, каталоги копируются).

## Решение 2. Restore (`scripts/restore.mjs`) и проверка (`scripts/verify-backup.mjs`)

Restore:

- принимает manifest формата `mig-studio-backup-v1`;
- сверяет SHA-256 **каждого** файла до копирования и после копирования;
- копирует payload в целевой каталог, который обязан быть новым или пустым;
- запрещён целевой каталог внутри рабочего storage root — рабочая студия не
  перезаписывается никогда;
- отказ при несовпадении checksum останавливает restore.

`verify-backup.mjs` — read-only проверка целостности backup (размер + SHA-256).

## Решение 3. Диагностика и setup (`scripts/diagnostics.mjs`, `scripts/setup.mjs`)

- `diagnostics.mjs` — отчёт о storage (проекты, ассеты, renders, temp, карантин) и о
  БД (версия схемы, `integrity_check`, `foreign_key_check`, число миграций, PRAGMA);
  ничего не изменяет.
- `setup.mjs` — фиксирует факты окружения для воспроизводимой установки: Node.js, npm,
  путь npm cache, наличие lockfile'ов, свободное место, режим offline-установки.

Оба скрипта не выполняют установку, не скачивают пакеты и не запускают тяжёлые
операции.

## Решение 4. Offline-гейт (`scripts/check-offline-install.mjs`)

Отдельный блокирующий гейт `npm run check:offline` проверяет предусловия офлайн-установки:

| Проверка | Смысл |
|---|---|
| `OFFLINE-LOCKFILE` | root `package-lock.json` существует |
| `OFFLINE-LOCK-NO-RENDERER` | root lockfile не содержит Remotion/React |
| `OFFLINE-RENDERER-LOCK` | renderer изолирован собственным lockfile |
| `OFFLINE-RENDERER-NOT-INSTALLED` | renderer не установлен в root-дереве |
| `OFFLINE-NPM-CACHE` | npm cache содержит `_cacache` |
| `OFFLINE-NODE-MODULES-CLEAN` | root `node_modules` без renderer-пакетов |

## Решение 5. Acceptance matrix и release-гейты

- Матрица из 53 acceptance criteria с указанием реализации и проверки — в отчёте
  `docs/reports/STAGE_11_REPORT.md`.
- Release-гейты `docs/ROADMAP.md` §12 проверены полным прогоном: `npm test`,
  `npm run typecheck`, `npm run build`, `npm run check:deps`, `npm run check:sqlite`,
  `npm run check:offline`, `npm audit`, `npm run test:e2e`.
- Browser-level perimeter-проверки (TC-16-10…TC-16-13) выполняются отдельным
  Playwright-прогоном и не смешиваются с `inject`-тестами.

## Тесты

| Файл | Назначение |
|---|---|
| `tests/stage11-backup-restore.test.mjs` | backup/verify/restore: состав payload, manifest, отказ при подмене файла, отказ при непустом каталоге, отказ restore в рабочий storage root, читаемость восстановленной БД, неизменность источника |
| `tests/stage11-scripts.test.mjs` | `setup.mjs`, `diagnostics.mjs`, `check-offline-install.mjs`: факты offline/install, отчёт по storage, зелёный offline-гейт |

## Документация

- `docs/ARCHITECTURE.md` §13.1 — фактический состав backup, restore и offline-гейт;
- `docs/IMPLEMENTATION_PLAN.md` §7.13 — статус этапа;
- `docs/ROADMAP.md` §5.3, §12 — ссылка на матрицу доказательств и статус гейтов;
- `docs/reports/STAGE_11_REPORT.md` — отчёт этапа;
- `README.md` — команды backup/restore/diagnostics/offline.

## Ограничения

- offline-установка требует заранее подготовленного `_cacache`; гейт проверяет
  предусловия, сам `npm ci --offline` в CI не выполняется;
- backup не включает `storage/cache`, `storage/temp` и `storage/quarantine`: это
  воспроизводимые и временные данные, карантин живёт своей политикой хранения;
- числовой срок хранения карантина не назначен (ADR-046) — вопрос владельца;
- portable single-file поставка не реализуется (решение владельца зафиксировано в
  §7.13).
