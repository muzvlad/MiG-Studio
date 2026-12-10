# Stage 10 Report — Полнота feature UI: канонические ссылки, render preflight, dashboard и подтверждения

Дата: 2026-12-09

## Что реализовано

- Stage 10 реализован поверх текущего дерева: Stage 8 (Canonical Workflow) и Stage 9
  (Integration Registry, voice models) не сбрасывались, все изменения остаются
  uncommitted — коммиты и push не выполнялись.
- Закрыта связь сцены с точной canonical version:
  - backend: `scene_canonical_references` читается и изменяется через порт
    `SceneCanonicalReferenceRepository` (порт + Drizzle-реализация в
    `apps/backend/src/modules/episodes/`);
  - домен: привязка допускает только `approved`-версию того же персонажа и того же
    проекта, персонаж обязан быть связан со сценой через `scene_characters`;
  - повторная привязка той же роли — явный rebind с записью в `audit_logs`;
  - удаление сцены снимает привязки каскадом БД, canonical-файлы не трогаются.
- Реализован render preflight:
  - при постановке задачи проверка выполняется в `job-service.enqueue` до вставки
    строки `jobs` — отказ не меняет состояние;
  - при старте задачи Job Manager повторяет проверку — окно между постановкой и
    запуском worker'а закрыто, задача переводится в `failed` без попытки запуска;
  - проверяются только production-типы `render_scene`, `assemble_episode`,
    `export_video`;
  - отказ — `409 CANONICAL_REFERENCE_INVALID` с деталями `sceneId`, `versionId` и
    `reason` (`version_missing`, `version_not_approved`, `version_superseded`).
- Реализован обзор производства: `GET /api/v1/dashboard?projectId=<id>` возвращает
  проект, количество эпизодов и сцен, последние изменения из `audit_logs`, последние
  задачи и статус инструментов Integration Registry. Чтение журнала действий добавлено
  в модуль `audit` (порт + Drizzle-реализация); агрегат ничего не меняет.
- Интерфейс доведён до полного набора маршрутов и workflow:
  - Dashboard читает серверный агрегат (проект, episode count, последние изменения,
    jobs, tool status);
  - Production Settings редактируются (fps и три JSON-раздела) через
    `PUT /projects/:projectId/production-settings`;
  - Output Profiles создаются, редактируются и архивируются через собственный
    ресурс профиля;
  - удаление draft-эпизода, удаление сцены и архивирование проекта доступны из
    интерфейса;
  - сцена показывает персонажей сцены и панель канонических привязок с перепривязкой
    и снятием.
- Подтверждения необратимых действий вынесены в отдельный компонент `ConfirmDialog`:
  каноническая замена, удаление draft-эпизода, удаление сцены, архивирование проекта,
  архивирование профиля вывода. Диалог ставит фокус на кнопку подтверждения, закрывается
  по Escape, связан с заголовком через `aria-labelledby`.
- Perimeter теперь фиксирует отказ в backend log: событие `perimeter.rejected` с
  `errorCode` и `requestId` на уровне `warn` — без записи нельзя отличить «запрос
  отклонён периметром» от «запрос не дошёл до студии» (TC-16-13).
- Закрыт browser-level TC-16-13: навигационный same-origin form POST отклоняется с
  `403 CROSS_SITE_REQUEST_BLOCKED`, состояние БД не меняется, отказ виден в backend log.
- Обновлена документация: `docs/ARCHITECTURE.md` §5.4 (фактические маршруты
  навигации), §6.2 (новые маршруты), §9.4 (поведение preflight), §6.2 (dashboard);
  `docs/IMPLEMENTATION_PLAN.md` §7.12 (статус этапа); `docs/RISKS.md` — добавлен R-83.

## API/экраны

### API

- `GET /api/v1/dashboard?projectId=<id>` — обзор производства.
- `GET /api/v1/scenes/:sceneId/characters` — персонажи, участвующие в сцене.
- `GET /api/v1/scenes/:sceneId/canonical-references` — привязки сцены к версиям.
- `POST /api/v1/scenes/:sceneId/canonical-references` — привязка или rebind.
- `DELETE /api/v1/scenes/:sceneId/canonical-references/:characterId/:role` — снятие привязки.

Доменный код `CANONICAL_REFERENCE_INVALID` (409) добавлен в единый реестр
`packages/contracts/src/errors.ts`; таблица §6.3 `docs/ARCHITECTURE.md` синхронизирована.

