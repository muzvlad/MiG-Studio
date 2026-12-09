# Отчёт Stage 7: Asset Manager — каталог материалов, импорт, версии и карантин

Дата: 08.12.2026. Спецификация: `docs/specs/archives/017-stage-7-asset-manager.md`.

## 1. Окружение и исходное состояние

- Ветка `main`, исходный HEAD `1118fe6` (`feat(studio): complete stage 6 frontend vertical slice`), синхронизирован с `origin/main` (`origin/main...main` = 0/0).
- Рабочее дерево было чистым; все изменения этапа 7 не закоммичены — commit и push не выполнялись.
- Node.js `24.23.0`, npm workspaces, SQLite `better-sqlite3` 13.2.0, Chromium из `%LOCALAPPDATA%\ms-playwright`, `@playwright/test` 1.65.2.
- Схема БД не менялась: этап использует существующие таблицы `assets`, `scene_assets`, `deletion_operations`, `deletion_manifest_entries`.

## 2. Границы этапа

Реализовано по `docs/IMPLEMENTATION_PLAN.md` §7.9 и `docs/ARCHITECTURE.md` §8: домен ассетов, потоковый импорт, ревизии ассетов, привязка к сценам, восстанавливаемый карантин, удаление сцен и эпизодов через карантин, диагностика orphan-файлов, API и интерфейс.

Вне этапа остаются: canonical workflow (submit/approve, неизменяемые версии — этап 8), integration registry и voice-модели (этап 9), полный набор маршрутов §5.4 (этап 10), release-гейты и backup (этап 11).

## 3. Зависимости

Добавлена одна: `@fastify/multipart` 9.4.0 (`apps/backend`) — потоковый разбор multipart с лимитами. Свой парсер не писался: требование «файл не попадает в память целиком» требует проверенного реализатора. Транзитивно добавлено 3 пакета, 0 уязвимостей.

## 4. Контракты и коды ошибок

- `packages/contracts/src/assets.ts` — DTO ассетов, каталога, импорта, связей со сценами.
- `packages/contracts/src/deletion.ts` — DTO операций карантина, манифеста, действий восстановления и очистки; добавлено поле `entityLabel` (человекочитаемая подпись из снимка metadata).
- `packages/contracts/src/diagnostics.ts` — DTO диагностики хранилища (`orphanFileSchema`, `storageDiagnosticsResponseSchema`).
- Единый реестр `packages/contracts/src/errors.ts` вырос с 42 до 62 кодов: 20 новых кодов этапа 7. `SAFE_MESSAGES` в `apps/backend/src/http/error-mapper.ts` дополнены всеми новыми кодами.

| Код | HTTP |
|---|---:|
| `ASSET_TYPE_NOT_ALLOWED` | 415 |
| `ASSET_TYPE_MISMATCH` | 422 |
| `ASSET_IMPORT_LIMIT_EXCEEDED` | 413 |
| `ASSET_IMPORT_FAILED` | 500 |
| `ASSET_VERSION_CONFLICT` | 409 |
| `DELETE_TARGET_IN_USE` | 409 |
| `DELETE_ROOT_NOT_ALLOWED` | 409 |
| `CANONICAL_DELETE_FORBIDDEN` | 409 |
| `MANIFEST_INCONSISTENT` | 409 |
| `QUARANTINE_MOVE_FAILED` | 500 |
| `QUARANTINE_WRITE_FAILED` | 500 |
| `DESTINATION_CHECKSUM_MISMATCH` | 500 |
| `QUARANTINE_CHECKSUM_MISMATCH` | 409 |
| `QUARANTINE_RESTORE_IMPOSSIBLE` | 409 |
| `QUARANTINE_RESTORE_TARGET_EXISTS` | 409 |
| `QUARANTINE_STATE_CHANGED` | 409 |
| `FILE_IN_USE` | 409 |
| `FILE_ALREADY_MISSING` | 409 |
| `INSUFFICIENT_SPACE_FOR_QUARANTINE` | 409 |
| `DELETION_RECOVERY_FAILED` | 500 |

## 5. Модули backend

### 5.1. `packages/media-core`

