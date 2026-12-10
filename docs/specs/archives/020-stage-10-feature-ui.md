# Спецификация 020: Этап 10 «Полнота feature UI» — канонические ссылки, render preflight, dashboard и подтверждения

## Цель

Довести интерфейс студии до полного набора маршрутов и основных пользовательских
workflow, закрыть отложенные на этап 10 части предыдущих этапов (связь сцены с
точной canonical version и блокировка render по архивированной версии) и выполнить
browser-level проверку TC-16-13.

Источники: `docs/IMPLEMENTATION_PLAN.md` §7.12, `docs/ARCHITECTURE.md` §5.4, §6.2,
§9.4, §14.1, `docs/ROADMAP.md` §5.2—§5.3, §6.3, `docs/TEST_SPECIFICATION.md`
TC-16-13, TC-05-05…TC-05-07.

## Границы

- Схема БД не меняется: используются существующие таблицы `scene_canonical_references`,
  `audit_logs`, `output_profiles`, `production_settings`.
- Не добавляются новые внешние runtime-зависимости; тестовый стек component-тестов
  добавляется как dev-зависимость frontend (ADR-015).
- Физическое удаление проекта по-прежнему недоступно: archive-only (ADR-038).
- Remotion остаётся optional и не устанавливается.
- Применённые миграции не редактируются: этап не добавляет и не меняет схему.

## Часть 1. Контракты (`packages/contracts`)

1. `content.ts`: схемы `sceneCanonicalReferenceCreateRequestSchema`,
   `sceneCanonicalReferenceResponseSchema`, `sceneCanonicalReferenceListResponseSchema`,
   `sceneCharacterResponseSchema`, `sceneCharacterListResponseSchema`.
2. `dashboard.ts` (новый файл): `dashboardResponseSchema` — проект, счётчики эпизодов и
   сцен, последние изменения, задачи, статусы инструментов.
3. `errors.ts`: новый доменный код `CANONICAL_REFERENCE_INVALID` (409) — привязка сцены к
   недопустимой canonical version и блокировка render.
4. `index.ts`: публичные экспорты новых схем.

## Часть 2. Backend

### 2.1. Связь сцены с канонической версией (`modules/episodes`)

- Порт `SceneCanonicalReferenceRepository` + реализация поверх Drizzle над
  `scene_canonical_references`.
- Сервис сцен:
  - `listCanonicalReferences(sceneId)` — список привязок с именем персонажа, названием
    материала, номером и статусом версии;
  - `bindCanonicalVersion(sceneId, input)` — привязка или явный rebind;
  - `unbindCanonicalVersion(sceneId, characterId, role)` — снятие привязки;
  - `listCharacters(sceneId)` — персонажи, участвующие в сцене.
- Правила привязки: персонаж связан со сценой (`scene_characters`), версия принадлежит
  canonical asset'у этого же персонажа, версия в статусе `approved`, проект сцены активен.
  Нарушения — `409 CANONICAL_REFERENCE_INVALID` (`reason`: `character_not_in_scene`,
  `character_mismatch`, `version_not_approved`, `version_already_bound`), пересечение
  границы проектов — `409 CROSS_PROJECT_REFERENCE`, отсутствие версии — `404
  CANONICAL_VERSION_NOT_FOUND`.
- Rebind пишет `audit_logs` (`scene.canonical_reference.bound` /
  `scene.canonical_reference.unbound`).
- Маршруты: `GET`/`POST /api/v1/scenes/:sceneId/canonical-references`,
  `DELETE /api/v1/scenes/:sceneId/canonical-references/:characterId/:role`,
  `GET /api/v1/scenes/:sceneId/characters`.

### 2.2. Render preflight (`modules/jobs`)

- При постановке production render-задачи (`render_scene`, `assemble_episode`,
  `export_video`) backend проверяет canonical references всех сцен в области задачи.
- Неактуальная привязка (версия архивирована, не approved или вытеснена другой
  approved-версией) блокирует постановку: `409 CANONICAL_REFERENCE_INVALID` с деталями
  `sceneId`, `versionId`, `status`, `reason` (`version_missing`, `version_not_approved`,
  `version_superseded`).
- Блокировка выполняется до создания строки `jobs`: состояние не меняется.
- Повторная проверка выполняется при старте задачи в Job Manager: окно между постановкой
  и запуском worker'а закрыто, задача переводится в `failed` с кодом
  `CANONICAL_REFERENCE_INVALID` без попытки запуска. Проверка идёт до resource guard:
  задача, которую нельзя выполнить корректно, не занимает ресурсы.

### 2.3. Dashboard (`modules/dashboard`)