### Экраны

- `/` — обзор производства на серверном агрегате.
- `/projects` — архивирование проекта с подтверждением.
- `/projects/:projectId/episodes` — удаление draft-эпизода с подтверждением.
- `/projects/:projectId/episodes/:episodeId` — удаление сцены, персонажи сцены, панель
  канонических привязок (перепривязка и снятие с подтверждением).
- `/projects/:projectId/canonical` — замена утверждённого материала через диалог
  подтверждения.
- `/settings` — редактируемые Production Settings, создание/редактирование/архивирование
  Output Profiles.

## Тесты

- `tests/backend-stage10.test.mjs` — 12/12 (привязка, отказы, rebind, снятие,
  preflight при постановке и при старте задачи, dashboard).
- `apps/frontend/src/shared/ui/ConfirmDialog.test.ts` и
  `apps/frontend/src/modules/settings/SettingsPage.test.ts` — 17/17 component-тестов
  (`vitest` + `@vue/test-utils` + `jsdom`).
- `tests/e2e/perimeter.spec.ts` — TC-16-13 добавлен в browser-level набор.

## Проверки (результаты)

- `npm test` — PASS (`304 pass, 0 fail, 1 skipped`; 1 пропущен — создание символической
  ссылки запрещено политикой Windows).
- `npm test --workspace @mig-studio/frontend` — PASS (17/17).
- `npm run typecheck` — PASS (9/9).
- `npm run build` — PASS (9/9).
- `npm run check:deps` — PASS (11/11).
- `npm run check:sqlite` — PASS (17/17).
- `npm audit` — PASS (`found 0 vulnerabilities`).
- `npm run test:e2e` — PASS (14/14).

## Инфраструктура

- Frontend-тесты получили собственный стек (ADR-015): `vitest@5.1.2`,
  `@vue/test-utils@2.6.0`, `jsdom@31.0.1` как dev-зависимости, отдельный
  `apps/frontend/vitest.config.ts` и скрипт `npm test --workspace @mig-studio/frontend`.
- Root `overrides` дополнены `glob@15.0.3` и `minimatch@11.0.12`: транзитивное дерево
  `@vue/test-utils` → `js-beautify` → `editorconfig` приносило четыре moderate advisory.
  После override `npm audit` — 0 уязвимостей; риск зафиксирован как R-83.
- `scripts/e2e-server.mjs` пишет лог backend ещё и в файл: Playwright не отдаёт тесту
  вывод `webServer`, а browser-level проверка должна подтвердить запись об отклонении.
- `tests/e2e/perimeter.spec.ts` больше не хардкодит порт стенда: используется
  `MIG_E2E_PORT`, поэтому набор запускается на свободном порту.

## Ограничения / вопросы владельцу

- Browser-level набор запускался на портах `3211`/`4322`: порт `3210` в этой машине
  занят посторонним процессом, который отвечает `401` и не относится к студии. Код
  и конфигурация стенда не менялись из-за этого обстоятельства — порт задаётся
  переменными окружения `MIG_E2E_PORT` и `MIG_E2E_HOSTILE_PORT`.
- Root `npm ci` выполняется npm `11.21.3` (версия из `packageManager`): системный npm
  `11.6.1` несёт node-gyp `11.4.2`, который не видит Visual Studio 2026 и не может
  собрать `better-sqlite3`. Установка `esbuild` оставляет предупреждение npm о
  неодобренном install-скрипте — сборка frontend и backend при этом работает.
- `scene_canonical_references` не хранит роль отдельным полем: роль выводится из вида
  канонического материала (`model_sheet`/`turnaround`/`reference`), поэтому привязка
  ключуется по `(sceneId, characterId, role)`.
- TC-16-13 закрыт на уровне browser-level и API-уровня. Полный browser-level набор
  perimeter (включая DNS rebinding на реальном внешнем имени и offline smoke с
  заблокированной сетью) остаётся за этапом 11.
- Реальный production render (видеокодек, анимация, озвучка) не реализован: этап 10
  закрывает блокировку render по неактуальной канонической версии, сам рендер —
  Roadmap «Animation and Render».
- В репозитории нет `docs/API_SPECIFICATION.md`; API зафиксирован в
  `packages/contracts`, route handlers и этом отчёте.