- `paths.ts` — канонизация относительных путей: запрет `..`, `.`, абсолютных путей, drive letter, UNC, NUL, управляющих символов, `:`/ADS, конечных пробелов и точек, зарезервированных имён Windows; сравнение на Windows регистронезависимое; no-follow по всем компонентам (ADR-048).
- `mime.ts` — allowlist 18 типов и определение типа по magic bytes; MIME от клиента доказательством не является.
- `manifest.ts` — построение манифеста удаления: относительный путь — источник истины, посторонние файлы в манифест не попадают, symlink пропускается.
- `filesystem.ts` — атомарное перемещение без перезаписи, удаление файлов и пустых каталогов, свободное место на томе, обход дерева storage.

### 5.2. `apps/backend/src/modules/assets`

Порт `asset-repository.ts` (+ Drizzle-реализация), `asset-import-service.ts` (потоковый импорт), `asset-service.ts` (каталог, связи со сценами, ревизии), `asset-deletion-handler.ts`, `asset-routes.ts`, `import-limits-repository.ts`.

### 5.3. `apps/backend/src/modules/deletion`

Порт `deletion-handler.ts` (`DeletionMetadataHandler`: resolveTarget / preflight / deleteMetadata / describe / restoreMetadata), `deletion-repository.ts` (+ Drizzle), `deletion-roots.ts` (allowlist корней), `deletion-service.ts` (workflow карантина), `deletion-routes.ts`, `quarantine-policy-repository.ts`, `storage-diagnostics.ts` (+ маршруты).

### 5.4. Сборка

`bootstrap/composition.ts` — сборка сервисов ассетов, импорта и карантина, обработчиков удаления, чтения использования путей и источника свободного места. `bootstrap/build-app.ts` — multipart с лимитами (`8 ГБ` на файл, `64` файла, `16` поля) и регистрация маршрутов. `bootstrap/bootstrap.ts` — startup recovery и перенос orphan-файлов.

## 6. API

| Метод | Путь | Назначение |
|---|---|---|
| GET | `/api/v1/projects/:projectId/assets` | каталог ассетов с фильтрами |
| POST | `/api/v1/projects/:projectId/assets/import` | потоковый импорт (multipart) |
| GET | `/api/v1/assets/:assetId` | карточка ассета |
| GET | `/api/v1/assets/:assetId/content` | потоковая выдача содержимого |
| PATCH | `/api/v1/assets/:assetId` | правка описания |
| DELETE | `/api/v1/assets/:assetId` | удаление в карантин |
| POST | `/api/v1/assets/:assetId/archive` | архивирование |
| POST | `/api/v1/assets/:assetId/scenes` | привязка к сцене |
| DELETE | `/api/v1/assets/:assetId/scenes/:sceneId` | снятие привязки |
| GET | `/api/v1/assets/limits` | действующие лимиты импорта |
| GET | `/api/v1/deletion-operations` | журнал карантина |
| GET | `/api/v1/deletion-operations/:operationId` | операция с манифестом |
| POST | `/api/v1/deletion-operations/:operationId/restore` | возврат из карантина |
| POST | `/api/v1/deletion-operations/:operationId/purge` | физическое удаление |
| POST | `/api/v1/deletion-operations/cleanup` | плановая очистка созревших операций |
| GET | `/api/v1/diagnostics/storage` | файлы storage без владельца |

## 7. Импорт и версии

- Импорт потоковый: содержимое читается частями, пишется во временный файл, SHA-256 считается по ходу записи; файл в память целиком не попадает.
- Тип определяется по magic bytes и сверяется с расширением; заявленный клиентом MIME не является доказательством.
- Лимиты `1 ГБ` на файл и `5 ГБ` на пакет живут в `app_settings.import_limits`; при превышении temp-файл удаляется, ошибка содержит фактическое и допустимое значение.
- Дубликат по SHA-256 в пределах проекта возвращает существующий ассет с `duplicate: true`; второй файл и вторая строка не создаются.
- Импорт не перезаписывает существующий ассет.
- Параметры импорта (`category`, `episodeId`, `description`) передаются в query-строке: multipart-поля не используются, иначе порядок полей влиял бы на результат.
- Ревизии обычных ассетов хранятся в `assets.metadata_json` (`revision.supersedesAssetId` / `revision.supersededByAssetId`), без новой таблицы: у одного ассета не может быть двух преемников (`409 ASSET_VERSION_CONFLICT`). Каноническая версия остаётся authoritative (`canonical_version_id` обычным workflow не меняется).

