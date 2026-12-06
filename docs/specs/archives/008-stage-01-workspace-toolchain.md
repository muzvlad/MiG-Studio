# Спецификация 008: Stage 1 — Workspace и toolchain base

## Цель

Реализовать этап 1 плана (`docs/IMPLEMENTATION_PLAN.md` §7.3, подэтапы Roadmap 1.2 и 1.14 частично): создать монорепозиторий npm workspaces с единым TypeScript base, минимальным Fastify backend, минимальным Vue 3 frontend, заготовками worker-процессов и документированной границей Remotion вне root workspaces.

## Границы задачи

Входит в работу:

- корневой `package.json` с npm workspaces, `tsconfig.base.json`, воспроизводимый `package-lock.json`;
- workspace-пакеты `packages/shared`, `packages/contracts`, `packages/database`, `packages/media-core`, `packages/integrations`;
- приложения `apps/backend` (Fastify, health endpoint, graceful shutdown) и `apps/frontend` (Vue 3 + Vite, стартовый экран с проверкой backend health);
- worker-заготовки `workers/media-worker`, `workers/python-worker` с отдельной сборкой;
- каталог `optional/remotion-renderer` вне root workspaces: `package.json`, собственный lockfile, README; без установки React/Remotion;
- `storage/` с README и `.gitkeep`;
- корневые скрипты typecheck/build/clean/test и проверка границ зависимостей;
- проверки: typecheck, build, runtime (backend health, frontend page, обращение frontend к backend), `npm ci`, повторные typecheck/build, dependency audit;
- отчёт `docs/reports/STAGE_01_REPORT.md`.

Не входит в работу:

- подключение SQLite, Drizzle-схема, миграции, seed;
- CRUD проектов, эпизодов, сцен, персонажей, ассетов;
- browser perimeter, CORS, авторизация, audit;
- Job Manager, Worker Protocol, fencing, публикация результата, очередь;
- реальная обработка медиа, FFmpeg, ComfyUI, Piper, Remotion, React;
- редактор сцен и функциональный UI;
- Python-приложение и Python-пакеты;
- изменения принятых архитектурных решений: расхождения фиксируются в отчёте, а не исправляются молча.

## Обязательные входные данные

`docs/IMPLEMENTATION_PLAN.md` (§3, §4, §7.3, §11.5, §15.1), `docs/ARCHITECTURE.md` (§4, §6.2, §14.1.1), `docs/TECHNICAL_DECISIONS.md` (ADR-002, ADR-004, ADR-016, ADR-017, ADR-021, ADR-031), `docs/ROADMAP.md` (§3, §5.1, §12), `docs/TEST_SPECIFICATION.md` (TC-03-01…TC-03-06), `docs/RISKS.md` (R-01, R-12, R-15, R-28, R-39, R-47, R-53), `docs/reports/SETUP_GATE_REPORT.md`.

## Порядок работы

1. Проверка Git, окружения и фактических версий Node.js/npm.
2. Фиксация архитектурных границ этапа: dependency matrix по ADR-002, Remotion вне root workspaces по ADR-031.
3. Создание root-конфигурации: `package.json`, `tsconfig.base.json`, `.gitignore`, `README.md`.
4. Создание workspace-пакетов и приложений с явными project references.
5. Создание worker-заготовок и каталога `optional/remotion-renderer` с отдельным lockfile без установки React/Remotion.
6. Установка зависимостей, генерация root lockfile.
7. Typecheck и build всех workspace-пакетов, приложений и worker'ов.
8. Runtime-проверки: backend health, frontend page, обращение frontend к backend через API base URL.
9. Dependency audit: отсутствие React/Remotion, циклов, дубликатов версий, проверка границ импортов.
10. Чистая установка `npm ci` и повторные typecheck/build.
11. Написание `docs/reports/STAGE_01_REPORT.md`.
12. Перенос спецификации в `docs/specs/archives/008-stage-01-workspace-toolchain.md`.

## Критерии приёмки

- root `npm ci` проходит, lockfile воспроизводим;
- `npm run typecheck` и `npm run build` проходят для всех workspace;
- TypeScript strict, `noUncheckedIndexedAccess`, без `any`;
- backend поднимается на `127.0.0.1:3210` и отвечает на `GET /api/v1/health`;
- frontend собирается, запускается и проверяет backend через конфигурируемый API base URL;
- workers собираются отдельно;
- root lockfile и `npm ls` не содержат `react`, `react-dom`, `remotion`, `@remotion/*`;
- `optional/remotion-renderer` имеет собственный lockfile, не входит в root workspaces, не участвует в root typecheck/build;
- тест границ зависимостей (TC-03-01…TC-03-04) проходит автоматически;
- ни одна функция следующих этапов не реализована.

## Фактический результат

См. `docs/reports/STAGE_01_REPORT.md`.

Отклонения от плана и ADR, зафиксированные по итогам этапа (решения не принимались молча):

1. `better-sqlite3 13.2.0` исключён из зависимостей `packages/database`: npm `11.21.3` синтезирует `node-gyp rebuild` для пакетов с `binding.gyp`, а MSVC Build Tools в среде отсутствуют, из-за чего `npm ci` падал. Типы драйвера подключены через `@types/better-sqlite3 9.6.0` (dev-зависимость). Выбор способа нативной сборки на этапе 2 вынесен владельцу.
2. TC-03-05 и TC-03-06 требуют CRUD (этап 4) и Job Manager (этап 5); на этапе 1 автоматизированы проверяемая часть и предусловия, полное выполнение перенесено на этапы 5 и 9.
3. Версия `better-sqlite3 13.2.0` не зафиксирована в ADR-023, ROADMAP, RISKS и TOOLING_COMPATIBILITY — предложение setup-отчёта требует подтверждения владельца.
4. `skipLibCheck: true` в `tsconfig.base.json` — сознательный выбор, зафиксированный в отчёте.
