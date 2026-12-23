# Схема базы данных M&G Studio

## 1. Назначение и ограничения

База данных M&G Studio — локальная SQLite, содержащая только метаданные, связи и относительные пути к файлам. Бинарные файлы, изображения, аудио, видео и шрифты хранятся под `storage/` и никогда не записываются в BLOB-поля.

Целевая конфигурация:

- SQLite 3.54.x или совместимая встроенная копия;
- `better-sqlite3` 13.x как синхронный драйвер; точная версия фиксируется после отдельной проверки установки и запуска под Node.js `24.23.0` на Windows (ADR-023);
- Drizzle ORM 0.45.x;
- TypeScript strict, ESM, baseline `6.0.3`;
- `PRAGMA foreign_keys = ON` для каждого соединения;
- `PRAGMA journal_mode = WAL`;
- `PRAGMA busy_timeout = 5000`;
- `PRAGMA synchronous = NORMAL` как рабочий компромисс для локальной студии.

Схема находится в `packages/database/src/schema`. SQL-миграции генерируются Drizzle и хранятся в `packages/database/drizzle`. Миграции применяются только последовательно, с записью в metadata table Drizzle.

## 2. Соглашения

### 2.1. Типы

| Логический тип | SQLite | Примечание |
|---|---|---|
| ID | `TEXT` | UUID v4, 36 символов, генерируется приложением |
| Дата и время | `INTEGER` | Unix epoch в миллисекундах |
| Денежные значения | отсутствуют | первая версия не содержит финансовых сущностей |
| Enum | `TEXT` | значение ограничено `CHECK` constraint |
| JSON | `TEXT` | сериализованный JSON, `CHECK (json_valid(...))` |
| Boolean | `INTEGER` | строго `0` или `1` |
| Размер файла | `INTEGER` | байты, `CHECK (size_bytes >= 0)` |
| SHA-256 | `TEXT` | 64 hex-символа, `CHECK (length(...) = 64)` |

### 2.2. Время

Все поля `created_at` и `updated_at` хранятся в миллисекундах UTC. API сериализует их в ISO 8601. `updated_at >= created_at` проверяется constraint, если это применимо к таблице.

### 2.3. Пути

Поле `stored_path` хранит относительный POSIX-путь от корня `storage/`, например:

```text
projects/11111111-1111-4111-8111-111111111111/canonical/22222222-2222-4222-8222-222222222222/33333333-3333-4333-8333-333333333333/model-sheet.png
```

Абсолютный путь, `..`, drive letter и UNC path в БД не допускаются. Это проверяется Drizzle/TypeScript на insert и повторно модулем безопасных путей.

### 2.4. Ключ области проекта

Связи между сущностями разных проектов запрещены на уровне SQLite, а не только проверками сервиса (ADR-033). Для этого в join-таблицы и в `scenes` denormalized-колонка `project_id` — scope key, который повторяет проект владельца.

Правила:

1. `project_id` в join-таблицах не вычисляется запросом «по сцене»: он записывается сервисом в той же транзакции, что и сама связь, и всегда равен `project_id` владельца строки.
2. Каждая родительская таблица, участвующая в composite foreign key, имеет собственный unique index на `(project_id, id)` — это требование SQLite для composite FK.
3. `CHECK (project_id IS NOT NULL)` в join-таблицах не нужен: `project_id` объявлен `NOT NULL`.
4. Если связь допускает `NULL` (например, `assets.episode_id`), то при `NULL` composite FK не проверяется — это поведение SQLite `MATCH SIMPLE`, и оно используется намеренно: asset без эпизода не привязан к эпизоду.

Денормализация `project_id` — осознанная плата за возможность доказать целостность средствами самой БД: frontend не может подсунуть `character_id` из другого проекта, даже если он полностью контролирует тело запроса.

### 2.5. Nullability (ADR-041)

Колонка `Null` в таблицах разделов 4.1–4.32 имеет строгое значение:

| Значение | SQL | Смысл |
|---|---|---|
| `no` | `NOT NULL` | значение `NULL` недопустимо; поле всегда заполнено |
| `yes` | допускает `NULL` | значение `NULL` допустимо и имеет определённый смысл |

`Null = no` **не означает** «поле необязательное в домене». Доменная необязательность выражается пустым значением (`''`, `{}`, `0`) там, где поле не может быть `NULL`. Обратное тоже верно: текстовое правило «nullable» в поле с `Null = no` — это противоречие, а не описание «пустого значения по соглашению». Противоречие устраняется в пользу одного канонического значения, а не добавлением оговорок.

Правила, обязательные для всех 34 таблиц:

1. У каждой колонки ровно одно каноническое значение nullability, и оно совпадает с текстовым правилом в той же строке таблицы.
2. Nullable-колонка всегда объясняет, что означает `NULL` и почему `NULL` нельзя заменить пустым значением.
3. Nullable-колонка не может быть частью составного внешнего ключа, который обязан быть всегда заполнен. Если внешний ключ допускает `NULL`, это сделано намеренно и описано в тексте таблицы.
4. `assets.episode_id` и `jobs.episode_id`/`jobs.scene_id` — единственные nullable-колонки, входящие в составной внешний ключ: их `NULL` означает «связь не установлена», и именно на этом держится поведение SQLite `MATCH SIMPLE`, при котором составной FK при `NULL` не проверяется (раздел 2.4, правило 4). Для них, как и для любой другой nullable-колонки, реестр 2.5.1 объясняет смысл `NULL` и причину, по которой пустое значение не подходит.
5. Каждое nullable-значение имеет ровно один смысл. Если состояние «значение ещё не получено» и состояние «значение неприменимо» различимы, они различаются другими полями (`status`, `last_checked_at`, `state`), а не двумя разными значениями внутри одного `NULL`. Реестр 2.5.1 не допускает перечисления нескольких смыслов одного `NULL`.
6. Проверка согласованности nullability выполняется отдельным документированным тестом: состав колонок, их `NOT NULL`/`NULL` и текстовые правила сверяются с этим разделом.

#### 2.5.1. Реестр nullable-полей

Полный список колонок, допускающих `NULL`: 56 колонок из 379. Остальные 323 колонок 34 таблиц объявлены `NOT NULL`.

| Таблица | Колонка | Что означает `NULL` | Почему нельзя заменить пустым значением |
|---|---|---|---|
| `canonical_asset_versions` | `replacement_reason` | версия не заменяет ранее утверждённый материал | «Нет причины замены» и «причина замены не указана» — разные состояния; пустая строка сделала бы второе неотличимым от первого. У первой версии entity и у черновика причина замены неприменима — это один и тот же случай |
| `canonical_asset_versions` | `submitted_at` | версия ни разу не была отправлена на проверку | момент события «отправлено на проверку» не существует до самого события; при возврате `pending_approval → draft` метка сохраняется как факт прошедшей отправки (§4.5.3), поэтому смысл `NULL` — именно «ни разу», а не «сейчас не отправлена» |
| `canonical_asset_versions` | `approved_at` | версия ни разу не была утверждена | утверждение — событие с собственным временем; `0` был бы ложным временем |
| `canonical_asset_versions` | `archived_at` | версия не архивирована | аналогично `approved_at` |
| `character_production_profile_versions` | `submitted_at` | версия ни разу не была отправлена на проверку | отправка на проверку — событие с собственным временем; `0` был бы ложным временем |
| `character_production_profile_versions` | `approved_at` | версия ни разу не была утверждена | утверждение — событие с собственным временем; `0` был бы ложным временем |
| `character_production_profile_versions` | `archived_at` | версия не архивирована | архивирование — событие с собственным временем; `0` был бы ложным временем |
| `animation_clips` | `submitted_at` | клип ни разу не был отправлен на проверку | отправка на проверку — событие с собственным временем; `0` был бы ложным временем |
| `animation_clips` | `approved_at` | клип ни разу не был утверждён | утверждение — событие с собственным временем; `0` был бы ложным временем |
| `animation_clips` | `archived_at` | клип не архивирован | архивирование — событие с собственным временем; `0` был бы ложным временем |
| `assets` | `episode_id` | ассет не привязан к эпизоду и принадлежит библиотеке проекта | `NULL` осмысленно снимает проверку составного FK (ADR-033); `''` нарушил бы FK |
| `assets` | `canonical_version_id` | строка обычного ассета (`is_canonical = 0`) | `NULL` обязателен по CHECK-constraint связи canonical; `''` нарушил бы FK на `canonical_asset_versions` |
| `scene_assets` | `purpose` | назначение связи не задано | роль связи — необязательная аннотация; пустая строка означала бы «роль пуста», а не «роль не указана» |
| `jobs` | `project_id` | задача не привязана к проекту | `NULL` снимает composite FK; без этого служебные задачи невозможны. Глобальные и служебные задачи — один и тот же случай «задача вне проекта» |
| `jobs` | `episode_id` | задача не привязана к эпизоду | `NULL` снимает composite FK |
| `jobs` | `scene_id` | задача не привязана к сцене | `NULL` снимает composite FK; именно этим пользуется обнуление при удалении сцены (ADR-039) |
| `jobs` | `output_json` | результат ещё не опубликован | результат существует только после проверки и публикации backend'ом |
| `jobs` | `error_code` | задача не завершилась ошибкой | ошибка — событие, у него есть момент и код |
| `jobs` | `error_message` | задача не завершилась ошибкой | то же |
| `jobs` | `cancel_requested_at` | отмена не запрашивалась | запрос отмены — событие |
| `jobs` | `worker_id` | попытка ещё не назначена worker'у | до назначения worker'а не существует |
| `jobs` | `protocol_version` | worker не подтвердил handshake | версия протокола появляется только после handshake |
| `jobs` | `idempotency_key` | операция не требует идемпотентности | ключ существует только у идемпотентных операций; partial unique index `uq_jobs_idempotency` рассчитан на `NULL` |
| `jobs` | `started_at` | задача не стартовала | момент старта — событие |
| `jobs` | `finished_at` | задача не завершена | момент завершения — событие |
| `jobs` | `heartbeat_at` | heartbeat ещё не получен | heartbeat — событие |
| `job_logs` | `data_json` | структурированных данных у записи нет | журнал без payload — валидная запись |
| `job_logs` | `attempt_id` | запись создана вне попытки (например, диагностика планировщика) | попытка на момент записи могла ещё не быть выделена |
| `integrations` | `version` | версия инструмента ещё не обнаружена | версия появляется только после проверки инструмента; сам факт проверки выражают `last_checked_at` и `status` (`not_checked`), поэтому `NULL` означает ровно одно состояние — «версия ещё не получена» |
| `integrations` | `last_checked_at` | проверка ещё не выполнялась | время проверки — событие |
| `audit_logs` | `project_id` | действие не относится к проекту (глобальная настройка, проверка интеграции) | `ON DELETE SET NULL` сохраняет историю проекта; `NULL` означает «не проект» |
| `audit_logs` | `entity_id` | действие относится к глобальной сущности без идентификатора | полиморфный FK отсутствует, поэтому `entity_id` не может быть пустой строкой-заглушкой |
| `voice_models` | `project_id` | глобальная модель, scope приложения | именно `NULL` разделяет global и project scope в двух partial unique index (ADR-036) |
| `generation_models` | `project_id` | глобальная модель генерации, scope приложения | ровно тот же смысл, что у `voice_models.project_id`: `NULL` разделяет global и project scope в двух partial unique index (ADR-065) |
| `video_models` | `project_id` | глобальная видеомодель, scope приложения | ровно тот же смысл, что у `generation_models.project_id`: `NULL` разделяет global и project scope в двух partial unique index (SPEC-012) |
| `video_variants` | `asset_id` | вариант ещё не зарегистрирован в каталоге материалов | материал появляется после публикации результата задачи; пустая строка означала бы «материал есть, но неизвестно какой», а это неоднозначно |
| `deletion_operations` | `restore_payload_json` | снимок удалённых строк ещё не создан: операция не дошла до фазы `metadata_deleted` | снимок появляется только после удаления metadata; пустой JSON означал бы «восстановить нечего», что неоднозначно. Невосстановимость операции выражается её состоянием и `error_code`, а не этим полем |
| `deletion_operations` | `error_code` | ошибка recovery не возникала | ошибка — событие |
| `job_attempts` | `worker_id` | попытка ещё не назначена worker'у | до назначения worker'а не существует |
| `job_attempts` | `temp_dir` | каталог попытки ещё не создан | каталог создаётся при выделении попытки |
| `job_attempts` | `cancel_requested_at` | отмена этой попытки не запрашивалась | отмена привязана к конкретной попытке (ADR-043) |
| `job_attempts` | `started_at` | попытка не стартовала | момент старта — событие |
| `job_attempts` | `finished_at` | попытка не завершена | момент завершения — событие |
| `job_attempts` | `result_manifest_json` | результат ещё не заявлен к публикации: durable-манифест публикации не создан | манифест появляется только в момент захвата публикации; пустой JSON означал бы «результата нет», что неоднозначно по отношению к результату без файлов |
| `deletion_manifest_entries` | `moved_at` | файл ещё не перемещён в карантин | перемещение — событие с собственным временем |
| `deletion_manifest_entries` | `verified_at` | checksum в карантине ещё не подтверждён | проверка — событие |
| `episode_scripts` | `submitted_at` | сценарий ни разу не был отправлен на проверку | отправка на проверку — событие с собственным временем; `0` был бы ложным временем |
| `episode_scripts` | `approved_at` | сценарий ни разу не был утверждён | утверждение — событие с собственным временем; `0` был бы ложным временем |
| `episode_scripts` | `archived_at` | сценарий не архивирован | архивирование — событие с собственным временем; `0` был бы ложным временем |
| `locations` | `background_asset_id` | фон локации ещё не выбран | пустая строка означала бы «фон есть, но неизвестно какой», а это неоднозначно; выбранный фон выражается ссылкой на ассет категории `backgrounds` |
| `scenes` | `script_id` | сцена не входит ни в одну ревизию сценария | сценарий покрывает эпизод целиком, поэтому пустая строка означала бы «сцена вне сценария» без указания ревизии; привязка выражается ссылкой на `episode_scripts` |
| `scenes` | `heading` | slug line кадра не задан | slug line — режиссёрская пометка, а не часть идентичности сцены; пустая строка означала бы «слот без названия», что совпадает с отсутствием пометки |
| `scenes` | `location_id` | место действия кадра не определено | сцена может существовать до постановки; привязка выражается ссылкой на `locations` |
| `scenes` | `shot_type` | тип кадра не определён | тип кадра — атрибут постановки, а не идентичность сцены; пустая строка была бы недопустимым значением allowlist |
| `scenes` | `camera_movement` | движение камеры не определено | движение камеры — атрибут постановки; пустая строка была бы недопустимым значением allowlist |
| `script_lines` | `character_id` | строка описывает действие, а не реплику | для `action` персонажа нет по определению, поэтому `NULL` означает ровно одно состояние — «строка не реплика»; для `dialogue` персонаж обязателен |

Поля, которые доменно необязательны, но объявлены `NOT NULL`, используют пустое значение по соглашению: `characters.age`, `characters.height`, `characters.description`, `characters.appearance_features`, `characters.personality_features`, `characters.speech_style`, `projects.description`, `episodes.description`, `scenes.description`, `scenes.script_text`, `scenes.notes`, `assets.description`, `canonical_assets.description`, `project_bible` JSON-секции, `jobs.input_json`, `job_logs.message`. Для них пустое значение означает «не задано» и документируется в правиле колонки.

## 3. Обзор таблиц

```mermaid
erDiagram
    projects ||--|| project_bible : has
    projects ||--|| production_settings : configures
    projects ||--o{ output_profiles : produces
    projects ||--o{ characters : owns
    projects ||--o{ canonical_assets : owns
    projects ||--o{ assets : owns
    projects ||--o{ episodes : owns
    episodes ||--o{ scenes : contains
    scenes ||--o{ scene_characters : uses
    characters ||--o{ scene_characters : appears
    scenes ||--o{ scene_assets : uses
    assets ||--o{ scene_assets : uses
    scenes ||--o{ scene_canonical_references : locks
    characters ||--o{ scene_canonical_references : represented
    canonical_asset_versions ||--o{ scene_canonical_references : snapshots
    characters ||--o{ character_production_profiles : assembles
    character_production_profiles ||--o{ character_production_profile_versions : versions
    characters ||--o{ scene_character_profile_references : performed
    scenes ||--o{ scene_character_profile_references : locks
    character_production_profile_versions ||--o{ scene_character_profile_references : snapshots
    projects ||--o{ animation_clips : owns
    projects ||--o{ locations : owns
    projects ||--o{ episode_scripts : owns
    episodes ||--o{ episode_scripts : scripted
    episode_scripts ||--o{ scenes : covers
    locations ||--o{ scenes : stages
    scenes ||--o{ script_lines : contains
    characters ||--o{ script_lines : speaks
    scenes ||--o{ episode_transitions : transitions
    episodes ||--o{ episode_audio_tracks : sounds
    assets ||--o{ episode_audio_tracks : plays
    characters ||--o{ canonical_assets : describes
    canonical_assets ||--o{ canonical_asset_versions : versions
    canonical_asset_versions ||--o| assets : cataloged
    projects ||--o{ jobs : owns
    jobs ||--o{ job_logs : records
    projects ||--o{ audit_logs : records
    projects ||--o{ voice_models : selects
    assets ||--o| voice_models : documents
    projects ||--o{ generation_models : selects
    projects ||--o{ video_models : selects
    projects ||--o{ video_variants : owns
    scenes ||--o{ video_variants : produces
    jobs ||--o| video_variants : produces
    video_models ||--o{ video_variants : builds
    assets ||--o| video_variants : materializes
    assets ||--o{ deletion_operations : quarantined
    deletion_operations ||--o{ deletion_manifest_entries : manifests
    jobs ||--o{ job_attempts : attempts
    app_settings {
        TEXT key PK
        TEXT value_json
        INTEGER updated_at
    }
    integrations {
        TEXT id PK
        TEXT key UK
        TEXT status
    }
```

Таблицы `app_settings` и `integrations` — глобальные: они не принадлежат проекту и не имеют foreign key на проект, поэтому в ER-диаграмме они показаны отдельными сущностями без связей. Их полный состав приведён в разделах 4.14 и 4.16.

Основные таблицы:

1. `projects`;
2. `project_bible`;
3. `characters`;
4. `canonical_assets`;
5. `canonical_asset_versions`;
6. `assets`;
7. `episodes`;
8. `scenes`;
9. `scene_characters`;
10. `scene_assets`;
11. `scene_canonical_references`;
12. `jobs`;
13. `job_logs`;
14. `integrations`;
15. `audit_logs`;
16. `app_settings`;
17. `production_settings`;
18. `voice_models`;
19. `output_profiles`;
20. `deletion_operations`;
21. `job_attempts`;
22. `deletion_manifest_entries`;
23. `character_production_profiles`;
24. `character_production_profile_versions`;
25. `scene_character_profile_references`;
26. `animation_clips`;
27. `locations`;
28. `episode_scripts`;
29. `script_lines`;
30. `episode_transitions`;
31. `episode_audio_tracks`;
32. `generation_models`;
33. `video_models`;
34. `video_variants`.

Дополнительные таблицы `canonical_asset_versions`, `scene_characters`, `scene_assets` и `scene_canonical_references` добавлены для явной истории, нормализованных связей и детерминированной фиксации canonical version в сцене. Таблица `production_settings` вынесена из `project_bible` как самостоятельная техническая сущность проекта (ADR-022), `voice_models` фиксирует лицензионную цепочку TTS-моделей (ADR-026), `output_profiles` описывает производственные форматы выдачи (ADR-032), `deletion_operations` обеспечивает восстанавливаемое удаление файлов (ADR-037), `job_attempts` фиксирует попытки выполнения job'а для fencing-модели (ADR-043), `deletion_manifest_entries` хранит построчный учёт удаляемого содержимого (ADR-042). Таблицы `character_production_profiles`, `character_production_profile_versions` и `scene_character_profile_references` описывают производственный профиль персонажа: части тела, кости рига, позы и голос, версионирование документа и привязку утверждённой версии к сцене (ADR-060). Таблица `animation_clips` хранит библиотеку переиспользуемых движений персонажа: документ клипа с дорожками по семантическим ролям костей и lifecycle утверждения (ADR-061). Таблица `locations` хранит переиспользуемые места действия проекта с фоном из каталога материалов, `episode_scripts` — ревизии сценария эпизода, а `script_lines` — реплики и действия сценария внутри сцены (ADR-062). Таблицы `episode_transitions` и `episode_audio_tracks` хранят то, чего нет в сцене: переход между кадрами и аудиодорожку эпизода (ADR-063). Они не меняют требование хранения файлов вне БД. Таблица `generation_models` фиксирует лицензионную цепочку моделей локальной генерации изображений: у фона или предмета должен быть тот же вопрос «можно ли это использовать», что и у голоса (ADR-065). Таблицы `video_models` и `video_variants` описывают локальный видеодвижок: набор файлов модели с проверкой целостности и клипы, полученные одной попыткой генерации, с решением пользователя (SPEC-012).

## 4. Таблицы

### 4.1. `projects`

Корень владения данными мультпроекта.

| Колонка | Тип | Null | Правило |
|---|---|---:|---|
| `id` | TEXT | no | PK, UUID |
| `name` | TEXT | no | 1–120 символов после trim |
| `description` | TEXT | no | default `''`, максимум 4000 |
| `status` | TEXT | no | `active` или `archived` |
| `created_at` | INTEGER | no | UTC ms |
| `updated_at` | INTEGER | no | UTC ms, `>= created_at` |

Индексы:

- `idx_projects_updated_at` (`updated_at`);
- `idx_projects_status` (`status`).

