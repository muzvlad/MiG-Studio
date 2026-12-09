# Отчёт Stage 8: Canonical Workflow — утверждение канонических материалов

Дата: 08.12.2026. Спецификация: `docs/specs/archives/018-stage-8-canonical-workflow.md`.

## 1. Окружение и исходное состояние

- Ветка `main`, исходный HEAD `f36c12a` (`feat(assets): complete stage 7 asset manager`), синхронизирован с `origin/main` (`origin/main...main` = 0/0).
- Рабочее дерево было чистым; все изменения этапа 8 не закоммичены — commit и push не выполнялись.
- Node.js `24.23.0`, npm workspaces, SQLite `better-sqlite3` 13.2.0, Chromium из `%LOCALAPPDATA%\ms-playwright`, `@playwright/test` 1.65.2.
- Схема БД не менялась: этап использует существующие таблицы `canonical_assets`, `canonical_asset_versions`, `assets` и существующие триггеры `trg_canonical_*`. Единственная миграция `packages/database/drizzle/0000_foundation.sql` не редактировалась: её хеш фиксируется в `__drizzle_migrations`, поэтому изменение файла привело бы к повторному применению и падению миграции.

## 2. Границы этапа

Реализовано по `docs/IMPLEMENTATION_PLAN.md` §7.10 и `docs/ARCHITECTURE.md` §9: модель канонических материалов и их версий, привязка версии к конкретному ассету проекта, отправка на проверку, атомарное утверждение, отклонение, архивирование, восстановление, замена действующей версии, история решений и аудит, API и интерфейс.

Вне этапа остаются: integration registry и voice-модели (этап 9), полный набор маршрутов §5.4 и привязка версии к сцене (`scene_canonical_references`) (этап 10), release-гейты и backup (этап 11).

## 3. Зависимости

Новых зависимостей нет. Файловые примитивы, magic bytes и канонизация путей уже были в `packages/media-core`; в него добавлена одна функция `copyFileExclusive` — копирование без перезаписи существующего файла.

## 4. Контракты и коды ошибок

- `packages/contracts/src/canonical.ts` — DTO канонического материала, версии, запросов создания версии и решения по версии, ответов списка, карточки и действия.
- Единый реестр `packages/contracts/src/errors.ts` вырос с 62 до 78 кодов: 16 новых кодов этапа 8. `SAFE_MESSAGES` в `apps/backend/src/http/error-mapper.ts` дополнены всеми новыми кодами.

| Код | HTTP |
|---|---:|
| `CANONICAL_ASSET_NOT_FOUND` | 404 |
| `CANONICAL_VERSION_NOT_FOUND` | 404 |
| `CANONICAL_ENTITY_CONFLICT` | 409 |
| `CANONICAL_VERSION_ALREADY_APPROVED` | 409 |
| `CANONICAL_VERSION_NOT_APPROVABLE` | 409 |
| `CANONICAL_VERSION_NOT_SUBMITTABLE` | 409 |
| `CANONICAL_VERSION_NOT_ARCHIVABLE` | 409 |
| `CANONICAL_VERSION_NOT_RESTORABLE` | 409 |
| `CANONICAL_VERSION_SUPERSEDED` | 409 |
| `CANONICAL_CHECKSUM_MISMATCH` | 409 |
| `CANONICAL_FILE_MISSING` | 409 |
| `CANONICAL_APPROVAL_CONFLICT` | 409 |
| `CANONICAL_REPLACEMENT_REASON_REQUIRED` | 409 |
| `CANONICAL_REPLACEMENT_NOT_CONFIRMED` | 409 |
| `CANONICAL_SOURCE_ASSET_INVALID` | 409 |
| `CANONICAL_ASSET_ARCHIVE_FORBIDDEN` | 409 |

## 5. Модули backend

### 5.1. `packages/media-core`

`filesystem.ts` — `copyFileExclusive(source, destination)`: копирование без перезаписи существующего файла, с no-follow по всем компонентам пути. Функция используется при переводе материала в канонический уровень доверия.

