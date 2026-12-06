# Отчёт Stage 1: Workspace и toolchain base

**Этап:** 1 «Workspace и toolchain base» (`docs/IMPLEMENTATION_PLAN.md` §7.3, подэтапы Roadmap 1.2 и 1.14 частично)
**Дата выполнения:** 06.12.2026
**Спецификация:** `docs/specs/archives/008-stage-01-workspace-toolchain.md`
**Исходное состояние:** Git `main`, HEAD `d856eae` (`docs: add setup gate report and archived specification`), рабочее дерево чистое
**Итоговый статус этапа:** **COMPLETE с зафиксированными отклонениями** (раздел 11). Отклонения не меняют архитектуру молча: каждое требует решения владельца.

Легенда статусов: **PASS** — проверка выполнена и прошла; **FAIL** — проверка выполнена и не прошла; **N/A** — проверка неприменима к этапу; **DEFERRED** — проверка отложена до этапа, где существует её функциональная предпосылка.

---

## 0. Сводка результатов

| # | Проверка | Статус | Раздел |
|---:|---|---|---|
| 1 | `npm install` в чистом workspace | PASS | 8 |
| 2 | `npm ci` из чистого клона по lockfile (113 пакетов, 0 уязвимостей) | PASS | 8 |
| 3 | Workspaces: 9 пакетов, все workspace-ссылки разрешены, `npm ls --all` без конфликтов | PASS | 8 |
| 4 | `npm run typecheck` на TypeScript `6.0.3` + `vue-tsc 3.4.0`, strict, без `any` | PASS | 3, 9 |
| 5 | `npm run build` для 9 workspace (пакеты, backend, frontend, 2 worker) | PASS | 9 |
| 6 | Backend поднимается на `127.0.0.1:3210`, `GET /api/v1/health` → 200 | PASS | 10 |
| 7 | Backend корректно завершается (`app.close()` освобождает порт, неверный порт → код выхода `1`) | PASS | 10 |
| 8 | Frontend dev-сервер отдаёт страницу (200) и обращается к backend через API base URL | PASS | 10 |
| 9 | Frontend production-сборка (`vite preview`) отдаёт страницу и проходит health через прокси | PASS | 10 |
| 10 | Frontend проверен в реальном браузере: статус «Backend доступен», 0 ошибок в console | PASS | 10 |
| 11 | Root `npm run dev` поднимает backend + frontend одновременно и корректно останавливает дерево процессов | PASS | 10 |
| 12 | TC-03-01: root lockfile и `npm ls` без Remotion/React | PASS | 9 |
| 13 | TC-03-02: renderer не объявлен в root workspaces | PASS | 9 |
| 14 | TC-03-03: у renderer отдельный lockfile | PASS | 9, 7 |
| 15 | TC-03-04: backend и packages не импортируют renderer-код | PASS | 9 |
| 16 | TC-03-05: предусловие «renderer не установлен» + запуск студии без renderer'а | PASS (часть) / DEFERRED (CRUD и demo job) | 9, 11 |
| 17 | TC-03-06: контракт `RENDER_ADAPTER_UNAVAILABLE` объявлен; HTTP 409 | PASS (контракт) / DEFERRED (постановка job) | 9, 11 |
| 18 | ADR-002: матрица внутренних зависимостей и отсутствие циклов | PASS | 9 |
| 19 | Каталог `storage/` существует с README и `.gitkeep`, пользовательских файлов в Git нет | PASS | 8 |
| 20 | `npm run clean` удаляет только артефакты сборки | PASS | 9 |
| 21 | Нативный драйвер SQLite в root-зависимостях | **DEVIATION** — исключён намеренно, см. §11.1 | 11 |
| 22 | Синхронизация ADR-023 / ROADMAP / RISKS / TOOLING_COMPATIBILITY с фактической версией `13.2.0` | **DEVIATION** — требует решения владельца, см. §11.2 | 11 |

Итог: 18 PASS, 2 частично DEFERRED, 2 зафиксированных отклонения (всего 22 проверки). Обязательные пункты чек-листа `docs/ROADMAP.md` §12 и `docs/IMPLEMENTATION_PLAN.md` §15 выполнены.

