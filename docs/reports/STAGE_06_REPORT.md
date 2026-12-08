# Отчёт Stage 6: Первый вертикальный срез — интерфейс студии и браузерное взаимодействие

Дата: 08.12.2026. Спецификация: `docs/specs/archives/016-stage-6-frontend-vertical-slice.md`.

## 1. Окружение и исходное состояние

- Ветка `main`, исходный HEAD `b236c21` (`feat(jobs): complete stage 5 job manager`), синхронизирован с `origin/main` (`origin/main...main` = 0/0).
- Рабочее дерево было чистым; все изменения этапа 6 не закоммичены — commit и push не выполнялись.
- Node.js `24.23.0`, npm workspaces, SQLite `better-sqlite3` 13.2.0, Chromium из `%LOCALAPPDATA%\ms-playwright`, `@playwright/test` 1.65.2.

## 2. Границы этапа

Реализовано по `docs/IMPLEMENTATION_PLAN.md` §7.8 и §8: интерфейс студии, работа с реальными API этапов 3—5, задача среза `diagnostic.publish`, production-сервер с одним origin, browser E2E среза и browser-level perimeter TC-16-10…TC-16-12.

Вне этапа остаются: Asset Manager и карантин (этап 7), canonical workflow (этап 8), integration registry (этап 9), полный набор маршрутов §5.4 и TC-16-13 (этап 10), release-гейты и backup (этап 11).

## 3. Контракты

- `packages/shared/src/enums.ts`: в `JOB_TYPE_VALUES` добавлен тип `diagnostic.publish`.
- `packages/contracts/src/jobs.ts`: схема `diagnosticPublishPayloadSchema` и запись в `jobPayloadSchemas`.
- `packages/contracts/src/projects.ts`, `packages/contracts/src/content.ts`: схемы списков (`projectListResponseSchema`, `outputProfileListResponseSchema`, `characterListResponseSchema`, `episodeListResponseSchema`, `sceneListResponseSchema`) — источник истины для response validation во frontend.
- Реэкспорт добавлен в `packages/contracts/src/index.ts`.

## 4. Backend и worker

- `apps/backend/src/modules/jobs/job-types.ts`: `diagnostic.publish` — лёгкий тип, профиль выдачи не требуется.
- `apps/backend/src/modules/integrations/worker-registry.ts`: тип зарегистрирован в `jobTypes` и `capabilities`.
- `apps/backend/src/http/static-assets.ts`: `registerStaticAssets` — раздача собранного SPA с fallback на `index.html` и защитой от выхода за каталог сборки; `registerRenderAssets` — публикация результатов по `/renders/*`.
- `apps/backend/src/config.ts`: `frontendDist` и `MIG_FRONTEND_DIST`; пустое значение отключает раздачу SPA, относительный путь разрешается от каталога запуска.
- `workers/media-worker/src/tasks.ts`: исполнитель `diagnostic.publish` — `publish-payload.json`, `infrastructure-report.json` (файлы, размеры, SHA-256, checksum payload), canonical JSON.

## 5. Интерфейс студии

`apps/frontend` — Vue 3, Composition API, `<script setup lang="ts">`, `vue-router` 4.6.5, `pinia` 4.1.0, `zod` 4.6.7, `@mig-studio/shared` и `@mig-studio/contracts` 0.1.0. Новых сторонних зависимостей, кроме роутера, Pinia и Playwright для тестов, не добавлено.

### 5.1. Экраны

| Маршрут | Экран | Что делает |
|---|---|---|
| `/` | Обзор производства | выбранный проект, число эпизодов, последние задачи, результат последней завершённой задачи |
| `/projects` | Проекты | список, создание проекта, архивирование и восстановление |
| `/projects/:projectId/bible` | Project Bible | чтение и правка секций Bible |
| `/projects/:projectId/characters` | Персонажи | список и создание персонажа |
| `/projects/:projectId/episodes` | Эпизоды | список и создание эпизода |
| `/projects/:projectId/episodes/:episodeId` | Производственная страница эпизода | лента «проект → эпизод → сцена → задача → результат», создание и правка сцены, постановка задачи |
| `/jobs` | Задачи | список задач с фильтрами |
| `/jobs/:jobId` | Карточка задачи | состояние, попытки, журнал, отмена, ссылка на опубликованный результат |
| `/settings` | Диагностика | состояние backend и версия API, производственные настройки и профили выдачи выбранного проекта |