Удаление проекта в первой версии запрещено, если в нём есть персонажи с canonical material или jobs. Предпочтительный путь — archive. В Foundation delete endpoint для project отсутствует: физическое удаление через UI не реализуется, а archive сохраняет все данные проекта, включая сцены и ассеты, и меняет только статус. Если destructive operation появится позднее, service layer сначала проверяет canonical material, active jobs и dependents и возвращает `PROJECT_DELETE_BLOCKED`; до этой проверки SQLite transaction не начинается. Это предотвращает частичный результат при `CASCADE`/`RESTRICT` mix.

Политика архивирования при активных задачах (ADR-038):

| Ситуация | Результат |
|---|---|
| Есть `running` job | архивирование запрещено, `PROJECT_ARCHIVE_BLOCKED` (HTTP 409), в `details` перечислены blocking job ids |
| Есть `queued` job | задачи отменяются в той же транзакции, что и смена статуса проекта; для каждой пишется audit `job.cancelled` с причиной `project_archived` |
| Есть `completed`, `failed`, `cancelled` job | архивирование разрешено; история задач сохраняется |
| Проект уже `archived` | повторный вызов возвращает текущее состояние без изменений (идемпотентно) |

После архивирования:

- создание новых job для проекта запрещено (`PROJECT_ARCHIVED`);
- изменяющие операции (project, bible, production settings, output profiles, characters, episodes, scenes, импорт ассетов, canonical approve) запрещены (`PROJECT_ARCHIVED`);
- чтение, просмотр audit log, просмотр jobs и экспорт разрешены;
- `POST /projects/:projectId/unarchive` возвращает статус `active` и не изменяет данные: физического удаления не было, поэтому восстановление безопасно и полно.

### 4.2. `project_bible`

Отдельная редактируемая Bible проекта. Одна строка на проекте. Содержит только творческие разделы: визуальный стиль, сценарные ограничения и художественные договорённости. Техническая конфигурация производства хранится в `production_settings` (ADR-022), выходные форматы — в `output_profiles` (ADR-032).

| Колонка | Тип | Null | Правило |
|---|---|---:|---|
| `id` | TEXT | no | PK, UUID |
| `project_id` | TEXT | no | FK → `projects.id`, `ON DELETE CASCADE` |
| `visual_style_json` | TEXT | no | JSON object |
| `script_rules_json` | TEXT | no | JSON object |
| `metadata_json` | TEXT | no | JSON object |
| `created_at` | INTEGER | no | UTC ms |
| `updated_at` | INTEGER | no | UTC ms |

Индекс: unique `uq_project_bible_project` (`project_id`).

Граница ответственности (устранение неоднозначности, замечание ревью ISSUE-07, ADR-035):

1. `project_bible` хранит **правила и договорённости**, а не структурированные данные сущностей.
2. Персонажи — самостоятельные нормализованные сущности в таблице `characters` со своим lifecycle, approval status и связями с каноническими версиями. Структурированных данных персонажей в Bible нет.
3. Bible **может** описывать правила работы с персонажами — например, `visualStyle.characterRenderingRules` или `scriptRules.characterInteractionRules`. Это правила, применимые ко всем персонажам, а не запись конкретного персонажа.
4. Канонические материалы и их версии — отдельная модель хранения (`canonical_assets`, `canonical_asset_versions`), не производная от Bible и не её часть.
5. В `visual_style_json`, `script_rules_json` и `metadata_json` запрещены структурированные списки персонажей, canonical versions и ассетов: такие данные принадлежат нормализованным таблицам. Проверка выполняется Zod-схемой секции, а не свободным JSON.

Секции JSON не содержат персонажей: персонажи являются нормализованными сущностями. Seed создаёт пустые редактируемые секции со следующими defaults:

```json
{
  "visualStyle": {
    "coreStyle": "",
    "lightingRules": "",
    "colorPalette": [],
    "sceneConstructionRules": "",
    "characterRenderingRules": "",
    "forbiddenVisualSolutions": []
  },
  "scriptRules": {
    "targetAudience": "",
    "dialogueStyle": "",
    "allowedHumor": "",
    "lexiconConstraints": "",
    "characterInteractionRules": "",
    "episodeStructure": ""
  }
}
```

Seed не создаёт персонажей и канонические изображения.

### 4.3. `characters`

| Колонка | Тип | Null | Правило |
|---|---|---:|---|
| `id` | TEXT | no | PK, UUID |
| `project_id` | TEXT | no | FK → `projects.id`, `ON DELETE CASCADE` |
| `name` | TEXT | no | 1–120 символов |
| `description` | TEXT | no | default `''`, максимум 10000 |
| `age` | TEXT | no | default `''`, максимум 100 символов; пустое значение означает «возраст не задан» |
| `height` | TEXT | no | default `''`, максимум 100 символов; пустое значение означает «рост не задан» |
| `appearance_features` | TEXT | no | default `''`, максимум 10000 |
| `personality_features` | TEXT | no | default `''`, максимум 10000 |
| `speech_style` | TEXT | no | default `''`, максимум 10000 |
| `approval_status` | TEXT | no | `draft`, `pending_approval`, `approved`, `archived` |
| `additional_metadata_json` | TEXT | no | JSON object |
| `created_at` | INTEGER | no | UTC ms |
| `updated_at` | INTEGER | no | UTC ms |

Индексы:

- `idx_characters_project_status` (`project_id`, `approval_status`);
- unique `uq_characters_project_name` (`project_id`, `name`);
- unique `uq_characters_project_id` (`project_id`, `id`) — требуется SQLite для composite foreign key, запрещающего связь персонажа с чужой сущностью (ADR-033).

Связь с каноническим материалом хранится в `canonical_assets.character_id`, поэтому удаление персонажа с canonical material ограничено внешним ключом.

### 4.4. `canonical_assets`

Стабильная сущность канонического материала персонажа. Не содержит байты файла. Каждая entity относится к одному `kind` и может иметь не более одной approved version.

| Колонка | Тип | Null | Правило |
|---|---|---:|---|
| `id` | TEXT | no | PK, UUID |
| `project_id` | TEXT | no | FK → `projects.id`, `ON DELETE RESTRICT` |
| `character_id` | TEXT | no | composite FK (`project_id`, `character_id`) → `characters(project_id, id)`, `ON DELETE RESTRICT` |
| `kind` | TEXT | no | `model_sheet`, `turnaround`, `reference` |
| `name` | TEXT | no | 1–120 символов |
| `description` | TEXT | no | default `''` |
| `status` | TEXT | no | `draft`, `pending_approval`, `approved`, `archived` |
| `created_at` | INTEGER | no | UTC ms |
| `updated_at` | INTEGER | no | UTC ms |

Индексы:

- unique `uq_canonical_assets_character_kind` (`project_id`, `character_id`, `kind`);
- unique `uq_canonical_assets_project_id` (`project_id`, `id`) — требуется для composite FK;
- `idx_canonical_assets_project_status` (`project_id`, `status`).

`name` является display label и не участвует в уникальности. Если в будущем понадобятся несколько named references одного kind, уникальный index заменяется на отдельную entity model отдельной миграцией; текущая схема намеренно выбирает одну entity на `kind`.

Один персонаж может иметь несколько виды canonical materials: основной `model_sheet`, `turnaround` и дополнительные `reference`. У каждого kind не более одной canonical entity, а у каждой entity — не более одной approved version. Primary source of truth персонажа — approved version его `model_sheet`; остальные approved kinds являются дополнительными references. `ON DELETE RESTRICT` осознанно не позволяет каскадно удалить историю канонического материала вместе с проектом или персонажем. Для удаления проекта требуется отдельная подтверждаемая операция очистки после экспорта backup.

Поле `canonical_assets.status` — денормализованный кэш, вычисляемый триггерами по состоянию версий (ADR-029). Приложение не пишет его вручную, поэтому у entity и её версий не может быть двух источников истины.

### 4.5. `canonical_asset_versions`

Неизменяемая история файлов канонического материала.

| Колонка | Тип | Null | Правило |
|---|---|---:|---|
| `id` | TEXT | no | PK, UUID |
| `canonical_asset_id` | TEXT | no | FK → `canonical_assets.id`, `ON DELETE RESTRICT` |
| `version_number` | INTEGER | no | положительное число, растёт на 1 |
| `original_filename` | TEXT | no | исходное безопасное display name |
| `stored_path` | TEXT | no | относительный путь в canonical storage |
| `mime_type` | TEXT | no | проверенный MIME |
| `size_bytes` | INTEGER | no | `>= 0` |
| `checksum_sha256` | TEXT | no | 64 hex-символа |
| `status` | TEXT | no | `draft`, `pending_approval`, `approved`, `archived` |
| `replacement_reason` | TEXT | yes | NULL = версия не заменяет ранее утверждённый материал; при создании замены approved material причина обязательна и непуста |
| `created_by` | TEXT | no | `local_user` или actor identifier |
| `created_at` | INTEGER | no | UTC ms |
| `submitted_at` | INTEGER | yes | NULL = версия не была отправлена на проверку |
| `approved_at` | INTEGER | yes | NULL = версия ни разу не была утверждена |
| `archived_at` | INTEGER | yes | NULL = версия не архивирована; при переходе в `archived` выставляется, при возврате `archived → approved` очищается |

Индексы:

- unique `uq_canonical_version_number` (`canonical_asset_id`, `version_number`);
- unique `uq_canonical_versions_asset_id` (`canonical_asset_id`, `id`) — требуется для composite FK из `scene_canonical_references`;
- `idx_canonical_versions_status` (`canonical_asset_id`, `status`);
- `idx_canonical_versions_checksum` (`checksum_sha256`).

Дополнительное ограничение: partial unique index

```sql
CREATE UNIQUE INDEX uq_canonical_one_approved
ON canonical_asset_versions(canonical_asset_id)
WHERE status = 'approved';
```

Оно гарантирует не более одной approved version на canonical asset. Индекс **не удаляется**: он является единственным механизмом, который делает «не более одной approved version» свойством самой БД, а не дисциплиной приложения.

### 4.5.1. Допустимые переходы статусов

Переходы версии ограничены триггером:

```sql
CREATE TRIGGER trg_canonical_version_status_transition
BEFORE UPDATE OF status ON canonical_asset_versions
WHEN NOT (
  (OLD.status = 'draft'            AND NEW.status IN ('pending_approval', 'archived'))
  OR (OLD.status = 'pending_approval' AND NEW.status IN ('draft', 'approved', 'archived'))
  OR (OLD.status = 'approved'       AND NEW.status = 'archived')
  OR (OLD.status = 'archived'       AND NEW.status = 'approved')
)
BEGIN
  SELECT RAISE(ABORT, 'invalid canonical version status transition');
END;
```

Разрешённые переходы:

| Из | В | Смысл |
|---|---|---|
| `draft` | `pending_approval` | отправка на проверку |
| `draft` | `archived` | отмена черновика |
| `pending_approval` | `draft` | возврат в работу |
| `pending_approval` | `approved` | утверждение |
| `pending_approval` | `archived` | отмена проверки |
| `approved` | `archived` | замена утверждённой версией или явная архивация |
| `archived` | `approved` | восстановление предыдущей версии (rollback) |

Запрещены: `approved → approved` (повторное утверждение), `approved → draft`, `archived → draft`, `archived → pending_approval`, любой переход в `draft` из `approved`.

Восстановление `archived → approved` допустимо только когда другой approved version не существует: если она есть, partial unique index отклонит update с `UNIQUE constraint failed`. Сервис проверяет это заранее и возвращает `CANONICAL_VERSION_SUPERSEDED` (HTTP 409).

### 4.5.2. Синхронизация статуса canonical entity

`canonical_assets.status` отражает наличие утверждённой версии и поддерживается двумя триггерами, а не кодом приложения:

```sql
CREATE TRIGGER trg_canonical_version_approved_sets_entity_status
AFTER UPDATE OF status ON canonical_asset_versions
WHEN NEW.status = 'approved'
BEGIN
  UPDATE canonical_assets SET status = 'approved' WHERE id = NEW.canonical_asset_id;
END;

CREATE TRIGGER trg_canonical_version_archived_recomputes_entity_status
AFTER UPDATE OF status ON canonical_asset_versions
WHEN NEW.status = 'archived'
BEGIN
  UPDATE canonical_assets SET status = CASE
    WHEN EXISTS (SELECT 1 FROM canonical_asset_versions v
                 WHERE v.canonical_asset_id = NEW.canonical_asset_id AND v.status = 'approved')
      THEN 'approved'
    WHEN EXISTS (SELECT 1 FROM canonical_asset_versions v2
                 WHERE v2.canonical_asset_id = NEW.canonical_asset_id AND v2.status = 'pending_approval')
      THEN 'pending_approval'
    WHEN EXISTS (SELECT 1 FROM canonical_asset_versions v3
                 WHERE v3.canonical_asset_id = NEW.canonical_asset_id AND v3.status = 'draft')
      THEN 'draft'
    ELSE 'archived' END
  WHERE id = NEW.canonical_asset_id;
END;
```

Пока старая version остаётся approved, pending replacement не переводит entity в `pending_approval`; после approval transaction новая version становится approved, старая archived, а entity сохраняет status `approved`. Если approved version ещё нет, entity следует статусу её единственной актуальной draft/pending version.

Триггеры выполняются внутри той же транзакции, что и изменение статуса версии, поэтому промежуточное состояние `entity.status` никогда не фиксируется.

SQLite triggers, создаваемые Drizzle migration:

```sql
CREATE TRIGGER trg_canonical_version_content_immutable
BEFORE UPDATE OF stored_path, mime_type, size_bytes, checksum_sha256,
                  original_filename, version_number
ON canonical_asset_versions
BEGIN
  SELECT RAISE(ABORT, 'canonical asset version content is immutable');
END;

CREATE TRIGGER trg_canonical_version_delete_protected
BEFORE DELETE ON canonical_asset_versions
BEGIN
  SELECT RAISE(ABORT, 'canonical asset versions cannot be deleted');
END;

CREATE TRIGGER trg_canonical_projection_delete_protected
BEFORE DELETE ON assets
WHEN OLD.is_canonical = 1
BEGIN
  SELECT RAISE(ABORT, 'canonical asset projection cannot be deleted');
END;
```

Триггеры запрещают менять checksum и файл после создания версии, запрещают удаление version и запрещают удаление canonical projection из общего каталога. Архивирование остаётся возможным.

### 4.5.3. Согласованность lifecycle-меток

Три nullable-метки версии (`submitted_at`, `approved_at`, `archived_at`) связаны со статусом версии. Согласованность обеспечивается триггером, а не только проверками сервиса:

```sql
CREATE TRIGGER trg_canonical_version_timestamps_required
BEFORE UPDATE OF status ON canonical_asset_versions
WHEN (NEW.status = 'pending_approval' AND NEW.submitted_at IS NULL)
  OR (NEW.status = 'approved'       AND NEW.approved_at  IS NULL)
  OR (NEW.status = 'archived'       AND NEW.archived_at  IS NULL)
  OR (NEW.status = 'approved'       AND NEW.archived_at IS NOT NULL)
BEGIN
  SELECT RAISE(ABORT, 'canonical version status requires matching timestamp');
END;
```

Правила:

| Переход | Обязательное значение метки |
|---|---|
| `draft → pending_approval` | `submitted_at` выставляется |
| `pending_approval → draft` | `submitted_at` сохраняется как факт прошедшей отправки |
| `pending_approval → approved` | `approved_at` выставляется |
| `approved → archived` | `archived_at` выставляется, `approved_at` сохраняется |
| `archived → approved` (rollback) | `archived_at` очищается, `approved_at` выставляется заново |
| `draft → archived`, `pending_approval → archived` | `archived_at` выставляется; `approved_at` остаётся `NULL`, если версия не утверждалась |

`replacement_reason` проверяется сервисом при создании версии: если уже существует утверждённая версия, причина обязательна и непуста. Проверка на уровне `CHECK` невозможна, потому что требует обращения к соседним строкам; она выполняется в той же транзакции, что и insert версии, и дублируется в repository-тесте.

### 4.6. `assets`

Единый каталог обычных и канонических материалов. Для обычного ассета `is_canonical = 0`, `canonical_version_id = NULL`. Каноническая версия представлена в каталоге projection-строкой, но authoritative path/checksum/status остаются в `canonical_asset_versions`.

| Колонка | Тип | Null | Правило |
|---|---|---:|---|
| `id` | TEXT | no | PK, UUID |
| `project_id` | TEXT | no | FK → `projects.id`, `ON DELETE CASCADE` для ordinary assets |
| `episode_id` | TEXT | yes | NULL = ассет не привязан к эпизоду; иначе composite FK (`project_id`, `episode_id`) → `episodes(project_id, id)`, `ON DELETE NO ACTION` |
| `canonical_version_id` | TEXT | yes | NULL = строка обычного ассета (`is_canonical = 0`); иначе FK → `canonical_asset_versions.id`, `ON DELETE RESTRICT` |
| `name` | TEXT | no | 1–200 символов |
| `category` | TEXT | no | category enum из требований |
| `description` | TEXT | no | default `''` |
| `stored_path` | TEXT | no | относительный путь |
| `mime_type` | TEXT | no | проверенный MIME |
| `size_bytes` | INTEGER | no | `>= 0` |
| `checksum_sha256` | TEXT | no | 64 hex-символа |
| `status` | TEXT | no | `draft`, `pending_approval`, `approved`, `archived` |
| `is_canonical` | INTEGER | no | `0` или `1` |
| `metadata_json` | TEXT | no | JSON object |
| `created_at` | INTEGER | no | UTC ms |
| `updated_at` | INTEGER | no | UTC ms |

Category enum:

```text
characters
character_poses
character_expressions
backgrounds
props
audio
music
sound_effects
animations
fonts
other
```

Constraint согласованности canonical linkage:

```sql
CHECK (
  (is_canonical = 0 AND canonical_version_id IS NULL)
  OR
  (is_canonical = 1 AND canonical_version_id IS NOT NULL)
)
```

Индексы:

- unique `uq_assets_project_checksum` (`project_id`, `checksum_sha256`) — защита от дубликатов;
- unique `uq_assets_project_id` (`project_id`, `id`) — требуется для composite FK из `scene_assets`;
- `idx_assets_project_category_status` (`project_id`, `category`, `status`);
- `idx_assets_episode` (`episode_id`);
- `idx_assets_checksum` (`checksum_sha256`);
- `idx_assets_name` (`name`).

Composite FK на `episodes` запрещает связать asset с эпизодом другого проекта: при `episode_id IS NULL` ограничение не проверяется (эпизод не назначен), при заданном `episode_id` проект asset и проект эпизода обязаны совпадать (ADR-033).

`ON DELETE NO ACTION` выбран намеренно: SQLite не поддерживает `ON DELETE SET NULL (episode_id)` для составного ключа — обычный `SET NULL` обнулил бы и `project_id`, который объявлен `NOT NULL`. Поэтому удаление эпизода выполняется сервисом в одной транзакции: сначала `UPDATE assets SET episode_id = NULL WHERE episode_id = ?`, затем `DELETE FROM episodes`.

Полнотекстовый поиск по названию и описанию на первом этапе выполняется через `LIKE` с escaped input. FTS5 добавляется отдельной миграцией после проверки сборки `better-sqlite3`; его наличие не является фундаментальным требованием.

Обычное удаление запрещено для `is_canonical = 1`. Архивирование допустимо. При нарушении приложение возвращает `CANONICAL_DELETE_FORBIDDEN`, а не silently скрывает ошибку.

Для canonical projection создаются дополнительные triggers: content-поля (`canonical_version_id`, `stored_path`, `mime_type`, `size_bytes`, `checksum_sha256`) неизменяемы, удаление запрещено, а insert проверяет совпадение projection с authoritative version. Поэтому обычный `assets` endpoint не может рассинхронизировать каталог с canonical version или удалить canonical projection.

Содержимое `assets.metadata_json` состоит из трёх блоков:

```json
{
  "data": { "пользовательские": "поля" },
  "revision": { "supersedesAssetId": null, "supersededByAssetId": null },
  "media": { "durationMs": 1500 }
}
```

- `data` — пользовательские метаданные ассета, их правит пользователь через `PATCH /assets/:assetId`;
- `revision` — связь ревизий обычных материалов (ADR-036);
- `media` — факты, вычисленные студией: `durationMs` — длительность аудио в миллисекундах, измеренная один раз при импорте (или при первом рендере для файлов, импортированных до появления блока) и сохранённая вне транзакции. Блок не редактируется пользователем и не теряется при правке `data` (ADR-055).

### 4.7. `episodes`

| Колонка | Тип | Null | Правило |
|---|---|---:|---|
| `id` | TEXT | no | PK, UUID |
| `project_id` | TEXT | no | FK → `projects.id`, `ON DELETE CASCADE` |
| `episode_number` | INTEGER | no | положительное число |
| `title` | TEXT | no | 1–200 символов |
| `description` | TEXT | no | default `''`, максимум 10000 |
| `status` | TEXT | no | `idea`, `scripting`, `storyboard`, `production`, `review`, `completed`, `archived` |
| `target_duration_seconds` | INTEGER | no | `> 0`, default `180` |
| `primary_profile_role` | TEXT | no | роль профиля выдачи по умолчанию: `master` |
| `secondary_profile_role` | TEXT | no | роль профиля выдачи по умолчанию: `adapted` |
| `created_at` | INTEGER | no | UTC ms |
| `updated_at` | INTEGER | no | UTC ms |

Индексы:

- unique `uq_episodes_project_number` (`project_id`, `episode_number`);
- unique `uq_episodes_project_id` (`project_id`, `id`) — требуется для composite FK из `scenes` и `assets`;
- `idx_episodes_project_status` (`project_id`, `status`);
- `idx_episodes_updated_at` (`updated_at`).

