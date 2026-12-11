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

Для владельца студии достаточно одного файла в корне репозитория:

```bat
start.bat
```

`start.bat` проверяет Node.js, при необходимости выполняет `npm ci`, собирает все
workspace, при первом запуске создаёт базу и начальные данные, поднимает
production-сервер и открывает студию в браузере: <http://127.0.0.1:3210>.
Остановка — `Ctrl+C` в этом же окне. Без открытия браузера: `start.bat --no-open`.

Сценарий запуска не трогает пользовательские данные: база и seed создаются только
если базы ещё нет, а seed идемпотентен. Storage root берётся из `MIG_STORAGE_ROOT`
(относительный путь разрешается от корня репозитория), порт — из `MIG_BACKEND_PORT`.

Вручную (для разработки):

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

## Локальные инструменты производства

Студия собирает настоящий MP4 (1920×1080, 16:9, H.264 + AAC) и синтезирует речь
локально. Инструменты не встраиваются в приложение и устанавливаются владельцем:

| Инструмент | Зачем | Как устанавливается |
|---|---|---|
| FFmpeg (с `ffprobe`) | сборка кадра сцены и проверка результата | каталог `tools/` или `MIG_FFMPEG_PATH`; ищутся и вложенные дистрибутивы |
| Piper (`piper-tts`) | локальный синтез голоса | Python-окружение `tools/piper-venv` и модель `.onnx` в `tools/piper-voices/<label>/` или `storage/voices/<label>/` |
| Windows SAPI | резервный синтез голоса | системные голосы Windows |

Без FFmpeg студия работает как обычно, но постановка рендера отклоняется с
`RENDER_ENGINE_UNAVAILABLE`. Без Piper и SAPI звук можно получить ручным импортом
аудиофайла через Asset Manager — сцена принимает его как обычный ассет категории
`audio`. Фактическая доступность движков видна в интерфейсе («Постановка сцены») и
в `GET /api/v1/production/engines`.

Тяжёлые задачи выполняются последовательно (одна одновременно). Пороги resource
guard настраиваются окружением: `MIG_MIN_FREE_DISK_BYTES`,
`MIG_MIN_FREE_MEMORY_BYTES`.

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
- `docs/IMPLEMENTATION_PLAN.md` — этапы реализации Foundation и производственный срез;
- `docs/TECHNICAL_DECISIONS.md` — ADR-001…ADR-049;
- `docs/DATABASE_SCHEMA.md` — схема 22 таблиц;
- `docs/TEST_SPECIFICATION.md` — 186 тест-кейсов;
- `docs/RISKS.md` — реестр рисков;
- `docs/specs/archives/` — спецификации этапов;
- `docs/reports/` — отчёты по этапам (Setup Gate, Stage 1…12, code review).

## Состояние

Реализованы этапы 1—11 плана (`docs/IMPLEMENTATION_PLAN.md` §7) и этап 12
«First Episode Pipeline» (§7.14): студия управляет проектами, Библией,
Production Settings, Output Profiles, персонажами, эпизодами и сценами; работают
Asset Manager с карантином, Canonical Workflow, Integration Registry, реестр
voice-моделей, Job Manager с Worker Protocol, offline-установка, backup/restore и
release-гейты.

Этап 12 добавил производственный срез: на странице эпизода появился блок
«Постановка сцены» (слои, персонажи, предметы, реплики, локальный голос,
настройки анимации), а задача `render_scene` собирает настоящий MP4 1920×1080
16:9 со звуком через FFmpeg и публикует его в `storage/renders/<job-id>/`.
Проверяется это не записями в БД, а самим файлом: `ffprobe` читает готовый MP4,
сравниваются кадры с анимацией, проверяется отдача с HTTP Range.

Не реализовано и остаётся в Roadmap: Remotion-композиции и episode assembly,
OpenToonz round-trip, 9:16 secondary output, preview render 1280×720, QC
checklist, archive/export и multi-project workflows.

Запуск для владельца закрыт файлом `start.bat`: один файл собирает проект,
поднимает production-сервер и открывает студию в браузере. Спецификация:
`docs/specs/archives/023-stage-13-windows-launcher.md`.
