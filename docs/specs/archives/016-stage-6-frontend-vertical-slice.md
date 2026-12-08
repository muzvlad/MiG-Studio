# Спецификация 016: Этап 6 «Первый вертикальный срез (MVP)» — интерфейс студии и браузерное взаимодействие

## Цель

Реализовать предусмотренный планом пользовательский интерфейс студии и проверить
сквозной путь в настоящем браузере: **запуск приложения → проект → эпизод → сцена
(создание и редактирование) → постановка фоновой задачи → выполнение worker'а →
публикация результата → отображение в UI → перезапуск → сохранность данных**
(`docs/IMPLEMENTATION_PLAN.md` §7.8, §8).

Интерфейс — не типовая админка, а рабочее пространство производства мультфильма:
проект выбран один раз и дальше определяет контекст экранов Bible, персонажей,
эпизодов, сцен и задач.

## Источники требований

- `docs/IMPLEMENTATION_PLAN.md` §7.8, §8.1—§8.8, §10.5—§10.7.
- `docs/ARCHITECTURE.md` §5.1—§5.5 (frontend-архитектура и визуальные правила),
  §6.2 (REST API), §10.3, §14.1.1, §14.3.2 (browser perimeter).
- `docs/TEST_SPECIFICATION.md` TC-16-10, TC-16-11, TC-16-12 (browser-level, этап 6),
  TC-04-05…TC-04-08, TC-06-01…TC-06-12, TC-14-01…TC-14-18 (используются как
  инварианты, закрытые этапом 5).
- ADR-002 (границы пакетов), ADR-032 (профили выдачи), ADR-034 (Worker Protocol),
  ADR-043 (fencing), ADR-045 (browser perimeter), ADR-047 (публикация результата),
  ADR-051 (единый реестр кодов), ADR-052 (размещение repositories).

## Границы этапа

Входит:

1. **Frontend** (`apps/frontend`): app-shell, роутер, типизированный API client,
   страницы проектов, Bible, персонажей, эпизодов, сцен, задач, dashboard и
   диагностики; состояния загрузки, пустого состояния, ошибки и недоступности
   backend; работа с реальными API этапов 3—5.
2. **Задача среза** (`diagnostic.publish`): тип задачи и её исполнитель в
   `workers/media-worker` — детерминированный отчёт о проверке инфраструктуры
   (перечень файлов, размеры, SHA-256 каждого файла, контрольная сумма payload).
3. **Production-сборка**: один сервер отдаёт и API, и собранный frontend
   (`docs/IMPLEMENTATION_PLAN.md` §8.6 п. 2).
4. **Тесты**: API-сценарий среза, restart persistence, browser E2E среза,
   offline smoke и browser-level perimeter TC-16-10…TC-16-12.

Не входит (этапы 7—11): Asset Manager, карантин, canonical workflow, integration
registry, полный набор feature UI, voice-модели, рендерер, backup и release-гейты.
UI-экраны ассетов, настроек инструментов и расширенных workflow не реализуются.

## Решения

1. **Зависимости frontend.** Добавляются `vue-router` (маршруты разделов,
   `docs/ARCHITECTURE.md` §5.1) и `pinia` (глобальное состояние: выбранный проект
   и состояние соединения, §5.1). Других зависимостей не добавляется: проверка
   ответов — схемами `@mig-studio/contracts`, HTTP — встроенным `fetch`.

2. **Визуальный язык.** Токены §5.5 сохраняются без изменений: графитовая
   основа, единственный янтарный акцент, статусные цвета только для смысловых
   состояний, `tabular-nums` для длительностей, прогресса и размеров,
   `focus-visible` и `prefers-reduced-motion`. Отличительные приёмы студии:
   «монтажный лист» (нумерованные строки производства с метаданными моноширинным
   шрифтом) и «лента производственного состояния» (проект → эпизод → сцена →
   задача → результат) на странице эпизода и на dashboard.

3. **Состояние данных.** Серверное состояние живёт в feature-владельцах
   (композициях страниц), Pinia хранит только выбранный проект и состояние
   соединения. Мутации обновляют состояние только после успешного ответа
   сервера (§5.3 п. 5).

4. **API client.** Один типизированный клиент (`shared/api/client.ts`): запросы
   только через `fetch`, заголовок `X-Mig-Request: 1` на изменяющих методах,
   ответы разбираются схемами `@mig-studio/contracts`, ошибка приводится к
   доменному виду `ApiError` (код из §6.3, безопасное сообщение, детали).
   Навигационные form POST не используются (§7.10 п. 7).

5. **Ошибки и недоступность.** Различаются четыре состояния: загрузка, пусто,
   ошибка домена (показать код и безопасное сообщение) и недоступность backend
   (показать инструкцию запуска и состояние соединения). Stack trace и
   абсолютные пути в UI не выводятся; путь результата показывается относительной
   ссылкой `renders/<job-id>/<file>` (§8.6 п. 7).

6. **Задача среза `diagnostic.publish`.** Тип лёгкий, профиль выдачи не требуется.
   Worker пишет в temp-каталог попытки отчёт `infrastructure-report.json` со
   списком созданных файлов, их размерами и SHA-256, а также с контрольной
   суммой payload; финальный путь считает backend (ADR-043, ADR-047).

7. **Один production-сервер.** Backend отдаёт собранный frontend из
   `apps/frontend/dist` (SPA-fallback на `index.html`), если каталог сборки
   существует; путь переопределяется `MIG_FRONTEND_DIST`. Никаких новых
   зависимостей: раздача файлов реализована на `node:fs` с проверкой выхода за
   пределы каталога сборки.