Роли профиля, а не соотношения сторон: эпизод ссылается на роль профиля выдачи, а конкретный растр, контейнер и кодек берутся из snapshot'а профиля, зафиксированного в render job (ADR-032). Хранение `16:9`/`9:16` в эпизоде дублировало бы данные профилей и создавало бы два источника истины, поэтому колонки переименованы из `primary_format`/`secondary_format`. Миграции ещё не создавались, переименование выполняется до появления схемы в БД.

Допустимые роли профиля — allowlist `master`, `adapted`. Сервис проверяет, что в проекте существует активный профиль с такой ролью; при отсутствии возвращает `OUTPUT_PROFILE_ROLE_MISSING` (HTTP 409).

Форматы хранятся текстом, а не enum, поскольку допустимый набор может расширяться. API ограничивает значения allowlist-ом ролей на первом этапе.

Политика удаления эпизода:

| Ситуация | Результат |
|---|---|
| Есть `queued` или `running` job со ссылкой на эпизод | удаление запрещено, `EPISODE_DELETE_BLOCKED` (HTTP 409), в `details` перечислены blocking job ids |
| Есть `completed`, `failed`, `cancelled` job | удаление разрешено; `jobs.episode_id` обнуляется, jobs и их результаты сохраняются |
| Обычные assets эпизода | `episode_id` обнуляется, сами assets остаются в библиотеке проекта |
| Сцены эпизода | удаляются cascade вместе с их scene links и canonical references |

Порядок удаления эпизода в одной транзакции: `UPDATE jobs SET episode_id = NULL WHERE episode_id = ?` → `UPDATE assets SET episode_id = NULL WHERE episode_id = ?` → `DELETE FROM episodes` (cascade удаляет сцены и их связи) → insert `audit_logs` с `action = 'episode.deleted'`.

Ошибка `EPISODE_DELETE_BLOCKED` возвращается до начала транзакции, поэтому блокирующее состояние не меняется частично.

### 4.8. `scenes`

| Колонка | Тип | Null | Правило |
|---|---|---:|---|
| `id` | TEXT | no | PK, UUID |
| `project_id` | TEXT | no | scope key; composite FK (`project_id`, `episode_id`) → `episodes(project_id, id)`, `ON DELETE CASCADE` |
| `episode_id` | TEXT | no | FK → `episodes.id`, `ON DELETE CASCADE` |
| `sort_order` | INTEGER | no | `>= 0` |
| `title` | TEXT | no | 1–200 символов |
| `description` | TEXT | no | default `''` |
| `duration_seconds` | REAL | no | `> 0` |
| `script_text` | TEXT | no | default `''` |
| `readiness_status` | TEXT | no | `draft`, `ready_for_assets`, `ready_for_animation`, `ready_for_render`, `approved` |
| `notes` | TEXT | no | default `''` |
| `metadata_json` | TEXT | no | JSON object |
| `script_id` | TEXT | yes | NULL = сцена вне ревизии сценария; иначе composite FK (`project_id`, `script_id`) → `episode_scripts(project_id, id)`, `ON DELETE NO ACTION` |
| `heading` | TEXT | yes | NULL = slug line не задан; иначе до 500 символов |
| `location_id` | TEXT | yes | NULL = место действия не определено; иначе composite FK (`project_id`, `location_id`) → `locations(project_id, id)`, `ON DELETE NO ACTION` |
| `shot_type` | TEXT | yes | NULL = тип кадра не определён; иначе `establishing`, `wide`, `medium`, `close`, `insert`, `over_the_shoulder`, `two_shot`, `pov` |
| `camera_movement` | TEXT | yes | NULL = движение камеры не определено; иначе `static`, `pan`, `tilt`, `dolly`, `zoom`, `handheld`, `crane` |
| `created_at` | INTEGER | no | UTC ms |
| `updated_at` | INTEGER | no | UTC ms |
| `composition_version` | INTEGER | no | версия композиции сцены; `>= 1`; используется для оптимистичной блокировки при параллельном сохранении |

Индексы:

- unique `uq_scenes_episode_order` (`episode_id`, `sort_order`);
- unique `uq_scenes_project_id` (`project_id`, `id`) — требуется для composite FK из `scene_characters` и `scene_assets`;
- `idx_scenes_episode_readiness` (`episode_id`, `readiness_status`);
- `idx_scenes_script` (`script_id`);
- `idx_scenes_location` (`location_id`).

Колонка `project_id` — denormalized scope key сцены (ADR-033). Composite FK гарантирует, что сцена принадлежит проекту своего эпизода: связать сцену с эпизодом другого проекта невозможно на уровне БД. Значение `project_id` записывается сервисом при создании сцены в той же транзакции, что и `episode_id`, и копируется из эпизода.

Список персонажей и ассетов не хранится JSON: для него используются join-таблицы.

Пять новых колонок описывают кадр (ADR-062). Сцена остаётся единицей рендера: отдельной таблицы «кадр» нет, иначе появились бы две сущности с одним и тем же смыслом. Длительность кадра — существующая `duration_seconds`, поэтому хронометраж кадра не имеет двух источников правды. `script_id` и `location_id` ссылаются на строки другого проекта через composite FK с `ON DELETE NO ACTION`: правило проверяется в конце выражения, поэтому каскадное удаление проекта не ломается.

### 4.9. `scene_characters`

| Колонка | Тип | Null | Правило |
|---|---|---:|---|
| `project_id` | TEXT | no | scope key; composite FK (`project_id`, `scene_id`) → `scenes(project_id, id)`, `ON DELETE CASCADE` |
| `scene_id` | TEXT | no | FK → `scenes.id`, `ON DELETE CASCADE` |
| `character_id` | TEXT | no | composite FK (`project_id`, `character_id`) → `characters(project_id, id)`, `ON DELETE RESTRICT` |
| `created_at` | INTEGER | no | UTC ms |

PK: (`scene_id`, `character_id`).

Индексы:

- `idx_scene_characters_character` (`character_id`);
- unique `uq_scene_characters_project_scene_character` (`project_id`, `scene_id`, `character_id`) — требуется для composite FK из `scene_canonical_references`.

Связь персонажа со сценой не может пересечь границу проектов: composite FK на `scenes` фиксирует проект сцены, composite FK на `characters` требует, чтобы персонаж принадлежал тому же проекту. Попытка вставить персонажа из другого проекта отклоняется SQLite с `FOREIGN KEY constraint failed` (ADR-033).

### 4.10. `scene_assets`

| Колонка | Тип | Null | Правило |
|---|---|---:|---|
| `project_id` | TEXT | no | scope key; composite FK (`project_id`, `scene_id`) → `scenes(project_id, id)`, `ON DELETE CASCADE` |
| `scene_id` | TEXT | no | FK → `scenes.id`, `ON DELETE CASCADE` |
| `asset_id` | TEXT | no | composite FK (`project_id`, `asset_id`) → `assets(project_id, id)`, `ON DELETE RESTRICT` |
| `purpose` | TEXT | yes | NULL = назначение связи не задано; иначе роль/назначение, до 100 символов |
| `created_at` | INTEGER | no | UTC ms |

PK: (`scene_id`, `asset_id`).

Индекс: `idx_scene_assets_asset` (`asset_id`).

`ON DELETE RESTRICT` не позволяет удалить ассет, пока он связан со сценой. Для обычного ассета UI сначала показывает зависимости и предлагает архивирование либо явное удаление linkage.

Composite FK на `assets` запрещает связать сцену с ассетом другого проекта (ADR-033).

### 4.11. `scene_canonical_references`

Детерминированная фиксация точной canonical version, используемой персонажем в сцене. Это не обычная asset-link: строка одновременно фиксирует character, canonical entity и immutable version.

| Колонка | Тип | Null | Правило |
|---|---|---:|---|
| `project_id` | TEXT | no | scope key; composite FK (`project_id`, `scene_id`, `character_id`) → `scene_characters(project_id, scene_id, character_id)`, `ON DELETE CASCADE` |
| `scene_id` | TEXT | no | FK → `scenes.id`, `ON DELETE CASCADE` |
| `character_id` | TEXT | no | composite FK (`project_id`, `character_id`) → `characters(project_id, id)`, `ON DELETE RESTRICT` |
| `canonical_asset_id` | TEXT | no | composite FK (`project_id`, `canonical_asset_id`) → `canonical_assets(project_id, id)`, `ON DELETE RESTRICT` |
| `version_id` | TEXT | no | composite FK (`canonical_asset_id`, `version_id`) → `canonical_asset_versions(canonical_asset_id, id)`, `ON DELETE RESTRICT` |
| `role` | TEXT | no | `model_sheet`, `turnaround`, `reference` |
| `created_at` | INTEGER | no | UTC ms |

PK: (`scene_id`, `character_id`, `role`).

Дополнительный unique index `uq_scene_canonical_references_scene_version`: (`scene_id`, `version_id`).

Цепочка ограничений покрывает все четыре возможных пересечения границ проектов:

| Что пытаются связать | Что запрещает |
|---|---|
| персонаж другого проекта | composite FK (`project_id`, `character_id`) → `characters` |
| canonical asset другого проекта | composite FK (`project_id`, `canonical_asset_id`) → `canonical_assets` |
| version другого canonical asset | composite FK (`canonical_asset_id`, `version_id`) → `canonical_asset_versions` |
| character, не привязанный к сцене | composite FK (`project_id`, `scene_id`, `character_id`) → `scene_characters` |

При создании link application transaction дополнительно проверяет, что:

1. version имеет status `approved`;
2. canonical file существует и его checksum совпадает с БД; проверка файла выполняется внутри той же transaction непосредственно перед insert;
3. `role` совпадает с `canonical_assets.kind`;
4. `canonical_asset_versions.status = 'approved'` и версия принадлежит указанному `canonical_asset_id` (последнее теперь гарантируется composite FK, а не только проверкой сервиса).

Для защиты этой связи на уровне БД `scene_canonical_references` получает composite foreign key `(project_id, scene_id, character_id)` → `scene_characters(project_id, scene_id, character_id)` с `ON DELETE CASCADE`. Дополнительные FK на `characters`, `canonical_assets` и `canonical_asset_versions` сохраняются для прямой ссылочной целостности и удобства joins. Удаление scene удаляет только reference-row; canonical version и canonical file остаются.

После approval новой version старая version может стать `archived`, но exact snapshot в сцене не меняется. Production render по умолчанию отклоняет archived reference; пользователь должен явно rebind сцену на новую approved version. Эта операция записывается в audit log. Благодаря immutable version и delete trigger старый render manifest и его canonical references остаются воспроизводимыми как historical output.

### 4.12. `jobs`

| Колонка | Тип | Null | Правило |
|---|---|---:|---|
| `id` | TEXT | no | PK, UUID |
| `project_id` | TEXT | yes | NULL = задача не привязана к проекту; иначе FK → `projects.id`, `ON DELETE NO ACTION` |
| `episode_id` | TEXT | yes | NULL = задача не привязана к эпизоду; иначе composite FK (`project_id`, `episode_id`) → `episodes(project_id, id)`, `ON DELETE NO ACTION` |
| `scene_id` | TEXT | yes | NULL = задача не привязана к сцене; иначе composite FK (`project_id`, `scene_id`) → `scenes(project_id, id)`, `ON DELETE NO ACTION` |
| `type` | TEXT | no | тип job |
| `status` | TEXT | no | `queued`, `running`, `completed`, `failed`, `cancelled` |
| `progress` | INTEGER | no | `0..100` |
| `input_json` | TEXT | no | JSON object |
| `output_json` | TEXT | yes | NULL = результат ещё не опубликован; иначе JSON object |
| `error_code` | TEXT | yes | NULL = задача не завершилась ошибкой; иначе machine-readable code |
| `error_message` | TEXT | yes | NULL = задача не завершилась ошибкой; иначе user-safe message |
| `attempts` | INTEGER | no | `>= 0`, default `0` |
| `max_attempts` | INTEGER | no | `> 0`, default `1` |
| `cancel_requested_at` | INTEGER | yes | NULL = отмена не запрашивалась; иначе UTC ms момента запроса отмены |
| `worker_id` | TEXT | yes | NULL = попытка ещё не назначена worker'у; иначе идентификатор worker-процесса |
| `protocol_version` | TEXT | yes | NULL = worker не подтвердил handshake; иначе версия worker protocol |
| `idempotency_key` | TEXT | yes | NULL = операция не требует идемпотентности; иначе ключ идемпотентности операции внутри job |
| `created_at` | INTEGER | no | UTC ms |
| `started_at` | INTEGER | yes | NULL = задача не стартовала; иначе UTC ms |
| `finished_at` | INTEGER | yes | NULL = задача не завершена; иначе UTC ms |
| `heartbeat_at` | INTEGER | yes | NULL = heartbeat ещё не получен; иначе UTC ms |

Индексы:

- `idx_jobs_status_created` (`status`, `created_at`);
- `idx_jobs_project_created` (`project_id`, `created_at`);
- `idx_jobs_episode` (`episode_id`);
- `idx_jobs_scene` (`scene_id`);
- unique `uq_jobs_idempotency` (`type`, `idempotency_key`) — `WHERE idempotency_key IS NOT NULL`.

CHECK-constraints, не позволяющие job потерять проектную привязку:

```sql
CHECK (episode_id IS NULL OR project_id IS NOT NULL),
CHECK (scene_id IS NULL OR project_id IS NOT NULL)
```

Без этих ограничений composite FK не проверялся бы при `project_id IS NULL`, и job с эпизодом другого проекта прошёл бы. Composite FK запрещают связь job с чужой сценой или чужим эпизодом (ADR-033).

`ON DELETE NO ACTION` выбран намеренно: `SET NULL` на составном ключе обнулил бы и `project_id`. Удаление сцены и эпизода выполняется сервисом в одной транзакции: сначала `UPDATE jobs SET scene_id = NULL WHERE scene_id = ?` (для эпизода — аналогично `episode_id`), затем удаление сущности. Завершённые, упавшие и отменённые jobs сохраняются и переживают удаление сцены; их результаты остаются доступными (ADR-039).

`jobs.project_id` также использует `ON DELETE NO ACTION`, а не `SET NULL` (ADR-049). Действие `SET NULL` обнулило бы `project_id` при непустом `episode_id`/`scene_id` и нарушило CHECK-ограничения `CHECK (episode_id IS NULL OR project_id IS NOT NULL)` и `CHECK (scene_id IS NULL OR project_id IS NOT NULL)`: удаление проекта падало бы с `CHECK constraint failed`. Противоречие подтверждено исполнением в in-memory SQLite: `DELETE FROM projects` при job с заполненным `episode_id` отклоняется базой данных.

Удаление проекта в Foundation не реализуется (§4.1). Если destructive operation появится, сервис обязан в одной транзакции сначала открепить jobs (`project_id`, `episode_id`, `scene_id` → `NULL`) и только затем удалять проект. Порядок обязателен: обнуление `project_id` при живом `episode_id` снова сделало бы составной FK непроверяемым (SQLite `MATCH SIMPLE` при `project_id IS NULL`) и позволило бы job остаться связанным с чужой сценой.

Плановые типы job:

```text
generate_image
generate_video
generate_audio
prepare_animation
render_scene
assemble_episode
export_video
quality_check
diagnostic.demo
```

Типы не ограничиваются CHECK в первой миграции: новые worker types должны добавляться без изменения базовой таблицы. Валидный тип проверяется registry при enqueue.

### 4.12.1. Попытки выполнения и fencing (ADR-043)

Каждая попытка выполнения job'а — отдельная строка в `job_attempts` (раздел 4.21). Связь с job'ом — по `job_id`; указатель на «текущую» попытку в `jobs` не хранится, потому что он создал бы второй источник истины. Текущей считается попытка с максимальным `seq` (fencing token) среди попыток данного job'а.

Поля `jobs`, связанные с попытками:

| Поле | Смысл |
|---|---|
| `jobs.attempts` | число выделенных попыток; увеличивается в той же транзакции, что и insert строки `job_attempts` |
| `jobs.worker_id` | worker текущей попытки; `NULL`, пока попытка не назначена |
| `jobs.protocol_version` | версия протокола, подтверждённая handshake текущей попытки |
| `jobs.heartbeat_at` | время последнего heartbeat текущей попытки |

Инварианты:

1. `jobs.attempts` равно числу строк в `job_attempts` для этого job'а.
2. `jobs.worker_id` и `jobs.protocol_version` не `NULL` только при статусе `running`.
3. Попытка, чей `seq` меньше максимального `seq` по job'у, называется устаревшей (superseded): её результат не может быть опубликован.
4. Результат публикует только backend и только после проверок раздела 6.9; worker не имеет write target вне собственного temp-каталога попытки.

### 4.13. `job_logs`

Append-only журнал выполнения.

| Колонка | Тип | Null | Правило |
|---|---|---:|---|
| `id` | INTEGER | no | PK autoincrement |
| `job_id` | TEXT | no | FK → `jobs.id`, `ON DELETE CASCADE` |
| `level` | TEXT | no | `debug`, `info`, `warn`, `error` |
| `message` | TEXT | no | до 10 000 символов |
| `data_json` | TEXT | yes | NULL = структурированных данных нет; иначе JSON object |
| `attempt_id` | TEXT | yes | NULL = запись создана вне попытки; иначе attempt id из `job_attempts.id`; FK намеренно отсутствует: строки `job_attempts` удаляются cascade вместе с job, а ссылка на удалённую попытку должна пережить её удаление. При этом сами строки `job_logs` удаляются cascade вместе с `jobs.id` (§5) — «журнал переживает удаление job» относится только к ссылке на попытку, а не к строкам журнала |
| `created_at` | INTEGER | no | UTC ms |

Индекс: `idx_job_logs_job_created` (`job_id`, `id`).

Срок хранения (ADR-057): записи старше `app_settings.log_retention_days` (по умолчанию 180 дней) удаляются процедурой ротации. Политика принадлежит владельцу и меняется настройкой; процедура удаляет только журнал и никогда — содержимое пользователя.

### 4.14. `integrations`

Состояние доступности внешних инструментов. Не хранит секреты.

| Колонка | Тип | Null | Правило |
|---|---|---:|---|
| `id` | TEXT | no | PK, UUID |
| `key` | TEXT | no | unique integration key |
| `display_name` | TEXT | no | локализуемое имя |
| `kind` | TEXT | no | `ai`, `tts`, `animation`, `render`, `media` |
| `status` | TEXT | no | `available`, `unavailable`, `misconfigured`, `error`, `not_checked` |
| `version` | TEXT | yes | NULL = версия не обнаружена или инструмент ещё не проверялся; иначе detected version |
| `last_checked_at` | INTEGER | yes | NULL = проверка ещё не выполнялась; иначе UTC ms |
| `details_json` | TEXT | no | JSON object без абсолютных path и credentials |
| `created_at` | INTEGER | no | UTC ms |
| `updated_at` | INTEGER | no | UTC ms |

Индекс: unique `uq_integrations_key` (`key`).

Ключи первого этапа:

```text
ffmpeg
comfyui
opentoonz
piper
remotion
```

Путь к executable не хранится в этой таблице: он задаётся пользователем в `app_settings.tool_paths` и может переопределяться переменной окружения. В `details_json` сохраняются только безопасные сведения о состоянии: detected version, build configuration (для FFmpeg — вывод `-buildconf`), список проверенных capabilities и статус. Абсолютные пути и credentials в JSON не попадают.

### 4.15. `audit_logs`

Журнал пользовательских и значимых системных действий.

| Колонка | Тип | Null | Правило |
|---|---|---:|---|
| `id` | TEXT | no | PK, UUID |
| `project_id` | TEXT | yes | NULL = действие не относится к проекту; иначе FK → `projects.id`, `ON DELETE SET NULL` |
| `actor` | TEXT | no | `local_user` или integration key |
| `action` | TEXT | no | machine-readable action |
| `entity_type` | TEXT | no | `project`, `character`, `canonical_asset`, `canonical_asset_version`, `asset`, `episode`, `scene`, `job`, `settings`, `production_settings`, `output_profile`, `voice_model`, `animation_clip`, `location`, `episode_script`, `deletion_operation` |
| `entity_id` | TEXT | yes | NULL = действие относится к глобальной сущности без ID; иначе ID без polymorphic FK |
| `summary` | TEXT | no | user-safe summary |
| `details_json` | TEXT | no | JSON object без секретов и абсолютных path |
| `created_at` | INTEGER | no | UTC ms |

Индексы:

- `idx_audit_project_created` (`project_id`, `created_at`);
- `idx_audit_entity` (`entity_type`, `entity_id`, `created_at`);
- `idx_audit_action_created` (`action`, `created_at`).

Audit log не удаляется каскадно при удалении project: `project_id` становится NULL, чтобы сохранить историю.

Срок хранения (ADR-057): записи старше `app_settings.log_retention_days` (по умолчанию 180 дней) удаляются процедурой ротации. Исключение — журнал операций удаления и карантина: записи с `action`, начинающимся с `deletion.`, хранятся бессрочно (§4.20). Правило задано префиксом, поэтому новое действие в этой группе не требует изменения кода очистки.

### 4.16. `app_settings`

Глобальные локальные настройки, не относящиеся к конкретному проекту.

| Колонка | Тип | Null | Правило |
|---|---|---:|---|
| `key` | TEXT | no | PK |
| `value_json` | TEXT | no | JSON value |
| `updated_at` | INTEGER | no | UTC ms |

Примеры ключей:

```text
active_project_id
storage_root_label
theme
locale
tool_paths
import_limits
log_retention_days
log_retention_last_run
```

`tool_paths` хранит пути к отдельно установленным программам (`ffmpeg`, `piper`, `opentoonz`) в виде пользовательских настроек; `import_limits` — настраиваемые лимиты импорта: `max_file_bytes` (по умолчанию `1073741824`, то есть 1 GB) и `max_batch_bytes` (по умолчанию `5368709120`, то есть 5 GB). Значения проверяются Zod-схемой: лимит файла не может превышать лимит пакета, оба ограничены сверху.