### 5.2. `apps/backend/src/modules/characters`

- `canonical-repository.ts` (+ `canonical-repository.drizzle.ts`) — порты `canonical_assets` и `canonical_asset_versions`: чтение материала, поиск по персонажу и виду, история версий, поиск approved-версии, следующий номер версии, **условный** переход статуса (`UPDATE ... WHERE status = <ожидаемый>`) и фиксация причины замены.
- `canonical-service.ts` — workflow: создание версии из ассета проекта, submit, approve, reject, archive, restore. Служебные функции: построение ответа с историей, синхронизация статуса projection-строки, сверка checksum файла версии.
- `canonical-storage.ts` — раскладка канонического хранилища `projects/<project-id>/canonical/<canonical-asset-id>/<version-id>/<filename>` и приведение имени файла к безопасному виду.
- `canonical-routes.ts` — REST-маршруты канонического workflow, включая потоковую выдачу содержимого версии.

### 5.3. `apps/backend/src/modules/assets`

- `asset-repository.ts` (+ Drizzle) — две новые операции: `promoteToCanonical` (перевод ассета в projection-строку каталога) и `findIdByCanonicalVersion` (обратная связь версия → строка `assets`).
- `asset-service.ts` — обычное архивирование projection-ассета отклоняется `409 CANONICAL_ASSET_ARCHIVE_FORBIDDEN`: canonical-статус отзывается только своим workflow.
- `asset-deletion-handler.ts` — проверка `CANONICAL_DELETE_FORBIDDEN` перенесена в `resolveTarget`: файл канонической версии лежит вне корня ассета, и без ранней проверки отказ был бы невнятным (`PATH_OUTSIDE_STORAGE_ROOT`).

### 5.4. Сборка

`bootstrap/composition.ts` — сборка `canonical`-сервиса (репозиторий, персонажи, ассеты, проекты, аудит, storage root). `bootstrap/build-app.ts` — регистрация маршрутов `registerCanonicalRoutes`.

## 6. API

| Метод | Путь | Назначение |
|---|---|---|
| GET | `/api/v1/projects/:projectId/canonical-assets` | материалы проекта с историей версий |
| GET | `/api/v1/canonical-assets/:canonicalAssetId` | карточка материала |
| POST | `/api/v1/projects/:projectId/canonical-assets/:characterId/versions` | создание версии из ассета проекта |
| GET | `/api/v1/canonical-assets/:canonicalAssetId/versions/:versionId/content` | потоковая выдача содержимого версии |
| POST | `/api/v1/canonical-assets/:canonicalAssetId/versions/:versionId/submit` | отправка на проверку |
| POST | `/api/v1/canonical-assets/:canonicalAssetId/versions/:versionId/approve` | утверждение версии |
| POST | `/api/v1/canonical-assets/:canonicalAssetId/versions/:versionId/reject` | отклонение версии |
| POST | `/api/v1/canonical-assets/:canonicalAssetId/versions/:versionId/archive` | архивирование версии |
| POST | `/api/v1/canonical-assets/:canonicalAssetId/versions/:versionId/restore` | восстановление версии |

Ответ approve по TC-01-01: `versionId`, `status = approved`, `archivedVersionId` (вытесненная версия или `null`).

## 7. Связь версии с ассетом

- Источник версии — конкретный ассет проекта, импортированный через Asset Manager. Прямой файловый импорт в canonical storage не делается: тогда материал существовал бы в двух каталогах одновременно, а уникальный индекс `uq_assets_project_checksum` не дал бы создать для него projection-строку.
- Ассет переводится в projection-строку одним `UPDATE`: `is_canonical = 1`, `canonical_version_id = <version-id>`, `stored_path` = путь канонической версии. Checksum, MIME и размер не меняются, поэтому `trg_canonical_projection_insert_consistent` остаётся выполненным, а `uq_assets_project_checksum` не конфликтует.
- Файл копируется в canonical storage и сверяется по SHA-256. Копирование выполняется **до** фиксации metadata: исходный ассет остаётся рабочим, а при откате транзакции копия удаляется. После успешной транзакции исходный файл освобождается; если его удаление не удалось, файл остаётся сиротой в `assets/**` и находится обычной диагностикой хранилища.
- Authoritative-данные остаются в `canonical_asset_versions`, `assets` хранит только проекцию. Содержимое projection-строки защищено триггером `trg_canonical_projection_content_immutable`.