## 8. Карантин

- Состояния операции: `prepared → moving → metadata_deleted → (restoring | deleting → completed)`, терминальное `aborted`. Строка операции удаляется после `completed`/`restored`/`aborted`, след остаётся в `audit_logs`.
- Корень операции — каталог (`assets/<project-id>/<asset-id>`, `projects/<project-id>/scenes/<scene-id>`, `projects/<project-id>/episodes/<episode-id>`); `relative_path` — путь внутри корня; `scope = 'file'` для ассета, `scope = 'tree'` для сцены и эпизода.
- Манифест построчный: относительный путь, индивидуальный SHA-256, размер, original/quarantine-пути, статус перемещения. Посторонние файлы не удаляются никогда (`DELETE_SOURCE_NOT_EMPTY` в аудите), symlink в манифест не попадает (`SYMLINK_SKIPPED`).
- Физическое удаление карантина — unlink только по строкам манифеста, с повторной сверкой SHA-256 и повторной проверкой использования файла перед каждым unlink.
- Восстановление не перезаписывает существующий файл (`QUARANTINE_RESTORE_TARGET_EXISTS`), пересчитывает SHA-256 (`QUARANTINE_CHECKSUM_MISMATCH`), частично удалённый payload не восстанавливается (`QUARANTINE_RESTORE_IMPOSSIBLE`).
- Гонка restore/cleanup разрешается условным `UPDATE`: ровно один победитель, проигравший получает `409 QUARANTINE_STATE_CHANGED`.
- Нехватка свободного места отклоняет удаление на preflight до его начала (`INSUFFICIENT_SPACE_FOR_QUARANTINE`); операция при этом не создаётся.
- Удаление ассета, связанного со сценой, запрещено: `409 DELETE_TARGET_IN_USE` со списком конфликтующих сцен; связи не разрываются.
- Удаление сцены и эпизода переведено на карантин; preflight повторяется в транзакции снятия metadata.
- Автоочистка карантина выключена: срок хранения не подтверждён владельцем (ADR-046); UI предупреждает о неограниченном росте карантина.

## 9. Диагностика orphan-файлов

- Сканируются только корни из allowlist удаления: `assets/**`, `projects/<id>/scenes/**` и `projects/<id>/episodes/**`. Каталог результатов задач (`renders/`), temp-каталоги и каталоги проекта `canonical` и `manifests` не сканируются, чтобы исключить ложные срабатывания.
- Владелец файла ассета — строка `assets` с совпадающим `stored_path`; владелец файла сцены или эпизода — сама строка `scenes` или `episodes`.
- Файл старше 24 часов переносится в карантин через обычную операцию удаления. У orphan-файла нет metadata, поэтому операция помечается маркером `{"orphan": true}` в `restore_payload_json`: обработчик сущности не вызывается ни при recovery, ни при восстановлении, а возврат файла возвращает только байты на исходное место.
- Сбой переноса не мешает старту backend: файл без владельца не должен превращать студию в неработоспособное состояние.

## 10. Интерфейс

| Маршрут | Экран | Что делает |
|---|---|---|
| `/projects/:projectId/assets` | Материалы | каталог, фильтры по категории и статусу, импорт файлов |
| `/projects/:projectId/assets/:assetId` | Карточка материала | превью, метаданные, правка описания, архивирование, удаление в карантин, связывание со сценами |
| `/quarantine` | Карантин | журнал операций, состав манифеста, возврат, физическое удаление, предупреждение об отсутствии автоочистки |
| `/settings` | Диагностика | добавлен раздел «Файлы без владельца» |

Навигация: «Материалы» — контекстная ссылка выбранного проекта, «Карантин» — постоянный раздел.

## 11. Проверки

| Проверка | Результат |
|---|---|
| `npm test` | 268/269 (1 пропущен) |
| `npm run typecheck` | 9/9 workspace |
| `npm run build` | 9/9 workspace |
| `npm run check:deps` | 11/11 |
| `npm run check:sqlite` | 17/17 |
| `npm audit` | 0 уязвимостей |
| `npm run test:e2e` | 11/11 (Chromium) |