8. **Browser E2E.** `@playwright/test` — обязательный инструмент этапа
   (`docs/IMPLEMENTATION_PLAN.md` §7.8, §11.5). Сценарии запускаются против
   production-сборки: backend отдаёт API и frontend с одного origin
   (`127.0.0.1:3210`), отдельный fixture-сервер поднимает страницу «чужего»
   origin для TC-16-10 и TC-16-11. DNS rebinding (TC-16-12) эмулируется правилом
   резолвера Chromium: имя атакующего домена отображается в `127.0.0.1`, а
   заголовк `Host` остаётся чужим.

9. **Restart persistence.** Отдельный тест уровня process: backend дважды
   запускается на одном storage root; после перезапуска проект, эпизод, сцена,
   задача и опубликованный файл сохраняются, новых попыток не появляется.

10. **Offline smoke.** Браузерный сценарий среза выполняется при заблокированной
    внешней сети: разрешены только loopback-адреса.

## Структура файлов

```text
apps/frontend/src/
├── app/
│   ├── config.ts                    # базовый URL API
│   ├── router.ts                    # маршруты разделов
│   ├── shell/AppShell.vue           # каркас студии
│   └── shell/ShellNavigation.vue
├── modules/
│   ├── dashboard/DashboardPage.vue
│   ├── projects/ProjectsPage.vue
│   ├── bible/BiblePage.vue
│   ├── characters/CharactersPage.vue
│   ├── episodes/EpisodesPage.vue, EpisodePage.vue, SceneEditor.vue
│   ├── jobs/JobsPage.vue, JobPage.vue
│   └── settings/SettingsPage.vue    # диагностика backend и производственные настройки
├── shared/
│   ├── api/client.ts                # типизированный клиент
│   ├── api/errors.ts                # ApiError и разбор конверта §6.3
│   ├── api/use-api.ts               # provide/inject клиента
│   ├── api/use-resource.ts          # состояния загрузки, ошибки и недоступности
│   ├── state/studio.ts              # Pinia: выбранный проект, соединение
│   └── ui/                          # общие примитивы: статус, состояние, стили
└── styles/tokens.css, shared/ui/ui.css
apps/backend/src/http/static-assets.ts   # раздача собранного frontend и /renders/*
playwright.config.ts                       # конфигурация browser E2E
scripts/e2e-server.mjs                     # стенд: backend + страница чужого origin
tests/
├── backend-vertical-slice.test.mjs      # API-сценарий среза
├── backend-restart-persistence.test.mjs # перезапуск процесса backend
├── e2e/vertical-slice.spec.ts           # browser E2E среза
├── e2e/perimeter.spec.ts                 # TC-16-10…TC-16-12
└── e2e/offline.spec.ts                   # offline smoke
```

Прежний `modules/health/HealthPanel.vue` удалён: диагностика перенесена на
страницу «Диагностика» (`modules/settings/SettingsPage.vue`), где она показывается
вместе с производственными настройками выбранного проекта.

## Порядок работы

1. Контракты и shared: тип `diagnostic.publish`, схемы списков.
2. Backend: регистрация типа задачи, capability worker'а, раздача frontend.
3. Worker: задача `diagnostic.publish`.
4. Frontend: каркас, роутер, API client, примитивы, страницы.
5. Тесты: API-сценарий, restart persistence, browser E2E, perimeter, offline.
6. Проверки: `npm test`, `npm run typecheck`, `npm run build`, `npm run check:deps`,
   `npm run check:sqlite`, `npm audit`, `npm run test:e2e`.
7. Архивирование спецификации и отчёт владельцу без commit/push.

## Критерии приёмки

- [x] Сценарий среза выполняется в UI без вмешательства разработчика и без
      ручных SQL-запросов.
- [x] Backend и frontend запускаются одной документированной командой в
      development (`npm run dev`) и одним production-сервером в build
      (`npm run build && npm start`).
- [x] Результат задачи — реальный файл с проверяемым SHA-256; финальный путь
      вычислен backend'ом, UI показывает относительную ссылку.
- [x] UI не показывает stack trace и абсолютные пути; ошибки показаны в едином
      формате §6.3.
- [x] Каждая форма и список имеют состояния загрузки, пустого состояния, ошибки
      и недоступности backend.
- [x] Мутации применяются только после успешного ответа сервера.
- [x] Browser-level TC-16-10, TC-16-11, TC-16-12 проходят настоящим Chromium.
- [x] Restart persistence: данные, попытка и результат сохраняются, дублирующего
      выполнения нет.
- [x] Offline smoke: сценарий проходит при заблокированной внешней сети.
- [x] `npm test`, `npm run typecheck`, `npm run build`, `npm run check:deps`,
      `npm run check:sqlite`, `npm audit` и `npm run test:e2e` проходят.

## Фактический результат

| Проверка | Результат |
|---|---|
| `npm test` | 232/232 (из них 4 новых: 3 API-среза, 1 restart persistence) |
| `npm run typecheck` | 9/9 workspace |
| `npm run build` | 9/9 workspace |
| `npm run check:deps` | 11/11 |
| `npm run check:sqlite` | 17/17 |
| `npm audit` | 0 уязвимостей |
| `npm run test:e2e` | 9/9 browser E2E (срез, perimeter TC-16-10…TC-16-12, offline smoke) |

Stage 6 не реализует UI ассетов, карантина, canonical workflow, integration
registry (этапы 7—9) и полный набор маршрутов §5.4 (этап 10).
