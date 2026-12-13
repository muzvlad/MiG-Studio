# Риски M&G Studio

## 1. Контекст

Документ объединяет результаты аудита окружения, технические риски и условия их контроля. Лицензионные разделы не являются юридической консультацией: при коммерческом распространении продукта нужен отдельный review профильным специалистом.

Дата аудита и проверки источников: **2026-12-05**.

## 2. Аудит окружения

### 2.1. Инструменты

| Инструмент | Результат | Фактическое значение | Вывод |
|---|---|---|---|
| Node.js | доступен | `v24.11.0`, `C:\Program Files\nodejs\node.exe` | установлен, но ниже текущего требования Vue `>=24.12.0`; обновление до `24.23.0` одобрено |
| npm | доступен | `11.6.1` | текущая версия работает с имеющимся Node; latest npm требует более нового Node, отдельно не обновлять; фактическая версия проверяется перед установкой |
| Python | доступен | `3.11.9` | подходит для будущего Python worker и ComfyUI/Piper, если совместимость checked per package |
| pip | доступен | `pip 24.0` | можно создать отдельный project venv; глобальная установка не рекомендуется |
| FFmpeg | отсутствует | `ffmpeg` и `ffprobe` не найдены | media adapter и Remotion render сейчас не готовы; основное приложение должно стартовать без него |
| Git | доступен | `2.55.0.windows.4` | текущая директория не является Git repository |
| ripgrep | доступен | `16.0.0` | пригоден для code search, не является runtime dependency |

### 2.2. Ресурсы

| Ресурс | Результат | Влияние |
|---|---:|---|
| RAM | `15.29 GB` | близко к заявленному лимиту 16 GB; нужен concurrency/resource budget |
| Диск C | `14.47 GB` free | риск для npm cache, browser binaries и временных файлов |
| Диск D | `78.89 GB` free | основной project/storage/model root должен оставаться на D |
| GPU | заявлен RTX 4060 Laptop | 8 GB VRAM у типичной Laptop 4060; требует подтверждения exact VRAM и нагрузки ComfyUI |

Проверенная physical RAM в Windows составляет 15.29 GB, а не ровно 16 GB. Для 16 GB class machine это нормально, но OS и browser уже используют часть памяти.

### 2.3. Сеть и установка

- `npm ping https://registry.npmjs.org/` завершился успешно: registry доступен, latency около 262 ms на момент проверки;
- Node.js, npm и Python уже установлены;
- FFmpeg отсутствует;
- optional tools отсутствуют: ComfyUI, OpenToonz, Piper;
- зависимости не устанавливались;
- текущая рабочая директория была пустой на момент аудита и не являлась Git repository.

### 2.4. Возможность установки зависимостей

| Категория | Оценка | Условие |
|---|---|---|
| npm packages | возможна | сначала обновить Node.js; проверить фактические `node --version` и `npm --version`; использовать `npm ci` по lockfile |
| `better-sqlite3` | проверено 06.12.2026 | версия `13.2.0` зафиксирована: изолированная установка и полный root `npm ci --strict-allow-scripts` проходят под Node.js `24.23.0` / npm `11.21.3`; требуется MSVC Build Tools 2026 + Windows SDK `10.0.26100.0`; install-скрипт одобрен точечно через `allowScripts` в root `package.json`, глобальный `--ignore-scripts` не используется (ADR-023) |
| Vue/Vite/TypeScript | возможна | pure JavaScript packages, platform binary не требуется; baseline TypeScript `6.0.3` |
| Remotion | возможна с дополнительным шагом | optional package вне root npm workspaces (ADR-031): устанавливается отдельно, только после подтверждения лицензии; требуются локально доступные browser/FFmpeg binaries для render |
| Python packages | возможна | отдельный `.venv`, pinned requirements; models скачиваются отдельно |
| FFmpeg | отдельная программа пользователя | приложение не встраивает binary; пользователь устанавливает доверенную LGPL-compatible сборку и задаёт путь |
| ComfyUI/OpenToonz/Piper | не включены в обязательную установку | только optional setup с проверкой license/version |

Проверка npm registry подтверждает возможность первоначальной загрузки, но не гарантирует, что все будущие dependencies имеют compatible Windows binaries.

## 3. Совместимость версий

### 3.1. Подтверждённый baseline

| Компонент | Baseline | Engine requirement | Совместимость с Node 24 |
|---|---:|---|---|
| Node.js | `24.23.0` LTS | — | target |
| Vue | `3.5.47` | `^22.18.0 \|\| >=24.12.0` | совместим с `24.23.0` |
| Vite | `8.4.1` | `^20.19.0 \|\| >=22.12.0` | совместим |
| TypeScript | `6.0.3` | Node `>=14.17` | совместим; последняя стабильная 6.x на дату проверки |
| vue-tsc | `3.4.0` | peer `typescript >=5.0.0` | совместим с baseline `6.0.3` |
| React | `19.3.1` | формальный `>=0.10.0` | совместим |
| Remotion | `4.0.548` (optional) | Node `>=16`; React `>=16.8` | совместим, но не обязательная зависимость |
| Drizzle ORM | `0.45.4` | жёсткого engine limit нет | совместим |
| better-sqlite3 | `13.2.0` | Node `>=22`; N-API/prebuilds | совместим с `24.23.0`, проверен 06.12.2026 (ADR-023) |
| Fastify | `5.12.8` | Node `20+` | совместим |
| SQLite | `3.54.x` | embedded | совместим |

### 3.2. Критический вывод по текущему Node.js

Node.js `24.11.0` совместим с Vite, better-sqlite3 и Remotion, но **не соответствует актуальному prerequisite Vue 3.5.47** (`>=24.12.0`). Это технический blocker перед установкой workspace dependencies. Обновление до `24.23.0`, последнего подтверждённого patch ветки 24 LTS на дату проверки, одобрено. Перед установкой зависимостей фактические версии `node --version` и `npm --version` проверяются и фиксируются в setup-отчёте: расхождение с baseline останавливает установку.

## 4. Risk register

Шкала:

- вероятность: Low / Medium / High;
- влияние: Low / Medium / High;
- итоговый уровень: Low / Medium / High / Critical.