### 11.1. Новые тесты

| Файл | Уровень | Что проверяет |
|---|---|---|
| `tests/backend-assets.test.mjs` | API | импорт, дубликаты, лимиты, отказ по типу файла, связи со сценами, ревизии, запрет удаления связанного ассета (17 тестов) |
| `tests/backend-quarantine.test.mjs` | API | манифест, перемещение в карантин, восстановление, гонка restore/cleanup, нехватка места, recovery, orphan-диагностика (20 тестов) |
| `tests/e2e/assets.spec.ts` | browser E2E | импорт → карточка → удаление в карантин → возврат; отказ импорта как доменная ошибка (2 сценария) |

Пропущен один тест: создание символической ссылки запрещено политикой Windows — проверка symlink остаётся непокрытой на этой платформе.

### 11.2. Дефекты слоя Job Manager, найденные при проверке этапа

Проверка этапа выявила три нестабильности слоя задач (Stage 5), которые проявлялись при параллельном запуске тестов. Исправления не меняют протокол worker'а и семантику задач:

1. **Ошибка записи в закрытый канал worker'а завершала процесс backend'а.** Событие `EPIPE` на `stdin` worker'а не имело обработчика и превращалось в необработанное исключение. Теперь ошибка обрабатывается: закрытый канал означает, что процесс worker'а уже завершился, и его состояние разбирает обработчик выхода и проверка потерянных worker'ов (`apps/backend/src/modules/jobs/worker-session.ts`).
2. **Позднее событие выхода worker'а меняло состояние уже завершённой задачи.** При принудительной отмене сессия не закрывалась, и событие выхода процесса пыталось записать в уже закрытую БД. Сессия закрывается вместе с задачей; при остановке backend'а незавершённые сессии также закрываются — их состояние разберёт startup-recovery (`apps/backend/src/modules/jobs/job-manager.ts`).
3. **Temp-каталог попытки оставался на диске.** На Windows рабочий каталог worker'а занят до выхода процесса, поэтому первое удаление каталога отклонялось, а ошибка молча проглатывалась. Удаление теперь повторяется с задержкой (до 20 попыток по 100 мс), неудача фиксируется в журнале как `job_manager.temp_cleanup_failed`; проверка теста переведена на опрос вместо чтения каталога сразу после смены статуса.

Проверка `tests/backend-job-worker.test.mjs` выполнялась 10 раз подряд — 13/13 без сбоев; полный `npm test` — 8 раз подряд без сбоев.


## 12. Документация

- `docs/ARCHITECTURE.md`: §6.2 — маршруты ассетов, карантина и диагностики; §6.3 — коды этапа 7; §8 — ревизии, параметры импорта, orphan-диагностика, allowlist корней; §8.4 — «что происходит с каталогом».
- `docs/DATABASE_SCHEMA.md`: §4.20 — маркер orphan в `restore_payload_json`; §4.20.1 — «что происходит с каталогом»; §6.5 — orphan-диагностика; §6.11 — lifecycle карантина.
- `docs/specs/archives/017-stage-7-asset-manager.md`: спецификация этапа с фактическим результатом.

## 13. Открытые вопросы владельцу

1. **Срок хранения карантина** (ADR-046): значение не назначено, автоочистка выключена. Требуется утверждение `retention_days` и `quota_bytes`.
2. **Ревизии обычных ассетов**: связь хранится в `metadata_json`, потому что нормализованной таблицы нет, а схема зафиксирована одной миграцией. Если нужна FK-гарантия и индекс, требуется отдельное решение о миграции.
3. **Расхождение TC-09-01 и TC-17-01/TC-17-02**: TC-09-01 ожидает отсутствие строки `deletion_operations` сразу после удаления, TC-17 требует сохранить операцию в `metadata_deleted` до очистки. Реализовано по TC-17 — требуется правка текста TC-09-01.
4. **Состояние операции над orphan-файлом**: TC-09-10 допускает, что операция обработана recovery и незавершённых записей не осталось; реализовано по TC-17 — операция остаётся в `metadata_deleted` и ждёт срока хранения.
5. **Перенесено с этапа 4:** этап Roadmap для экспорта проекта (часть TC-10-07).

Новых блокеров этап 7 не оставил.