## 8. Workflow и атомарность

1. `createVersion` — проверки (проект активен, персонаж принадлежит проекту, ассет принадлежит проекту и ещё не является канонической версией, замена подтверждена), затем сверка checksum источника, копирование файла, транзакция (сущность, версия, promotion ассета, аудит).
2. `submit` — `draft → pending_approval` с проставлением `submitted_at`.
3. `approve` — предусловия (принадлежность версии, допустимый статус, наличие причины замены), затем сверка checksum файла, затем **одна транзакция**: archive-old → approve-new → аудит → commit. Порядок обязателен: `uq_canonical_one_approved` проверяется SQLite немедленно после каждого `UPDATE`.
4. `reject` — `pending_approval → archived`, причина остаётся в `audit_logs`.
5. `archive` — перевод версии в `archived` из любого другого статуса.
6. `restore` — `archived → approved` только если другой approved-версии нет, иначе `409 CANONICAL_VERSION_SUPERSEDED`.

Защита от конкурентного утверждения: предусловия проверяются внутри той же транзакции, архивирование прежней версии выполняется условным `UPDATE ... WHERE status = 'approved'`, а ошибка SQLite на partial unique index преобразуется в доменный `409 CANONICAL_APPROVAL_CONFLICT`. Две approved-версии одновременно невозможны на уровне самой БД.

Согласованность статуса сущности ведёт база данных: `canonical_assets.status` пишут триггеры `trg_canonical_version_approved_sets_entity_status` и `trg_canonical_version_archived_recomputes_entity_status`. В прикладном коде второго источника истины нет.

### 8.1. Расхождение с описанием переходов

Триггер `trg_canonical_version_status_transition` не допускает перехода `draft → approved`, а ADR-029 допускает исходный статус `draft` или `pending_approval`. Утверждение черновика поэтому выполняется как атомарная последовательность `draft → pending_approval → approved` в одной транзакции. Отклонение переводит версию в `archived`, а не в `draft`: возврат в `draft` оставил бы кэш статуса сущности несогласованным.

### 8.2. Файловая сверка вне транзакции

`withTransaction` принимает синхронную операцию, поэтому хеширование внутри неё означало бы чтение файла уже после commit. SHA-256 файла версии пересчитывается до открытия транзакции записи; предусловия и наличие прежней approved-версии повторно проверяются внутри транзакции. Порядок «проверки → запись» сохраняется, частичного состояния не возникает.

## 9. Неизменяемость и история

- Версия неизменяема: `stored_path`, `mime_type`, `size_bytes`, `checksum_sha256`, `original_filename` и `version_number` защищены триггером `trg_canonical_version_content_immutable`; удаление версии запрещено.
- Файл прежней версии не удаляется при замене: он остаётся в своём каталоге вместе с метаданными и историей.
- История решений пишется в `audit_logs`: `canonical.version.created`, `canonical.version.submitted`, `canonical.version.approved`, `canonical.version.archived`, `canonical.version.rejected`, `canonical.version.restored`, `canonical_asset.status_changed`.
- Обычный `assets`-endpoint не может изменить содержимое утверждённой версии (защищён триггер), архивировать её projection-строку (`CANONICAL_ASSET_ARCHIVE_FORBIDDEN`) или удалить её (`CANONICAL_DELETE_FORBIDDEN`).

## 10. Интерфейс

| Маршрут | Экран | Что делает |
|---|---|---|
| `/projects/:projectId/canonical` | Канонические материалы | форма создания версии из файла библиотеки, список материалов с историей версий, действия «на проверку», «утвердить», «отклонить», «в архив», «вернуть в строй», причина решения, предупреждение об отсутствии утверждённой версии |