`log_retention_days` — срок хранения записей `job_logs` и `audit_logs` в днях (ADR-057, по умолчанию 180). Значение принадлежит владельцу: процедура ротации удаляет только журналы и никогда — содержимое пользователя. `log_retention_last_run` — техническая отметка последнего запуска процедуры (UTC ms): перезапуск студии не превращает ежедневную процедуру в ежеминутную. Записи журнала операций удаления и карантина (`action` с префиксом `deletion.`) ротации не подлежат и хранятся бессрочно.

API-ключи и credentials в эту таблицу не записываются. Если позднее понадобится локальное хранение secret, для него будет отдельный credential store вне `app_settings`.

### 4.17. `production_settings`

Самостоятельная техническая конфигурация производства проекта. Одна строка на проекте. Творческие разделы остаются в `project_bible` (ADR-022), выходные форматы — в `output_profiles` (ADR-032).

| Колонка | Тип | Null | Правило |
|---|---|---:|---|
| `id` | TEXT | no | PK, UUID |
| `project_id` | TEXT | no | FK → `projects.id`, `ON DELETE CASCADE` |
| `fps` | INTEGER | no | `> 0`, default `24` |
| `master_width` | INTEGER | no | `> 0`, чётное; в Foundation фиксировано `1920` |
| `master_height` | INTEGER | no | `> 0`, чётное; в Foundation фиксировано `1080` |
| `master_aspect_ratio` | TEXT | no | в Foundation allowlist состоит из единственного значения `16:9`; default `16:9` |
| `render_settings_json` | TEXT | no | JSON object: quality, codec preference, threads, timeout |
| `export_settings_json` | TEXT | no | JSON object: политика выдачи по умолчанию — default container, default subtitle mode, output directory label |
| `production_settings_json` | TEXT | no | JSON object: safe area guides и прочие настройки производства |
| `created_at` | INTEGER | no | UTC ms |
| `updated_at` | INTEGER | no | UTC ms |

Индекс: unique `uq_production_settings_project` (`project_id`).

Колонки `master_width`, `master_height`, `master_aspect_ratio` — рабочий холст композиции (как снимаем), а не параметры конкретного выходного файла (что отдаём). Параметры выхода живут в `output_profiles`. Переименование `width`/`height`/`aspect_ratio` в `master_*` выполнено до создания схемы в БД и устраняет двусмысленность между рабочим холстом и растром выдачи.

В Foundation master-холст не настраивается пользователем: он закреплён на `1920×1080`, `16:9` (ADR-044). Значения записываются только при создании проекта; изменение отклоняется с `409 MASTER_FORMAT_IMMUTABLE`, а значение `master_aspect_ratio`, отличное от `16:9`, — с `409 MASTER_ASPECT_RATIO_NOT_ALLOWED`. Вертикальный `9:16` существует только как адаптированный Output Profile и не может быть назначен master'ом. Система произвольных master-форматов не проектируется: иной master — отдельное решение.

Значения по умолчанию — технические, а не художественные: они не влияют на содержание сценария и могут быть изменены без последствий для Bible. Все поля валидируются Zod-схемой: `fps` в диапазоне 1–120, разрешения в поддерживаемых пределах, `master_aspect_ratio` из allowlist.

История изменений ведётся через `audit_logs` с `entity_type = 'production_settings'`. Формат полноценных snapshots остаётся открытым решением этапа Production Content.

### 4.18. `voice_models`

Реестр TTS voice-моделей с лицензионной цепочкой. Лицензия engine (Piper, GPL-3.0-or-later) и лицензия самой модели учитываются раздельно: права определяются датасетом голоса и цепочкой дообучения (ADR-026).

| Колонка | Тип | Null | Правило |
|---|---|---:|---|
| `id` | TEXT | no | PK, UUID |
| `project_id` | TEXT | yes | NULL = глобальная модель (scope приложения); иначе FK → `projects.id`, `ON DELETE SET NULL` |
| `name` | TEXT | no | 1–120 символов, например `ru_RU-denis-medium` |
| `provider` | TEXT | no | `piper` |
| `language` | TEXT | no | BCP-47 код, например `ru-RU` |
| `version` | TEXT | no | версия voice, 1–60 символов |
| `model_file_name` | TEXT | no | имя файла модели без пути |
| `voices_root_label` | TEXT | no | метка локального каталога голосов; абсолютный путь не хранится |
| `model_card_asset_id` | TEXT | no | FK → `assets.id`, `ON DELETE RESTRICT`; локальная копия MODEL_CARD |
| `dataset_license` | TEXT | no | лицензия датасета самого голоса, например `CC0` |
| `base_model` | TEXT | no | происхождение базовой модели, например `nl_BE-rdh-medium` |
| `training_chain_json` | TEXT | no | JSON object: цепочка обучения до модели, обученной с нуля |
| `commercial_use_status` | TEXT | no | `approved`, `review_required`, `not_allowed` |
| `status` | TEXT | no | `draft`, `approved`, `archived` |
| `created_at` | INTEGER | no | UTC ms |
| `updated_at` | INTEGER | no | UTC ms |

Индексы:

- unique `uq_voice_models_global_identity` (`provider`, `name`, `version`) — `WHERE project_id IS NULL`;
- unique `uq_voice_models_project_identity` (`project_id`, `name`, `version`) — `WHERE project_id IS NOT NULL`;
- `idx_voice_models_language_status` (`language`, `status`);
- `idx_voice_models_commercial_use` (`commercial_use_status`).

Два partial unique index вместо одного составного (`project_id`, `name`, `version`) — потому что в SQLite unique index не запрещает несколько строк с `NULL` в `project_id`: глобальные модели (scope приложения) и проектные модели (scope проекта) требуют разных правил уникальности (ADR-036).

Идентичность модели определяется тройкой `provider` + `name` + `version`:

| Поле | Входит в идентичность | Почему |
|---|---|---|
| `provider` | да | `piper` и другой TTS-движок с тем же именем — разные модели |
| `name` | да | `ru_RU-denis-medium`; приводится к lowercase при записи, поэтому уникальность регистронезависима по построению |
| `version` | да | разные ретрейны одной voice — разные модели с разными checksum |
| `language` | нет | атрибут voice, выводится из имени и проверяется Zod-схемой |
| `model_file_name` | нет | атрибут размещения, не идентичность |
| `dataset_license`, `base_model`, `training_chain_json` | нет | лицензионные атрибуты, могут уточняться без появления новой модели |

Следствия:

- повторная регистрация той же глобальной модели — отклоняется (`VOICE_MODEL_DUPLICATE`, HTTP 409);
- та же модель с другой версией — допускается;
- одна и та же модель в двух разных проектах — допускается: проектные scope независимы;
- одна и та же модель дважды в одном проекте — отклоняется;
- глобальная модель и проектная модель с одинаковым именем — сосуществуют: это разные scope, а не дубликат; при выборе голоса проектная запись перекрывает глобальную.

MODEL_CARD хранится как обычный ассет проекта, поэтому лицензионная информация переживает архивирование проекта и может быть предъявлена вместе с моделью. Абсолютные пути к voice-файлам в БД не хранятся: каталог задаётся пользователем в `app_settings.tool_paths`.

Голос может быть выбран для production job только при `status = 'approved'` и `commercial_use_status = 'approved'`. Для `ru_RU-denis-medium` подтверждена цепочка: собственный датасет CC0 и дообучение на CC0-базе `nl_BE-rdh-medium`, обученной с нуля; перед approval проверяется, что локальная копия дообучена именно на этой базе.

### 4.19. `output_profiles`

Производственные форматы выдачи проекта. Каждый профиль описывает один выходной формат: растр, контейнер, кодирование, субтитры и политику перекадрирования. Профили принадлежат проекту; встроенные значения Master 16:9 и Adapted 9:16 создаются вместе с проектом (ADR-032).

| Колонка | Тип | Null | Правило |
|---|---|---:|---|
| `id` | TEXT | no | PK, UUID |
| `project_id` | TEXT | no | FK → `projects.id`, `ON DELETE CASCADE` |
| `role` | TEXT | no | `master`, `adapted` |
| `name` | TEXT | no | 1–120 символов |
| `aspect_ratio` | TEXT | no | `16:9` для роли `master`, `9:16` для роли `adapted`; проверяется согласованность с `width`/`height` |
| `width` | INTEGER | no | `> 0`, чётное |
| `height` | INTEGER | no | `> 0`, чётное |
| `export_container` | TEXT | no | `mp4`, `mov`, `mkv`, `webm` |
| `codec` | TEXT | no | `h264`, `h265`, `vp9`, `av1` — выбор ограничен лицензионным gate |
| `bitrate` | TEXT | no | например `12M`; формат `^\d+(\.\d+)?[kKmM]$` |
| `subtitle_settings_json` | TEXT | no | JSON object: `mode` (`none`, `burn_in`, `sidecar`), `fontFamily`, `fontSizePx`, `marginPx`, `language` |
| `reframe_policy_json` | TEXT | no | JSON object: `policy` (`fit_center_safe_area`, `crop_center`, `letterbox`), `safeArea` (`top`, `bottom`, `left`, `right` в долях) |
| `revision` | INTEGER | no | `>= 1`; увеличивается на 1 при каждом изменении профиля |
| `status` | TEXT | no | `active`, `archived` |
| `created_at` | INTEGER | no | UTC ms |
| `updated_at` | INTEGER | no | UTC ms |

Индексы:

- unique `uq_output_profiles_project_role` (`project_id`, `role`) — `WHERE status = 'active'`;
- unique `uq_output_profiles_project_name` (`project_id`, `name`) — `WHERE status = 'active'`;
- `idx_output_profiles_project_status` (`project_id`, `status`).

Partial unique index по роли гарантирует, что в проекте не может быть двух активных профилей одной роли: подтверждает «один master и одна адаптация» без отдельной таблицы глобальных шаблонов. Привязка роли к соотношению сторон обязательна (ADR-044): профиль с ролью `master` имеет только `16:9` и растр, совпадающий с `production_settings.master_*`; профиль с ролью `adapted` имеет только `9:16`. Нарушение — `409 OUTPUT_PROFILE_ASPECT_MISMATCH`. Глобальные встроенные значения существуют только как versioned application constant `DEFAULT_OUTPUT_PROFILES` и копируются в строки проекта при его создании — это исключает второй источник истины и не создаёт проблему NULL-уникальности, аналогичную `voice_models`.

Граница ответственности с `production_settings`:

| Домен | Владелец | Что хранит |
|---|---|---|
| Как снимаем | `production_settings` | `fps`, `master_width`, `master_height`, `master_aspect_ratio`, `render_settings_json`, `export_settings_json` (политика выдачи по умолчанию), `production_settings_json` (safe area, прочее) |
| Что отдаём | `output_profiles` | растр, контейнер, кодек, битрейт, субтитры, политика перекадрирования конкретного выхода |

Связь между доменами: растр профиля с ролью `master` обязан совпадать с рабочим холстом проекта (`production_settings.master_width`/`master_height`/`master_aspect_ratio`). Это межстрочный инвариант, который SQLite не может выразить через `CHECK`, поэтому он проверяется модульным сервисом в той же транзакции записи профиля и повторно проверяется startup-диагностикой. Расхождение — `OUTPUT_PROFILE_MASTER_MISMATCH` (HTTP 409).

Версионирование и привязка к render job:

1. Любое изменение профиля увеличивает `revision` и пишет audit log.
2. При постановке render job в `jobs.input_json` записывается snapshot: `outputProfileId`, `outputProfileRevision` и полный `outputProfileSnapshot` — разрешённые значения растра, контейнера, кодека, битрейта, субтитров и политики перекадрирования.
3. Render job читает только snapshot. Изменение профиля после постановки job не влияет ни на уже выполняющийся, ни на завершённый job.
4. Удаление или архивирование профиля не влияет на существующие snapshot'ы: job остаётся воспроизводимым. При удалении профиля с ролью `master` запрещено; удаление `adapted` требует подтверждения.

Полноценный визуальный редактор кадрирования не реализуется: `reframe_policy_json` хранит выбранную политику и safe area, ручная разметка кадра отложена.

### 4.20. `deletion_operations`

Журнал восстанавливаемого удаления содержимого. Существует, потому что SQLite и filesystem не поддерживают общую атомарную транзакцию: без журнала авария между операцией с файлом и коммитом транзакции оставляет либо потерянный файл, либо невидимый orphan (ADR-037). ADR-042 уточняет ADR-037: операция описывает удаление одного файла **или** каталога с файловым деревом, а состав удаляемого содержимого фиксируется построчным манифестом в `deletion_manifest_entries` (раздел 4.22).

| Колонка | Тип | Null | Правило |
|---|---|---:|---|
| `id` | TEXT | no | PK, UUID; идентификатор операции, используется как каталог карантина |
| `entity_type` | TEXT | no | `asset`, `scene`, `episode` |
| `entity_id` | TEXT | no | ID удаляемой сущности; FK намеренно отсутствует — строка сущности удаляется |
| `scope` | TEXT | no | `file` — один файл; `tree` — каталог с файловым деревом |
| `root_path` | TEXT | no | относительный путь корня удаляемого содержимого |
| `quarantine_root_path` | TEXT | no | относительный путь корня в карантине: `quarantine/<operation-id>` |
| `state` | TEXT | no | `prepared`, `moving`, `metadata_deleted`, `restoring`, `deleting`, `completed`, `restored`, `aborted`; allowlist контролируется сервисным слоем, CHECK-constraint в БД не выражается (ADR-048) |
| `manifest_entry_count` | INTEGER | no | `>= 1`; число записей в манифесте операции |
| `total_bytes` | INTEGER | no | `>= 0`; суммарный размер файлов манифеста |
| `restore_payload_json` | TEXT | yes | NULL = снимок удалённых строк ещё не создан: операция не дошла до фазы `metadata_deleted`; иначе JSON-снимок удалённых строк сущности и её связей, достаточный для восстановления. Для операции над файлом без владельца вместо снимка записывается маркер `{"orphan": true}`. Невосстановимость операции выражается её состоянием и `error_code`, а не этим полем |
| `error_code` | TEXT | yes | NULL = ошибка не возникала; иначе machine-readable code последней ошибки recovery |
| `created_at` | INTEGER | no | UTC ms |
| `updated_at` | INTEGER | no | UTC ms |

Индексы:

- `idx_deletion_operations_state` (`state`, `created_at`);
- `idx_deletion_operations_entity` (`entity_type`, `entity_id`).

Строка удаляется из таблицы только после перехода в `completed`, `restored` или `aborted` с полностью выполненным откатом: завершённая операция — часть audit trail и не должна накапливаться. Незавершённые операции (`prepared`, `moving`, `metadata_deleted`, `restoring`, `deleting`) обрабатываются startup-recovery.

Операции в состояниях `prepared` и `moving` не считаются «забытыми»: recovery обязан их завершить или перевести в `aborted` с явным кодом ошибки. Операции в состоянии `metadata_deleted` ждут истечения срока хранения карантина (ADR-046) и могут быть восстановлены пользователем.

`aborted` — терминальное состояние с явным владельцем (ADR-048, ADR-053): при переходе в `aborted` уже перемещённые файлы возвращаются на исходные места (байты ни разу не уничтожались, поэтому откат безопасен). Если откат вернул все файлы, каталог карантина операции удаляется, строка операции и её манифест удаляются, а в `audit_logs` остаётся запись с `outcome = 'aborted'`, кодом ошибки и digest'ом манифеста. Если откат не смог вернуть файл (исходный путь занят посторонним файлом или перенос не выполнен), содержимое **не уничтожается**: каталог карантина и строка операции сохраняются, состояние остаётся `aborted`, `error_code` содержит причину, а в `audit_logs` пишется отдельное событие `deletion.aborted_incomplete` со списком заблокированных путей. Такая операция видна в журнале карантина и очищается только явной командой пользователя (ADR-053).

#### 4.20.1. Различие областей удаления

| | `scope = 'file'` | `scope = 'tree'` |
|---|---|---|
| Что удаляется | один файл | каталог и все файлы внутри, перечисленные в манифесте |
| Число записей манифеста | ровно 1 | `>= 1` |
| Корневой путь | путь каталога-владельца файла | путь каталога |
| Что происходит с каталогом | каталог-владелец удаляется из исходного места только после того, как файл перемещён и каталог пуст | удаляется из исходного места только после того, как все файлы манифеста перемещены и каталог пуст |

Модель одна: обе операции используют манифест, обе проходят одинаковые фазы, обе восстанавливаются одинаково. Различие только в количестве записей манифеста и в наличии корневого каталога.

#### 4.20.2. Allowlist deletable roots

Корень удаляемого содержимого обязан входить в закрытый список:

| Корень | Разрешён | Сущность |
|---|---|---|
| `assets/<project-id>/<asset-id>` | да | обычный asset |
| `projects/<project-id>/scenes/<scene-id>` | да | scene |
| `projects/<project-id>/episodes/<episode-id>` | да | episode |
| `projects/<project-id>/canonical/**` | нет | canonical storage, `409 CANONICAL_DELETE_FORBIDDEN` |
| любой другой путь | нет | `409 DELETE_ROOT_NOT_ALLOWED` |

Проверка выполняется на preflight до построения манифеста. Список — константа сервисного слоя; путь корня проверяется тем же модулем безопасных путей, что и `stored_path` (раздел 2.3, `ARCHITECTURE.md` 8.3).

### 4.21. `job_attempts`

Попытки выполнения job'а. Нужны для строгой fencing-модели: без отдельной сущности попытки невозможно отличить сообщение текущего worker'а от позднего сообщения worker'а предыдущей попытки (ADR-043).

| Колонка | Тип | Null | Правило |
|---|---|---:|---|
| `seq` | INTEGER | no | `INTEGER PRIMARY KEY AUTOINCREMENT`; fencing token — глобально монотонный целочисленный токен, никогда не переиспользуется |
| `id` | TEXT | no | unique UUID attempt id; идентификатор попытки для протокола и журналов |
| `job_id` | TEXT | no | FK → `jobs.id`, `ON DELETE CASCADE` |
| `attempt_number` | INTEGER | no | `>= 1`; порядковый номер попытки внутри job'а, растёт на 1 |
| `worker_id` | TEXT | yes | NULL = попытка ещё не назначена worker'у; иначе идентификатор worker-процесса |
| `status` | TEXT | no | `assigned`, `running`, `publishing`, `succeeded`, `failed`, `cancelled`, `superseded`; `publishing` — попытка захватила право на публикацию (ADR-047) |
| `temp_dir` | TEXT | yes | NULL = каталог попытки ещё не создан; иначе относительный путь изолированного temp-каталога попытки |
| `cancel_requested_at` | INTEGER | yes | NULL = отмена этой попытки не запрашивалась; иначе UTC ms |
| `started_at` | INTEGER | yes | NULL = попытка не стартовала; иначе UTC ms |
| `finished_at` | INTEGER | yes | NULL = попытка не завершена; иначе UTC ms |
| `result_manifest_json` | TEXT | yes | NULL = результат ещё не заявлен к публикации; иначе JSON-манифест публикации: для каждого результата — относительный путь внутри temp-каталога попытки, размер, SHA-256 и вычисленный backend'ом финальный относительный путь |
| `created_at` | INTEGER | no | UTC ms |
| `updated_at` | INTEGER | no | UTC ms |

Индексы:

- unique `uq_job_attempts_id` (`id`);
- unique `uq_job_attempts_job_number` (`job_id`, `attempt_number`);
- `idx_job_attempts_job_seq` (`job_id`, `seq`);
- `idx_job_attempts_status` (`status`, `created_at`).

`seq` объявлен `INTEGER PRIMARY KEY AUTOINCREMENT`: SQLite в этом режиме гарантирует, что значение никогда не переиспользуется, даже после удаления строк. Благодаря этому fencing token строго монотонен во всей базе, и «позднее» сообщение всегда имеет меньший токен, чем текущая попытка.

Токен попытки и её идентификатор — разные сущности: `id` используется в протоколе и журналировании, `seq` используется в сравнении «кто главнее». Попытка считается устаревшей, если её `seq` меньше максимального `seq` по job'у. Максимум считается **в пределах job'а**: глобальный `MAX(seq)` по всей базе использовать нельзя, иначе job с меньшим `seq` потерял бы свою текущую попытку.

#### 4.21.1. Машина состояний попытки (ADR-047)

```text
assigned → running → publishing → succeeded
    │         │          └────────→ failed
    │         ├────────────────────→ cancelled
    │         └────────────────────→ superseded
    └──────────────────────────────→ superseded
```

| Переход | Владелец | Условие |
|---|---|---|
| `assigned → running` | backend | подтверждён handshake worker'а |
| `running → publishing` | backend | условный `UPDATE ... WHERE id = ? AND status = 'running' AND cancel_requested_at IS NULL` в транзакции захвата публикации |
| `publishing → succeeded` | backend | транзакция фиксации результата |
| `publishing → failed` | backend | публикация не удалась; результат не публикуется |
| `running → cancelled` | backend | запрос отмены или подтверждённое `cancelled` worker'а |
| `running → superseded` | backend | та же транзакция, в которой выделяется новая попытка этого job'а |

Два правила, которые делают fencing действительным для файловой системы:

1. **Право на публикацию захватывается атомарно.** Только переход в `publishing` даёт право перемещать файлы результата. Пока попытка в состоянии `publishing`, новая попытка для этого job'а не выделяется и job не переочередивается: иначе устаревшая попытка успела бы переместить файл после того, как актуальная попытка уже начала публикацию.
2. **Финальный путь вычисляет backend.** Финальный путь результата выводится из `job_id` и типа job (`storage/renders/<job-id>/...`), worker его не задаёт и не может задать: в протоколе у worker'а нет ни финального пути, ни права его выбрать. Перед перемещением backend проверяет, что вычисленный путь находится внутри корня результата этого job'а и не совпадает с существующим файлом, созданным другой попыткой.