---

## 1. Окружение и фактические версии

| Параметр | Значение | Источник |
|---|---|---|
| Node.js | `v24.23.0` (portable, `D:\tools\node-v24.23.0-win-x64`) | ADR-003, ROADMAP §3; путь установки — setup-отчёт §4.2 |
| npm | `11.21.3` | ADR-017, setup-отчёт §4.1 |
| ОС | Windows 11 x64 (build `10.0.26300`) | setup-отчёт §4 |
| npm cache | `D:\npm-cache` (`npm config get cache`) | setup-отчёт §5 |
| Git | `main`, origin `https://github.com/muzvlad/MiG-Studio.git`, HEAD до начала работ `d856eae` | setup-отчёт §1 |
| Системный Node.js | `24.11.0` остаётся по умолчанию; во всех npm/node-командах использовался portable `24.23.0` через `PATH` | открытый вопрос владельца (setup-отчёт §9.2) |

Все npm- и node-команды этапа выполнялись с префиксом PATH:

```powershell
$env:PATH="D:\tools\node-v24.23.0-win-x64;$env:PATH"
```

Фактические версии установленных пакетов зафиксированы в `package-lock.json` и воспроизводимы exact pin'ами (ADR-017).

---

## 2. Структура workspace

Создан настоящий npm-workspaces монорепозиторий (ADR-002, план §3.1). Root `package.json` объявляет три glob'а:

```json
"workspaces": ["apps/*", "packages/*", "workers/*"]
```

| Workspace | Назначение | Runtime-зависимости |
|---|---|---|
| `apps/backend` | Fastify backend, composition root, health | `fastify 5.12.8`, `@mig-studio/contracts 0.1.0` |
| `apps/frontend` | Vue 3 SPA | `vue 3.5.47`, `@mig-studio/contracts 0.1.0` |
| `packages/shared` | runtime-независимые типы и value types | нет |
| `packages/contracts` | Zod-контракты API | `zod 4.6.7`, `@mig-studio/shared 0.1.0` |
| `packages/database` | слой доступа к данным на Drizzle ORM | `drizzle-orm 0.45.4`; dev: `@types/better-sqlite3 9.6.0` |
| `packages/media-core` | примитивы медиапайплайна (пути, хеши, MIME) | `@mig-studio/shared 0.1.0` |
| `packages/integrations` | контракты адаптеров внешних инструментов | `@mig-studio/shared 0.1.0` |
| `workers/media-worker` | Node.js worker для тяжёлых операций | нет |
| `workers/python-worker` | обвязка Python worker'а, версия протокола | нет |

Root dev-зависимости: `typescript 6.0.3`, `@types/node 24.19.4`.

Каталог `optional/remotion-renderer` **не входит** в root workspaces (ADR-031) и имеет собственный `package.json` и `package-lock.json` (раздел 7).

Каталог `storage/` создан с `README.md` и `.gitkeep`; `.gitignore` исключает `storage/*`, кроме этих двух файлов, поэтому пользовательских данных в Git не будет.

Все девять workspace-пакетов связаны через `exports` и TypeScript project references; `node_modules/@mig-studio/*` — junction'ы на каталоги пакетов.

---

## 3. Конфигурация TypeScript и правила компиляции

Единый базовый конфиг `tsconfig.base.json`, все пакеты наследуют его через `extends`:

- `strict: true`, `noUncheckedIndexedAccess: true`, `exactOptionalPropertyTypes: true`;
- `noImplicitOverride`, `noImplicitReturns`, `noFallthroughCasesInSwitch`, `noUnusedLocals`, `noUnusedParameters`;
- `useUnknownInCatchVariables: true`, `verbatimModuleSyntax: true`, `isolatedModules: true`;
- `module`/`moduleResolution`: `NodeNext` для backend, пакетов и worker'ов; `ESNext` + `Bundler` — для frontend (Vite), `NodeNext` — для `vite.config.ts`;
- `composite: true` в библиотечных пакетах — project references собираются в топологическом порядке.

Проверено: в исходниках проекта нет ни одного вхождения `any` (`: any`, `<any>`, `as any`, `any[]`) — поиск по `apps/`, `packages/`, `workers/` даёт 0 совпадений.