| ID | Риск | Вероятность | Влияние | Уровень | Митигирование | Gate |
|---|---|---|---|---|---|---|
| R-01 | Установленный Node 24.11 ниже Vue prerequisite | High | High | Critical | обновить до 24.23.0, зафиксировать `.nvmrc` и `engines`, проверить фактические node/npm версии перед установкой | до `npm install` |
| R-02 | Remotion license не подходит будущему team/distribution model | Medium | High | High | анализ применимости Free License выполнен; до письменного подтверждения Remotion остаётся optional (ADR-024); письменно зафиксировать legal entity/headcount/use case; перепроверять при росте команды | до production render/release |
| R-03 | FFmpeg binary имеет GPL/non-free/patent-sensitive composition | Medium | High | High | приложение не встраивает binary; пользователь выбирает LGPL-compatible сборку; сохранять build configuration и notices; не использовать `--enable-nonfree` | до добавления binary |
| R-04 | FFmpeg отсутствует, render и media jobs невозможны | High | Medium | High | lazy availability; core startup без FFmpeg; отдельный setup optional tools | Foundation не блокируется |
| R-05 | ComfyUI GPL-3.0 и custom nodes имеют отдельные лицензии | Medium | High | High | запускать отдельным tool; inventory лицензий core/custom nodes/models; legal review before redistribution | до ComfyUI adapter |
| R-06 | Piper maintained engine GPL-3.0-or-later, voice models имеют отдельные права | High | High | High | engine остаётся отдельным локальным инструментом; не распространять голос без MODEL_CARD; проверять цепочку до commercial use; для `ru_RU-denis-medium` подтверждена цепочка CC0 → rdh (CC0) | до TTS adapter |
| R-07 | ComfyUI/model workflow исчерпывает 8 GB VRAM и 16 GB RAM | High | High | High | concurrency 1; CPU offload/quantization options после профиля; не запускать при startup; render queue | automation stage |
| R-08 | Одновременные Remotion/ComfyUI/browser процессы вызывают swap/OOM | Medium | High | High | heavy concurrency 1; resource budget; heartbeat; disk preflight; explicit process priority | Foundation + render stage |
| R-09 | Canonical approved file перезаписывается обычной операцией | Low | Critical | High | immutable version rows, DB triggers, separate storage root, audit, SHA recheck, destructive tests | release blocker |
| R-10 | Потеря связи между DB metadata и filesystem file | Medium | High | High | temp+rename, transactional metadata, checksum manifest, missing-file state, backup/restore | release blocker |
| R-11 | Path traversal, Windows drive/UNC/ADS или symlink escape | Medium | Critical | High | canonical path containment, UUID directories, allowlist, realpath checks, adversarial tests | release blocker |
| R-12 | React попадает в Vue bundle или renderer связан с UI | Low | Medium | Medium | отдельный workspace/package, dependency-boundary lint, separate build/test | release blocker |
| R-13 | Remotion client-side telemetry нарушает offline/privacy expectations | Low | Medium | Medium | использовать server-side renderer; не включать Player до license/privacy review; проверить network logs | render stage |
| R-14 | Remotion browser/FFmpeg скачиваются при первом offline render | Medium | Medium | Medium | заранее подготовить browser bundle, pin versions, preflight local binaries | offline acceptance |
| R-15 | `better-sqlite3` не имеет compatible Windows prebuild | Low | Medium | Medium | проверка 06.12.2026: пакет содержит `prebuilds/win32-x64.node` (NAPI 10) и совместим с Node `24.23.0`; node-gyp всё равно требует MSVC Build Tools 2026 + Windows SDK `10.0.26100.0`; при смене Node — повторный re-test через `npm run check:sqlite` (ADR-023) | закрыт 06.12.2026 |
| R-16 | SQLite write contention при нескольких process writers | Medium | Medium | Medium | один DB writer, WAL, busy timeout, sequential queue, short transactions | Foundation |
| R-17 | Restart приводит к duplicate job execution | Medium | Medium | Medium | atomic claim, worker id, heartbeat, idempotency key, deterministic demo handler | Foundation |
| R-18 | C: заполняется npm cache, Chromium и temp renders | High | Medium | High | перенести npm cache/project temp на D через config; disk preflight; cache cleanup | before install |
| R-19 | Низкое место на D блокирует models/renders | Low | High | Medium | storage dashboard, quotas, render retention policy, backup to external disk | production stage |
| R-20 | Seed или demo data воспринимается как утверждённые character facts | Low | High | Medium | seed создаёт только project/Bible defaults; никаких characters/images/episodes; tests отделяют fixtures | release blocker |
| R-21 | OpenToonz не имеет стабильного поддерживаемого headless CLI | Medium | Medium | Medium | сначала feasibility spike; иначе file-exchange workflow; не обещать CLI automation | animation stage |
| R-22 | JSON в Project Bible усложняет granular history | Medium | Low | Medium | section-level audit; schemaVersion; snapshot history отдельным решением | production content stage |
| R-23 | Asset search через `LIKE %query%` деградирует на большой библиотеке | Medium | Low | Medium | pagination, indexes, complexity limits; FTS5 после benchmark | production content stage |
| R-24 | Дубликаты по SHA-256 пропускают визуально похожие разные файлы | Low | Low | Low | SHA для exact duplicate; perceptual hash — отдельный optional index после false-positive tests | future enhancement |
| R-25 | Backup SQLite копированием активного WAL-файла даёт неконсистентный snapshot | Low | High | Medium | использовать SQLite backup API; проверочное открытие; manifest checksums | backup feature |
| R-26 | Портируемость нарушается absolute path в config/log/cache | Medium | Medium | Medium | relative paths, configurable root, startup path validation, diagnostics без absolute path | release blocker |
| R-27 | Lockfile включает package с несовместимой или нежелательной лицензией | Low | High | Medium | license audit direct + transitive production dependencies; lockfile diff review | release gate |
| R-28 | Версии latest коммитятся неожиданно и ломают build | Low | Medium | Low | exact pins, lockfile, CI `npm ci`, отдельные dependency update commits | continuous |
| R-29 | User input попадает в shell command | Low | Critical | High | executable allowlist, `spawn` argument array, `shell:false`, security tests | release blocker |
| R-30 | Error handler показывает stack trace/absolute path/secret | Medium | Medium | Medium | safe error mapper; redaction tests; requestId correlation | release blocker |
| R-31 | Многослойная структура packages создаёт циклические зависимости | Medium | Medium | Medium | dependency direction rules, workspace lint, composition root | Foundation |
| R-32 | Production database и seed migration смешиваются | Medium | Medium | Medium | migrations только schema; idempotent seed отдельной командой | Foundation |
| R-33 | Codec patents H.264/HEVC/AAC не покрываются free tools | Medium | High | High | юридический review для territory/distribution; не обещать patent-free export | release/distribution |
| R-34 | UI automation может скрыть отсутствие canonical field на backend | Low | Critical | High | API/module tests являются source of truth; E2E — дополнительный слой | release blocker |
| R-35 | TypeScript 7.x несовместим с текущими `vue-tsc`/Volar или plugin tooling | Medium | Medium | Medium | baseline — стабильная `6.0.3` (`vue-tsc 3.4.0`, peer `typescript >=5.0.0`); TypeScript 7.x не используется до отдельного ADR-040 | setup gate |
| R-36 | Supporting packages не проверены с Node 24.23 и друг с другом | Medium | Medium | Medium | зафиксировать exact versions, выполнить clean `npm ci` + typecheck/build/test matrix, проверить direct/transitive licenses | setup gate |
| R-37 | Удаление сцены или проекта каскадно удаляет canonical reference раньше, чем audit/manifest фиксирует использование | Low | High | Medium | archive-first для production; dependency graph в delete preflight; immutable historical render manifest хранит version IDs и checksums независимо от текущей scene row | release blocker |
| R-38 | Scene canonical reference может быть создана для character, отсутствующего в `scene_characters` | Low | High | Medium | composite FK `(scene_id, character_id)` плюс transaction invariant; DB/API test на согласованность обеих связей | Foundation |
| R-39 | Нативная установка `better-sqlite3` под Node.js 24.23.0 на Windows не проходит | Medium | High | High | проверка 06.12.2026 пройдена: причина падения — отсутствие MSVC-тулсетина, а не несовместимость пакета; после установки VS Build Tools 2026 root `npm ci --strict-allow-scripts` проходит; fallback-драйвер не потребовался, exact pin `13.2.0` (ADR-023) | закрыт 06.12.2026 |
| R-40 | Трактовка применимости Remotion Free License отличается от нашего технического анализа | Medium | High | High | Remotion не обязательная зависимость (ADR-024); письменный запрос в Remotion до перевода renderer в production | до production render |
| R-41 | FFmpeg не найден, путь устарел или сборка не поддерживает нужные capabilities | High | Medium | High | lazy availability; проверка доступности, версии и capabilities; настраиваемый путь; понятное сообщение без stack trace | Foundation + automation |
| R-42 | Используется voice-модель с неподтверждённой или ограничивающей лицензией | Medium | High | High | реестр voice-моделей; MODEL_CARD обязателен; цепочка обучения проверяется до корня; lessac-derived голоса исключены | до TTS adapter |
| R-43 | Импорт прерывается на середине из-за заполнения диска | Medium | Medium | Medium | free-space preflight; потоковая запись; temp cleanup; лимиты 1 GB / 5 ГБ; transactional metadata | Foundation |
| R-44 | Лимиты импорта не подходят реальным рабочим сценариям | Medium | Low | Medium | лимиты настраиваемы в `app_settings`; значения видны в Settings и diagnostics; изменение фиксируется в audit | Foundation |
| R-45 | Production settings дублируются в Project Bible и в `production_settings` | Medium | High | High | один authoritative source; миграция без двойных данных; DB-тест на отсутствие технических полей в Bible | Foundation |
| R-46 | Пользовательские данные размещаются внутри каталога установки и теряются при переустановке | Low | High | Medium | storage root по умолчанию вне install dir; проверка на старте; backup manifest | release blocker |
| R-47 | Baseline TypeScript 6.0.3 конфликтует с отдельным supporting package | Low | Medium | Medium | revalidate exact versions перед lockfile; минимальный typecheck/build smoke test до основной разработки | setup gate |
| R-48 | Approval canonical version выполняется в неверном порядке (approve до archive) и отклоняется unique index | Medium | High | High | порядок archive-old → approve-new зафиксирован в ADR-029 и в `DATABASE_SCHEMA.md` 6.4; логика подтверждена исполняемой проверкой в in-memory SQLite; обязательный regression test TC-01-01, TC-01-02 | release blocker |
| R-49 | Частичный approval оставляет canonical entity без approved version после аварии | Low | Critical | High | единственная транзакция; ROLLBACK на любом шаге; audit trail approval/archive; проверка rollback в TC-01-03 | release blocker |
| R-50 | Cross-site POST к localhost API изменяет состояние проекта | Medium | Critical | High | проверки Host, Origin, `X-Mig-Request`, `Sec-Fetch-Site` (ADR-030); CORS не считается CSRF-защитой; negative security tests TC-02-01…TC-02-11 | release blocker |
| R-51 | DNS rebinding: вредоносная страница обращается к `127.0.0.1` с чужим `Host` | Medium | Critical | High | Host allowlist с проверкой порта — основная защита; bind только loopback; negative test с подменённым Host | release blocker |
| R-52 | Ужесточение perimeter ломает CLI, тестовый harness и локальные инструменты | Medium | Medium | Medium | правило «запрос без Origin и без Sec-Fetch-Site — не-браузерный клиент»; изменяющий метод без Origin разрешён для не-браузерного клиента; test TC-02-01…TC-02-11 на CLI-совместимость | Foundation |
| R-53 | Root `npm ci` снова тянет React/Remotion-зависимости | Medium | Medium | Medium | renderer вне root npm workspaces, собственный lockfile (ADR-031); CI-проверка состава root lockfile и `npm ls`; TC-03-01…TC-03-06 | setup gate |
| R-54 | Output Profiles дублируют Production Settings и создают два источника истины | Medium | Medium | Medium | граница доменов зафиксирована в ADR-032; master-растр сверяется с `production_settings.master_*`; snapshot профиля пишется в job | Foundation |
| R-55 | Связь между сущностями разных проектов проходит, потому что проверка только в service layer | Low | Critical | High | composite foreign keys по `(project_id, id)` (ADR-033); `PRAGMA foreign_key_check` в миграционном наборе; negative matrix TC-05-01…TC-05-11 | release blocker |
| R-56 | Worker падает или зависает, job остаётся `running` навсегда | Medium | Medium | Medium | heartbeat timeout 60 s, retry policy, `max_attempts`, force termination при отмене, обработка падения при рестарте backend (ADR-034) | Foundation |
| R-57 | Повторная попытка worker'а создаёт дублирующий файл или перезаписывает готовый результат | Medium | High | High | `idempotency_key` с unique index; temp + atomic rename; проверка checksum перед reuse; backend сверяет checksum результата перед фиксацией в БД; TC-06-01…TC-06-12 | release blocker |
| R-58 | Project Bible снова трактуется как источник структурированных данных персонажей | Medium | Medium | Medium | граница домена зафиксирована в ADR-035; Zod-схема запрещает структурированные списки персонажей; DB-тест на отсутствие технических и персональных структур | Foundation |
| R-59 | `voice_models` допускает дубликаты глобальных моделей из-за NULL в unique index | Medium | Medium | Medium | два partial unique index для глобального и проектного scope (ADR-036); TC-08-01…TC-08-10 на повтор, разные версии, два проекта, глобальная + проектная | Foundation |
| R-60 | Авария при удалении файла теряет файл или оставляет невидимый orphan | Medium | High | High | quarantine + журнал `deletion_operations` + startup recovery (ADR-037); TC-09-01…TC-09-10 на аварию на каждой фазе | release blocker |
| R-61 | Архивирование проекта отменяет выполняющийся render или пропускает отмену queued job | Medium | Medium | Medium | `running` блокирует архивирование, `queued` отменяется в той же транзакции, audit `job.cancelled` (ADR-038); TC-10-01…TC-10-09 | Foundation |
| R-62 | Фоновый worker изменяет данные архивированного проекта | Medium | Medium | Medium | изменяющие операции запрещены в архивном проекте; worker дописывает только технические поля job (ADR-038); TC-10-01…TC-10-09 | Foundation |
| R-63 | Удаление сцены уничтожает результаты завершённых render job или audit logs | Medium | High | High | `queued`/`running` блокируют удаление; `scene_id` обнуляется, jobs и audit сохраняются; файлы переносятся в quarantine (ADR-039); TC-11-01…TC-11-11 | release blocker |
| R-64 | Canonical materials удаляются каскадно вместе со сценой | Low | Critical | High | удаляются только reference-row; canonical version, файл и entity сохраняются; `RESTRICT` на FK; TC-11-01…TC-11-11 | release blocker |
| R-65 | Замечание ревью считается закрытым без проверяемого test case | Medium | Medium | Medium | для каждого из 17 ISSUE есть документированный test case в `docs/TEST_SPECIFICATION.md`; gate «нет test case — этап не закрыт» | Foundation |
| R-66 | Nullability поля схемы трактуется по-разному: DDL получает `NOT NULL` вместо `NULL` или наоборот | Medium | High | High | каноническое значение `Null` зафиксировано в ADR-041 (`no` = SQL `NOT NULL`, `yes` = `NULL` допустим); доменная необязательность выражается пустым значением, а не `NULL`; каждый пункт реестра 2.5.1 выражает ровно один смысл `NULL`; 43 nullable-полей объяснены в реестре `DATABASE_SCHEMA.md` 2.5.1; миграционный тест сверяет реестр с фактической схемой; `MATCH SIMPLE` для составных FK зафиксирован явно; TC-12-01…TC-12-08 (REQ-38) | Foundation |
| R-67 | Удаление каталога удаляет посторонние файлы или файлы, используемые другой сущностью | Medium | Critical | High | manifest-модель: физическое удаление только для строк `deletion_manifest_entries` и только по quarantine-пути с повторной сверкой SHA-256; индивидуальный checksum каждого файла; `409 DELETE_TARGET_IN_USE` на preflight и `FILE_IN_USE` перед каждым удалением; пофайловые статусы перемещения; посторонние файлы остаются на месте (ADR-042); TC-13-01…TC-13-09 (REQ-39) | release blocker |
| R-68 | Устаревший worker публикует результат или перезаписывает результат актуальной попытки | Medium | Critical | High | таблица `job_attempts` с глобально монотонным `seq` (AUTOINCREMENT, никогда не переиспользуется); все сообщения несут `attemptId` и `fencingToken`; единственный write target worker'а — изолированный temp-каталог попытки; публикует только backend после семи проверок; позднее сообщение отклоняется с `STALE_ATTEMPT_REJECTED`; устаревшая попытка не принимает новых сообщений (ADR-043); TC-14-01…TC-14-09 (REQ-40) | release blocker |
| R-69 | Master-формат назначается произвольно или `9:16` попадает в роль `master`, ломая правила композиции | Medium | High | High | единственный master `1920×1080`/`16:9` закреплён в `production_settings.master_*` и не настраивается (`MASTER_FORMAT_IMMUTABLE`, `MASTER_ASPECT_RATIO_NOT_ALLOWED`); роль жёстко связана с соотношением (`OUTPUT_PROFILE_ASPECT_MISMATCH`); `9:16` — только `adapted`-профиль с проверкой safe area, читаемости и заполнения кадра (ADR-044); TC-15-01…TC-15-07 (REQ-41) | Foundation |
| R-70 | Browser perimeter не покрывает реальные браузерные сценарии: `Origin: null`, cross-site с навигацией, DNS rebinding | Medium | Critical | High | таблица решений Host/Origin/Fetch Metadata/`X-Mig-Request` с фиксированным порядком проверок; `Origin: null` не допускается никогда; `Sec-Fetch-Mode: navigate` на изменяющем методе блокируется; адрес удалённого сокета обязан быть loopback; уровень 1 — `inject`-тесты, покрывающие таблицу целиком; уровень 2 — browser-level тесты (cross-site, sandboxed iframe, DNS rebinding) (ADR-045); TC-16-01…TC-16-14 (REQ-42) | release blocker |
| R-71 | Карантин без срока хранения переполняет диск; гонка очистки и восстановления приводит к потере данных | Medium | High | High | механизм срока и квоты в `app_settings.quarantine_policy` без зашитого числа; до подтверждения владельца автоочистка выключена, UI предупреждает; очистку запускает backend; гонка restore/cleanup разрешается условным `UPDATE` под единственным writer'ом (ровно один победитель, проигравший — `QUARANTINE_STATE_CHANGED`); нехватка места отклоняет удаление (`INSUFFICIENT_SPACE_FOR_QUARANTINE`); частично удалённый payload невосстановим (`QUARANTINE_RESTORE_IMPOSSIBLE`); после удаления строки операции остаётся audit с digest'ом манифеста (ADR-046); TC-17-01…TC-17-10 (REQ-43) | Foundation |
| R-72 | Устаревшая попытка публикует результат в файловую систему: fencing защищает только запись в БД | Medium | Critical | High | право на публикацию захватывается атомарно в БД условным `UPDATE` в состояние `publishing`; пока попытка в `publishing`, новые попытки для job'а не выделяются и job не переочередивается; durable-манифест публикации `job_attempts.result_manifest_json` сохраняется до любого `rename`; финальный путь вычисляет backend и не задаётся worker'ом; reconciliation после рестарта опирается на сохранённый манифест (ADR-047); TC-14-10…TC-14-18 (REQ-44) | release blocker |
| R-73 | Манифест удаления принимает неканонические пути или следует symlink: операция выходит за пределы удаляемого корня | Medium | Critical | High | `relative_path` канонизируется (разделитель `/`, запрет `..`/`.`/абсолютных путей/drive letter/UNC/NUL, нормализация и проверка принадлежности корню); `original_path`/`quarantine_path` — производные значения, а не источник истины; обход по `lstat`, symlink не попадает в манифест и не следует, no-follow перед каждой файловой операцией; корень удаления проверяется по закрытому списку deletable roots (`DELETE_ROOT_NOT_ALLOWED`, `CANONICAL_DELETE_FORBIDDEN`) (ADR-048); TC-13-10…TC-13-19 (REQ-45) | release blocker |
| R-74 | Операция удаления застревает без терминального состояния: metadata сущности ссылается на несуществующий файл, payload и строка операции утекают | Medium | High | High | таблица терминальных состояний: неповторяемые ошибки (`DESTINATION_CHECKSUM_MISMATCH`, `FILE_ALREADY_MISSING`, `QUARANTINE_WRITE_FAILED`) ведут в `aborted`; `aborted` имеет владельца — откат перемещённых файлов, удаление каталога карантина и строки операции, след в `audit_logs`; повторяемая ошибка перемещения повторяется ограниченное число раз; исключение `FILE_IN_USE` оставляет файл в карантине и помечает операцию невосстановимой (ADR-048); TC-13-13…TC-13-19 (REQ-45) | release blocker |
| R-75 | Восстановление перезаписывает существующий файл или возвращает повреждённый payload | Medium | High | High | восстановление не перезаписывает существующий файл (`QUARANTINE_RESTORE_TARGET_EXISTS`), конфликтующий файл не трогается; перед возвратом каждого файла пересчитывается SHA-256 и сверяется с манифестом (`QUARANTINE_CHECKSUM_MISMATCH`); предикат «payload частично удалён» определён формально — хотя бы одна запись в `move_state = 'deleted'` (`QUARANTINE_RESTORE_IMPOSSIBLE`); вариант «восстановить под другим именем» оставлен открытым решением владельца (ADR-048); TC-17-11, TC-17-12 (REQ-45) | release blocker |
| R-76 | Дерево `@remotion/renderer@4.0.548` содержит 6 High advisory (`ws 8.0.0–8.22.2`) | Medium | Medium | Medium | renderer изолирован от основного workspace: отдельный каталог `optional/remotion-renderer`, собственный lockfile, root `npm ci` его не устанавливает (ADR-031); установка отложена до этапа 9; перед установкой обязательны отдельный аудит advisory и проверка совместимости; автоматическое обновление с breaking changes (`npm audit fix`, смена мажорной версии Remotion) запрещено без анализа; advisory сейчас не исправляются | до установки renderer (этап 9) |
| R-77 | `drizzle-kit@0.31.11` тянет `@esbuild-kit/core-utils` с уязвимым `esbuild ~0.18.20` (GHSA-67mh4wv8-2f99) | Medium | Medium | Medium | root `overrides` поднимает `esbuild` до `0.25.12` только внутри `@esbuild-kit/core-utils`; проверены `npm ci`, `npm audit` (0), `drizzle-kit generate` и `--version`; уязвимый esbuild в runtime не используется; при обновлении `drizzle-kit` override перепроверяется и удаляется, если upstream перейдёт на поддерживаемую версию | каждый dependency update |
| R-78 | Регистронезависимая уникальность `voice_models.name` не обеспечивается SQLite: `Voice` и `voice` проходят как разные значения | Medium | Low | Low | `TC-08-08` фиксирует ограничение; нормализация имени к нижнему регистру выполняется в доменном слое при записи (этап Production Content), а не unique index; до появления сервиса ограничение задокументировано в отчёте Stage 2 | этап доменных сервисов |
| R-79 | Размещение repositories расходится между `IMPLEMENTATION_PLAN.md` §4.3 и ADR-002 (модули backend против `packages/database`) | Low | Medium | Low | закрыто 07.12.2026 решением ADR-052: `packages/database` — инфраструктура хранения (схема, миграции, lifecycle подключения, transaction helpers, диагностика), доменные repositories — в `apps/backend/src/modules/<domain>/` (порт `*-repository.ts` и реализация `*-repository.drizzle.ts`), сборка — в composition root, транзакцию открывает доменный сервис и передаёт в repository явно; `docs/IMPLEMENTATION_PLAN.md` §4.3, §4.8, §7.6 приведены в соответствие; generic repository framework в `packages/database` не создаётся | закрыт 07.12.2026 (ADR-052) |
| R-80 | Локальная страховочная копия БД лежит на том же диске, что и рабочая база, и не заменяет external backup | Medium | High | High | Stage 2 создаёт копию через SQLite backup API только перед миграцией и проверяет её открытием; целевой диск и срок хранения не утверждены (ROADMAP §13, вопрос 5); production backup остаётся отдельным решением и не считается реализованным | до production backup |
| R-81 | Форма публичных контрактов введена на Stage 3 без утверждения владельцем: version-контракт `/api/v1/version` и транспортные коды ошибок (`VALIDATION_FAILED`, `NOT_FOUND`, `METHOD_NOT_ALLOWED`, `PAYLOAD_TOO_LARGE`, `INTERNAL_ERROR`) отсутствуют в `docs/ARCHITECTURE.md` §6.3/§14.2 | Low | Medium | Medium | закрыто 07.12.2026 решениями ADR-050 и ADR-051: version-контракт зафиксирован как `{ service, version, schemaVersion, build.nodeVersion }` с nullable `schemaVersion` (`null` при недоступной БД) и HTTP 200 при доступности; транспортные коды утверждены (`VALIDATION_FAILED` 400, `NOT_FOUND` 404, `METHOD_NOT_ALLOWED` 405, `PAYLOAD_TOO_LARGE` 413, `INTERNAL_ERROR` 500) и внесены в `docs/ARCHITECTURE.md` §6.3; единственный машинный реестр — `packages/contracts/src/errors.ts`, второй реестр не создаётся; контракт версии и коды ошибок описаны в §6.2.1 и §6.3 | закрыт 07.12.2026 (ADR-050, ADR-051) |
| R-82 | Расхождение между `docs/TEST_SPECIFICATION.md` TC-02-04 и ADR-045: тест требует отклонять `Sec-Fetch-Site: cross-site` даже при доверенном Origin, тогда как §14.1.1 разрешает такой запрос при разрешённом Origin | Medium | Low | Low | закрыто 07.12.2026: нормативным признано более позднее ADR-045; реализация perimeter ему соответствует и не менялась (cross-site без разрешённого Origin отклоняется — TC-16-03; с разрешённым dev-origin допускается — TC-16-04); TC-02-04 переписан под ADR-045 — «cross-site без разрешённого Origin отклоняется», трассировка решений добавлена в `docs/TEST_SPECIFICATION.md` §28.1 | закрыт 07.12.2026 (ADR-045) |
| R-83 | Тестовый стек component-тестов frontend (`@vue/test-utils` → `js-beautify` → `editorconfig` → `glob`/`minimatch`) приносит четыре moderate advisory | Low | Low | Low | root `overrides` фиксируют `glob@15.0.3` и `minimatch@11.0.12`; проверены `npm ci`, `npm audit` (0 уязвимостей) и component-тесты frontend (17/17); пакеты используются только dev-зависимостями frontend и не попадают в production-сборку (`npm run build`); при обновлении `@vue/test-utils` overrides перепроверяются и удаляются, если upstream перейдёт на поддерживаемые версии | каждый dependency update |
| R-84 | Повреждённый или неполный PNG/WAV, загруженный в Asset Manager, приводит к зависанию кодировщика FFmpeg | Medium | High | High | тип файла определяется по magic bytes при импорте (раздел 8.2), а не по расширению; worker запускает FFmpeg с таймаутом 30 минут и останавливает процесс при отмене; готовый результат проверяется `ffprobe` до переименования — оборванный кадр результатом не считается; в тестах используется настоящий PNG-энкодер, а не «файл с расширением .png» | release blocker |
| R-85 | Русские voice-модели Piper не синтезируются через CLI-сборку (`piper.exe`): падение на многокодпоинтовых фонемах | High | Medium | High | приоритет рабочего пути — Python-сборка `piper-tts` (`python -m piper`); CLI остаётся запасным вариантом; фактическая доступность каждого движка показывается в `GET /api/v1/production/engines`; при недоступности движков — честный отказ `TTS_ENGINE_UNAVAILABLE`, альтернатива — ручной импорт аудио | до production озвучки |
| R-86 | Озвучка через SAPI зависит от установленных системных голосов: на «чистой» Windows русского голоса может не быть | Medium | Medium | Medium | SAPI — резервный движок; наличие системных голосов проверяется фактическим пробным запуском; выбор голоса идёт по префиксу языка с запасным вариантом; реплика без аудио не может попасть в рендер (`SCENE_COMPOSITION_INVALID`), а пользователь может импортировать аудио вручную | до production озвучки |
| R-87 | Клиент подменяет снимок production render: произвольные пути файлов или длительность сцены в `POST /jobs` | Low | Critical | High | постановка render доступна только через `POST /scenes/:sceneId/render`; публичный `POST /jobs` с типом `render_scene` и зарезервированными production-ключами отклоняется (`DOMAIN_VALIDATION_FAILED`); внутренний `enqueueProductionRender` не экспортируется наружу; worker повторно проверяет, что каждый путь снимка абсолютен и лежит внутри storage root (ADR-048) | release blocker |
| R-88 | Рендер 1080p исчерпывает свободное место на диске `D:` или память на машине с 16 ГБ | Medium | High | High | resource guard перед тяжёлой задачей (раздел 10.4), пороги настраиваются окружением (`MIG_MIN_FREE_DISK_BYTES`, `MIG_MIN_FREE_MEMORY_BYTES`); тяжёлые задачи выполняются последовательно (concurrency = 1); результат публикуется в `storage/renders/<job-id>/`, а временные файлы попытки удаляются | release blocker |
| R-89 | Технический сбой публикации результата задачи останавливал backend необработанным reject: студия падала в момент публикации, активные worker'ы терялись; один общий `catch` тика планировщика отменял проверку потерянных worker'ов и запуск очереди; `ping` отправлялся каждый тик; тип задачи в handshake подставлялся по умолчанию | High | Critical | High | закрыто 10.12.2026 решением ADR-054: публикация возвращает исход `kind: 'error'` с кодом `INTERNAL_ERROR` и разрешается retry policy (`RETRY_LIMIT_EXCEEDED` при исчерпании попыток), backend не падает; после захвата права публикации попытка остаётся в `publishing` и её доводит startup-recovery; тик изолирует подзадачи (`job_manager.tick_step_failed`); `ping` ограничен интервалом heartbeat; handshake отклоняет удалённую задачу (`ATTEMPT_NOT_PUBLISHABLE`) и тип вне протокола (`WORKER_PROTOCOL_MISMATCH`); сценарии закрыты тестами `tests/job-publication-failure.test.mjs`, `tests/job-scheduler-isolation.test.mjs`, `tests/job-heartbeat-ping-rate.test.mjs`, `tests/job-handshake-type.test.mjs` | закрыт 10.12.2026 (ADR-054) |
| R-90 | Проверка внешних инструментов выполнялась синхронно внутри HTTP-запроса и открытой транзакции SQLite: `ffmpeg -version` и `ffprobe` блокировали event loop на десятки секунд, пять инструментов проверялись последовательно, кэш движков озвучки не сбрасывался до перезапуска, выбранная голосовая модель молча подменялась системным голосом, а чтение `GET /dashboard` вставляло строки реестра | High | Critical | High | закрыто 10.12.2026 решением ADR-055: проверки переведены на `spawn` с промисом и идут параллельно под общим дедлайном (15 с) и индивидуальным таймаутом (5 с), незавершённый инструмент получает `unavailable` с причиной `timeout`; результаты пишутся в БД сразу; `tool_paths` читается один раз на вызов; чтение реестра не пишет в БД (строки создаются в composition root); доступность FFmpeg проверяется явно при старте и по команде «Обновить», а рендер использует последний известный результат (`RENDER_ENGINE_UNAVAILABLE`, `reason: 'not_checked'`); кэш движков имеет TTL 30 с и сбрасывается по `POST /api/v1/production/engines/refresh`; выбранная модель не подменяется (`TTS_ENGINE_UNAVAILABLE` с `details.requestedModel`); длительность аудио измеряется один раз вне транзакции и хранится в `assets.metadata_json`; таймаут завершает дерево процесса (`taskkill /T /F`); WAV-заголовок читается первыми 64 КБ; сценарии закрыты тестами `tests/integration-probe-async.test.mjs`, `tests/integration-read-only.test.mjs`, `tests/production-render-probe.test.mjs`, `tests/voice-engine-refresh.test.mjs`, `tests/voice-provider-selection.test.mjs` | закрыт 10.12.2026 (ADR-055) |
| R-91 | Файл исчезал между проверкой и чтением при построении манифеста удаления: сырой `ENOENT` превращался в `INTERNAL_ERROR` (HTTP 500) вместо доменного отказа; каталог обходился дважды, поэтому каждый файл читался дважды; очистка временного файла импорта на Windows (`EPERM`/`EBUSY`) маскировала исходную ошибку импорта; зарезервированные имена Windows (`con.png`) и чрезмерная длина расширения приводились к непонятному отказу | Medium | High | Medium | закрыто 10.12.2026 решением ADR-056: файловая система манифеста описана портом `ManifestFileSystem`, исчезнувший путь возвращает `null` и попадает в `missingPaths`; исчезнувший корень даёт `InvalidManifestRootError` → `409 FILE_ALREADY_MISSING`; факт исчезновения фиксируется в журнале действий (`deletion.files_missing`); состояние каждого пути читается ровно один раз, второй полный обход дерева удалён; очистка временного файла дожидается закрытия потока, повторяется с паузой и не маскирует исходную ошибку; имя в хранилище получает безопасный префикс для зарезервированных основ и ограничивается по длине целиком (основа и расширение отдельно); сценарии закрыты тестами `tests/deletion-manifest-missing-file.test.mjs`, `tests/deletion-manifest-single-walk.test.mjs`, `tests/asset-import-cleanup.test.mjs`, `tests/asset-import-file-name.test.mjs` | закрыт 10.12.2026 (ADR-056) |
| R-92 | Студия читала и накапливала данные дороже, чем требовалось: `GET /jobs?limit=N` читал всю таблицу `jobs` и резал её в JavaScript; `assets.listByProject` возвращал всю библиотеку проекта; диагностика storage обходила дерево синхронно (`readdirSync` + `lstatSync` на каждый файл) прямо в HTTP-запросе и падала на исчезнувшем файле; чтение канонических материалов было N+1 (`2 + 2A + V` запросов — 242 на 20 материалах по 10 версий); `moveAndVerify` перечитывал манифест на каждой строке (O(n²) на каталоге с сотнями кадров); `job_logs` и `audit_logs` росли бессрочно вместе с базой и её бэкапами | Medium | High | Medium | закрыто 11.12.2026 решением ADR-057: пределы применяются в SQL (`jobs.list` — `.limit()` с вторичной сортировкой по `id`; `assets.listByProject` — `limit`/`offset` с `DEFAULT_ASSET_LIST_LIMIT = 500` и контрактом `assetListQuerySchema`); связанные данные читаются пачками (`findRevisionSuccessors`, `AssetSceneLinkRepository.listByAssets`, `listVersionsByAssets`, `findNamesByIds`, `findIdsByCanonicalVersions`); диагностика storage стала асинхронной с TTL-кэшем 30 с и сбросом после импорта и удаления; манифест операции удаления читается один раз, состояния пишутся пачками одной транзакцией; журналы имеют срок хранения `app_settings.log_retention_days` (по умолчанию 180 дней), а журнал карантина (`deletion.*`) хранится бессрочно; сценарии закрыты тестами `tests/job-list-limit.test.mjs`, `tests/asset-list-pagination.test.mjs`, `tests/storage-diagnostics-async.test.mjs`, `tests/canonical-list-query-count.test.mjs`, `tests/deletion-manifest-queries.test.mjs`, `tests/log-retention.test.mjs` | закрыт 11.12.2026 (ADR-057) |
| R-93 | Ответы backend API расходились с сохранённым состоянием, а отказы называли не ту причину: правка эпизода требовала живого профиля роли даже без смены роли; профиль выдачи архивировался под живыми эпизодами и ломал их редактирование; `PATCH /scenes/:id` отвечал переданным запросом и терял сохранённую композицию; `changedFields` перечислял все переданные поля, поэтому идемпотентный PATCH выглядел как правка; архивный проект читался не во всех модулях; передача текущего master-растра отклонялась как `MASTER_FORMAT_IMMUTABLE`; исчезнувший файл отдавался как `500 INTERNAL_ERROR` | Medium | High | Medium | закрыто 11.12.2026 решением ADR-058: роль профиля проверяется только при фактическом назначении, архивирование используемого профиля отклоняется (`OUTPUT_PROFILE_IN_USE`, подсчёт эпизодов по роли одним SQL-запросом); ответ сцены собирается из сохранённого значения вместе с зарезервированным ключом `composition`, `changedFields` считается по факту изменения (JSON сравнивается по содержимому); единая политика архивного проекта: чтение разрешено (`requireReadableProject`), запись запрещена (`requireActiveProject` → `409 PROJECT_ARCHIVED`) во всех модулях; передача текущего растра идемпотентна, фактическое изменение — `MASTER_FORMAT_IMMUTABLE`; отсутствующий файл даёт `404 NOT_FOUND`; реестр кодов приведён к одной записи на строку, worker-реестр бросает `DomainError('RENDER_ADAPTER_UNAVAILABLE')`; сценарии закрыты тестами `tests/episode-profile-validation.test.mjs`, `tests/scene-update-response.test.mjs`, `tests/project-archive-read-policy.test.mjs`, `tests/production-settings-idempotent-patch.test.mjs`, `tests/file-response-missing.test.mjs` | закрыт 11.12.2026 (ADR-058) |
| R-94 | Интерфейс не давал остановить тяжёлую операцию и сообщал неверную причину отказа: импорт файлов нельзя было отменить и не было видно прогресса; запросы ждали ответа бесконечно; любая не-`ApiError` превращалась в «Backend недоступен», поэтому ошибка в коде страницы выглядела как мёртвый сервер; карточка задачи каждые полторы секунды перечитывала журнал целиком, а журнал растёт построчно; формат размера был продублирован и не знал гигабайт | Medium | High | Medium | закрыто 11.12.2026 решением ADR-059: импорт отправляется через `XMLHttpRequest` с прогрессом и отменой по `AbortSignal` (кнопка «Отменить импорт»); каждый запрос имеет предел ожидания 30 с (`requestTimeoutMs`) и отказ «Backend не ответил за N с»; `toApiError` различает доменный отказ, отмену (`REQUEST_ABORTED`), ошибку транспорта (`TransportError` → `BACKEND_UNAVAILABLE`) и ошибку кода интерфейса (`CLIENT_ERROR` с полным описанием в консоли); `useResource` отмену не считает отказом; журнал задачи читается постранично (`limit`, `before`, `hasMore`, `nextBefore`), предел применяется в SQL, карточка опрашивает состояние чаще журнала, а завершённой задачи читает журнал целиком постранично; формат размера вынесен в `apps/frontend/src/shared/format-bytes.ts` и знает гигабайты; сценарии закрыты тестами `apps/frontend/src/shared/api/client.test.ts`, `apps/frontend/src/shared/api/errors.test.ts`, `apps/frontend/src/shared/format-bytes.test.ts`, `apps/frontend/src/modules/jobs/JobPage.test.ts`, `tests/job-log-pagination.test.mjs` | закрыт 11.12.2026 (ADR-059) |
| R-95 | Персонаж нельзя подготовить к анимации: у него нет частей тела, костей, опорных точек, поз и голоса, поэтому сценарий, раскадровка, монтаж и контроль качества работают с плоской картинкой; повторное производство невозможно, потому что сцена помнит только один утверждённый канониный материал | High | Critical | High | закрыто 12.12.2026 решением ADR-060: производственный профиль — отдельная сущность (`character_production_profiles`, `character_production_profile_versions`, `scene_character_profile_references`) с версиями и своим approval-циклом; документ версии валидируется Zod-схемой и доменными правилами (циклы костей, чужие материалы, отсутствие частей); «не более одной утверждённой версии» держит partial unique index `uq_character_profile_one_approved`; версия, привязанная к сцене, не архивируется (`CHARACTER_PROFILE_IN_USE`), и утверждение новой версии отказывает, пока прежняя используется; математика рига считается в одном модуле `@mig-studio/shared`, поэтому предпросмотр и будущий рендер не расходятся; сцена фиксирует точную версию профиля; сценарии закрыты тестами `tests/character-production-profile.test.mjs`, `packages/database/tests/character-production-invariants.test.mjs`, `packages/shared/tests/rig.test.mjs`, `apps/frontend/src/modules/characters/CharacterProductionPage.test.ts` | закрыт 12.12.2026 (ADR-060) |
| R-96 | Движение персонажа не существует: в студии нет библиотеки повторно используемых анимационных клипов, нет длительности, скорости, переходов и комбинирования движений, нет синхронизации с репликой; движение имитируется выражениями FFmpeg (`idle`, `talking`, `gesture_wave`), а персонаж в кадре остаётся плоской картинкой, поэтому сценарий, раскадровка, монтаж и контроль качества не могут опереться на движение, а повторное производство эпизода невозможно | High | Critical | High | закрыто 12.12.2026 решением ADR-061: анимационные клипы — библиотека проекта (`animation_clips`) с lifecycle `draft → pending_approval → approved → archived`, иммутабельным документом после утверждения (`ANIMATION_CLIP_IMMUTABLE`) и ограничениями имени, которые держит сама БД (`uq_animation_clip_active_name`, `uq_animation_clip_one_approved`); клип адресует семантические роли костей, поэтому переносим между персонажами, а совместимость с профилем (`boneRoles`) проверяется при постановке (`SCENE_COMPOSITION_INVALID`); документ клипа валидируется доменом (`ANIMATION_CLIP_INVALID`); движение слоя задаётся сегментами клипа с длительностью, скоростью и кроссфейдом, а при их отсутствии подставляются `idle` на всё время слоя и `talk` на интервал каждой реплики персонажа; математика клипа считается одним модулем `@mig-studio/shared`, поэтому предпросмотр и кадр не расходятся; кадр сцены собирает сам worker (FFmpeg декодирует слои в raw RGBA, worker складывает части персонажа по ригу и клипу и отдаёт кадры в FFmpeg через stdin) — в кадре персонаж из частей, а не плоская картинка; сценарии закрыты тестами `tests/animation-clips.test.mjs`, `packages/database/tests/animation-clip-invariants.test.mjs`, `packages/shared/tests/animation.test.mjs`, `tests/stage15-multi-layer-render.test.mjs`, `apps/frontend/src/modules/animations/AnimationClipsPage.test.ts` | закрыт 12.12.2026 (ADR-061) |
| R-97 | Производственный цикл не начинается с текста: сценарий — свободный текст без ревизий и approval-цикла, у кадра нет типа, движения камеры и места действия, раскадровки нет (показать постановщику лист кадров нечем), а локации не переиспользуются между эпизодами — «комната Геры» в двух эпизодах это два разных файла; кроме того, при переносе реплик в постановку теряется уже сгенерированный голос, поэтому каждый эпизод начинается заново | High | Critical | High | закрыто 12.12.2026 решением ADR-062: сцена — это кадр (в `scenes` добавлены `script_id`, `heading`, `location_id`, `shot_type`, `camera_movement`, а длительность остаётся существующей `duration_seconds`, чтобы у кадра не было двух источников правды); сценарий эпизода — ревизия (`episode_scripts`) с lifecycle `draft → pending_approval → approved → archived`, иммутабельным утверждённым снимком (`EPISODE_SCRIPT_IMMUTABLE`) и ограничениями, которые держит сама БД (`uq_episode_scripts_active`, `uq_episode_scripts_approved`); строки реплик и действий принадлежат сцене (`script_lines`) с непрерывным уникальным порядком, отдельной операцией перестановки и правилами `action`/`dialogue` (`SCRIPT_LINE_INVALID`); локации — переиспользуемые места действия проекта (`locations`) с фоном из Asset Manager категории `backgrounds` того же проекта (`LOCATION_INVALID`), уникальным именем среди неархивированных (`uq_locations_active_name`) и preflight-запретом удаления фонового ассета (`DELETE_TARGET_IN_USE`); раскадровка — производная модель, а не хранилище: `GET /episodes/:episodeId/storyboard` собирает лист кадров из сцен, строк, локаций и композиций при каждом чтении, а математика оценки речи и тайминга живёт в одном модуле `@mig-studio/shared`, поэтому браузер и сервер показывают одинаковый хронометраж; `POST /scenes/:sceneId/script/sync` переносит реплики в композицию, сохраняя идентификатор строки (а значит — уже сгенерированный голос), привязывает говорящего и оставляет слои композиции нетронутыми; сценарии закрыты тестами `tests/script-storyboard.test.mjs`, `packages/database/tests/script-storyboard-invariants.test.mjs`, `packages/shared/tests/storyboard.test.mjs`, `tests/stage16-script-to-render.test.mjs`, `apps/frontend/src/modules/storyboard/StoryboardPage.test.ts`, `apps/frontend/src/modules/storyboard/LocationsPage.test.ts` | закрыт 12.12.2026 (ADR-062) |
| R-98 | Между «кадр готов» и «эпизод готов» нет ни монтажа, ни единого файла: переход между кадрами и музыку поверх речи сказать нечем (нет ни сущности, ни API), тип задачи `assemble_episode` объявлен в реестре с этапа 1, но исполнителя у него нет — worker умеет только `render_scene`; вертикальный профиль 9:16 и превью 720p существуют как профили и как намерение, но ни один из них не получается из готовых кадров; без файла эпизода невозможны ни контроль качества, ни повторное производство, ни сдача серии | High | Critical | High | закрыто 12.12.2026 решением ADR-063: таймлайн — производная модель из сцен (отдельной сущности «кадр монтажа» не появилось), хранятся только переходы (`episode_transitions`) и аудиодорожки (`episode_audio_tracks`); жёсткая склейка — отсутствие перехода, а не запись; переход накладывает кадры, поэтому длительность эпизода равна сумме кадров минус переходы, и математика живёт в одном модуле `@mig-studio/shared` (`timeline.ts`) — длина на экране и длина собранного файла не расходятся; длительность дорожки не хранится, а берётся из измеренной длительности ассета, а `ON DELETE NO ACTION` не даёт удалить используемый материал молча; эпизод собирается из уже отрендеренных сцен (рисование кадра остаётся за `render_scene`), снимок сборки кладёт backend, поэтому клиент не может подменить путь, длительность или профиль (`ASSEMBLY_SCENE_RENDER_MISSING`, `ASSEMBLY_EMPTY`, `ASSEMBLY_FAILED`); worker выполняет три прохода FFmpeg — master (`concat` для жёсткой склейки, `xfade`+`acrossfade` для перехода, нормализация `settb=AVTB,setpts=PTS-STARTPTS` иначе смешанный монтаж падает на несовпадении timebase), адаптированный 9:16 и превью 1280×720 — и проверяет каждый результат `ffprobe`; safe area проверяется backend'ом до постановки (`ADAPTATION_CHECK_FAILED`), потому что обрезанный персонаж хуже честного отказа; сценарии закрыты тестами `tests/episode-assembly.test.mjs`, `packages/database/tests/assembly-invariants.test.mjs`, `packages/shared/tests/timeline.test.mjs`, `tests/stage17-assembly.test.mjs`, `apps/frontend/src/modules/assembly/AssemblyPage.test.ts` | закрыт 12.12.2026 (ADR-063) |
| R-100 | Окружение и дополнительные материалы приходится делать вручную: фон локации и детали кадра нельзя получить внутри студии — «комната Геры» в третьем эпизоде должна быть другим файлом, чем во втором, а единственный путь — нарисовать в сторонней программе и импортировать; при этом наивное подключение генератора хуже отсутствия генератора: облачный сервис нарушает требование «ни одного облачного запроса», неподтверждённая лицензия модели делает картинку юридически непригодной, а сгенерированный персонаж незаметно подменяет канонический материал; тяжёлые модели делят одну VRAM, поэтому две генерации одновременно приводят к отказу | Medium | High | Medium | закрыто 12.12.2026 решением ADR-065: **ComfyUI — необязательный вспомогательный источник**, а не обязательная зависимость: отсутствие сервера не ломает startup, остальные восемь этапов и тесты; **адрес обязан быть loopback** (`127.0.0.1`, `::1`, `localhost`) — проверка при записи настроек, при постановке задачи и в worker'е перед обращением к сети, поэтому «ни одного облачного запроса» гарантирована кодом, а не обещанием; **модель — запись с лицензионной цепочкой** (`generation_models`, устроена как `voice_models`), генерация разрешена только при `status = approved` и `commercial_use_status = approved` (`GENERATION_MODEL_NOT_APPROVED`, `GENERATION_MODEL_LICENSE_RESTRICTED`), а сводка лицензии копируется в метаданные материала; **файл модели проверяется локально до постановки** (`GENERATION_MODEL_FILE_MISSING`), чтобы минуты не тратились на заведомо падающий workflow; **тяжёлая работа — в worker'е** с `concurrency = 1` (VRAM не делится), встроенным workflow `txt2img` поверх `CheckpointLoaderSimple` и обязательным `POST /free` после результата; произвольные workflow-графы (ControlNet, Flux, img2img) не исполняются; **снимок кладёт backend**, клиент не может подменить workflow, модель, промпт, seed и адрес, а общий API задач тип `generate_image` не принимает; **результат — материал каталога**: штатная публикация переносит файл в `renders/<job-id>/`, затем узкий порт `JobMaterializer` регистрирует его в Asset Manager идемпотентно по checksum, а сбой регистрации переводит задачу в `failed` (`GENERATION_ASSET_REGISTRATION_FAILED`), а не оставляет «картинку без прав»; **персонажи этот путь не создаёт** — канонические материалы меняются только через Canonical Workflow; сценарии закрыты тестами `tests/generation-models.test.mjs`, `tests/generation-request.test.mjs`, `packages/media-core/tests/image-generation-workflow.test.mjs`, `workers/media-worker/tests/generate-image.test.mjs`, `tests/stage19-image-generation.test.mjs`, `apps/frontend/src/modules/generation/GenerationPage.test.ts` | закрыт 12.12.2026 (ADR-065) |