- `GET /api/v1/dashboard?projectId=<id>` — агрегат: проект, количество эпизодов и сцен,
  последние изменения (`audit_logs`), последние задачи, статусы инструментов.
- Чтение журнала действий добавляется в модуль `audit` (порт + Drizzle-реализация).
- Агрегат только читает состояние и не пишет `audit_logs`.

### 2.4. Perimeter

- Отклонение perimeter'а фиксируется в backend log: событие `perimeter.rejected` с
  `errorCode` и `requestId` на уровне `warn`. Без записи нельзя отличить «запрос
  отклонён периметром» от «запрос не дошёл до студии» (TC-16-13).

### 2.5. Сборка

- `bootstrap/composition.ts`: репозиторий canonical references, сервис dashboard, порты
  preflight для `modules/jobs`.
- `bootstrap/build-app.ts`: регистрация маршрутов dashboard.

## Часть 3. Frontend (`apps/frontend`)

1. API client: `getDashboard`, `updateProductionSettings`, `createOutputProfile`,
   `updateOutputProfile`, `archiveOutputProfile`, `listSceneCanonicalReferences`,
   `bindSceneCanonicalVersion`, `unbindSceneCanonicalVersion`, `listSceneCharacters`,
   `archiveEpisode`, `deleteEpisode`, `deleteScene`.
2. Dashboard: текущий проект, episode count, последние изменения, jobs, tool status —
   всё из `GET /api/v1/dashboard`.
3. Settings: Production Settings редактируются (fps и три секции), Output Profiles
   создаются, редактируются и архивируются через собственные ресурсы.
4. Подтверждения: каноническая замена, удаление draft episode, удаление сцены,
   архивирование проекта — общий компонент `ConfirmDialog` с повторным описанием
   действия, фокусом на кнопке подтверждения и закрытием по Escape.
5. Сцена: панель канонических привязок с явным rebind на актуальную approved version и
   блок «Персонажи сцены» со связыванием персонажа.
6. Никаких навигационных form POST: все мутации — `fetch` с `X-Mig-Request`.

## Часть 4. Тесты

1. `tests/backend-stage10.test.mjs`: привязка canonical version к сцене, отказы
   (не-approved версия, персонаж не в сцене, чужой персонаж, чужой проект), rebind,
   снятие привязки, render preflight при постановке и при старте задачи, dashboard.
2. Component-тесты frontend (`vitest` + `@vue/test-utils` + `jsdom`): форма
   Production Settings, форма Output Profile, `ConfirmDialog`.
3. `tests/e2e/perimeter.spec.ts`: TC-16-13 — same-origin form POST, отправленный
   навигацией, отклоняется с `403 CROSS_SITE_REQUEST_BLOCKED`; состояние БД не меняется,
   отклонение зафиксировано в backend log.

## Часть 5. Инфраструктура тестов

- Root `package.json`: `overrides` дополнены `glob@15.0.3` и `minimatch@11.0.12` —
  транзитивное дерево `@vue/test-utils` → `js-beautify` → `editorconfig` приносило четыре
  moderate advisory. После override `npm audit` — 0 уязвимостей.
- Frontend: `vitest@5.1.2`, `@vue/test-utils@2.6.0`, `jsdom@31.0.1` как dev-зависимости
  (ADR-015), отдельный `vitest.config.ts` и скрипт `npm test --workspace
  @mig-studio/frontend`.
- `scripts/e2e-server.mjs`: backend log пишется ещё и в файл, чтобы browser-level
  проверка могла подтвердить запись об отклонении.

## Часть 6. Документация

- `docs/ARCHITECTURE.md` §6.2 — новые маршруты; §9.4 — фактическое поведение preflight.
- `docs/IMPLEMENTATION_PLAN.md` §7.12 — статус этапа.
- `docs/reports/STAGE_10_REPORT.md`, `docs/specs/archives/020-stage-10-feature-ui.md`.
- `memory/09.12.2026.md`, `memory.md`.

## Критерии приёмки

1. Все маршруты §5.4 открываются; dashboard показывает проект, episode count, последние
   изменения, jobs и tool status.
2. У каждой формы есть loading, empty, error и disabled states; данные приходят с сервера.
3. Production Settings и Output Profiles редактируются через собственные ресурсы.
4. Подтверждения реализованы для канонической замены, удаления draft episode, удаления
   сцены и архивирования проекта.
5. Keyboard focus states и `prefers-reduced-motion` соблюдены.
6. UI не показывает stack trace и абсолютные пути.
7. UI не использует навигационные form POST; TC-16-13 закрыт browser-level тестом.
8. Привязка сцены фиксирует exact approved canonical version; render по архивированной
   версии блокируется и при постановке, и при старте задачи.