Сознательное отклонение: `skipLibCheck: true` (см. §11.3) — ошибки внутри `.d.ts` сторонних пакетов не проверяются, код проекта проверяется полностью.

---

## 4. Backend

Файлы: `apps/backend/src/index.ts` (entrypoint), `server.ts` (сборка Fastify), `config.ts` (конфигурация), `modules/health/health-route.ts` (единственный маршрут).

- **Bind:** только `127.0.0.1` (ADR-030), порт `3210` по умолчанию, переопределяется `MIG_BACKEND_PORT` (архитектура §10.7).
- **Health:** `GET /api/v1/health` → `200`, `Content-Type: application/json; charset=utf-8`, тело `{"status":"ok","service":"mig-studio-backend","uptimeSeconds":0.543}`. Форма ответа задаётся Zod-схемой `healthResponseSchema` в `packages/contracts` — backend собирает ответ и проверяет его этой же схемой.
- **Завершение процесса:** обработчики `SIGINT`/`SIGTERM` вызывают `app.close()`; повторный сигнал игнорируется. Ошибка конфигурации порта печатается в stderr и завершает процесс с кодом `1`.
- **Чего нет:** SQLite-подключения, схемы, миграций, CRUD, авторизации, perimeter'а, очереди, `X-Mig-Request`-проверок — они принадлежат этапам 2–5.

Контракт health-ответа вынесен в `packages/contracts`, чтобы frontend и backend использовали одну схему: расхождение формы данных не может пройти незамеченным.

---

## 5. Frontend

Файлы: `apps/frontend/src/main.ts`, `App.vue`, `modules/health/HealthPanel.vue`, `shared/api/client.ts`, `app/config.ts`, `styles/tokens.css`, `env.d.ts`, `vite.config.ts`.

- **Стек:** Vue `3.5.47` (Composition API, `<script setup lang="ts">`), Vite `8.4.1`, `@vitejs/plugin-vue 6.1.1`, `vue-tsc 3.4.0`.
- **API base URL:** конфигурируется переменной сборки `VITE_API_BASE_URL`; пустое значение означает same-origin (`/api/v1/...`). В dev-режиме Vite проксирует `/api` на `MIG_BACKEND_URL` (по умолчанию `http://127.0.0.1:3210`) — это снимает необходимость CORS до появления perimeter'а на этапе 3.
- **Стартовый экран:** показывает факт запуска frontend, адрес health-endpoint'а, время работы backend и кнопку повторной проверки. Никаких макетов будущих экранов, проектов, сцен или библиотеки ассетов.
- **Типизация ответа:** клиент разбирает ответ той же Zod-схемой `healthResponseSchema`, что и backend.
- **Состояния:** `idle` → `checking` → `ok` / `error`; ошибка показывается текстом, статус объявляется через `role="status"` и `aria-live="polite"`, у кнопки есть `:focus-visible`-состояние и учёт `prefers-reduced-motion`.

---

## 6. Worker-процессы

| Worker | Состояние на этапе 1 | Сборка |
|---|---|---|
| `workers/media-worker` | entrypoint печатает сообщение о том, что протокол появится на этапе 5; ключ `--version` печатает `media-worker 0.1.0`; завершается с кодом `0` | `tsc -b`, отдельный `dist/index.js`, отдельный `tsconfig.json` |
| `workers/python-worker` | entrypoint + константа `WORKER_PROTOCOL_VERSION = '1.0'` (архитектура §10.5.1); Python-процесс, JSON Lines и Python-пакеты не создаются | `tsc -b`, отдельный `dist/index.js`, отдельный `tsconfig.json` |