### 4.22. `deletion_manifest_entries`

Построчный учёт содержимого, подлежащего удалению. Одна строка — один файл. Операция удаления одного файла и операция удаления каталога используют одну и ту же модель: в первом случае манифест содержит ровно одну запись (ADR-042).

| Колонка | Тип | Null | Правило |
|---|---|---:|---|
| `id` | INTEGER | no | PK autoincrement |
| `operation_id` | TEXT | no | FK → `deletion_operations.id`, `ON DELETE CASCADE` |
| `relative_path` | TEXT | no | путь файла относительно `root_path` операции, POSIX, без `..` и без ведущего `/` |
| `size_bytes` | INTEGER | no | `>= 0`; размер файла на момент построения манифеста |
| `checksum_sha256` | TEXT | no | 64 hex-символа; индивидуальный SHA-256 файла |
| `original_path` | TEXT | no | относительный путь файла до перемещения |
| `quarantine_path` | TEXT | no | относительный путь файла в карантине |
| `move_state` | TEXT | no | `pending`, `moved`, `verified`, `deleted`, `restored`, `missing`, `failed` |
| `moved_at` | INTEGER | yes | NULL = файл ещё не перемещён в карантин; иначе UTC ms |
| `verified_at` | INTEGER | yes | NULL = checksum в карантине ещё не подтверждён; иначе UTC ms |
| `created_at` | INTEGER | no | UTC ms |

Индексы:

- unique `uq_deletion_manifest_operation_path` (`operation_id`, `relative_path`);
- `idx_deletion_manifest_move_state` (`operation_id`, `move_state`);
- `idx_deletion_manifest_checksum` (`checksum_sha256`).

Жизненный цикл `move_state`:

```text
pending → moved → verified → deleted
   │        │         │
   │        │         └── restore недоступен: payload частично удалён
   │        └── restore: moved → restored
   └── restore: pending → restored (файл не перемещался, остаётся на месте)
```

Значения `missing` и `failed` — терминальные для записи: файл отсутствует в обоих путях либо перемещение завершилось ошибкой. Они не переводят операцию в `completed` молча: событие фиксируется в `audit_logs` с кодом ошибки, а операция переводится в терминальное состояние `aborted` (ADR-048), если только ошибка не относится к повторяемой попытке перемещения.

#### 4.22.1. Канонизация путей и безопасность доступа к файлам (ADR-048)

`relative_path` — канонический POSIX-относительный путь файла внутри `root_path`. Канонизация выполняется при построении манифеста и повторяется перед каждой файловой операцией:

1. разделитель — только `/`; обратный слэш приводится к `/` **до** проверок, поэтому `sub\a.png` и `sub/a.png` дают один и тот же путь и одну запись манифеста;
2. запрещены пустые сегменты, `.`, `..`, ведущий `/`, drive letter (`C:`), UNC-префикс (`\\`), NUL и управляющие символы, а также конечные пробелы и точки в имени сегмента (Windows) и зарезервированные имена Windows с учётом расширения (`con.png` запрещён так же, как `con`);
3. путь нормализуется (`path.posix.normalize`) и после нормализации проверяется, что он не выходит за пределы `root_path`: результат обязан остаться относительным и не содержать `..`;
4. сравнение на дубли выполняется по канонической форме; на Windows сравнение регистронезависимое (`sub/A.png` и `sub/a.png` — один и тот же файл);
5. unique index `uq_deletion_manifest_operation_path` работает по сохранённой канонической форме, поэтому эквивалентные пути физически не могут стать двумя записями.

Проверка подтверждена исполнением: до введения правил unique index принимал как разные записи `sub\a.png`, `sub/./a.png`, `sub/../sub/a.png` и `/sub/a.png`.

`original_path` и `quarantine_path` — производные значения: `original_path = root_path + '/' + relative_path`, `quarantine_path = quarantine_root_path + '/' + relative_path`. Они сохраняются для аудита, но **не являются источником истины**: каждая файловая операция (перемещение, проверка checksum, физическое удаление, восстановление) вычисляет путь заново из `root_path`/`quarantine_root_path` и `relative_path` и проверяет, что результат лежит внутри разрешённого корня.

Симлинки и reparse point:

1. обход дерева при построении манифеста выполняется по `lstat`; symlink-запись не является файлом манифеста и никогда не следует своему назначению;
2. каталоги в манифест не входят, поэтому запись каталога, содержащей symlink, в манифест не попадает: в манифест попадают только регулярные файлы;
3. перед каждым `rename` и каждым `unlink` проверяется, что ни один компонент пути не является symlink/reparse point (no-follow): операция с `O_NOFOLLOW`-семантикой отклоняет такой путь;
4. symlink внутри удаляемого дерева не приводит к удалению содержимого вне корня и попадает в `audit_logs` как `SYMLINK_SKIPPED` с относительным путём.

Ограничение «не удалять посторонние файлы» обеспечивается тем, что физическое удаление выполняется **только** для строк манифеста и **только** по вычисленному quarantine-пути с повторной сверкой `checksum_sha256`. Файл, не перечисленный в манифесте, не перемещается и не удаляется никогда.

Исчезновение файла при построении манифеста (ADR-056). Файл может исчезнуть между проверкой и чтением: антивирус забрал его или параллельная операция успела перенести. Такое исчезновение — факт о состоянии файловой системы, а не сбой:

1. исчезнувший файл не попадает в манифест: строка в `deletion_manifest_entries` для него не создаётся, потому что удалять нечего;
2. путь исчезнувшего файла фиксируется в `audit_logs` событием `deletion.files_missing` с `code = 'FILE_ALREADY_MISSING'` и списком `missingPaths`; событие пишется и когда операция удаления не создаётся (пустой манифест), и когда создаётся;
3. исчезновение одного файла не прерывает обход: остальные файлы каталога попадают в манифест как обычно;
4. исчезновение корня удаления — `409 FILE_ALREADY_MISSING`, а не `INTERNAL_ERROR`;
5. состояние каждого пути при построении манифеста читается ровно один раз: один вызов `lstat` на файл и один на каталог, повторный полный обход дерева не выполняется.

Схема БД при этом не меняется: `missingPaths` — поле внутренней структуры сборки манифеста (`packages/media-core`), а след исчезновения хранится в существующей таблице `audit_logs`.

#### 4.22.2. Терминальные состояния записи и операции (ADR-048)

| Причина | Повторяемая? | Терминальное состояние операции | Судьба файла |
|---|---|---|---|
| `QUARANTINE_MOVE_FAILED` — отдельный rename не удался | да, ограниченное число попыток | при исчерпании попыток — `aborted` | остаётся на исходном месте |
| `QUARANTINE_WRITE_FAILED` — ошибка записи в карантин | нет | `aborted` | остаётся на исходном месте |
| `DESTINATION_CHECKSUM_MISMATCH` — файл изменён или повреждён | нет | `aborted` | возвращается на исходное место (откат перемещения) |
| `FILE_ALREADY_MISSING` — файла нет ни в одном пути | нет | `aborted` | отсутствует, фиксируется в `audit_logs` |
| `FILE_IN_USE` — файл стал используемым другой сущностью | нет | `aborted`, операция помечается невосстановимой | остаётся в карантине до явного решения пользователя |
| `INSUFFICIENT_SPACE_FOR_QUARANTINE` — не хватило места на preflight | нет | операция не создаётся | остаётся на исходном месте |

Правило отката при `aborted` (ADR-048, ADR-053): все записи манифеста в состояниях `moved`, `verified` и `failed` возвращаются на исходные места, потому что байты ни разу не уничтожались. Возвращается и файл, не прошедший проверку checksum: он лежит в карантине и принадлежит удаляемой сущности, а расхождение checksum фиксируется в журнале действий. Если вернуть удалось всё, каталог карантина операции удаляется, строка операции и манифест удаляются, а в `audit_logs` остаётся запись с `outcome = 'aborted'`, кодом ошибки и digest'ом манифеста. Если файл вернуть нельзя (исходный путь занят посторонним файлом, перенос не выполнен), содержимое не уничтожается: каталог карантина и строка операции сохраняются, состояние остаётся `aborted`, в `error_code` записывается код причины, а в `audit_logs` пишется событие `deletion.aborted_incomplete` с `rollbackBlockedPaths`, `retainedPaths`, `entryCount`, `totalBytes` и digest'ом манифеста. Решение принимается по фактическому содержимому карантина: каталог удаляется только тогда, когда в нём не осталось ни одного файла. Исключение `FILE_IN_USE` трактуется так же: чужой ссылающийся ассет не позволяет вернуть файл, поэтому файл остаётся в карантине, а операция ждёт явного решения пользователя (ADR-053).

### 4.23. `character_production_profiles`

Устойчивая сущность производственного профиля персонажа: одна на персонажа проекта. Профиль не хранит байты — части персонажа ссылаются на материалы каталога `assets`, поэтому файлы остаются под управлением Asset Manager, карантина и диагностики хранилища.

| Колонка | Тип | Null | Правило |
|---|---|---:|---|
| `id` | TEXT | no | PK, UUID |
| `project_id` | TEXT | no | scope key; FK → `projects.id`, `ON DELETE CASCADE` |
| `character_id` | TEXT | no | composite FK (`project_id`, `character_id`) → `characters(project_id, id)`, `ON DELETE CASCADE` |
| `created_at` | INTEGER | no | UTC ms |
| `updated_at` | INTEGER | no | UTC ms; CHECK `updated_at >= created_at` |

Индексы:

- unique `uq_character_production_profiles_character` (`project_id`, `character_id`) — у персонажа проекта не более одного профиля;
- unique `uq_character_production_profiles_project_id` (`project_id`, `id`) — требуется для composite FK из `scene_character_profile_references`;
- `idx_character_production_profiles_character` (`character_id`).

Профиль удаляется каскадом вместе с персонажем и проектом: персонаж без профиля не существует как персонаж, а профиль без персонажа не имеет смысла. Историю версий профиля уносит каскад из `character_production_profile_versions`.

### 4.24. `character_production_profile_versions`

Неизменяемая история производственного профиля. Документ версии (`document_json`) описывает части тела, кости рига, позы и голос персонажа.

| Колонка | Тип | Null | Правило |
|---|---|---:|---|
| `id` | TEXT | no | PK, UUID |
| `profile_id` | TEXT | no | FK → `character_production_profiles.id`, `ON DELETE CASCADE` |
| `version_number` | INTEGER | no | `> 0`; номер версии в пределах профиля |
| `document_json` | TEXT | no | JSON object; CHECK `json_valid(document_json)` |
| `status` | TEXT | no | `draft`, `pending_approval`, `approved`, `archived` |
| `created_by` | TEXT | no | актор локальной студии |
| `created_at` | INTEGER | no | UTC ms |
| `submitted_at` | INTEGER | yes | NULL = версия ни разу не была отправлена на проверку; иначе UTC ms |
| `approved_at` | INTEGER | yes | NULL = версия ни разу не была утверждена; иначе UTC ms |
| `archived_at` | INTEGER | yes | NULL = версия не архивирована; иначе UTC ms |

Индексы:

- unique `uq_character_profile_versions_number` (`profile_id`, `version_number`);
- unique `uq_character_profile_versions_profile_id` (`profile_id`, `id`) — требуется для composite FK из `scene_character_profile_references`;
- `idx_character_profile_versions_status` (`profile_id`, `status`);
- unique `uq_character_profile_one_approved` (`profile_id`) — `WHERE status = 'approved'`.

Partial unique index `uq_character_profile_one_approved` — единственный механизм, который делает «не более одной утверждённой версии» свойством самой БД, а не дисциплиной приложения. Поэтому порядок операций в утверждении обязателен: сначала прежняя версия переводится в `archived`, затем новая — в `approved` (раздел 6.12).

Документ версии иммутабелен после отправки на проверку: правка доступна только `draft`. Проверку доменных правил документа (циклы костей, чужие материалы, отсутствие частей) выполняет сервис профиля — сама БД проверяет только форму (`json_valid`) и статус.

### 4.25. `scene_character_profile_references`

Детерминированная фиксация точной версии производственного профиля, используемой персонажем в сцене. Механизм повторяет `scene_canonical_references`, но привязывает персонажа к целому профилю, а не к картинке.

| Колонка | Тип | Null | Правило |
|---|---|---:|---|
| `project_id` | TEXT | no | scope key; composite FK (`project_id`, `scene_id`, `character_id`) → `scene_characters(project_id, scene_id, character_id)`, `ON DELETE CASCADE` |
| `scene_id` | TEXT | no | FK → `scenes.id`, `ON DELETE CASCADE` |
| `character_id` | TEXT | no | composite FK (`project_id`, `character_id`) → `characters(project_id, id)`, `ON DELETE RESTRICT` |
| `profile_id` | TEXT | no | composite FK (`project_id`, `profile_id`) → `character_production_profiles(project_id, id)`, `ON DELETE RESTRICT` |
| `version_id` | TEXT | no | composite FK (`profile_id`, `version_id`) → `character_production_profile_versions(profile_id, id)`, `ON DELETE RESTRICT` |
| `created_at` | INTEGER | no | UTC ms |

PK: (`scene_id`, `character_id`).

Дополнительный unique index `uq_scene_character_profile_references_version`: (`scene_id`, `version_id`) — одна версия профиля не может быть привязана к двум персонажам одной сцены.

Цепочка ограничений покрывает все пересечения границ проектов и нарушения состава сцены:

| Что пытаются связать | Что запрещает |
|---|---|
| персонаж другого проекта | composite FK (`project_id`, `character_id`) → `characters` |
| профиль другого проекта | composite FK (`project_id`, `profile_id`) → `character_production_profiles` |
| версия чужого профиля | composite FK (`profile_id`, `version_id`) → `character_production_profile_versions` |
| character, не привязанный к сцене | composite FK (`project_id`, `scene_id`, `character_id`) → `scene_characters` |

`ON DELETE RESTRICT` на `version_id` означает, что версия, привязанная к сцене, не может быть удалена или архивирована: сцена помнит точную версию, и молчаливая смена персонажа оставила бы сцену без подготовленного героя. Удаление сцены удаляет только reference-row; профиль, версии и файлы частей сохраняются.

### 4.26. `animation_clips`

Библиотека переиспользуемых движений персонажа. Клип принадлежит проекту, а не персонажу: дорожки клипа адресуют кости по семантическим ролям (`arm_r`, `head`), поэтому один клип работает у любого персонажа, чей профиль сопоставляет роли с костями (ADR-061).

| Колонка | Тип | Null | Правило |
|---|---|---:|---|
| `id` | TEXT | no | PK |
| `project_id` | TEXT | no | scope key; FK → `projects.id`, `ON DELETE CASCADE` |
| `name` | TEXT | no | имя клипа в проекте; уникально среди клипов в работе и среди утверждённых |
| `category` | TEXT | no | `idle`, `walk`, `run`, `talk`, `gesture`, `emotion`, `custom`; определяет клипы по умолчанию |
| `status` | TEXT | no | `draft` → `pending_approval` → `approved` → `archived` |
| `document_json` | TEXT | no | документ клипа: дорожки, ключевые кадры, длительность; `json_valid` |
| `duration_ms` | INTEGER | no | длительность клипа, мс; `> 0` |
| `loop` | INTEGER | no | признак зацикливания, `0` или `1` |
| `created_by` | TEXT | no | актор локальной студии |
| `created_at` | INTEGER | no | UTC ms |
| `updated_at` | INTEGER | no | UTC ms; `updated_at >= created_at` |
| `submitted_at` | INTEGER | yes | клип ни разу не был отправлен на проверку |
| `approved_at` | INTEGER | yes | клип ни разу не был утверждён |
| `archived_at` | INTEGER | yes | клип не архивирован |

Индексы:

- unique `uq_animation_clip_active_name` (`project_id`, `name`) — `WHERE status in ('draft', 'pending_approval')`: клип в работе занимает имя один раз;
- unique `uq_animation_clip_one_approved` (`project_id`, `name`) — `WHERE status = 'approved'`: не более одного утверждённого клипа на имя;
- `idx_animation_clips_project_status` (`project_id`, `status`);
- `idx_animation_clips_project_category` (`project_id`, `category`).

Два partial unique index вместе выражают lifecycle библиотеки: утверждённый клип можно править только новым клипом с тем же именем, а архивирование прежнего освобождает имя. Архивный клип остаётся пригодным для уже собранных сцен: снимок рендера несёт документ клипа, поэтому сцена не ломается после архивирования.

Документ клипа иммутабелен после отправки на проверку: правка доступна только `draft`. Проверку доменных правил документа (порядок ключевых кадров, границы времени, уникальность ролей) выполняет сервис библиотеки — сама БД проверяет только форму (`json_valid`) и статус.

### 4.27. `locations`

Переиспользуемое место действия проекта. Локация принадлежит проекту, а не эпизоду: «комната Геры» из первого эпизода и из второго — одна и та же строка (ADR-062).

| Колонка | Тип | Null | Правило |
|---|---|---:|---|
| `id` | TEXT | no | PK |
| `project_id` | TEXT | no | scope key; FK → `projects.id`, `ON DELETE CASCADE` |
| `name` | TEXT | no | название места; уникально среди неархивированных локаций проекта |
| `description` | TEXT | no | default `''`, максимум 10000 |
| `background_asset_id` | TEXT | yes | NULL = фон не выбран; иначе composite FK (`project_id`, `background_asset_id`) → `assets(project_id, id)`, `ON DELETE NO ACTION` |
| `status` | TEXT | no | `draft` → `approved` → `archived` |
| `created_at` | INTEGER | no | UTC ms |
| `updated_at` | INTEGER | no | UTC ms; `updated_at >= created_at` |

Индексы:

- unique `uq_locations_project_id` (`project_id`, `id`) — требуется для composite FK из `scenes`;
- unique `uq_locations_active_name` (`project_id`, `name`) — `WHERE status != 'archived'`: архивирование освобождает название;
- `idx_locations_project_status` (`project_id`, `status`).

Фон локации — ассет категории `backgrounds` того же проекта. Проверку категории и проекта выполняет доменный сервис (`LOCATION_INVALID`), composite FK гарантирует только границу проекта. `ON DELETE NO ACTION` запрещает удалить фон, пока он используется: удаление ассета выполняется через карантин, а preflight отказывает с `DELETE_TARGET_IN_USE`.

Удаления локации нет: она архивируется, чтобы история сцен сохраняла место действия.

### 4.28. `episode_scripts`

Сценарий эпизода — ревизия текстового слоя (ADR-062).

| Колонка | Тип | Null | Правило |
|---|---|---:|---|
| `id` | TEXT | no | PK |
| `project_id` | TEXT | no | scope key; composite FK (`project_id`, `episode_id`) → `episodes(project_id, id)`, `ON DELETE CASCADE` |
| `episode_id` | TEXT | no | FK → `episodes.id`, `ON DELETE CASCADE` |
| `title` | TEXT | no | 1–200 символов |
| `logline` | TEXT | no | default `''`, максимум 2000 |
| `synopsis` | TEXT | no | default `''`, максимум 20000 |
| `status` | TEXT | no | `draft` → `pending_approval` → `approved` → `archived` |
| `created_at` | INTEGER | no | UTC ms |
| `updated_at` | INTEGER | no | UTC ms; `updated_at >= created_at` |
| `submitted_at` | INTEGER | yes | сценарий ни разу не был отправлен на проверку |
| `approved_at` | INTEGER | yes | сценарий ни разу не был утверждён |
| `archived_at` | INTEGER | yes | сценарий не архивирован |

Индексы:

- unique `uq_episode_scripts_project_id` (`project_id`, `id`) — требуется для composite FK из `scenes`;
- unique `uq_episode_scripts_active` (`episode_id`) — `WHERE status in ('draft', 'pending_approval')`: сценарий в работе один на эпизод;
- unique `uq_episode_scripts_approved` (`episode_id`) — `WHERE status = 'approved'`: не более одного утверждённого сценария на эпизод;
- `idx_episode_scripts_project_status` (`project_id`, `status`).

Правка доступна только в статусе `draft`: утверждённый сценарий — база производства. Чтобы продолжить работу, создаётся новая ревизия: прежний сценарий архивируется, создаётся черновик, и все сцены эпизода переходят в него — сценарий покрывает эпизод целиком, а не выборочные сцены.

Удаления сценария нет: пользовательские данные не удаляются.

### 4.29. `script_lines`

Реплики и действия сценария внутри сцены (ADR-062).

| Колонка | Тип | Null | Правило |
|---|---|---:|---|
| `id` | TEXT | no | PK |
| `project_id` | TEXT | no | scope key; composite FK (`project_id`, `scene_id`) → `scenes(project_id, id)`, `ON DELETE CASCADE` |
| `scene_id` | TEXT | no | FK → `scenes.id`, `ON DELETE CASCADE` |
| `sort_order` | INTEGER | no | `>= 0`; непрерывный порядок внутри сцены |
| `kind` | TEXT | no | `action` (описание действия) или `dialogue` (реплика) |
| `character_id` | TEXT | yes | NULL обязателен для `action`; иначе composite FK (`project_id`, `character_id`) → `characters(project_id, id)`, `ON DELETE NO ACTION` |
| `text` | TEXT | no | текст строки, 1–4000 символов |
| `created_at` | INTEGER | no | UTC ms |
| `updated_at` | INTEGER | no | UTC ms; `updated_at >= created_at` |

Индексы:

