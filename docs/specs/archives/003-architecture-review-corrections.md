# Спецификация 003: корректирующий проход архитектуры по замечаниям ревью

## Цель

Внести в документацию M&G Studio одиннадцать корректирующих замечаний ревью (ISSUE-01…ISSUE-11), не начиная реализацию.

## Входит в работу

- атомарный approval canonical version с сохранением partial unique index;
- расширенная security model локального backend: Host, Origin, CSRF, DNS rebinding, разделение browser perimeter и worker IPC;
- реальная опциональность Remotion: отдельная opt-in установка вне root npm workspaces;
- модель Output Profiles для master 16:9 и adapted 9:16;
- целостность межпроектных связей через composite foreign keys;
- формальный протокол обмена сообщениями с worker process;
- однозначное определение Project Bible;
- модель уникальности `voice_models` с двумя partial unique index;
- безопасное удаление файлов через quarantine и startup recovery;
- политика архивирования проекта при активных jobs;
- политика удаления сцены при зависимых jobs и render outputs;
- новые ADR, REQ, RISKS и документированные test cases для всех замечаний.

## Не входит в работу

- создание приложения, frontend, backend, worker, workspace-пакетов и `package.json`;
- установка зависимостей, включая Remotion;
- создание базы данных, миграций и SQL-файлов проекта;
- запуск Remotion, FFmpeg, ComfyUI, OpenToonz или Piper;
- подключение внешних API и платных сервисов;
- генерация персонажей, изображений, аудио и видео;
- изменение художественных решений проекта «Мирон и Гера».

Допустимая локальная проверка: синтаксис и логика SQL-фрагментов проверяются in-memory SQLite через встроенный модуль `node:sqlite` без установки пакетов и без создания файлов проекта.

## Карта затрагиваемых документов

| Документ | Затрагиваемые разделы | ISSUE |
|---|---|---|
| `docs/DATABASE_SCHEMA.md` | 4.1, 4.2, 4.4–4.11, 4.12, 4.18, новые 4.19–4.20, 5, 6.1–6.8, 7, 3 (ER) | 01, 04, 05, 06, 07, 08, 09, 10, 11 |
| `docs/ARCHITECTURE.md` | 4, 6.1–6.4, 7.1–7.5, 8, 9, 10, 11, 12, 13, 14, 17 | 02, 03, 04, 05, 06, 09, 10, 11 |
| `docs/TECHNICAL_DECISIONS.md` | ADR-002, ADR-009, ADR-011, ADR-013, ADR-020, ADR-022, ADR-024, ADR-029…ADR-040, разделы 2, 43, 44 | 01–11 |
| `docs/ROADMAP.md` | 5.1–5.3, 6.2, 6.4, 8–10, 11–14 | 01–11 |
| `docs/RISKS.md` | 2.4, 3.1, 4 (R-48…R-65), 5, 8, 9, 10 | 01–11 |
| `docs/research/TOOLING_COMPATIBILITY.md` | 1.7, 7, 8.2 | 03 |
| `docs/research/REMOTION_LICENSE_ANALYSIS.md` | 7 (инженерные следствия) | 03 |
| `docs/TEST_SPECIFICATION.md` | новый документ | 01–11 |
| `memory.md`, `memory/05.12.2026.md` | ключевые решения, статус | 01–11 |

## Решения, которые остаются открытыми

- конкретная сборка FFmpeg и codec patents (H.264/HEVC/AAC);
- письменное подтверждение применимости Remotion Free License;
- fallback persistence-драйвера при неуспехе проверки better-sqlite3;
- перечень voice-моделей Piper кроме `ru_RU-denis-medium`;
- значения по умолчанию для storage root и направление backup;
- формат истории Production Settings;
- переход на TypeScript 7.x: номер будущего ADR перенесён с ADR-029 на ADR-040, поскольку ADR-029 занят решением об атомарном approval canonical version; номер не переиспользуется, история ADR не переписывается;
- формат распространения студии и проекта.

## Критерии приёмки

- ни одно замечание не оставлено без конкретного механизма и проверяемого результата;
- partial unique index `uq_canonical_one_approved` сохранён, порядок операций в approval transaction исправлен;
- порядок в approval transaction подтверждён исполняемой проверкой в in-memory SQLite;
- security model разделяет browser HTTP perimeter и внутренний worker IPC и содержит ожидаемые HTTP-ответы;
- root `npm ci` для Foundation не устанавливает React/Remotion-зависимости, и это проверяемо;
- Output Profiles и Production Settings имеют явную границу ответственности;
- межпроектные связи запрещены ограничениями SQLite, а не только проверками сервиса;
- worker protocol описан как формальный контракт с версионированием и идемпотентностью;
- `voice_models` имеет два partial unique index, покрывающих глобальный и проектный scope;
- удаление файла описано как quarantine + транзакция + recovery, идемпотентный при повторном запуске;
- архивирование проекта и удаление сцены имеют однозначную политику относительно jobs;
- для каждого из 11 ISSUE добавлены документированные test cases;
- ADR, REQ и RISKS непрерывны, междокументные ссылки указывают на существующие разделы;
- зависимости не устанавливались, миграции не создавались, приложение не создавалось.

## Порядок выполнения

1. SQL-проверка порядка approval и composite foreign key в in-memory SQLite.
2. `docs/DATABASE_SCHEMA.md`: таблицы, индексы, транзакционные инварианты, политики удаления и архивирования.
3. `docs/ARCHITECTURE.md`: security model, worker protocol, output profiles, deletion workflow, archive/delete policies, Remotion install boundary.
4. `docs/TECHNICAL_DECISIONS.md`: ADR-029…ADR-040 и уточнение ADR-002, ADR-009, ADR-011, ADR-013, ADR-020, ADR-022, ADR-024.
5. `docs/ROADMAP.md`: подэтапы, acceptance criteria, test strategy, гейты, трассировка REQ-27…REQ-37.
6. `docs/RISKS.md`: R-48…R-65 и release gates.
7. `docs/research/TOOLING_COMPATIBILITY.md` и `docs/research/REMOTION_LICENSE_ANALYSIS.md`: граница установки Remotion.
8. `docs/TEST_SPECIFICATION.md`: test cases для всех 11 ISSUE.
9. Проверка согласованности, обновление memory, перенос спецификации в архив.