Чего нет: очереди, heartbeat, fencing, retry, публикации результата, вызова FFmpeg/Remotion, доступа к SQLite, импорта внутренних пакетов (у обоих worker'ов на этапе 1 нет runtime-зависимостей — это минимизирует поверхность протокола).

---

## 7. Граница Remotion: `optional/remotion-renderer`

Каталог существует **вне** root workspaces и содержит:

- `package.json` с exact pin'ами `@remotion/cli 4.0.548`, `remotion 4.0.548`, `react 19.3.1`, `react-dom 19.3.1`;
- собственный `package-lock.json` (139 502 байта), созданный командой `npm install --package-lock-only --ignore-scripts` — установка не выполнялась, `node_modules` не создано;
- `README.md` с правилами границы и условием установки.

Проверено: root `npm ci` не меняет `optional/remotion-renderer/package-lock.json` и не создаёт `optional/remotion-renderer/node_modules`; root lockfile не содержит `remotion`, `@remotion/*`, `react`, `react-dom`.

Renderer не установлен и не участвует в root `typecheck`/`build`. Связь backend'а с renderer'ом существует только как контракт `RenderAdapter` в `packages/integrations` и код `RENDER_ADAPTER_UNAVAILABLE` — искусственная связь Vue↔React-renderer не создавалась.

Найдено при проверке: в дереве зависимостей renderer'а — 6 advisory уровня high (`ws 8.0.0–8.22.2` в `@remotion/renderer 4.0.548`); `npm audit fix --force` предлагает откат на `@remotion/cli 3.0.23`, то есть breaking change. Root-установка при этом чиста: `npm audit` в корне — 0 уязвимостей. Адvisory зафиксирован как обязательная проверка до установки renderer'а на этапе 9 (Animation and Render) — см. §11.4.

---

## 8. Зависимости, lockfile и чистая установка

### 8.1. Установка

| Операция | Результат |
|---|---|
| `npm install` | 104 пакета добавлено, 123 проверено, 0 уязвимостей |
| `npm ci` (после удаления `node_modules`) | 113 пакетов добавлено, 123 проверено, 0 уязвимостей, ~7 с |
| `npm ls --all` | код выхода `0` — конфликтов и unmet peer-зависимостей нет |
| `npm ls remotion @remotion/cli react react-dom` | `(empty)`, код выхода `1` — пакеты отсутствуют (ожидаемо по TC-03-01) |

### 8.2. Lockfile

- `package-lock.json` (lockfileVersion 3) присутствует и коммитится: 149 записей пакетов, 138 уникальных имён верхнего уровня.
- **Дубликаты версий на уровне проекта: 0.** Все версии зафиксированы exact pin'ами; транзитивные зависимости зафиксированы lockfile'ом.
- Единственная транзитивная дупликация — `fast-uri`: `4.2.4` в корне и `3.1.9` в `node_modules/ajv/node_modules/`. Причина — требования upstream: `ajv 8.20.0` требует `fast-uri ^3.0.1`, а `@fastify/ajv-compiler` и `fast-json-stringify` — `fast-uri ^4.0.0`. Дубликация не связана с решениями проекта и устраняется только патчем upstream; на этапе 1 не влияет на работу.
- Root lockfile не содержит: `react`, `react-dom`, `remotion`, `@remotion/*`, `better-sqlite3`, облачных SDK, AI SDK, ComfyUI, Piper, FFmpeg-пакетов, OpenToonz.

### 8.3. Соответствие ограничениям по зависимостям

| Ограничение | Статус |
|---|---|
| Нет React/Remotion в root/frontend/backend/общем lockfile | выполнено |
| Нет облачных SDK, AI SDK, ComfyUI, Piper, FFmpeg, OpenToonz | выполнено |
| Нет Python-пакетов в workspace | выполнено (python-worker — только Node.js-обвязка) |
| Exact pins (ADR-017) | выполнено для всех прямых зависимостей |
| Только необходимые зависимости | выполнено: нативный SQLite-драйвер исключён (§11.1) |

---

## 9. Автоматизированные проверки

### 9.1. Скрипты root

| Скрипт | Назначение | Результат |
|---|---|---|
| `npm run typecheck` | typecheck всех 9 workspace в топологическом порядке | PASS, ~3.8 с |
| `npm run build` | сборка всех 9 workspace | PASS, ~2.2 с (frontend: 116 модулей, ~0.1 с) |
| `npm test` | `node --test` по `tests/**/*.test.mjs` | PASS, 13 тестов |
| `npm run check:deps` | 11 проверок границ зависимостей | PASS, 0 провалов |
| `npm run clean` | удаление `dist` и `.tsbuildinfo` (18 целей), без удаления `node_modules` и lockfile | PASS |
| `npm run dev` | backend + frontend одновременно | PASS (раздел 10) |

Порядок workspace зафиксирован в `scripts/workspace-tasks.mjs`: пакеты → backend → worker'ы → frontend. Это гарантирует, что `.d.ts` соседних пакетов уже собраны.

### 9.2. Проверки границ зависимостей (TC-03-01…TC-03-06)

Реализованы в `scripts/lib/dependency-boundaries.mjs`, вызываются из `npm run check:deps` и из `npm test`:

| ID | Проверка | Результат |
|---|---|---|
| TC-03-01 | root lockfile без `react`, `react-dom`, `remotion`, `@remotion/*` | PASS |
| TC-03-01-INSTALL | в root `node_modules` нет renderer-пакетов | PASS |
| TC-03-02 | root `package.json` не объявляет renderer в workspaces | PASS |
| TC-03-03 | `optional/remotion-renderer/package-lock.json` существует и фиксирует `remotion` | PASS |
| TC-03-04 | в `apps/` и `packages/` нет импортов `react`, `react-dom`, `remotion`, `@remotion/*` | PASS |
| TC-03-05-PRECONDITION | renderer не установлен (`optional/remotion-renderer/node_modules` отсутствует) | PASS |
| TC-03-06-CONTRACT | `packages/integrations` экспортирует `RENDER_ADAPTER_UNAVAILABLE` | PASS |
| ADR-002-MATRIX | внутренние зависимости соответствуют матрице (9 пакетов) | PASS |
| ADR-002-CYCLES | в графе workspace-зависимостей нет циклов | PASS |
| ADR-031-TSCONFIG | renderer не входит в tsconfig-ссылки основного приложения | PASS |
| ADR-012-EXTERNAL | root-зависимости без внешних AI/медиа-инструментов (15 проверяемых имён) | PASS |

Полное выполнение TC-03-05 и TC-03-06 требует CRUD (этап 4) и Job Manager (этап 5) — на этапе 1 их функциональной предпосылки ещё нет. Исполняемая на этом этапе часть (старт студии без renderer'а, предусловие отсутствия renderer'а, контракт кода ошибки) автоматизирована; остаток перенесён в этап 5/9 — см. §11.5.

---

## 10. Runtime-проверки

### 10.1. Backend

| Проверка | Результат |
|---|---|
| Старт `node apps/backend/dist/index.js` | поднялся на `http://127.0.0.1:3210`, `{"level":30,...,"msg":"Server listening at http://127.0.0.1:3210"}` |
| `GET /api/v1/health` | `200`, `application/json; charset=utf-8`, `{"status":"ok","service":"mig-studio-backend","uptimeSeconds":0.543}` |
| `GET /api/v1/projects` (не реализовано на этапе 1) | `404` — лишних маршрутов нет |
| `app.close()` (тот же путь, что и в обработчике сигнала) | порт перестаёт отвечать — завершение корректное |
| `MIG_BACKEND_PORT=abc` | stderr: «backend не запустился: MIG_BACKEND_PORT должен быть целым числом от 1 до 65535, получено: abc», код выхода `1` |

### 10.2. Frontend

| Проверка | Результат |
|---|---|
| Dev-сервер `http://127.0.0.1:5173/` | `200`, `text/html`, отдаётся `index.html` с `/src/main.ts` |
| Dev-прокси `http://127.0.0.1:5173/api/v1/health` | `200`, `{"status":"ok","service":"mig-studio-backend","uptimeSeconds":0.623}` |
| Production-сборка + `vite preview` на `http://127.0.0.1:4173/` | `200`, отдаются собранные `/assets/index-*.js` и `/assets/index-*.css` |
| Прокси preview → backend | `200`, тело health-ответа |
| Root `npm run dev` | backend и frontend подняты одновременно; health через прокси — `200`; дерево процессов завершается полностью (`taskkill /T`) без «осиротевших» процессов |

### 10.3. Проверка в браузере

Страница открыта в Chromium (встроенный браузер OpenCode) по адресу `http://127.0.0.1:5173/`:

- отрисованы заголовок «Производственный каркас запущен», панель «Состояние backend», адрес endpoint'а и таймер времени работы процесса;
- статус **«Backend доступен»** (зелёный индикатор), счётчик uptime обновляется;
- запрос `GET /api/v1/health` выполнен из браузера через same-origin прокси: `200`;
- консоль: **0 сообщений и 0 uncaught-ошибок**;
- кнопка «Проверить backend» отрабатывает повторную проверку без перезагрузки страницы.

---

## 11. Отклонения от ADR/плана и открытые вопросы

### 11.1. Нативный драйвер SQLite не входит в зависимости workspace (главное отклонение)

**Факт.** `npm ci` с `better-sqlite3 13.2.0` в зависимостях падает на этой машине:

```text
npm error command failed
npm error command C:\WINDOWS\system32\cmd.exe /d /s /c node-gyp rebuild
npm error gyp ERR! find VS You need to install the latest version of Visual Studio
```

**Причина.** npm `11.21.3` синтезирует install-скрипт `node-gyp rebuild` для любого пакета, у которого на диске есть `binding.gyp` и нет собственного install-скрипта (проверено в `node_modules/npm/node_modules/@npmcli/arborist/lib/install-scripts.js`, строки 65–72). `better-sqlite3 13.2.0` публикует `binding.gyp` в tarball, но собственного install-скрипта не имеет: бинарники поставляются внутри пакета (`prebuilds/win32-x64.node`) и загружаются в рантайме без компиляции. Сборка требует MSVC Build Tools, которых в среде нет (setup-отчёт §9.2, п. 5). Первая установка (`npm install`) проходит, потому что на момент сбора install-скриптов пакет ещё не распакован на диск; воспроизводимая установка (`npm ci`) — падает.

**Что фактически работает.** Драйвер проверен отдельно (вне workspace, во временном каталоге): `better-sqlite3 13.2.0` под Node `24.23.0` открывает `:memory:`-базу, включает WAL, выполняет `create table`/`insert`/`select` и возвращает `{a:42}` — то есть пакет работоспособен без компиляции. Проблема не в драйвере, а в том, что npm требует C++-toolchain для его установки.

**Решение на этапе 1.** `better-sqlite3` исключён из зависимостей `packages/database`; вместо него подключён `@types/better-sqlite3 9.6.0` (dist-tag `ts6.0`, exact pin) как dev-зависимость, чтобы типы Drizzle-драйвера разрешались точно, без деградации к `any`. Root-установка теперь не требует нативного toolchain: в lockfile нет ни одного пакета, собираемого через `node-gyp`.

**Обоснование по границам этапа.** Этап 1 запрещает SQLite-подключение, схему и миграции; драйвер на этом этапе не используется ни в одной строке кода. Критерий приёмки этапа — «`npm ci` проходит из чистого клона по lockfile» — с драйвером не выполняется. Побочный эффект: риск R-15/R-39 по нативной установке не может проявиться на этапе 1 и будет проверяться заново на этапе 2.

**Что нужно от владельца (этап 2).** Выбрать один из вариантов и оформить его:

1. Установить MSVC Build Tools 2022 с workload «Desktop development with C++» — тогда `npm ci` собирает драйвер обычным путём; рекомендуемый вариант, снимает R-15/R-39 честно.
2. Использовать `npm ci --ignore-scripts` — работает, потому что `13.2.0` поставляет готовые бинарники; но отключает все lifecycle-скрипты проекта, что опасно для будущих нативных зависимостей.
3. Оформить отдельный ADR по fallback-драйверу (например, `node:sqlite`) — ADR-023 прямо запрещает патчи на месте, а план §12.1 называет fallback persistence-драйвера единственным блокирующим продуктовым решением.

**Влияние на документацию.** ADR-023, `docs/ROADMAP.md`, `docs/RISKS.md`, `docs/research/TOOLING_COMPATIBILITY.md` не изменялись: правка ADR — решение владельца, а не побочный эффект реализации.

### 11.2. Версия `better-sqlite3 13.2.0` не зафиксирована в ADR-023 и связанных документах

Setup-отчёт §9.1 (п. 4) предлагает зафиксировать проверенную версию `13.2.0` в ADR-023, ROADMAP, RISKS и TOOLING_COMPATIBILITY. Эти документы по-прежнему содержат формулировку «версия фиксируется после проверки». Правка не выполнена молча: это изменение принятого решения, требующее вашего подтверждения.

### 11.3. `skipLibCheck: true` в базовом tsconfig

Ошибки внутри `.d.ts` сторонних пакетов не проверяются. Причина: у `drizzle-orm` драйвер SQLite — optional peer, и часть его деклараций ссылается на модули, которых в workspace нет. Код самого проекта проверяется полностью: strict, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, ноль вхождений `any`. Если владелец потребует более строгий режим, варианты — `skipLibCheck: false` вместе с явным списком `types` для каждого пакета.

### 11.4. Advisory в дереве зависимостей renderer'а

`ws 8.0.0–8.22.2` в `@remotion/renderer 4.0.548` — 6 advisory уровня high; исправление через `npm audit fix --force` означает откат на `@remotion/cli 3.0.23` (breaking change). Root-установка чиста (0 уязвимостей), renderer не установлен. До установки renderer'а на этапе 9 требуется проверить, есть ли в Remotion 4.x версия без уязвимого `ws`, либо зафиксировать `ws` через `overrides` в `optional/remotion-renderer/package.json`.

### 11.5. TC-03-05 и TC-03-06 отнесены к этапам 4–5, а не к этапу 1

План §7.3 и §10.6 называют TC-03-01…TC-03-06 обязательными для этапа 1, но TC-03-05 требует «выполнить CRUD-операцию и поставить demo job», а TC-03-06 — «поставить job типа `render_scene`» и получить HTTP 409. Эти функции появляются на этапах 4 (CRUD) и 5 (Job Manager). Фактическая предпосылка этапа — «renderer не установлен» — проверена автоматически, контракт кода ошибки объявлен, запуск студии без renderer'а подтверждён. Полное выполнение TC-03-05/06 перенесено на этап 5 (Job Manager) и этап 9 (Animation and Render); расхождение зафиксировано здесь, а не исправлено переписыванием тест-спецификации.

### 11.6. Дополнительные замечания

- `npm ls remotion @remotion/cli react react-dom` завершается кодом `1` — это ожидаемое поведение npm для отсутствующих пакетов и соответствует формулировке TC-03-01 («npm ls сообщает об отсутствии этих зависимостей»).
- Единственная транзитивная дупликация версий (`fast-uri 3.1.9`/`4.2.4`) перенесена upstream'ом и не относится к решениям проекта.
- На Windows `SIGINT`/`SIGTERM` не доставляются процессу как POSIX-сигналы, поэтому корректность завершения проверена через прямой вызов `app.close()` — тот же код, что вызывает обработчик сигнала.

---

## 12. Статус этапа, ограничения и следующий шаг

### 12.1. Статус

Этап 1 закрыт: все критерии приёмки `docs/IMPLEMENTATION_PLAN.md` §7.3 выполнены и подтверждены запущенными проверками.

| Критерий §7.3 | Факт |
|---|---|
| 1. `npm ci` проходит из чистого клона по lockfile | PASS (113 пакета, 0 уязвимостей) |
| 2. Typecheck на TS `6.0.3` и `vue-tsc 3.4.0`, strict, `noUncheckedIndexedAccess`, без `any` | PASS |
| 3. Root lockfile и `npm ls` без Remotion/React; у renderer отдельный lockfile, он не в root workspaces | PASS |
| 4. `storage/` существует с README и `.gitkeep`, пользовательских файлов в Git нет | PASS |

Гейты `docs/ROADMAP.md` §12 не нарушены: нет failing test, build/typecheck проходят, startup не требует сети и optional tool, тяжёлый процесс не стартует вместе с backend, lockfile воспроизводит установку, root `npm ci` не устанавливает Remotion/React, документация не заявляет несуществующей функциональности.

### 12.2. Сознательно не сделано на этом этапе

SQLite-подключение, Drizzle-схема, миграции, seed; CRUD проектов, эпизодов, сцен, персонажей, ассетов; browser perimeter, CORS, авторизация, audit; Job Manager, Worker Protocol, fencing, публикация результата; реальная обработка медиа, FFmpeg, ComfyUI, Piper, Remotion, React; редактор сцен и функциональный UI; Python-приложение и Python-пакеты; `/api/v1/version` (этап 3).

### 12.3. Решения, требующие владельца

1. Нативная сборка SQLite-драйвера на этапе 2: MSVC Build Tools, `--ignore-scripts` или отдельный ADR по fallback (§11.1).
2. Синхронизация ADR-023, ROADMAP, RISKS и TOOLING_COMPATIBILITY с фактической версией `13.2.0` (§11.2).
3. Политика по advisory в дереве renderer'а перед его установкой (§11.4).

### 12.4. Следующий шаг

Этап 2 «Data foundation» (`docs/IMPLEMENTATION_PLAN.md` §7.4): Drizzle-схема 22 таблиц, миграция `0000_foundation`, `scripts/migrate`, `scripts/db-seed`. Начинать его следует после решения владельца по §12.3 п. 1 — от него зависит, чем именно создаётся чистая БД.

---

## Приложение A. Использованные команды

```powershell
$env:PATH="D:\tools\node-v24.23.0-win-x64;$env:PATH"

node -v; npm -v
npm install
npm ci
npm run typecheck
npm run build
npm test
npm run check:deps
npm run clean
npm ls --depth=0
npm ls --all
npm ls remotion @remotion/cli react react-dom
npm audit
node apps/backend/dist/index.js
npm run dev --workspace @mig-studio/frontend
npm run preview --workspace @mig-studio/frontend
npm run dev
```

В каталоге `optional/remotion-renderer` (вне root workspaces):

```powershell
npm install --package-lock-only --ignore-scripts
npm audit --package-lock-only
```

## Приложение B. Инвентарь созданных файлов

Корень: `package.json`, `package-lock.json`, `tsconfig.base.json`, `README.md`.

`apps/backend`: `package.json`, `tsconfig.json`, `src/index.ts`, `src/server.ts`, `src/config.ts`, `src/modules/health/health-route.ts`.
`apps/frontend`: `package.json`, `tsconfig.json`, `tsconfig.node.json`, `env.d.ts`, `vite.config.ts`, `index.html`, `src/main.ts`, `src/App.vue`, `src/app/config.ts`, `src/shared/api/client.ts`, `src/modules/health/HealthPanel.vue`, `src/styles/tokens.css`.

`packages/shared`, `packages/contracts`, `packages/database`, `packages/media-core`, `packages/integrations`: для каждого — `package.json`, `tsconfig.json`, `src/index.ts` (в `contracts` — дополнительно `src/health.ts`).

`workers/media-worker`: `package.json`, `tsconfig.json`, `src/index.ts`.
`workers/python-worker`: `package.json`, `tsconfig.json`, `src/index.ts`, `src/protocol.ts`.

`optional/remotion-renderer`: `package.json`, `package-lock.json`, `README.md`.
`storage/`: `README.md`, `.gitkeep`.

`scripts/`: `workspace-tasks.mjs`, `clean.mjs`, `dev.mjs`, `check-dependency-boundaries.mjs`, `lib/dependency-boundaries.mjs`.
`tests/`: `dependency-boundaries.test.mjs`.

`docs/specs/008-stage-01-workspace-toolchain.md` → переносится в `docs/specs/archives/` после завершения этапа.

Артефакты сборки (`dist/`, `*.tsbuildinfo`), `node_modules` и каталог `storage/*` исключены `.gitignore` и в Git не попадают.

## Приложение C. Границы отчёта

Отчёт описывает только этап 1. Он не фиксирует приёмку этапа 2 и более, не заменяет `docs/TECHNICAL_DECISIONS.md` (изменения ADR не вносились) и не является разрешением на изменение `docs/ARCHITECTURE.md`, `docs/DATABASE_SCHEMA.md` или `docs/TEST_SPECIFICATION.md`. Все числовые результаты получены в этой среде: Windows 11 x64, Node `24.23.0`, npm `11.21.3`, npm cache `D:\npm-cache`.