- unique `uq_script_lines_scene_order` (`scene_id`, `sort_order`) — порядок строк сцены непрерывен и однозначен;
- `idx_script_lines_scene` (`scene_id`);
- `idx_script_lines_character` (`character_id`).

Перестановка строк — отдельная операция с полным списком идентификаторов: порядок переписывается целиком, поэтому он всегда непрерывный. Проверку «реплика принадлежит персонажу» и «действие не принадлежит персонажу» выполняет доменный сервис (`SCRIPT_LINE_INVALID`): CHECK-constraint на разные значения `character_id` для разных `kind` в SQLite не выражается.

Строка принадлежит сцене, а не документу: реплики, actions и их порядок живут рядом с кадром, которому они относятся.

### 4.30. `episode_transitions`

Переход монтажа между кадрами эпизода (ADR-063).

Сам таймлайн не хранится: он собирается сервером из сцен эпизода в порядке `scenes.sort_order`, переходов и аудиодорожек. Хранится только то, чего нет в сцене, — переход после кадра.

| Колонка | Тип | Null | Правило |
|---|---|---:|---|
| `id` | TEXT | no | PK |
| `project_id` | TEXT | no | scope key; composite FK (`project_id`, `scene_id`) → `scenes(project_id, id)`, `ON DELETE CASCADE` |
| `scene_id` | TEXT | no | кадр, **после** которого идёт переход; FK → `scenes.id`, `ON DELETE CASCADE` |
| `type` | TEXT | no | `dissolve`, `fade_to_black`, `wipe_left`, `wipe_right` |
| `duration_ms` | INTEGER | no | `> 0`; длительность перехода |
| `created_at` | INTEGER | no | UTC ms |
| `updated_at` | INTEGER | no | UTC ms; `updated_at >= created_at` |

Индексы:

- unique `uq_episode_transitions_project_id` (`project_id`, `id`) — требуется для composite FK;
- unique `uq_episode_transitions_scene` (`scene_id`) — один переход на кадр;
- `idx_episode_transitions_scene` (`scene_id`).

Отсутствие строки означает обычную склейку: отдельного типа `cut` в перечне нет, жёсткая склейка — состояние по умолчанию. Переход после последнего кадра запрещён доменным сервисом: накладывать нечего. Длительность урезается до длительности меньшего из соседних кадров (`clampTransitionDurationMs`), предел `MAX_TRANSITION_DURATION_MS` проверяет сервис (`TIMELINE_TRANSITION_INVALID`).

Удаление сцены уносит её переход каскадом: переход без кадра не имеет смысла.

### 4.31. `episode_audio_tracks`

Аудиодорожка эпизода: музыка и звуковые эффекты поверх речи сцен (ADR-063).

| Колонка | Тип | Null | Правило |
|---|---|---:|---|
| `id` | TEXT | no | PK |
| `project_id` | TEXT | no | scope key; composite FK на эпизод и на ассет |
| `episode_id` | TEXT | no | composite FK (`project_id`, `episode_id`) → `episodes(project_id, id)`, `ON DELETE CASCADE` |
| `name` | TEXT | no | название дорожки, 1–200 символов |
| `kind` | TEXT | no | `music` или `sound_effects` |
| `asset_id` | TEXT | no | composite FK (`project_id`, `asset_id`) → `assets(project_id, id)`, `ON DELETE NO ACTION` |
| `start_ms` | INTEGER | no | `>= 0`; точка входа дорожки в эпизод |
| `volume` | REAL | no | `[0, 1]`; доля громкости |
| `muted` | INTEGER | no | 0 или 1; заглушка дорожки |
| `created_at` | INTEGER | no | UTC ms |
| `updated_at` | INTEGER | no | UTC ms; `updated_at >= created_at` |

Индексы:

- unique `uq_episode_audio_tracks_project_id` (`project_id`, `id`) — требуется для composite FK;
- `idx_episode_audio_tracks_episode` (`episode_id`);
- `idx_episode_audio_tracks_asset` (`asset_id`).

Длительность дорожки не хранится: она принадлежит ассету и читается из измеренной длительности файла (`assets.metadata_json.media.durationMs`). Второй источник правды о длине аудио не появляется.

`ON DELETE NO ACTION` на ассете запрещает удалить используемый материал молча: удаление ассета выполняется через карантин, а preflight отказывает с `DELETE_TARGET_IN_USE`. Дорожка — часть монтажа, а не каталог: её можно удалить (в отличие от локации или сценария, которые архивируются). Заглушённая дорожка остаётся в таймлайне и не попадает в сборку.

### 4.32. `generation_models`

Реестр моделей локальной генерации изображений с лицензионной цепочкой. Устройство повторяет `voice_models` (§4.18): модель — не «файл в папке ComfyUI», а запись, которую пользователь подтвердил и которой разрешил пользоваться (ADR-065).

| Колонка | Тип | Null | Правило |
|---|---|---:|---|
| `id` | TEXT | no | PK, UUID |
| `project_id` | TEXT | yes | NULL = глобальная модель (scope приложения); иначе FK → `projects.id`, `ON DELETE SET NULL` |
| `name` | TEXT | no | 1–120 символов; приводится к lowercase при записи, поэтому уникальность регистронезависима по построению |
| `provider` | TEXT | no | `comfyui` — единственный локальный провайдер |
| `version` | TEXT | no | версия модели, 1–60 символов |
| `model_file_name` | TEXT | no | имя файла чекпойнта без пути; ищется в `models/checkpoints` каталога установки ComfyUI |
| `license_id` | TEXT | no | идентификатор лицензии, например `creativeml-openrail-m` |
| `license_summary` | TEXT | no | краткое содержание лицензии, понятное без внешнего источника |
| `source_url` | TEXT | no | источник модели: страница карточки модели или репозиторий |
| `commercial_use_status` | TEXT | no | `approved`, `review_required`, `not_allowed` |
| `status` | TEXT | no | `draft`, `approved`, `archived` |
| `created_at` | INTEGER | no | UTC ms |
| `updated_at` | INTEGER | no | UTC ms; `updated_at >= created_at` |

Индексы:

- unique `uq_generation_models_global_identity` (`provider`, `name`, `version`) — `WHERE project_id IS NULL`;
- unique `uq_generation_models_project_identity` (`project_id`, `name`, `version`) — `WHERE project_id IS NOT NULL`;
- `idx_generation_models_status` (`status`);
- `idx_generation_models_commercial_use` (`commercial_use_status`).

Два partial unique index — по той же причине, что у `voice_models`: в SQLite unique index не запрещает несколько строк с `NULL` в `project_id`, а глобальные и проектные модели требуют разных правил уникальности (ADR-036).

Лицензионный gate: генерация разрешена только при `status = 'approved'` и `commercial_use_status = 'approved'`. Иначе — `GENERATION_MODEL_NOT_APPROVED` или `GENERATION_MODEL_LICENSE_RESTRICTED` (HTTP 422). Лицензионная сводка копируется в метаданные каждого сгенерированного материала: у картинки должен быть тот же вопрос «можно ли это использовать», что и у голоса.

Абсолютные пути к весам и каталог установки ComfyUI в БД не хранятся: каталог задаётся пользователем в `app_settings.tool_paths` (`comfyui_root`), адрес сервера — в `comfyui_endpoint`. Обе настройки обязаны указывать на локальную машину.

Таблица не хранит результаты генерации: результат — обычный ассет категории `backgrounds` или `props` в `assets`, а его происхождение (модель, промпт, seed, лицензия) лежит в `assets.metadata_json`. Канонические материалы персонажа через эту таблицу не создаются: для них остаётся Canonical Workflow (§4.4, §4.5).

### 4.33. `video_models`

Реестр наборов файлов локального видеодвижка Wan 2.2 TI2V-5B (SPEC-012). Устройство повторяет `generation_models` (§4.32), но с одним существенным отличием: набор состоит из трёх файлов, и у каждого зафиксированы размер и SHA-256.

Причина в проверке целостности: ComfyUI видит файл в каталоге модели сразу после начала записи, принимает его в очередь и падает уже на середине генерации. Списки ComfyUI не являются доказательством готовности, поэтому готовность считает сама студия — сверкой размера и хеша.

| Колонка | Тип | Null | Правило |
|---|---|---:|---|
| `id` | TEXT | no | PK, UUID |
| `project_id` | TEXT | yes | NULL = глобальная видеомодель (scope приложения); иначе FK → `projects.id`, `ON DELETE SET NULL` |
| `name` | TEXT | no | 1–120 символов; приводится к lowercase при записи |
| `provider` | TEXT | no | `comfyui` — единственный локальный провайдер |
| `version` | TEXT | no | версия набора, 1–60 символов |
| `diffusion_model_file_name` | TEXT | no | имя файла модели диффузии без пути; ищется в `models/diffusion_models` |
| `diffusion_model_size_bytes` | INTEGER | no | ожидаемый размер файла, байты; `> 0` |
| `diffusion_model_sha256` | TEXT | no | ожидаемый SHA-256 файла; 64 hex-символа |
| `text_encoder_file_name` | TEXT | no | имя файла текстового энкодера без пути; ищется в `models/text_encoders` |
| `text_encoder_size_bytes` | INTEGER | no | ожидаемый размер файла, байты; `> 0` |
| `text_encoder_sha256` | TEXT | no | ожидаемый SHA-256 файла; 64 hex-символа |
| `vae_file_name` | TEXT | no | имя файла VAE без пути; ищется в `models/vae` |
| `vae_size_bytes` | INTEGER | no | ожидаемый размер файла, байты; `> 0` |
| `vae_sha256` | TEXT | no | ожидаемый SHA-256 файла; 64 hex-символа |
| `license_id` | TEXT | no | идентификатор лицензии, например `apache-2.0` |
| `license_summary` | TEXT | no | краткое содержание лицензии, понятное без внешнего источника |
| `source_url` | TEXT | no | источник набора: страница карточки модели или репозиторий |
| `commercial_use_status` | TEXT | no | `approved`, `review_required`, `not_allowed` |
| `status` | TEXT | no | `draft`, `approved`, `archived` |
| `created_at` | INTEGER | no | UTC ms |
| `updated_at` | INTEGER | no | UTC ms; `updated_at >= created_at` |

Индексы:

- unique `uq_video_models_global_identity` (`provider`, `name`, `version`) — `WHERE project_id IS NULL`;
- unique `uq_video_models_project_identity` (`project_id`, `name`, `version`) — `WHERE project_id IS NOT NULL`;
- `idx_video_models_status` (`status`);
- `idx_video_models_commercial_use` (`commercial_use_status`).

Два partial unique index устроены так же, как у `generation_models` (§4.32) и `voice_models` (§4.18): в SQLite unique index не запрещает несколько строк с `NULL` в `project_id`, а глобальные и проектные модели требуют разных правил уникальности (ADR-036).

Лицензионный gate совпадает с остальными реестрами: генерация разрешена только при `status = 'approved'` и `commercial_use_status = 'approved'`, иначе `VIDEO_MODEL_NOT_APPROVED` или `VIDEO_MODEL_LICENSE_RESTRICTED` (HTTP 422). Лицензионная сводка копируется в метаданные каждого варианта.

Абсолютные пути к весам и каталог установки ComfyUI в БД не хранятся: каталог задаётся пользователем в `app_settings.tool_paths` (`comfyui_root`), адрес сервера — в `comfyui_endpoint`. Обе настройки обязаны указывать на локальную машину.

### 4.34. `video_variants`

Клип, полученный одной попыткой генерации видео. Вариант помнит модель, режим, профиль, промпт, seed и решение пользователя, поэтому по нему можно понять, как именно получен конкретный клип, не читая журнал задачи.

| Колонка | Тип | Null | Правило |
|---|---|---:|---|
| `id` | TEXT | no | PK, UUID |
| `project_id` | TEXT | no | scope key; FK → `projects.id`, `ON DELETE NO ACTION` |
| `scene_id` | TEXT | no | composite FK (`project_id`, `scene_id`) → `scenes(project_id, id)`, `ON DELETE NO ACTION` |
| `job_id` | TEXT | no | FK → `jobs.id`, `ON DELETE NO ACTION`; один вариант на задачу |
| `model_id` | TEXT | no | FK → `video_models.id`, `ON DELETE RESTRICT` |
| `mode` | TEXT | no | `i2v` — по ключевому кадру, `t2v` — по текстовому описанию |
| `profile` | TEXT | no | `draft`, `production`, `custom` — профиль параметров, зафиксированный в снимке задачи |
| `prompt` | TEXT | no | текстовое описание, по которому построен клип |
| `negative_prompt` | TEXT | no | текст, от которого клип отстраивается; может быть пустым |
| `width` | INTEGER | no | ширина кадра, пиксели; `> 0` |
| `height` | INTEGER | no | высота кадра, пиксели; `> 0` |
| `length` | INTEGER | no | число кадров в клипе; `> 0` |
| `fps` | INTEGER | no | кадров в секунду; `> 0` |
| `duration_ms` | INTEGER | no | длительность клипа, мс; `> 0` |
| `seed` | INTEGER | no | seed генерации; `>= 0` |
| `steps` | INTEGER | no | шагов сэмплирования; `> 0` |
| `cfg` | REAL | no | guidance scale; 0…30 |
| `decision` | TEXT | no | `pending`, `accepted`, `rejected` — решение пользователя |
| `asset_id` | TEXT | yes | NULL = материал ещё не зарегистрирован в каталоге; иначе FK → `assets.id`, `ON DELETE SET NULL` |
| `created_at` | INTEGER | no | UTC ms |
| `updated_at` | INTEGER | no | UTC ms; `updated_at >= created_at` |

Индексы:

- unique `uq_video_variants_job` (`job_id`) — один вариант на задачу: повторная попытка создаёт новую задачу и новый вариант;
- `idx_video_variants_scene_created` (`scene_id`, `created_at`) — выборка вариантов сцены в порядке появления;
- `idx_video_variants_decision` (`decision`);
- `idx_video_variants_model` (`model_id`).

Вариант создаётся вместе с задачей и переживает её: неудачный прогон — тоже результат, о котором нужно помнить, поэтому удаление задачи не удаляет вариант, а блокируется (`ON DELETE NO ACTION`). Решение (`accepted`/`rejected`) принадлежит пользователю: автоматическая приёмка означалала бы, что студия сама решает, годится ли кадр.

Материал варианта — обычный ассет категории `animations` в `assets`; его появление означает, что файл опубликован и проверен. Пока публикация не завершена, `asset_id` остаётся `NULL`, и вариант виден как неготовый.

## 5. Политика удаления

| Удаляемая сущность | Связанные записи | Поведение |
|---|---|---|
| Project Bible | нет | cascade вместе с project |
| Production Settings | нет | cascade вместе с project |
| Output Profile | render job snapshot'ы | удаление не влияет на snapshot'ы; профиль `master` удалить нельзя |
| Character | scenes, canonical assets, production profile | canonical assets блокируют удаление; scene link удаляется только вместе со scene; производственный профиль удаляется каскадом вместе с персонажем |
| Episode | scenes, scene links, jobs, audio tracks | cascade; `UPDATE jobs SET episode_id = NULL` выполняется до delete; обычные assets получают `episode_id = NULL`; блокируется при queued/running jobs |
| Scene | scene links, canonical references, jobs, transitions | cascade по links, references и переходам; `UPDATE jobs SET scene_id = NULL` выполняется до delete; блокируется при queued/running jobs (ADR-039) |
| Ordinary Asset | scene links, audio tracks | `RESTRICT`, пока используется сценой или аудиодорожкой; удаление файла — через quarantine с построчным манифестом (ADR-037, ADR-042) |
| Canonical Asset | versions | `RESTRICT`; удаление запрещено |
| Canonical Version | assets projection | `RESTRICT`; trigger дополнительно запрещает delete |
| Character Production Profile | versions | cascade вместе с персонажем; версии удаляются каскадом из профиля |
| Character Production Profile Version | scene references | `RESTRICT`, пока версия привязана к сцене: сначала снимается привязка |
| Video Model | video variants | `RESTRICT`: вариант помнит, какой моделью построен, поэтому модель удаляется только вместе со всеми вариантами; сам файл модели лежит вне студии и удалением проекта не затрагивается |
| Video Variant | task, scene, material | `NO ACTION`: вариант помнит модель, промпт, seed и решение пользователя, поэтому удаление задачи или сцены блокируется, пока вариант жив |
| Job | logs | cascade |
| Voice Model | MODEL_CARD asset | `RESTRICT` на asset с MODEL_CARD; удаление заменяется архивированием |
| Generation Model | материалы, созданные по модели | удаление заменяется архивированием: лицензионная цепочка переживает результат |
| Project | почти всё | в Foundation archive-only, чтобы не потерять canonical history |
| Quarantine payload | manifest entries | восстановление возможно до физического удаления; после удаления остаётся только запись в `audit_logs` с digest манифеста (ADR-042, ADR-046) |

Архивирование сохраняет записи и меняет status. Оно является предпочтительным способом исключить проект или эпизод из активной работы. Физическое удаление проекта в Foundation не реализуется.

### 5.1. Политика удаления сцены (ADR-039)

| Ситуация | Результат |
|---|---|
| Есть `queued` или `running` job со ссылкой на сцену | удаление запрещено, `SCENE_DELETE_BLOCKED` (HTTP 409), в `details` — `blockingJobIds` |
| Есть `completed`, `failed`, `cancelled` job | удаление разрешено; job сохраняются, `scene_id` обнуляется, результаты и audit не теряются |
| Scene link на asset | link удаляется cascade вместе со сценой; сам asset остаётся в библиотеке |
| Scene link на character | link удаляется cascade; character и его canonical materials не затрагиваются |
| Character profile reference | reference-row удаляется cascade; профиль, версии и файлы частей сохраняются |
| Canonical reference | reference-row удаляется cascade; canonical version и canonical file сохраняются |
| Render output | файл результата не удаляется; каталог сцены переносится в quarantine, а не стирается |

Порядок удаления сцены в одной транзакции: `UPDATE jobs SET scene_id = NULL WHERE scene_id = ?` → `DELETE FROM scenes` (cascade удаляет links и references) → insert `audit_logs` с `entity_type = 'scene'`, `action = 'scene.deleted'`.

Ошибка `SCENE_DELETE_BLOCKED` возвращается до начала транзакции, поэтому блокирующее состояние не меняется частично.

### 5.2. Политика архивирования проекта (ADR-038)

Определена в разделе 4.1. Ключевое правило: архивный проект не может изменяться фоновыми операциями. Queued jobs отменяются в транзакции архивирования, running jobs блокируют архивирование, новые jobs для архивного проекта не создаются.

## 6. Транзакционные инварианты

### 6.1. Создание проекта

Одна SQLite transaction:

1. insert `projects`;
2. insert `project_bible`;
3. insert `production_settings`;
4. insert `output_profiles` — две строки из `DEFAULT_OUTPUT_PROFILES`: `role = 'master'` (Master 16:9) и `role = 'adapted'` (Adapted 9:16); растр master-профиля равен `production_settings.master_width`/`master_height`;
5. insert `audit_logs`.

Создание каталогов выполняется до commit. При ошибке commit удаляется созданный пустой каталог.

### 6.2. Импорт обычного ассета

1. Проверка duplicate выполняется внутри write transaction.
2. Файл уже атомарно перемещён в final path.
3. Insert `assets` и insert `audit_logs` выполняются одной transaction.
4. При ошибке transaction файл удаляется.

Импорт потоковый: содержимое файла не попадает в память целиком. До записи проверяются настраиваемые лимиты (`max_file_bytes`, `max_batch_bytes`), свободное место, MIME type, расширение и magic bytes; во время записи контролируется фактический размер и вычисляется SHA-256 по потоку. Прерывание потока или превышение лимита удаляет temp-файл и не создаёт metadata.

### 6.3. Импорт canonical version

1. Проверка `canonical_assets` и character.
2. Создаётся новая version row со статусом `draft`.
3. Создаётся canonical projection row в `assets`.
4. Обе записи и audit log сохраняются одной transaction.
5. При добавлении canonical reference в сцену фиксируется immutable version ID; последующий approval другой version не изменяет link автоматически.

### 6.4. Approval canonical version (ADR-029)

Одна SQLite transaction. Порядок операций обязателен: partial unique index `uq_canonical_one_approved` проверяется SQLite немедленно после каждого `UPDATE`, поэтому утверждать новую версию до архивирования прежней нельзя — транзакция была бы отклонена.

Шаги:

1. **Принадлежность.** Проверяется, что `canonical_asset_versions.canonical_asset_id` совпадает с `canonicalAssetId` из запроса. Несовпадение — `CANONICAL_VERSION_NOT_FOUND` (HTTP 404), изменений нет.
2. **Допустимый исходный статус.** Проверяется, что статус версии — `draft` или `pending_approval`. Повторный approval уже утверждённой версии — `CANONICAL_VERSION_ALREADY_APPROVED` (HTTP 409). Версия в статусе `archived` — `CANONICAL_VERSION_NOT_APPROVABLE` (HTTP 409). Все проверки выполняются до любых `UPDATE`.
3. **Checksum файла.** Файл версии перечитывается и пересчитывается SHA-256 до завершения транзакции; результат обязан совпасть с `checksum_sha256`. Несовпадение — `CANONICAL_CHECKSUM_MISMATCH` (HTTP 409), транзакция не фиксируется. Отсутствующий файл — `CANONICAL_FILE_MISSING` (HTTP 409).
4. **Архивирование прежней approved version.** Если у canonical asset есть approved version — она переводится в `archived` с проставлением `archived_at`. Если approved version нет, шаг пропускается: это первое утверждение сущности, канал entity начинается с `draft`/`pending_approval`.
5. **Утверждение новой version.** Новая версия переводится в `approved` с проставлением `approved_at`. Partial unique index на этом шаге проходит: у asset остаётся ровно одна approved version.
6. **Обновление статуса `canonical_assets`.** Выполняется автоматически триггером `trg_canonical_version_approved_sets_entity_status` в рамках той же транзакции; приложение не пишет поле вручную, поэтому у entity и её версий нет двух источников истины.
7. **Audit logs.** В той же транзакции записываются: `canonical.version.approved` (entity `canonical_asset_version`), `canonical.version.archived` (если была прежняя approved version), `canonical_asset.status_changed` (entity `canonical_asset`).
8. **Commit.** Только после всех шагов.