## 5. Детальный анализ критических областей

### 5.1. Remotion и Node.js

Совместимость технически подтверждена:

- Remotion 4.0.548 требует Node.js `>=16`;
- Node.js 24.23.0 удовлетворяет этому требованию;
- peer dependency `react >=16.8.0` удовлетворяется React 19.3.1;
- renderer выполняется отдельным process, поэтому его memory pressure не смешивается с Vue runtime.

Остаются эксплуатационные риски:

- Remotion требует browser/headless Chromium и FFmpeg/ffprobe для render;
- client-side render имеет telemetry по умолчанию;
- server-side render для Free License не имеет automatic telemetry, но условия актуальной лицензии нужно перепроверять перед обновлением;
- применимость Free License к сценарию локального single-user automation tool разобрана в `docs/research/REMOTION_LICENSE_ANALYSIS.md` и выглядит применимой, но письменного подтверждения нет;
- все `@remotion/*` packages должны иметь одну exact version;
- renderer не должен импортироваться в Vue frontend;
- renderer не должен попадать в root dependency graph: каталог вне root workspaces, отдельный lockfile, CI-проверка состава root lockfile;
- дерево `@remotion/renderer@4.0.548` содержит 6 High advisory (`ws 8.0.0–8.22.2`, затрагивает локальный WebSocket-сервер renderer'а): advisory зафиксированы как риск R-76, исправление не выполняется на текущем этапе, автоматическое обновление с breaking changes запрещено без анализа.

Решение: использовать server-side renderer, отдельно проверять network logs и подготовить binaries до offline acceptance. До письменного подтверждения применимости лицензии renderer остаётся optional-компонентом, а `RenderAdapter` тестируется fake-реализацией. Настоящий Remotion render не входит в acceptance criteria Foundation.

### 5.2. Vue и отдельный React-модуль

Vue и React технически совместимы как соседние npm packages, но смешивать их в одном browser bundle нельзя:

- это увеличивает размер и complexity;
- ownership двух UI trees в одной composition неясен;
- Remotion renderer требует Node/browser runtime, отличный от Vue application runtime.

Решение: `apps/frontend` зависит только от Vue. `optional/remotion-renderer` имеет собственную React dependency graph и запускается отдельным Node process; каталог не входит в root npm workspaces, поэтому root `npm ci` не устанавливает React/Remotion (ADR-031). Обмен — versioned JSON file/stdin, а не shared component tree.

### 5.3. Лицензии бесплатных инструментов

| Инструмент | Что бесплатно | Что нельзя считать автоматически разрешённым |
|---|---|---|
| Remotion | source access и Free License для подходящих entities | OSI open source не является; размер команды, automation/service distribution и codec patents имеют отдельные условия; применимость к нашему сценарию разобрана, но письменного подтверждения нет |
| FFmpeg | исходный код LGPL-2.1+ | конкретная binary build может содержать GPL/non-free components; patents не решаются лицензией FFmpeg; сборка не встраивается в приложение |
| OpenToonz | BSD 3-Clause source и binary use | third-party directories имеют отдельные notices; `thirdparty` нельзя считать одним BSD |
| ComfyUI | GPL-3.0 source | custom nodes/models имеют отдельные лицензии; output rights не гарантированы автоматически; redistribution требует review |
| Piper engine | maintained fork GPL-3.0-or-later (`OHF-Voice/piper1-gpl`); archived fork MIT | voice не наследует автоматически права engine; MODEL_CARD описывает лицензию только собственного датасета голоса; цепочку дообучения нужно проверять отдельно |
| SQLite | public domain | embedded third-party build всё равно проверяется на package provenance |
| Vue/Vite/React/Drizzle/Fastify/better-sqlite3 | permissive MIT/Apache-2.0 | сохраняются notice obligations при redistribution |

Практическое правило: «open source» и «бесплатно» не равны «без условий для коммерческого распространения».

### 5.4. Ограничения 16 GB RAM

Точные значения зависят от модели, browser, frames и настроек, поэтому фиксируются design budgets, а не несуществующие measurements.

| Процесс | Ожидаемая нагрузка | Политика |
|---|---|---|
| Backend + SQLite | десятки MB | один процесс |
| Vue browser | сотни MB, зависит от asset previews | thumbnails/lazy loading, без тяжёлых canvases на dashboard |
| Remotion + Chromium | от сотен MB до нескольких GB | concurrency 1, отдельный process, preview resolution limit |
| FFmpeg encode | зависит от codec/resolution | один encode, progress/cancel, disk preflight |
| ComfyUI | VRAM и RAM сильно зависят от model/workflow | не запускать автоматически, offload/quantization после профиля |
| Python/Piper | обычно ниже GPU workload | CPU job, один concurrent TTS по умолчанию |

Системные правила:

- heavy workers не стартуют вместе с backend;
- browser tab и ComfyUI не должны одновременно выполнять production render без resource check;
- job имеет timeout, heartbeat и cancellation;
- failed process удаляется, temporary output очищается;
- concurrent render count по умолчанию `1`.

### 5.5. Сохранность канонических материалов

Защита строится на нескольких независимых уровнях:

1. **Физический:** отдельный canonical root, UUID directories, read-only workflow.
2. **Database:** immutable content fields, delete trigger, `RESTRICT` references, one approved version index.
3. **Application:** отдельный module interface, explicit confirmation, SHA recheck, no generic path input.
4. **Audit:** actor, action, entity, reason, old/new checksums.
5. **Operations:** atomic import, backup manifest, restore verification, missing/corrupt state.

Одного filesystem read-only attribute недостаточно, поэтому оно не является основным механизмом.

### 5.6. Работа без интернета

Core acceptance требует, чтобы при недоступной сети продолжали работать:

- startup backend и migrations;
- project/episode/character CRUD;
- Bible editing и редактирование Production Settings и Output Profiles;
- asset import/search/metadata;
- canonical import/approval;
- demo job;
- logs и audit.

Не должны блокировать core:

- проверка ComfyUI/Piper/OpenToonz;
- проверка registry online;
- Remotion automatic binary download;
- telemetry;
- обновление dependency metadata.

Перед offline test должны быть заранее установлены npm packages. Если тест выполняется на clean machine без cache, отсутствие сети делает невозможной именно чистую установку, но не использование уже установленной студии. Поддерживаемый offline-install путь — перенос npm `_cacache` и `npm ci --offline`; portable single-file поставка и prepared portable bundle не реализуются.

### 5.7. Переносимость на другой компьютер

Минимальный перенос:

```text
source tree + package-lock.json
storage/database/
storage/projects/
storage/assets/
storage/renders/
configuration manifests
```

Не переносится по умолчанию:

```text
node_modules/
storage/cache/
storage/temp/
storage/quarantine/
npm cache
```

Опционально переносятся отдельно:

```text
FFmpeg binaries
Remotion browser bundle
ComfyUI models/custom nodes
Piper voices
OpenToonz installation
```

При переносе выполняется:

1. `npm ci`;
2. migrations;
3. path validation;
4. database integrity check;
5. canonical checksum verification;
6. optional tool availability report.

Пользовательские данные (database, projects, assets, renders) переносятся отдельно от каталога установки приложения: storage root задаётся конфигурацией и по умолчанию располагается вне install directory. Обновление или переустановка приложения не должна затрагивать storage root.

## 6. Контроль ресурсов и диска

### 6.1. Рекомендуемые directories

| Data | Рекомендуемый root | Причина |
|---|---|---|
| Project storage | `D:\Projects\MiG-Studio\storage` | 78.89 GB free |
| npm cache | пользовательский cache на D | на C только 14.47 GB free |
| ComfyUI models | отдельный D path | multi-GB weights |
| Piper voices | отдельный D path | model files + MODEL_CARD + локальная копия MODEL_CARD в проекте |
| import staging | `storage/temp` с quota | потоковая запись и лимиты 1 GB / 5 ГБ ограничивают расход |
| temp renders | `storage/temp` с quota | избегает случайного заполнения C |
| удаляемые файлы | `storage/quarantine/<operation-id>` с quota | изолирует файлы до физического удаления; срок хранения и квота задаются в `app_settings.quarantine_policy`, числовое значение не назначено (ADR-046) |

### 6.2. Предварительные budgets

| Категория | Стартовый budget | Действие при превышении |
|---|---:|---|
| npm cache | 2 GB | cleanup/cache relocation |
| Remotion previews | 10 GB | удалить старые preview |
| production renders | 30–50 GB | retention prompt/archive |
| ComfyUI models | не фиксирован до выбора model | manifest и quota |
| backups | отдельный external disk рекомендуется | не хранить несколько backup только на D |
| quarantine | не назначен (ожидает подтверждения владельца) | автоочистка выключена до выбора срока; рост карантина виден в diagnostics |

Budgets являются planning values и пересматриваются после первых реальных renders.

## 7. Стратегия реагирования

| Уровень | Правило |
|---|---|
| Critical | блокирует release/merge; требуется explicit owner и исправление |
| High | требует mitigations и gate до соответствующего этапа |
| Medium | принимается с monitoring/test plan; пересматривается каждый этап |
| Low | фиксируется в backlog или design notes |

Ни один риск R-09, R-11, R-20, R-29, R-30 или R-34 не может быть принят как «известный и позже исправим» перед выпуском рабочей версии. Риски корректирующего прохода ревью R-48, R-49, R-50, R-51, R-55, R-57, R-60, R-63 и R-64 имеют тот же статус: они не принимаются как «известные и позже исправленные». Риски второго корректирующего прохода R-67, R-68 и R-70 — того же класса Critical-impact: потеря пользовательских данных, публикация устаревшего результата и обход browser perimeter не принимаются как «известные и позже исправленные». R-66, R-69 и R-71 требуют mitigations и соответствующих gates до закрытия Foundation.

## 8. Release gates по рискам

### Foundation

- Node version обновлён, фактические node/npm версии зафиксированы в setup-отчёте;
- отдельная проверка установки и запуска Windows `better-sqlite3` под Node.js `24.23.0` passing, отчёт сохранён (пройдена 06.12.2026, `docs/reports/SETUP_GATE_DECISIONS_REPORT.md`);
- typecheck проходит на TypeScript `6.0.3` с `vue-tsc 3.4.0`;
- canonical tests passing;
- path traversal tests passing;
- safe error tests passing;
- startup без optional tools passing;
- offline CRUD smoke passing;
- restart persistence passing;
- migration integrity passing;
- seed не создаёт fake characters/images/episodes;
- import потоковый, лимиты 1 GB / 5 ГБ применяются и настраиваются;
- Production Settings отделены от Project Bible;
- archive-only project lifecycle проверен: delete endpoint отсутствует, archive сохраняет данные, сцены и ассеты;
- Remotion не является обязательной зависимостью, Render Adapter работает с fake-реализацией;
- root `npm ci` не устанавливает Remotion/React-зависимости: renderer вне root workspaces, проверка по root lockfile и `npm ls` (R-53);
- browser HTTP perimeter проверен: Host, Origin, `X-Mig-Request`, `Sec-Fetch-Site` дают зафиксированные коды отказа; CLI-запросы без Origin проходят (R-50, R-51, R-52);
- approval canonical version атомарен и идёт в порядке archive-old → approve-new; rollback восстанавливает прежнюю approved version (R-48, R-49);
- межпроектные связи отклоняются SQLite; `PRAGMA foreign_key_check` пуст (R-55);
- Worker Protocol формализован: handshake, heartbeat timeout, cancellation, retry, идемпотентность повторных попыток (R-56, R-57);
- Project Bible содержит только правила; структурированные данные персонажей отсутствуют (R-58);
- `voice_models` не допускает дубликатов в пределах scope (R-59);
- удаление файла проходит через quarantine и журнал операций; recovery идемпотентен (R-60);
- политика архивирования при активных jobs соблюдается; фоновые операции не меняют архивный проект (R-61, R-62);
- удаление сцены не теряет результаты завершённых jobs, audit logs и canonical materials (R-63, R-64);
- для каждого замечания ревью существует документированный test case (R-65);
- nullability каждой колонки совпадает с реестром 2.5.1; доменная необязательность выражена пустым значением, а не `NULL` (R-66);
- удаление файла и дерева идёт через manifest; посторонние и используемые файлы не удаляются (R-67);
- worker не публикует результат; `job_attempts.seq` монотонен; позднее сообщение отклоняется с `STALE_ATTEMPT_REJECTED` (R-68);
- master-холст закреплён `16:9`; `9:16` существует только как `adapted`-профиль; проверка композиции адаптации выполняется backend'ом (R-69);
- browser perimeter проверен на уровне `inject`-тестов (таблица решений целиком) и на browser-level (cross-site, sandboxed iframe, DNS rebinding) (R-70);
- карантин восстанавливаем до физического удаления; гонка restore/cleanup имеет ровно одного победителя; срок хранения не назначен и автоочистка выключена (R-71);
- публикация результата захватывается атомарно в состояние `publishing`; durable-манифест публикации сохранён до `rename`; финальный путь вычисляет backend (R-72);
- пути манифеста канонизированы, symlink не следует и не попадает в манифест, корень удаления проверяется по allowlist (R-73);
- каждое состояние операции удаления имеет владельца: `aborted` откатывает перемещённые файлы и не оставляет строку операции (R-74);
- восстановление не перезаписывает существующий файл и проверяет checksum до возврата (R-75);
- удаление проекта при живых jobs отклоняется ограничениями БД, а не падает с `CHECK constraint failed`; порядок «открепить jobs → удалить проект» зафиксирован (R-74).
- доменные repositories реализованы в backend-модулях, `packages/database` остаётся слоем хранения, generic repository framework в нём отсутствует (R-79, ADR-052);
- version-контракт и транспортные коды ошибок зафиксированы в ADR-050 и ADR-051 и совпадают с `packages/contracts` и `docs/ARCHITECTURE.md` §6.2.1, §6.3; второго реестра кодов в проекте нет (R-81);
- TC-02-04 соответствует ADR-045 и таблице решений §14.1.1, строка 4 (R-82).
- проверка внешних инструментов не выполняется в пути запроса и при открытой базе; она идёт параллельно под дедлайном, чтение реестра не пишет в БД, выбранная голосовая модель не подменяется, длительность аудио измеряется один раз, таймаут завершает дерево процесса (R-90, ADR-055).
- исчезнувший файл — доменный исход операции удаления: путь попадает в `missingPaths` и в журнал действий, операция отвечает `409 FILE_ALREADY_MISSING`; манифест строится одним обходом дерева, очистка временного файла импорта не маскирует исходную ошибку, имя файла в хранилище безопасно для Windows и ограничено по длине (R-91, ADR-056).
- стоимость чтения не растёт вместе с таблицами: пределы применяются в SQL, связанные данные читаются пачками, диагностика storage асинхронна и кэшируется, манифест операции удаления читается один раз; журналы имеют срок хранения, журнал карантина хранится бессрочно (R-92, ADR-057).
- ответы backend совпадают с сохранённым состоянием: роль профиля проверяется только при назначении, используемый профиль не архивируется, `changedFields` считает только реальные изменения, архивный проект читается во всех модулях и не принимает запись, текущий master-растр передаётся идемпотентно, исчезнувший файл отдаётся как `404 NOT_FOUND` (R-93, ADR-058).
- интерфейс управляет тяжёлыми операциями и честно называет причину отказа: импорт отменяем и показывает прогресс, у запросов есть предел ожидания, доменный отказ, отмена, ошибка транспорта и ошибка кода интерфейса различаются, журнал задачи читается постранично, формат размера общий и знает гигабайты (R-94, ADR-059).
- персонаж подготовлен к анимации: у него есть части тела со ссылками на материалы, кости, позы и голос, версия документа неизменяема после утверждения, «не более одной утверждённой версии» держит сама БД, используемая версия не архивируется, а предпросмотр и рендер считаются одним кодом (R-95, ADR-060).
- движение — содержимое студии: клипы живут в библиотеке проекта с approval-циклом и иммутабельным документом, клип адресует семантические роли костей, движение слоя задаётся сегментами с длительностью, скоростью и кроссфейдом, при отсутствии сегментов подставляются `idle` и `talk` по репликам, математика клипа считается одним модулем, а кадр собирает worker — в кадре персонаж из частей по ригу (R-96, ADR-061).
- производственный цикл начинается с текста: сцена — это кадр, сценарий эпизода — ревизия с approval-циклом и иммутабельным утверждённым снимком, строки реплик принадлежат сцене, локации — переиспользуемые места действия проекта с фоном из Asset Manager, раскадровка — производная модель с общим модулем математики речи и тайминга, а перенос реплик в постановку сохраняет уже сгенерированный голос (R-97, ADR-062).
- эпизод — файл, а не набор кадров: таймлайн — производная модель из сцен, хранятся только переходы и аудиодорожки, переход накладывает кадры, математика таймлайна живёт в одном модуле, эпизод собирается из уже отрендеренных сцен, а снимок сборки кладёт backend (R-98, ADR-063).
- повторное производство стоит как правка одной сцены: отпечаток кадра — производная величина от канонического JSON снимка, кэш рендеров и отчёт контроля качества не хранятся, пакетный рендер переиспользует готовые кадры, упавшая сцена ставится заново, а сборка берёт только актуальные рендеры и проходит preflight с фиксированным порядком гейтов (R-99, ADR-064).

### Automation

- ComfyUI/Piper license inventory завершён;
- реестр voice-моделей заполнен, для каждой voice проверены MODEL_CARD, лицензия датасета, базовая модель и цепочка обучения;
- FFmpeg поставляется пользователем: версия, build configuration и состав capabilities проверены и задокументированы;
- ComfyUI запускается только вручную;
- memory/disk budget измерен на целевой модели;
- generated output сохраняется с provenance.

### Render и distribution

- Remotion license mode подтверждён письменно, renderer переведён в обязательную зависимость отдельным ADR;
- перед установкой renderer'а проведён отдельный аудит advisory дерева `@remotion/renderer@4.0.548` (6 High в `ws`) и проверка совместимости; автоматическое обновление с breaking changes не выполнялось (R-76);
- FFmpeg build provenance и notices проверены;
- browser/FFmpeg binaries доступны offline;
- codec/patent distribution strategy утверждена;
- render concurrency и memory limits измерены;
- backup restore на другой машине проверен.

## 9. Текущие ограничения аудита

1. Проверена availability команд, но не установлены и не запущены FFmpeg, ComfyUI, OpenToonz и Piper.
2. Обязательная проверка установки и запуска `better-sqlite3` под Node.js `24.23.0` на Windows выполнена 06.12.2026: изолированная установка `13.2.0` и полный root `npm ci --strict-allow-scripts` проходят, функциональная проверка драйвера — 17/17 PASS, отчёт `docs/reports/SETUP_GATE_DECISIONS_REPORT.md`. Проверка выполнялась без подключения SQLite к приложению: схема БД и миграции появляются на этапе 2.
3. Не выполнен реальный render и не измерен peak memory.
4. Не установлен Git repository в текущей директории.
5. Точная VRAM целевой RTX 4060 Laptop не прочитана через системный query; для ComfyUI нужен отдельный device profile.
6. Лицензионная таблица основана на официальных источниках, но не заменяет legal opinion для конкретной юрисдикции и distribution model.
7. Node 24.11 нельзя считать финальным toolchain, потому что он ниже Vue prerequisite.
8. Применимость Remotion Free License разобрана по опубликованным условиям, но письменного подтверждения от Remotion нет.
9. MODEL_CARD и цепочка `ru_RU-denis-medium` проверены по репозиторию voices; локальная копия голоса не скачивалась и не проверялась на соответствие rdh-версии.
10. Совместимость TypeScript `6.0.3` с каждым supporting package подтверждается только по peer dependencies и заявленным диапазонам: фактический typecheck/build выполняется после установки.
11. Реализация второго и третьего корректирующих проходов не выполнялась: проверки nullability, manifest-инвариантов, монотонности fencing token, атомарности захвата публикации и правил perimeter — документальные и изолированные SQL-проверки, а не работающее приложение.
12. Browser-level сценарии (cross-site, sandboxed iframe, DNS rebinding) зафиксированы как обязательные тесты, но ещё не исполнены: браузерный harness в проекте отсутствует.
13. Третий корректирующий проход проверял модель документации, а не поведение системы: симуляции fencing и карантина исполнялись как отдельные сценарии по шагам, описанным в документах. Утверждение «протокол корректен» означает «протокол описан непротиворечиво и исполняем по описанным шагам», а не «код это реализует» — кода ещё нет.
14. Проверка удаления проекта при живых jobs выполнена на схеме, сгенерированной из документа; поведение реального persistence-драйвера (better-sqlite3) проверено только на уровне драйвера — установка, CRUD, транзакция, WAL, сохранность данных после повторного открытия; прикладная схема, миграции и реальные удаления ещё не реализованы (этап 2).

## 10. Решения, требующие приоритетного согласования

Закрытые согласованием 05.12.2026 решения вынесены в `docs/TECHNICAL_DECISIONS.md`, раздел 60.2; решения корректирующего прохода ревью — в разделе 60.1; решения второго корректирующего прохода аудита — в разделе 60.3; решения третьего корректирующего прохода аудита — в разделе 60.4; решения, закрытые 07.12.2026 при подготовке к Stage 4 (ADR-050, ADR-051, ADR-052), — в разделе 60.5. Приоритетные открытые вопросы:

1. Выбрать конкретную LGPL-compatible сборку FFmpeg и допустимую binary provenance; отдельно принять решение по codec patents.
2. Направить письменный запрос в Remotion и получить подтверждение применимости Free License к локальному single-user automation tool.
3. Определить fallback persistence-драйвера на случай неуспешной проверки `better-sqlite3` под Node.js `24.23.0`. **Закрыто 06.12.2026:** проверка пройдена, зафиксирован `better-sqlite3 13.2.0`, fallback (`node:sqlite`) не применяется; требования к MSVC Build Tools зафиксированы в ADR-023 (уточнение от 06.12.2026), отчёт — `docs/reports/SETUP_GATE_DECISIONS_REPORT.md`.
4. Утвердить первую партию commercial-safe voice-моделей Piper кроме `ru_RU-denis-medium` с MODEL_CARD review.
5. Определить значения по умолчанию для пользовательского хранилища и external backup target для canonical history и renders.
6. Подтвердить resource limits: heavy concurrency 1, preview 720p/30fps, лимиты импорта 1 GB / 5 ГБ как стартовые значения.
7. **Определить срок хранения и квоту для `storage/quarantine`.** Механизм зафиксирован в ADR-046: `app_settings.quarantine_policy` (`retention_days`, `quota_bytes`, `cleanup_interval_minutes`), очистку запускает backend при старте и по расписанию, восстановление возможно до физического удаления, гонка restore/cleanup разрешается условным `UPDATE`. Числовое значение не назначается произвольно. Варианты:

| Вариант | Значение | Обоснование | Последствие |
|---|---|---|---|
| A | `retention_days = 7`, `quota_bytes = 10 GB` | неделя достаточна, чтобы заметить ошибочное удаление; квота ограничивает риск переполнения диска | при массовом удалении возможен ранний purge только по явной команде |
| B | `retention_days = 30`, `quota_bytes = 25 GB` | максимальное окно восстановления | заметно выше расход диска |
| C | автоматический TTL выключен, только ручная очистка | нулевой риск непреднамеренной потери | карантин растёт бесконечно без квоты |

Ни один вариант не выбирается документацией: выбор принадлежит владельцу. До выбора варианта автоочистка не выполняется, UI предупреждает о неограниченном росте карантина. Осознанный размен: отсутствие непреднамеренной потери данных важнее экономии дискового пространства.
8. Утвердить allowlist кодеков по умолчанию для `output_profiles.codec` с учётом решения по codec patents (ADR-019, ADR-025, ADR-032).
9. Определить allowlist ролей Output Profile за пределами `master` и `adapted`; добавление иной роли — отдельный ADR (ADR-044).
10. Определить, нужен ли `Sec-Fetch-Dest` как сигнал допуска; сейчас он не используется и не входит в решение perimeter (ADR-045).
11. Определить штатное размещение локальных инструментов производства (FFmpeg, Piper, voice-модели) в поставке студии. Сейчас инструменты лежат в `tools/` вне репозитория и устанавливаются владельцем вручную; сборка MP4 и синтез речи без них невозможны, а ручной импорт аудио остаётся единственным путём звука без Piper.
12. Определить, нужен ли адаптер `assemble_episode` на текущем стеке FFmpeg (сборка эпизода из сцен) или эта остаётся в Roadmap «Animation and Render» вместе с Remotion-композициями.