Навигация: «Канонические» — контекстная ссылка выбранного проекта (рядом с «Материалы»). API-клиент пополнен восемью методами canonical workflow; все мутации отправляют заголовок `X-Mig-Request: 1`.

## 11. Проверки

| Проверка | Результат |
|---|---|
| `npm test` | 291 (290 пройдено, 1 пропущен) |
| `npm run typecheck` | 9/9 workspace |
| `npm run build` | 9/9 workspace |
| `npm run check:deps` | 11/11 |
| `npm run check:sqlite` | 17/17 |
| `npm audit` | 0 уязвимостей |
| `npm run test:e2e` | 13/13 (Chromium) |

### 11.1. Новые тесты

| Файл | Уровень | Что проверяет |
|---|---|---|
| `tests/backend-canonical.test.mjs` | API | TC-01-01…TC-01-08, checksum mismatch, отсутствующий файл, замена с причиной и подтверждением, межпроектные ссылки, архивный проект, запрет обычного архивирования и удаления projection-ассета, выдача содержимого версии (22 теста) |
| `tests/e2e/canonical.spec.ts` | browser E2E | создание версии → проверка → утверждение; замена без подтверждения и без причины (2 сценария) |

Пропущен один тест (перенесён с этапа 7): создание символической ссылки запрещено политикой Windows — проверка symlink остаётся непокрытой на этой платформе.

### 11.2. Дефект, найденный при проверке этапа

Проверка выявила ошибку в HTTP-слое: обработчик `POST /projects/:projectId/canonical-assets/:characterId/versions` отправлял в ответ незавершённый Promise (`reply.send(promise)`), поэтому ответ уходил с кодом `201` и пустым телом, а сама операция продолжалась уже после ответа. Ошибка проявилась как «асинхронная активность после завершения теста»: незавершённая операция удаляла файл-источник уже во время очистки временного хранилища. Обработчик теперь разворачивает Promise перед отправкой (`await`), а сама проверка на уровне API остаётся обязательной: отправленный ответ должен соответствовать контракту.

## 12. Документация

- `docs/ARCHITECTURE.md`: §5.4 — маршрут `/canonical`; §6.2 — маршруты canonical workflow; §6.3 — коды этапа 8; §9.1—§9.5 — источник версии, порядок approval, отклонение, замена файла, инварианты.
- `docs/IMPLEMENTATION_PLAN.md`: §7.10 — статус этапа 8.
- `docs/specs/archives/018-stage-8-canonical-workflow.md`: спецификация этапа с фактическим результатом.

## 13. Открытые вопросы владельцу

1. **Кэш статуса сущности не обновляется при `draft → pending_approval`.** Триггеры `trg_canonical_*` пересчитывают `canonical_assets.status` только при переходе в `approved` и в `archived`; переход в `pending_approval` оставляет значение `draft`. Прикладной код статус не пишет — это требование критерия 6, но расхождение видно в интерфейсе. Исправление требует новой миграции (или решения «статус сущности считается по версиям на чтение»), потому что применённая миграция `0000_foundation` не редактируется.
2. **Привязка версии к сцене** (`scene_canonical_references`) и блокировка render по архивированной версии не реализованы: это этап 10. На этом этапе зафиксировано правило, что использовать можно только утверждённую версию, но техническая привязка сцены ещё не сделана.
3. **Прямой импорт в canonical storage** не поддерживается: версия создаётся только из ассета, уже импортированного через Asset Manager. Если нужен отдельный путь импорта канонических файлов без каталога ассетов, требуется решение владельца — оно повлияет на модель `assets` как projection-строки.
4. **Перенесено с этапа 7:** срок хранения и квота карантина (ADR-046); необходимость отдельной таблицы ревизий обычных ассетов; расхождение TC-09-01 и TC-17-01/TC-17-02; этап Roadmap для экспорта проекта (часть TC-10-07).

Новых блокеров этап 8 не оставил.
