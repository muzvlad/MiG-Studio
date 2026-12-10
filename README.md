# M&G Studio

Локальная студия производства детского мультсериала «Мирон и Гера».

Студия работает на одном компьютере: Node.js backend (модульный монолит) владеет SQLite и
файловым хранилищем, Vue 3 frontend работает в браузере, тяжёлые операции выполняются
отдельными worker-процессами.

## Требования

| Компонент | Версия |
|---|---|
| Node.js | `24.23.0` (LTS, `>=24.23.0 <25`) |
| npm | `11.21.3` (входит в поставку Node.js `24.23.0`) |
| ОС | Windows; проверено на Windows 11, x64 |

Глобальные инструменты не требуются: всё ставится через npm workspaces.

## Установка и запуск

```powershell
npm ci          # воспроизводимая установка по package-lock.json
npm run typecheck
npm run build
npm run dev     # backend + frontend одновременно
```

Отдельно:

```powershell
npm run dev:backend    # Fastify на http://127.0.0.1:3210
npm run dev:frontend   # Vite на http://127.0.0.1:5173
npm run start:backend  # backend из собранного dist без watch
```

Проверки:

```powershell
npm test        # unit/integration тесты (node --test)
npm run typecheck
npm run build
npm run check:deps
npm run check:sqlite
npm run check:offline  # предусловия офлайн-установки (npm ci --offline)
npm run test:e2e
```

Backup/restore/diagnostics:

```powershell
npm run setup        # зафиксировать факты окружения для offline/install
npm run diagnostics  # локальная диагностика storage/БД
npm run backup -- --out D:\backups\mig-studio-YYYYMMDD
npm run verify:backup -- --backup D:\backups\mig-studio-YYYYMMDD
npm run restore -- --backup D:\backups\mig-studio-YYYYMMDD --to D:\restore\mig-studio
```

Backup включает согласованную копию SQLite (backup API) и каталоги `storage/projects`, `storage/assets`, `storage/renders`, а также `manifest.json` с checksum'ами и версией схемы. Restore выполняется только в новый/пустой каталог вне рабочего storage root.

Офлайн-установка: source + заранее подготовленный npm `_cacache` + `npm ci --offline`. Portable single-file поставка не реализуется; Remotion вынесен в `optional/remotion-renderer` со своим lockfile и не ставится root-установкой. Гейт `npm run check:offline` проверяет предусловия этого пути.

Frontend обращается к backend по same-origin (`/api/v1/...`); в dev-режиме Vite проксирует
`/api` на `http://127.0.0.1:3210`. Адрес API переопределяется переменной сборки
`VITE_API_BASE_URL`, адрес backend для прокси — `MIG_BACKEND_URL`, порт backend —
`MIG_BACKEND_PORT`.

## Структура

```text
apps/backend            Fastify backend
apps/frontend           Vue 3 SPA
packages/shared         runtime-независимые типы
packages/contracts      Zod-контракты API
packages/database       слой доступа к данным на Drizzle ORM (драйвер SQLite — этап 2)
packages/media-core     примитивы медиапайплайна
packages/integrations   контракты адаптеров внешних инструментов
workers/media-worker    Node.js worker для тяжёлых операций
workers/python-worker   обвязка Python worker
optional/remotion-renderer  опциональный React/Remotion renderer (вне root workspaces)
storage/                пользовательские данные (не коммитится)
docs/                   архитектура, решения, риски, отчёты
scripts/                оркестрация workspace-задач и проверки границ
tests/                  автоматические проверки границ зависимостей
```

## Границы зависимостей

Правила зафиксированы в ADR-002 и проверяются автоматически (`npm run check:deps`):

- frontend зависит только от `contracts` и `shared`;
- backend не импортирует код renderer'а — связь только через контракт `RenderAdapter`;
- worker не обращается к SQLite и не публикует результат;
- `optional/remotion-renderer` не входит в root npm workspaces и не устанавливается
  root-установкой: React и Remotion отсутствуют в root lockfile и в `node_modules`.

Root-установка не требует нативного toolchain: в workspace нет пакетов, собираемых
через `node-gyp`. Драйвер SQLite (`better-sqlite3`) подключается на этапе 2 вместе с
решением по MSVC Build Tools — см. `docs/reports/STAGE_01_REPORT.md`, раздел «Отклонения».

## Документация

- `docs/ARCHITECTURE.md` — устройство системы и границы взаимодействия;
- `docs/IMPLEMENTATION_PLAN.md` — этапы реализации Foundation;
- `docs/TECHNICAL_DECISIONS.md` — ADR-001…ADR-049;
- `docs/DATABASE_SCHEMA.md` — схема 22 таблиц;
- `docs/TEST_SPECIFICATION.md` — 186 тест-кейсов;
- `docs/RISKS.md` — реестр рисков;
- `docs/reports/` — отчёты по этапам (Setup Gate, Stage 1).

## Состояние

Реализован этап 1 плана (`docs/IMPLEMENTATION_PLAN.md` §7.3): workspace, toolchain base,
минимальный backend с health endpoint, минимальный frontend и заготовки worker-процессов.
Схема БД, CRUD, очередь задач и остальные подсистемы не реализованы — они относятся к
следующим этапам.