### 5.2. Правила интерфейса

- Состояния данных: загрузка, пусто, доменная ошибка (код и безопасное сообщение §6.3), недоступность backend (с инструкцией запуска). Stack trace и абсолютные пути в UI не выводятся.
- Мутации применяются к локальному состоянию только после успешного ответа сервера.
- Единственный экземпляр API client создаётся в точке входа и передаётся через `provide/inject`; Pinia хранит только выбранный проект и состояние соединения.
- Визуальный язык §5.5 сохранён: графитовая основа, единственный янтарный акцент, статусные цвета только для смысловых состояний, `tabular-nums`, `focus-visible`, `prefers-reduced-motion`. Приёмы студии — «монтажный лист» и «лента производственного состояния».
- Прежний `modules/health/HealthPanel.vue` удалён: диагностика перенесена на страницу «Диагностика».

## 6. Проверки

| Проверка | Результат |
|---|---|
| `npm test` | 232/232 |
| `npm run typecheck` | 9/9 workspace |
| `npm run build` | 9/9 workspace |
| `npm run check:deps` | 11/11 |
| `npm run check:sqlite` | 17/17 |
| `npm audit` | 0 уязвимостей |
| `npm run test:e2e` | 9/9 (Chromium) |

### 6.1. Новые тесты

| Файл | Уровень | Что проверяет |
|---|---|---|
| `tests/backend-vertical-slice.test.mjs` | API | полный путь проект → эпизод → сцена → задача → публикация: файл на месте, SHA-256 совпадает; идемпотентность постановки; соответствие payload схеме контракта |
| `tests/backend-restart-persistence.test.mjs` | process | перезапуск backend на том же storage root: данные, попытка и опубликованный файл сохранены, дублирующей попытки нет |
| `tests/e2e/vertical-slice.spec.ts` | browser E2E | сценарий целиком в Chromium, включая редактирование сцены, перезагрузку страницы, публикацию результата и ссылку `/renders/<job-id>/infrastructure-report.json`; недоступность backend как отдельное состояние |
| `tests/e2e/perimeter.spec.ts` | browser E2E | TC-16-10 (чужой origin: preflight отклонён, состояние не изменилось), TC-16-11 (sandboxed iframe, `Origin: null`), TC-16-12 (DNS rebinding через `--host-resolver-rules`, `403 HOST_NOT_ALLOWED`) |
| `tests/e2e/offline.spec.ts` | browser E2E | сценарий производства при заблокированной внешней сети: разрешены только loopback-адреса |

Стенд E2E (`scripts/e2e-server.mjs`) поднимает backend с собранным frontend и отдельный fixture-сервер «чужого origin» на `127.0.0.1:4321`; storage root стенда — `tmp/e2e-storage`, сбрасывается перед стартом.

Дополнительно устранена гонка в существующих тестах журнала задач: проверки «в журнале есть запись с кодом X» переведены на опрос `waitForJobLog` вместо чтения журнала сразу после смены статуса.

## 7. Запуск

- Development: `npm run dev` — backend (`127.0.0.1:3210`) и Vite dev server (`127.0.0.1:5173`).
- Production: `npm run build && npm start` — один сервер отдаёт API, собранный SPA и опубликованные результаты (`/renders/*`).

## 8. Документация

- `docs/ARCHITECTURE.md`: §10.3 — задача `diagnostic.publish`; §6.4 — production-сервер, таблица раздаваемых ресурсов, `MIG_FRONTEND_DIST`.
- `docs/specs/archives/016-stage-6-frontend-vertical-slice.md`: спецификация этапа с фактическим результатом.

## 9. Открытые вопросы владельцу

- Этап Roadmap для экспорта проекта (часть TC-10-07) — перенесено с этапа 4.
- Browser-level TC-16-13 закрывается на этапе 10; полный browser-level набор — на этапе 11.

Новых невыясненных требований этап 6 не оставил. Блокеров нет.