Любая ошибка на любом шаге приводит к `ROLLBACK`. Частичного состояния не фиксируется: прежняя approved version остаётся approved, её `archived_at` не выставлен, audit logs не записаны.

Возврат к прежней версии выполняется отдельной операцией `restore`: версия в статусе `archived` переводится в `approved` только если другой approved version не существует; иначе сервис возвращает `CANONICAL_VERSION_SUPERSEDED` (HTTP 409), не меняя состояние.

Проверка порядка операций подтверждена исполняемой проверкой в in-memory SQLite: старый порядок (approve → archive) отклоняется с `UNIQUE constraint failed`, новый порядок проходит, а rollback возвращает прежнюю approved version.

### 6.5. Безопасное удаление содержимого (ADR-037, ADR-042)

Filesystem и SQLite не имеют общей атомарной транзакции, поэтому удаление разбито на фазы с журналом `deletion_operations` и построчным манифестом `deletion_manifest_entries`.

```text
Preflight → транзакция 1 (prepared + манифест) → перемещение файлов (moving)
          → транзакция 2 (metadata_deleted) → срок хранения карантина
          → восстановление (restored) ИЛИ очистка (deleting → completed)
```

1. **Preflight.** Проверяются все ссылки на сущность (`scene_assets`, `scene_canonical_references`, `scene_characters`), активные jobs и использование файлов другими сущностями. Canonical projection удаляется обычным workflow нельзя — `CANONICAL_DELETE_FORBIDDEN` (HTTP 409). Если хотя бы один файл в удаляемом дереве указан в `stored_path` другой живой сущности, удаление отклоняется: `409 DELETE_TARGET_IN_USE` со списком конфликтующих entity id. Если в дерево попал канонический файл, удаление отклоняется: canonical storage не входит в deletable roots. Корень удаляемого содержимого обязан входить в allowlist deletable roots (§4.20.2); корень вне allowlist — `409 DELETE_ROOT_NOT_ALLOWED`.
2. **Построение манифеста.** Содержимое обходится детерминированно (сортировка по относительному пути), для каждого файла вычисляются индивидуальный SHA-256 и размер. В манифест попадают только файлы, принадлежащие удаляемой сущности. Каталоги в манифест не входят. Обход выполняется по `lstat`, symlink/reparse point не следуются и в манифест не попадают; пути канонизируются по правилам §4.22.1. Значения `manifest_entry_count` и `total_bytes` вычисляются по манифесту и не задаются вручную.
3. **Проверка места.** Свободное место в storage root должно быть не меньше суммарного размера манифеста плюс запас. Недостаток места — `409 INSUFFICIENT_SPACE_FOR_QUARANTINE`; операция не создаётся, metadata не меняется.
4. **Транзакция 1.** Insert в `deletion_operations` со `state = 'prepared'`, `scope`, `root_path`, `quarantine_root_path`, `manifest_entry_count`, `total_bytes`; insert строк манифеста со `move_state = 'pending'`; audit `deletion.prepared`. Commit.
5. **Перемещение в карантин.** Каждая строка манифеста перемещается отдельно: rename вычисленного пути `root_path + '/' + relative_path` → `quarantine_root_path + '/' + relative_path` в пределах одного тома, затем `move_state = 'moved'` и `moved_at`. Перед rename проверяется, что ни один компонент пути не является symlink/reparse point (no-follow). Операция переходит в `state = 'moving'`. Каталог-источник не удаляется, пока перемещены не все записи манифеста. Байты не уничтожаются ни на одном шаге.
6. **Частичный сбой перемещения.** Если отдельный rename не удался, его запись получает `move_state = 'failed'`, операция остаётся в `moving`, в `audit_logs` пишется код `QUARANTINE_MOVE_FAILED` с относительным путём файла. Уже перемещённые файлы остаются в карантине, остальные — на прежнем месте. Никакая часть операции не откатывается молча: повторный recovery продолжает с места сбоя.
7. **Проверка целостности.** Для каждой перемещённой записи checksum пересчитывается по файлу в карантине и сверяется с манифестом. Совпадение — `move_state = 'verified'`, `verified_at` выставляется. Несовпадение — `move_state = 'failed'`, код `DESTINATION_CHECKSUM_MISMATCH`; файл **не удаляется**, но и не остаётся в карантине навсегда: он возвращается на исходное место откатом перемещения, иначе metadata сущности продолжала бы ссылаться на несуществующий файл. Операция переходит в `aborted` с `error_code = 'DESTINATION_CHECKSUM_MISMATCH'` и не переходит в `metadata_deleted`.
8. **Транзакция 2.** В одной транзакции удаляются строки сущности и её связей, пишется `audit_logs` с `action = '<entity>.deleted'` и деталями манифеста, операция переводится в `state = 'metadata_deleted'`, `restore_payload_json` заполняется снимком удалённых строк. Commit. При ошибке транзакции файлы остаются в карантине, операция остаётся в `moving` — startup-recovery её завершит.
9. **Срок хранения.** Операция в состоянии `metadata_deleted` ждёт истечения срока хранения карантина (ADR-046). В течение этого срока доступно восстановление (раздел 6.11). Физическое удаление выполняется cleanup-задачей по истечении срока либо по явной команде пользователя.
10. **Очистка.** Операция переводится в `state = 'deleting'`; файлы удаляются по одному, `move_state = 'deleted'`. После удаления всех записей — транзакция: `state = 'completed'`, удаление строки операции (манифест удаляется cascade), audit `deletion.completed`. След остаётся в `audit_logs`.
11. **Startup-recovery.** Для каждой незавершённой операции выполняется идемпотентное продолжение:

| Состояние при старте | Содержимое | Действие |
|---|---|---|
| `prepared` | манифест записан, ничего не перемещено | перемещение → фазы 7–8 |
| `prepared`/`moving` | часть файлов уже в карантине | докатировать `moved` для файлов, уже лежащих в карантине; продолжить перемещение остальных |
| `moving` | все файлы в карантине | фазы 7–8 |
| `moving` | файл отсутствует и в `original_path`, и в `quarantine_path` | `move_state = 'missing'`, код `FILE_ALREADY_MISSING`; операция переводится в `aborted`, metadata сущности сохраняется |
| `moving` | запись в состоянии `failed` с неповторяемой ошибкой | операция переводится в `aborted` с `error_code`; уже перемещённые файлы откатываются на исходные места (§4.22.2) |
| `moving` | запись в состоянии `failed` с повторяемой ошибкой перемещения | повтор перемещения выполняется ограниченное число раз; при исчерпании — `aborted` |
| `aborted` | откат уже выполнен, строка операции удалена | операция отсутствует; след остаётся в `audit_logs` |
| `aborted` | откат не смог вернуть файл: содержимое осталось в карантине | операция сохраняется в состоянии `aborted` с `error_code`; содержимое ждёт явной команды пользователя (ADR-053) |
| `metadata_deleted` | файлы в карантине | ожидание срока хранения; очистка — по retention policy |
| `restoring` | часть файлов возвращена | продолжить возврат остальных и восстановить metadata |
| `deleting` | часть файлов удалена | удалить остальные, перевести в `completed` |

Повторный запуск recovery на уже обработанной операции ничего не меняет: операция идемпотентна.

Исходный каталог удаляется только тогда, когда все записи манифеста перемещены **и каталог пуст**. Если после построения манифеста в каталоге появился посторонний файл, он не перемещается и не удаляется никогда, каталог остаётся на месте, а операция завершает перемещение и переходит в `metadata_deleted`; факт непустого каталога фиксируется в `audit_logs` как `DELETE_SOURCE_NOT_EMPTY` и попадает в diagnostics. Пустой каталог удаляется на этом же шаге.

Поведение при аварии:

| Авария | Состояние после старта |
|---|---|
| до commit фазы 1 | операции нет, файлы на месте, ничего не удалено |
| после commit фазы 1, до перемещения | операция `prepared`, файлы на месте → recovery перемещает их |
| в середине перемещения | операция `moving`, часть файлов в карантине, часть на месте → recovery продолжает |
| после перемещения, до commit фазы 2 | операция `moving`, все файлы в карантине → recovery удаляет metadata |
| после commit фазы 2, до очистки | операция `metadata_deleted`, файлы в карантине → ожидание retention |
| в середине очистки | операция `deleting`, часть файлов удалена → recovery удаляет остальные |
| после физического удаления, до commit фазы очистки | операция `deleting`, файлов нет → recovery переводит в `completed` |

Незаметные orphan-файлы исключаются: startup-диагностика сравнивает содержимое `storage/assets` и `storage/projects` с метаданными и сообщает о файлах без владельца. Файлы старше 24 часов переносятся в карантин через ту же операцию удаления, а не удаляются сразу.

Владелец файла определяется по метаданным: у файла ассета это строка `assets` с совпадающим `stored_path`, у файла сцены или эпизода — сама строка `scenes` или `episodes`, которой принадлежит каталог. Файл без владельца не имеет metadata, поэтому операция создаётся с маркером `orphan` в `restore_payload_json`: обработчик сущности не вызывается, а возврат из карантина возвращает только байты на исходное место. Проверяются только корни из allowlist удаления: `storage/assets/**`, `storage/projects/<project-id>/scenes/**` и `storage/projects/<project-id>/episodes/**`; `storage/renders`, temp-каталоги и каталоги проекта `canonical` и `manifests` в проверку не входят, потому что перенос файла оттуда не имеет разрешённого корня.

Canonical assets и их файлы в этот workflow не попадают: канонические файлы удаляются только при отдельном подтверждаемом privileged workflow.

### 6.6. Архивирование проекта (ADR-038)

Одна SQLite transaction:

1. Проверка вне транзакции: нет `running` job проекта — иначе `PROJECT_ARCHIVE_BLOCKED` (HTTP 409) до начала транзакции.
2. `UPDATE jobs SET status = 'cancelled', cancel_requested_at = ?, finished_at = ? WHERE project_id = ? AND status = 'queued'` — queued jobs отменяются.
3. `UPDATE projects SET status = 'archived', updated_at = ? WHERE id = ?`.
4. Insert `audit_logs`: `project.archived` и по одному `job.cancelled` с причиной `project_archived` для каждой отменённой задачи.
5. Commit.

Операция идемпотентна: повторный вызов на уже архивном проекте не меняет состояние и не создаёт новых audit записей об отмене.

### 6.7. Удаление сцены (ADR-039)

1. Проверка вне транзакции: нет `queued`/`running` job со ссылкой на сцену — иначе `SCENE_DELETE_BLOCKED` (HTTP 409) с `blockingJobIds`.
2. Транзакция: `UPDATE jobs SET scene_id = NULL WHERE scene_id = ?` → `DELETE FROM scenes` → insert `audit_logs` (`scene.deleted`) → commit.
3. Файлы каталога сцены переносятся в quarantine по workflow 6.5 — результаты завершённых render job не уничтожаются.

### 6.8. Привязка render job к Output Profile (ADR-032)

1. При постановке job профиль читается из `output_profiles` и его значения копируются в `jobs.input_json` как `outputProfileSnapshot` вместе с `outputProfileId` и `outputProfileRevision`.
2. Snapshot сохраняется в той же транзакции, что и insert job row, поэтому job не может существовать без зафиксированной конфигурации выхода.
3. Render worker получает snapshot из `jobs.input_json` и не читает `output_profiles` — изменение профиля после постановки job не влияет на job.
4. Изменение профиля увеличивает `revision` и пишет audit log, но не изменяет существующие snapshot'ы.

### 6.9. Публикация результата job'а и fencing (ADR-043, ADR-047)

Результат job'а публикует только backend. Worker не имеет write target вне собственного temp-каталога попытки и не может изменить ни `jobs`, ни `job_attempts`, ни `audit_logs`.

Fencing обязан защищать не только запись в БД, но и файловую систему. Последовательность «проверил токен → позже переименовал файл» недостаточна: между этими действиями попытка может перестать быть текущей, и устаревшая попытка перезапишет результат актуальной. Поэтому публикация разделена на две фазы: сначала атомарный захват права на публикацию в транзакции БД, затем файловые операции, затем фиксация результата.

#### 6.9.1. Фаза A — захват публикации (одна транзакция БД, до любой файловой операции)

1. Backend получает сообщение `completed` с `attemptId` и `fencingToken`.
2. Проверяется, что job существует (иначе публикация невозможна — `ATTEMPT_NOT_PUBLISHABLE`).
3. Проверяется, что `attemptId` совпадает с текущей попыткой job'а — попыткой с максимальным `seq` **в пределах этого job'а**.
4. Проверяется, что `fencingToken` совпадает с `seq` текущей попытки. Значение меньше текущего — устаревшее сообщение, отклоняется с кодом `STALE_ATTEMPT_REJECTED` в `job_logs`; значение больше текущего — `ATTEMPT_FENCING_VIOLATION`; состояние job'а не меняется.
5. Проверяется, что отмена не запрашивалась (`jobs.cancel_requested_at IS NULL` и `job_attempts.cancel_requested_at IS NULL`).
6. Проверяется, что у попытки `status = 'running'` (иначе `ATTEMPT_NOT_PUBLISHABLE`) и что у неё задан `temp_dir` (иначе `ATTEMPT_NOT_STARTED`).
7. Проверяется, что job находится в статусе `running` (иначе `ATTEMPT_NOT_PUBLISHABLE` — публикация в текущем состоянии job'а невозможна).
8. Проверяется, что все указанные результаты лежат внутри temp-каталога попытки (`job_attempts.temp_dir`) и путь не выходит за его пределы.
9. Проверяется, что SHA-256 каждого файла результата совпадает с указанным в сообщении.
10. Выполняются предметные проверки результата (формат, размер, magic bytes, длительность, проверка композиции для адаптированных профилей).
11. Backend вычисляет финальные пути результата по `job_id` и типу job. Worker финальный путь не задаёт и не может задать: в протоколе у worker'а нет ни финального пути, ни права его выбрать.
12. В `job_attempts.result_manifest_json` записывается durable-манифест публикации: для каждого результата — относительный путь внутри temp-каталога попытки, размер, SHA-256 и вычисленный финальный относительный путь. Манифест сохраняется **до** любого rename: после аварии backend'а именно он является источником истины для reconciliation.
13. Попытка переводится в состояние `publishing` условным обновлением:

```sql
UPDATE job_attempts
SET status = 'publishing', result_manifest_json = ?, updated_at = ?
WHERE id = ? AND status = 'running' AND cancel_requested_at IS NULL;
```

Commit. Если обновление изменило 0 строк, право на публикацию не получено: результат отклоняется с `ATTEMPT_NOT_PUBLISHABLE`, файлы не трогаются.

**Порядок проверок и коды отказа.** Проверки выполняются строго в указанном порядке, код отказа определяется первой неуспешной проверкой. Порядок закреплён намеренно:

- состояние попытки проверяется раньше состояния job'а, поэтому повторная доставка уже опубликованного `completed` отклоняется с `ATTEMPT_NOT_PUBLISHABLE` (попытка уже не в состоянии `running`), а не с кодом, зависящим от статуса job'а;
- внутри проверки попытки сначала проверяется её `status`, затем наличие `temp_dir`: уже завершённая попытка отклоняется как `ATTEMPT_NOT_PUBLISHABLE` независимо от наличия temp-каталога, а попытка в состоянии `running` без temp-каталога — как `ATTEMPT_NOT_STARTED`;
- проверка отмены идёт раньше проверок состояния, поэтому отменённый job всегда доходит до сценария отмены, а не остаётся в промежуточном состоянии;
- код `ATTEMPT_NOT_PUBLISHABLE` означает «публикация в текущем состоянии невозможна» и покрывает как состояние попытки, так и состояние job'а.

Правило закреплено тестами TC-14-10 (ровно один победитель захвата) и TC-14-16 (повторная доставка).

Пока попытка находится в состоянии `publishing`, новая попытка для этого job'а не выделяется и job не переочередивается. Это единственный способ закрыть окно между проверкой fencing token и перемещением файла: иначе устаревшая попытка успела бы переместить файл после того, как актуальная попытка уже начала публикацию.

#### 6.9.2. Фаза B — перемещение и фиксация (filesystem, затем транзакция БД)

14. Backend перемещает каждый файл из temp-каталога попытки в вычисленный финальный путь атомарным rename в пределах одного тома. Целевой путь не перезаписывает файл, созданный другой попыткой: несовпадение — `ATTEMPT_NOT_PUBLISHABLE`, файл не трогается.
15. В одной транзакции backend фиксирует `jobs.status = 'completed'`, `jobs.output_json`, `jobs.finished_at`, `job_attempts.status = 'succeeded'`, `job_attempts.finished_at` и пишет `job_logs`/audit. Commit.

Ни один шаг не выполняется «наполовину»: любая ошибка до шага 13 оставляет job в статусе `running`, а попытку — в статусе `running`, чтобы её можно было отменить или перезапустить.

Ошибка публикации никогда не выходит наружу как исключение (ADR-054): она становится исходом `error` и разрешается retry policy. Шаг 13 — граница: после него право на публикацию считается захваченным, поэтому попытка остаётся в `publishing`, job не переочередивается, а durable-манифест остаётся источником истины для startup-recovery.

#### 6.9.3. Сценарии отказа и восстановления

| Сценарий | Поведение |
|---|---|
| Отмена запрошена, worker прислал `completed` | сообщение отклоняется, job переводится в `cancelled`, результат worker'а не публикуется; файлы попытки удаляются |
| Позднее сообщение от worker'а предыдущей попытки | отклоняется по правилу 4 с `STALE_ATTEMPT_REJECTED`; состояние job'а не меняется |
| Сообщение с `fencingToken` больше текущего | `ATTEMPT_FENCING_VIOLATION`; состояние job'а не меняется |
| Повторная доставка того же `completed` | попытка уже не в состоянии `running` → `ATTEMPT_NOT_PUBLISHABLE`; состояние job'а не меняется, результат не публикуется повторно |
| Попытка без выделенного temp-каталога | `ATTEMPT_NOT_STARTED`; публикация не выполняется |
| Новая попытка выделяется в момент публикации старой | невозможно: пока попытка в `publishing`, новые попытки для job'а не выделяются; выделение новой попытки помечает старую `superseded` в той же транзакции |
| Backend упал между проверкой и публикацией (до шага 13) | job остаётся `running`, попытка остаётся `running`; после heartbeat timeout job переочередивается, выделяется новая попытка с новым `attemptId` и большим `seq`, temp-каталог старой попытки удаляется |
| Backend упал после захвата публикации, до перемещения | попытка в состоянии `publishing`, `result_manifest_json` заполнен; startup-recovery видит, что финальные файлы ещё не созданы, и доводит публикацию по сохранённому манифесту |
| Backend упал после перемещения, до commit | startup-recovery сверяет SHA-256 каждого финального файла с checksum из `job_attempts.result_manifest_json`; при совпадении job завершается идемпотентно, при несовпадении файл переносится в карантин, а job переочередивается |
| Worker упал после записи в свой temp-каталог | temp-каталог попытки удаляется при переочередивании; публикации не происходит |
| Повторный запуск той же попытки | попытка с уже завершённым `status` не принимает новых сообщений |
| Технический сбой публикации до шага 13 (БД, ФС, неожиданное исключение) | публикация не выбрасывает исключение наружу: она возвращает исход `error` с кодом `INTERNAL_ERROR` (ADR-054); job и попытка остаются в `running`, в `job_logs` пишется запись уровня `error`; backend продолжает работать, задача разрешается retry policy — переочередивание при свободных попытках либо `failed` с `RETRY_LIMIT_EXCEEDED` |
| Технический сбой публикации после шага 13 | попытка остаётся в `publishing` с заполненным `result_manifest_json`, job остаётся в `running`; новая попытка не выделяется, temp-каталог не удаляется; публикацию доводит startup-recovery по сохранённому манифесту |

Изоляция попыток: каждая попытка получает собственный каталог `storage/temp/jobs/<job-id>/attempt-<attempt-number>-<attempt-id>/`. Каталог удаляется при завершении, отмене или признании попытки устаревшей; повторная попытка никогда не переиспользует файлы предыдущей.

### 6.10. Master-формат и адаптация кадра (ADR-044)

В Foundation существует ровно один master-формат — `16:9`. Он закреплён в `production_settings` (`master_width = 1920`, `master_height = 1080`, `master_aspect_ratio = '16:9'`) и не настраивается пользователем.

Правила:

1. Значения master-холста записываются только при создании проекта и не изменяются. Попытка изменить `master_width`, `master_height` или `master_aspect_ratio` отклоняется с `409 MASTER_FORMAT_IMMUTABLE`.
2. `master_aspect_ratio` вне `16:9` отклоняется с `409 MASTER_ASPECT_RATIO_NOT_ALLOWED`. Значение `9:16` не может быть назначено master'ом ни через API, ни через seed, ни через импорт проекта.
3. Профиль с ролью `master` обязан иметь `aspect_ratio = '16:9'` и растр, совпадающий с `production_settings.master_*`; нарушение — `409 OUTPUT_PROFILE_ASPECT_MISMATCH`.
4. Профиль с ролью `adapted` обязан иметь `aspect_ratio = '9:16'`; нарушение — та же ошибка `409 OUTPUT_PROFILE_ASPECT_MISMATCH`.
5. Система произвольных master-форматов не проектируется. Любой другой master-формат (4:3, 1:1, 21:9, произвольное разрешение) — отдельное архитектурное решение с отдельным ADR.
6. `role` профиля задаётся allowlist `master`/`adapted`; иные роли — отдельное решение.

Адаптация вертикального кадра строится из master-кадра 16:9 и не является вторым master'ом:

| Политика | Поведение |
|---|---|
| `fit_center_safe_area` (по умолчанию) | master-кадр масштабируется по ширине и центрируется по вертикали; ключевые объекты остаются видны целиком, вертикальные поля заполняются фоном сцены |
| `crop_center` | кадр обрезается по горизонтали; применяется только если bounding box'ы ключевых объектов остаются внутри safe area |
| `letterbox` | добавляются верхняя и нижняя полосы; содержимое не обрезается |

Проверка композиции выполняется перед публикацией результата адаптированного профиля и состоит из:

1. **Safe area.** Все ключевые объекты сцены (персонажи, реквизит, текстовые элементы) должны целиком попадать в safe area целевого профиля. Выход за границу — ошибка проверки `ADAPTATION_CHECK_FAILED`, job переходит в `failed`.
2. **Читаемость.** Субтитры и текстовые элементы не должны пересекать границу safe area субтитров; минимальная высота текста в пикселях задаётся профилем и проверяется по выходному кадру.
3. **Заполнение кадра.** Доля площади кадра, занятой содержимым сцены, не должна быть ниже порога, заданного профилем; «пустой» вертикальный кадр считается ошибкой адаптации, а не допустимым результатом.
4. **Детерминированность.** Результат проверки и использованная политика записываются в render manifest, поэтому адаптация воспроизводима.

Проверка выполняется backend'ом до публикации результата, по тем же правилам fencing (раздел 6.9): worker не может отметить адаптацию как успешную в обход проверки.

### 6.11. Lifecycle карантина (ADR-046)

Карантин — не «корзина», а буфер с восстановлением. Полный жизненный цикл:

```text
перемещение → хранение → восстановление (до физического удаления) → физическое удаление
```

| Фаза | Что происходит | Что хранится в БД |
|---|---|---|
| Перемещение | файлы манифеста переносятся в `storage/quarantine/<operation-id>/` | `deletion_operations` в состоянии `prepared`/`moving`, записи манифеста |
| Хранение | ожидание истечения срока хранения | операция в состоянии `metadata_deleted`, `restore_payload_json` |
| Восстановление | файлы возвращаются на исходные места, metadata восстанавливается из снимка | операция в состоянии `restoring` → `restored` |
| Физическое удаление | файлы удаляются из карантина | операция в состоянии `deleting` → `completed`, строка операции удаляется |

Снимок `restore_payload_json` хранит metadata удалённой сущности. Для операции над файлом без владельца (orphan) снимка нет: вместо него записывается маркер `{"orphan": true}`, по которому обработчик сущности не вызывается ни при recovery, ни при восстановлении.

Срок хранения. Значение срока **не назначается в этом документе**: оно требует подтверждения владельца (ADR-046, раздел 48). Механизм при этом фиксирован: срок хранится в `app_settings.quarantine_policy` (`retention_days`, `quota_bytes`) и не зашит в код. Пока политика не задана, автоматическая очистка не выполняется, а UI показывает предупреждение о неограниченном росте карантина. Варианты значения и их обоснование приведены в разделе 59.

Кто и когда запускает очистку:

1. Очистку запускает backend — тот же процесс, который владеет БД и filesystem. Отдельный daemon не создаётся.
2. Очистка выполняется при старте backend и затем по расписанию с интервалом, заданным в `app_settings.quarantine_policy.cleanup_interval_minutes` (по умолчанию 360).
3. Ручная очистка доступна пользователю отдельной командой с подтверждением; ручная команда может удалить payload раньше срока хранения.
4. Очистка обрабатывает только операции в состоянии `metadata_deleted`, у которых `updated_at` старше срока хранения. Операции в состояниях `prepared`, `moving`, `restoring`, `deleting` не очищаются — они восстанавливаются.

Восстановление не перезаписывает существующий файл (ADR-048). Перед возвратом каждого файла проверяется, что по его `original_path` ничего нет. Если файл уже существует (например, пользователь импортировал его заново), восстановление отклоняется с `409 QUARANTINE_RESTORE_TARGET_EXISTS` и перечисляет конфликтующие пути; существующий файл не перезаписывается и не удаляется. Вариант «восстановить под другим именем» остаётся открытым продуктовым решением (владелец проекта).

Проверка целостности перед восстановлением (ADR-048). Для каждого файла карантина пересчитывается SHA-256 и сверяется с `checksum_sha256` манифеста. Несовпадение — `409 QUARANTINE_CHECKSUM_MISMATCH`: файл не возвращается, операция остаётся в состоянии `restoring` с заполненным `error_code`, а пользователь получает указание на повреждённый payload.

Предикат «payload частично удалён» (ADR-048). Операция невосстановима тогда и только тогда, когда хотя бы одна запись манифеста находится в состоянии `move_state = 'deleted'`. В этом случае восстановление возвращает `409 QUARANTINE_RESTORE_IMPOSSIBLE`.

Гонка очистки и восстановления. Обе операции проходят через единственного владельца write connection, а переход состояния выполняется условным `UPDATE`:

```sql
UPDATE deletion_operations SET state = 'deleting', updated_at = ?
WHERE id = ? AND state = 'metadata_deleted';

UPDATE deletion_operations SET state = 'restoring', updated_at = ?
WHERE id = ? AND state = 'metadata_deleted';
```

Ровно один из двух запросов изменяет строку. Проигравший получает `409 QUARANTINE_STATE_CHANGED` и не изменяет файлы. Восстановление всегда выигрывает у очистки, если запрос восстановления поступил раньше: это следствие единственного writer'а и условного `UPDATE`, а не приоритета по времени.

Нехватка диска. Если свободного места не хватает, чтобы принять payload в карантин, удаление отклоняется на preflight: `409 INSUFFICIENT_SPACE_FOR_QUARANTINE`. Карантин не освобождает место самостоятельно — автоудаление чужого payload нарушило бы гарантию восстановления. Вместо этого пользователь освобождает место или запускает ручную очистку. Ошибки записи в карантин фиксируются с кодом `QUARANTINE_WRITE_FAILED`.

Сбой во время физического удаления. Файлы удаляются по одному, состояние каждого фиксируется в манифесте (`move_state = 'deleted'`). Ошибка оставляет операцию в состоянии `deleting` с заполненным `error_code`; startup-recovery повторяет удаление оставшихся файлов с ограниченным числом попыток. Если попытки исчерпаны, операция остаётся в `deleting`, ошибка показывается в diagnostics, и данные не считаются удалёнными. Частично удалённый payload **не восстанавливается**: операция помечается как невосстановимая, и восстановление возвращает `409 QUARANTINE_RESTORE_IMPOSSIBLE`.

Что сохраняется в `audit_logs` после удаления строки `deletion_operations`. Запись операции и её манифест удаляются, но в `audit_logs` остаётся неизменяемая запись со следующими полями:

| Поле `details_json` | Содержание |
|---|---|
| `operationId` | идентификатор операции |
| `scope` | `file` или `tree` |
| `entryCount` | число файлов в манифесте |
| `totalBytes` | суммарный размер удалённого содержимого |
| `rootPath` | относительный путь корня удаления |
| `quarantinePath` | относительный путь каталога карантина |
| `manifestDigest` | SHA-256 канонической записи манифеста (список `relativePath` + `sizeBytes` + `checksum_sha256` в сортированном порядке) |
| `phaseTimestamps` | моменты `prepared`, `metadataDeleted`, `deleted`/`restored` |
| `outcome` | `completed`, `restored`, `aborted` |
| `errorCode` | код ошибки, если операция завершилась ошибкой |

Полный построчный манифест в `audit_logs` не дублируется: он хранится в manifest'е backup'а, а его целостность подтверждается `manifestDigest`. Это исключает разрастание журнала при удалении больших деревьев и сохраняет проверяемость удаления.

Исключение файлов, используемых другими сущностями. Операция удаления не имеет права затронуть файл, на который ссылается другая живая сущность. Проверка выполняется на preflight по всем `stored_path` ассетов и канонических версий: если файл из удаляемого дерева указан в другой сущности, удаление отклоняется с `409 DELETE_TARGET_IN_USE` и списком конфликтующих entity id. Проверка повторяется перед каждым физическим удалением: если файл успел стать используемым, запись манифеста переводится в `failed` с кодом `FILE_IN_USE` и не удаляется.

### 6.12. Approval версии производственного профиля (ADR-060)

Одна SQLite transaction, порядок операций обязателен:

1. проверка доменных правил документа (части, кости, материалы, голос);
2. проверка, что у версии есть хотя бы одна часть: профиль без частей не производственный;
3. проверка, что прежняя утверждённая версия не используется сценой: иначе `CHARACTER_PROFILE_IN_USE`, и сначала сцену переводят на другую версию;
4. `UPDATE` прежней утверждённой версии: `status = 'archived'`, `archived_at = ?`;
5. при необходимости `UPDATE` утверждаемой версии: `draft → pending_approval`, `submitted_at = ?`;
6. `UPDATE` утверждаемой версии: `pending_approval → approved`, `approved_at = ?`;
7. `UPDATE` профиля: `updated_at = ?`;
8. insert записей в `audit_logs`.

Порядок archive-old → approve-new выбран потому, что partial unique index `uq_character_profile_one_approved` проверяется SQLite после каждого `UPDATE`: обратный порядок нарушил бы уникальность и откатил транзакцию. Все переходы статусов — условные `UPDATE ... WHERE id = ? AND status = ?`, поэтому конкурентное решение не может выдать две утверждённые версии.

Версия, привязанная к сцене, не архивируется: `scene_character_profile_references.version_id` объявлен `ON DELETE RESTRICT`, а сервис дополнительно проверяет число ссылок и отказывает с `CHARACTER_PROFILE_IN_USE`.

### 6.13. Approval анимационного клипа (ADR-061)

Одна SQLite transaction, порядок операций обязателен:

1. проверка доменных правил документа клипа (первый ключевой кадр в 0 мс, возрастание времён, границы длительности, роль у дорожки кости, положительный `scale`);
2. проверка, что клип принадлежит тому же проекту;
3. `UPDATE` прежнего утверждённого клипа с тем же именем: `status = 'archived'`, `archived_at = ?`;
4. при необходимости `UPDATE` утверждаемого клипа: `draft → pending_approval`, `submitted_at = ?`;
5. `UPDATE` утверждаемого клипа: `pending_approval → approved`, `approved_at = ?`;
6. insert записей в `audit_logs` с `entity_type = 'animation_clip'`.

Порядок archive-old → approve-new выбран потому, что partial unique index `uq_animation_clip_one_approved` проверяется SQLite после каждого `UPDATE`: обратный порядок нарушил бы уникальность и откатил транзакцию. Все переходы статусов — условные `UPDATE ... WHERE id = ? AND status = ?`, поэтому конкурентное решение не может выдать два утверждённых клипа на имя.

Архивный клип остаётся пригодным: сцены, собранные до архивирования, продолжают использовать его документ. Удаления клипов на этапе нет — пользовательские данные не удаляются.

### 6.14. Монтаж эпизода (ADR-063)

Монтаж — производная модель: таймлайн собирается из сцен, переходов и аудиодорожек, поэтому отдельной транзакции «сборки таймлайна» нет. Каждая операция монтажа — одна SQLite transaction:

1. проверка прав на проект (активен для записи, доступен для чтения);
2. проверка доменных правил (переход не после последнего кадра, длительность в пределах `MAX_TRANSITION_DURATION_MS`, ассет дорожки — аудиофайл того же проекта);
3. `INSERT` или `UPDATE` строки `episode_transitions` либо `episode_audio_tracks`;
4. insert записи в `audit_logs` с `entity_type = 'scene'` (переход) или `entity_type = 'episode'` (дорожка).

Переход пишется upsert'ом, а не последовательными `INSERT` и `DELETE`: на кадр допустим ровно один переход (`uq_episode_transitions_scene`), и промежуточное состояние «перехода нет» не должно быть видно читателю.

Постановка сборки эпизода (`assemble_episode`) собирает снимок в одной транзакции и кладёт его в `jobs.input_json`: пути к готовым кадрам, тайминги и профили выдачи приходят из результатов задач рендера и из профилей проекта, а не из запроса клиента (ADR-043, ADR-048).

## 7. Миграции

### 7.1. План

| Миграция | Содержимое |
|---|---|
| `0000_foundation` | все 22 таблицы базовой схемы, indexes, checks, foreign keys, triggers |
| `0001_character_production_profile` | `character_production_profiles`, `character_production_profile_versions`, `scene_character_profile_references` и их индексы (ADR-060) |
| `0002_animation_clips` | `animation_clips` и его индексы; пересборка `audit_logs` под `entity_type = 'animation_clip'` (ADR-061) |
| `0003_script_storyboard` | `episode_scripts`, `script_lines`, `locations` и их индексы; пять новых колонок `scenes`; пересборка `audit_logs` под `entity_type = 'location' | 'episode_script'` (ADR-062) |
| `0004_episode_assembly` | `episode_transitions`, `episode_audio_tracks` и их индексы (ADR-063) |
| `0005_generation_models` | `generation_models` и его индексы; пересборка `audit_logs` под `entity_type = 'generation_model'` (ADR-065) |
| `0006_storage_refs` | только если потребуется нормализовать path representation |
| `0007_indexes` | дополнительные FTS/performance indexes после профилирования |

`projects` хранит только identity, description и status. Production settings хранятся исключительно в `production_settings`, выходные форматы — в `output_profiles`, а `project_bible` содержит только творческие разделы: двух authoritative sources на один домен не возникает. Секция `production_rules_json` в первой миграции отсутствует; если схема уже была создана в промежуточной версии студии, перенос выполняется отдельной expand/migrate миграцией до удаления старой колонки.

Первая миграция создаёт целостную картину сразу: composite foreign keys, partial unique indexes, fencing-токены на `job_attempts.seq` и все triggers перечислены в разделах 4.4–4.22 и применяются одной миграцией, а не «добавим позже». Расхождение между описанной и фактической схемой недопустимо: миграционный тест сверяет состав таблиц, индексов и триггеров с этим документом.

Вторая миграция `0001_character_production_profile` добавляет три таблицы производственного профиля персонажа (§4.23–§4.25) и не изменяет уже применённую `0000_foundation`: первая миграция остаётся неизменной, чтобы базы, обновлённые с промежуточной версии студии, поднимались обычным шагом forward.

Третья миграция `0002_animation_clips` добавляет таблицу библиотеки анимационных клипов (§4.26) и пересобирает `audit_logs`, чтобы журнал принимал `entity_type = 'animation_clip'`. Пересборка таблицы внутри миграции — единственный способ изменить CHECK-ограничение типа `entity_type` в SQLite: ALTER-конструкции для CHECK в SQLite не существует. Данные журнала при пересборке сохраняются, а ранее применённые миграции не редактируются: их хеш фиксируется в `__drizzle_migrations`.

Четвёртая миграция `0003_script_storyboard` добавляет таблицы сценария эпизода, строк сценария и локаций (§4.27–§4.29), пять новых колонок `scenes` (§4.8) и пересобирает `audit_logs`, чтобы журнал принимал `entity_type = 'location' | 'episode_script'`. Пересборка `scenes` выполняется по той же причине, что и пересборка `audit_logs`: новые CHECK-ограничения на `shot_type` и `camera_movement` нельзя добавить через ALTER в SQLite. Миграция отключает `PRAGMA foreign_keys` вне транзакции на время пересборки: внутри транзакции `DROP TABLE` неявно удаляет строки зависимых таблиц, что стёрло бы строки `script_lines` и `locations`. После миграции выполняется `PRAGMA foreign_key_check` — пустой результат подтверждает целостность ссылок.

Пятая миграция `0004_episode_assembly` добавляет две таблицы монтажа эпизода: переходы между кадрами (§4.30) и аудиодорожки (§4.31). Она не меняет уже применённые миграции и не пересобирает существующие таблицы: обе новые таблицы опираются на composite foreign keys, для которых достаточно уникальных индексов `uq_episode_transitions_project_id` и `uq_episode_audio_tracks_project_id`, создаваемых вместе с таблицами. Проверку доменных правил перехода (после последнего кадра, предел длительности) выполняет сервис монтажа: CHECK-constraint может выразить только форму значения.

Шестая миграция `0005_generation_models` добавляет таблицу реестра моделей локальной генерации изображений (§4.32) и пересобирает `audit_logs`, чтобы журнал принимал `entity_type = 'generation_model'`. Пересборка таблицы внутри миграции — единственный способ изменить CHECK-ограничение типа `entity_type` в SQLite: ALTER-конструкции для CHECK в SQLite не существует. Данные журнала при пересборке сохраняются, а ранее применённые миграции не редактируются: их хеш фиксируется в `__drizzle_migrations`.

Седьмая миграция `0006_composition_version` добавляет в `scenes` колонку `composition_version` для оптимистичной блокировки композиции: параллельное сохранение двух редакций сцены иначе приводит к lost-update. Значение по умолчанию `1` переносится на существующие строки.

Восьмая миграция `0007_video_generation` добавляет таблицы реестра видеомоделей (§4.33) и вариантов видео (§4.34) и пересобирает `audit_logs` ради новых `entity_type = 'video_model' | 'video_variant'`. Таблица `assets` не пересобирается: категория результата генерации — существующая `animations` (SPEC-012, §11), а пересборка `assets` переносила таблицу в конец схемы и меняла порядок каскадного удаления — `assets` удалялся раньше `scene_assets`, и ограничение `RESTRICT` на связи сцены с материалом отменяло удаление проекта.

Проверка логики схемы выполняется до создания миграций: порядок операций в approval, поведение composite foreign keys при попытке связать сущности разных проектов и правила уникальности `voice_models`/`output_profiles` проверяются исполняемой проверкой в in-memory SQLite (без установки пакетов и без создания файлов проекта).
Seed не является миграцией. Он выполняется idempotent bootstrap-командой после миграций:

```text
npm run db:seed
```

Seed на пустой базе создаёт только проект «Мирон и Гера», Bible defaults, production settings defaults, integration registry rows и app settings. Он не создаёт персонажей, биографии, изображения или фиктивные episode/job data.

### 7.2. Проверки миграций

Тестовый набор обязан проверять:

- применение всех миграций к пустой БД;
- повторное открытие уже мигрированной БД;
- `PRAGMA foreign_key_check` возвращает пустой результат;
- `PRAGMA integrity_check` возвращает `ok`;
- rollback test fixture на чистой БД;
- сохранность данных при upgrade с предыдущей schema version;
- seed идемпотентен;
- состав таблиц, индексов и триггеров совпадает с разделом 4 этого документа;
- nullability каждой колонки совпадает с колонкой `Null` и с текстовым правилом (раздел 2.5); число nullable-колонок равно 56, все они перечислены в реестре 2.5.1; каждый пункт реестра выражает ровно один смысл `NULL`;
- `job_attempts.seq` монотонно возрастает и не переиспользуется после удаления строки;
- манифест операции удаления содержит ровно одну запись при `scope = 'file'` и непустой набор при `scope = 'tree'`;
- composite foreign keys отклоняют связи между сущностями разных проектов (negative matrix из `docs/TEST_SPECIFICATION.md`, TC-05-01…TC-05-11);
- partial unique indexes сохраняют свои инварианты после каждого сценария approval, удаления и archive (TC-01-01…TC-01-08, TC-08-01…TC-08-08, TC-10-01…TC-10-09, TC-11-01…TC-11-11, TC-23-11…TC-23-15);
- удаление проекта при job с непустым `episode_id`/`scene_id` отклоняется ограничениями БД (`NO ACTION` плюс CHECK), а не падает с `CHECK constraint failed` (ADR-049, TC-12-10);
- durable-манифест публикации сохраняется в `job_attempts.result_manifest_json` до перемещения файлов, а состояние `publishing` выдаёт право на публикацию только одной попытке (ADR-047, TC-14-10…TC-14-18);
- финальный путь результата вычисляется backend'ом из `job_id`; worker не может его задать (ADR-047, TC-14-12);
- пути манифеста канонизированы: эквивалентные пути не создают двух записей, symlink не попадает в манифест (ADR-048, TC-13-10…TC-13-12);
- состояние `aborted` не остаётся в таблице операций, если откат вернул все файлы: след остаётся в `audit_logs` (ADR-048, TC-13-15); если откат не смог вернуть файл, операция сохраняется в состоянии `aborted`, а содержимое карантина не уничтожается до явной команды пользователя (ADR-053, TC-13-20…TC-13-21).

Production migration выполняется только после backup. Миграции не удаляют столбцы в одном релизе: destructive change проходит через expand/migrate/contract.

## 8. Производительность SQLite

- WAL позволяет читать во время записи.
- Busy timeout предотвращает мгновенный `SQLITE_BUSY`.
- Backend владеет одним write connection; read connection может быть добавлен после профилирования.
- Списки ассетов используют пагинацию `limit/offset` или cursor по (`created_at`, `id`).
- Поиск с `%` и `%` в начале требует индекса FTS5 при реальном росте библиотеки; на первом этапе ограничивается размером страницы и complexity limit.
- JSON не используется для часто фильтруемых полей.

## 9. Backup и restore

Backup выполняется через SQLite backup API, а не простым копированием активного `.db`-файла во время WAL activity. В backup входят:

- snapshot SQLite;
- manifest schema/application version;
- checksum файлов canonical storage;
- metadata manifest обычных assets.

Restore проверяется в отдельный каталог. Перед применением поверх рабочей студии создаётся дополнительная safety copy. При checksum mismatch файл не заменяется автоматически; операция требует явного решения пользователя.
