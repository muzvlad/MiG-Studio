# Спецификация 029: Корректность доменных ответов backend API

Статус: выполнено (11.12.2026). Реализация: ADR-058, REQ-50, R-93,
`docs/TEST_SPECIFICATION.md` TC-21-01…TC-21-06.

Основание: код-ревью `docs/reports/CODE_REVIEW_2026-12-10.md` §3.16 (P2), §3.17
(P2), §3.18 (шесть находок). Требования: `docs/ARCHITECTURE.md` §6.2 (REST API),
§6.3 (формат ошибки), §7.4, §7.5, §7.6, `docs/DATABASE_SCHEMA.md` §4.7
(`episodes`), §4.8 (`scenes`), §4.17 (`production_settings`), §4.19
(`output_profiles`), ADR-032, ADR-033, ADR-044.

## Контекст

Backend — единственный источник истины для интерфейса: ответ API должен
отражать фактически сохранённое состояние, а отказ должен быть понятен
пользователю. Ниже — находки, где ответ расходится с БД, а отказ приходит не
по той причине.

### Находка 1 (P2). Редактирование эпизода требует живых профилей ролей

`apps/backend/src/modules/episodes/episode-service.ts:185-188`:

```ts
const primaryProfileRole = input.primaryProfileRole ?? episode.primaryProfileRole;
const secondaryProfileRole = input.secondaryProfileRole ?? episode.secondaryProfileRole;
requireActiveProfile(options.outputProfiles, tx, episode.projectId, primaryProfileRole);
requireActiveProfile(options.outputProfiles, tx, episode.projectId, secondaryProfileRole);
```

`requireActiveProfile` (`:301-312`) отказывает `OUTPUT_PROFILE_ROLE_MISSING`,
если активного профиля роли нет. Проверка выполняется при любом редактировании
эпизода — даже если меняется только название, и даже если роль не передавалась.

Причина достижима: `output-profile-service.archive`
(`apps/backend/src/modules/projects/output-profile-service.ts:294-323`)
архивирует профиль без проверки того, ссылаются ли на него эпизоды. После
архивации любой `PATCH /episodes/:id` перестаёт работать, хотя профиль в
эпизоде остался прежним и ничего не изменилось.

### Находка 2 (P2). Ответ `PATCH /scenes/:id` не совпадает с сохранённой строкой

`apps/backend/src/modules/episodes/scene-service.ts:219-265`. В БД пишется
`mergeSceneMetadata(scene.metadataJson, input.metadata)` (`:233`), а в ответ
возвращается `metadata: input.metadata` (`:263`).

Уточнение к формулировке ревью: пользовательские метаданные **заменяются
целиком** — это задокументированное поведение
(`scene-service.ts:580-584`: «Пользовательские метаданные заменяются целиком
(поведение не меняется)»). Расхождение уже, но всё равно есть: зарезервированный
ключ `composition` при слиянии сохраняется (`:590-594`), а в ответе его нет,
потому что ответ собирается из `input.metadata`. То есть ответ не показывает
то, что лежит в строке `scenes.metadata_json`, и клиент, который применит
ответ как состояние сцены, потеряет постановку в своём локальном состоянии.

Там же `changedFields` (`:203-217`) считает изменёнными все переданные поля,
а не те, значение которых действительно изменилось: аудит шумит
(`production_settings.updated` и `scene.updated` пишут одинаковый список при
идемпотентном PATCH).

### Находка 3 (P2). Политика чтения архивного проекта неоднородна

`scene-service.ts:115-125`: `listByEpisode` и `get` читают сцены без
`requireActiveProject`, тогда как `create` (`:133`) и `update` (`:193`)
проект проверяют. Канонические материалы и профили выдачи проверяют проект при
чтении. Итог: для архивного проекта часть экранов открывается, а часть
отказывает, хотя состояние проекта одно.

### Находка 4 (P2). Идемпотентный PATCH настроек производства отклоняется

`apps/backend/src/modules/projects/production-settings-service.ts:151-162`:

```ts
function assertMasterFormatImmutable(input: ProductionSettingsUpdateRequest): void {
  const rasterChanged = input.masterWidth !== undefined || input.masterHeight !== undefined;
  if (rasterChanged) {
    throw new DomainError('MASTER_FORMAT_IMMUTABLE');
  }
}
```

Отказ срабатывает на самом факте передачи полей, а не на изменении значения.
Клиент, который отправляет форму целиком (включая текущий растр), получает
`MASTER_FORMAT_IMMUTABLE` при попытке изменить, например, FPS. Текущие
значения доступны в той же транзакции (`settings`, см. `:102-117`), поэтому
сравнение возможно.

### Находка 5 (P2). Отсутствующий файл отдаётся как 500

`apps/backend/src/http/file-response.ts:31-37`:

```ts
export function sendFileWithRange(request, reply, path, options): FastifyReply {
  const size = statSync(path).size;
```

Если файла нет (пользователь удалил результат, карантин очищен, файл
перемещён), `statSync` выбрасывает `ENOENT`, а `error-mapper.ts:190-204`
превращает его в `INTERNAL_ERROR` (HTTP 500). Правильный ответ — `404`
(`NOT_FOUND`, `packages/contracts/src/errors.ts`).

### Находка 6 (NIT). Реестр ошибок нарушает формат

`apps/backend/src/http/error-mapper.ts:66`: две записи реестра в одной строке:

```ts
VOICE_MODEL_NOT_FOUND: 'Voice-модель не найдена.',  RESOURCE_GUARD_FAILED: 'Недостаточно ресурсов для запуска задачи.',
```

Правило «одна запись на строку» выполняется везде, кроме этой строки, и
нарушение трудно заметить при ревью.

### Находка 7 (NIT). Worker-реестр бросает обычный `Error`

`apps/backend/src/modules/integrations/worker-registry.ts:116-131`:
`resolveMediaWorkerEntry` бросает `new Error(...)`, а не `DomainError`.
Наружу это выходит как `RENDER_ADAPTER_UNAVAILABLE`, но внутренняя типологизация
ошибок (доменная ошибка — известный код, всё остальное — `INTERNAL_ERROR`)
ломается, и в журнале причина теряется среди «неизвестных» ошибок.

### Находка 8 (NIT). Дублирующиеся внешние ключи в join-таблицах

`packages/database/src/schema/content-scope.ts:226-239` (`scene_characters`) и
`:267-280` (`scene_assets`): у каждой таблицы два внешних ключа на `scenes` —
составной (`project_id`, `scene_id`) и простой (`scene_id`). Это не ошибка:
составной ключ проверяет границу проекта, простой — каскад при удалении сцены.
Но без комментария таблица выглядит как ошибка проектирования.

## Границы

- Ответы API не меняют форму: исправляется только расхождение между ответом и
  сохранённым состоянием.
- Политика архивных проектов выбирается одна и применяется ко всем модулям;
  разные политики в разных модулях недопустимы.
- Неизменность master-формата (ADR-044) сохраняется: менять растр запрещено.
- Архивирование профиля выдачи остаётся доступным действием; вопрос о том,
  что делать с эпизодами, которые на него ссылаются, решается явно.
- Правки не затрагивают схему БД.

## Решения

### Решение 1. Роль проверяется только при её назначении

`episode-service.update` (`:185-188`):

- если `input.primaryProfileRole` задан и отличается от текущего — профиль
  роли проверяется на активность;
- если роль не передавалась, текущее значение не проверяется: правка названия
  или описания не должна зависеть от состояния профиля;
- то же для вторичной роли.

`output-profile-service.archive` (`:294-323`) получает проверку ссылок:

- архивирование профиля, на который ссылается хотя бы один эпизод, либо
  отклоняется доменной ошибкой (`OUTPUT_PROFILE_IN_USE`), либо, если владелец
  студии решит иначе, архивирование разрешается, а эпизоды переводятся в
  состояние «профиль отсутствует» — это требует явного решения владельца
  (открытый вопрос).

До решения владельца действует консервативный вариант: отказ архивирования
используемого профиля. Он не ломает существующие сценарии: seed создаёт
профили `master` и `adapted`, а эпизоды ссылаются на них по умолчанию — если
владелец архивирует `adapted`, он получит понятный отказ вместо тихой поломки
редактирования эпизодов.

### Решение 2. Ответ сцены собирается из сохранённого значения

`scene-service.update` (`:219-265`):

- вычисляется фактически записанное значение метаданных
  (`mergeSceneMetadata(scene.metadataJson, input.metadata)`), и именно оно
  попадает в ответ;
- ответ `metadata` всегда содержит сохранённый зарезервированный ключ
  `composition`, как и в БД;
- для остальных полей действует тот же принцип: ответ строится из фактически
  записанных значений, а не из переданного запроса.

`changedFields` (`:203-217`) считает только реально изменившиеся поля:
значение сравнивается с текущим, а не с фактом передачи. Идемпотентный PATCH
не пишет в аудит список изменений. Тот же принцип применяется к
`production-settings-service.update` (`:95-101`).

### Решение 3. Единая политика чтения архивного проекта

- Решение фиксируется один раз и применяется ко всем модулям: чтение данных
  архивного проекта **разрешено** (архив — это «сделано, но не в работе», а не
  «недоступно»), запись — запрещена;
- `scene-service.listByEpisode` и `get` (`:115-125`) перестают отличаться от
  остальных модулей: проверка активности остаётся только на записи
  (`create` — `:133`, `update` — `:193`);
- если владелец студии предпочитает обратное (архив скрыт полностью),
  изменение вносится во все модули разом — список: `projects`, `episodes`,
  `scenes`, `characters/canonical`, `output-profiles`, `assets`.

### Решение 4. Идемпотентный PATCH настроек разрешён

`assertMasterFormatImmutable` (`:151-162`) получает текущие значения
настроек и отказывает только при фактическом изменении растра:

```ts
const rasterChanged =
  (input.masterWidth !== undefined && input.masterWidth !== settings.masterWidth) ||
  (input.masterHeight !== undefined && input.masterHeight !== settings.masterHeight);
```

Передача текущего растра остаётся успешной и ничего не меняет. Изменение
растра по-прежнему отклоняется `MASTER_FORMAT_IMMUTABLE`.

### Решение 5. Отсутствующий файл — 404

`sendFileWithRange` (`file-response.ts:31-59`):

- `statSync` оборачивается в проверку существования: отсутствующий файл даёт
  доменную ошибку `NOT_FOUND` (HTTP 404), а не 500;
- проверка no-follow и допустимых путей не меняется;
- поддерживается один диапазон `Range` (текущее поведение) — это осознанное
  ограничение, оно фиксируется в документации.

### Решение 6. Реестр ошибок приводится к единому виду

`error-mapper.ts:66` разделяется на две строки по одной записи. Реестр
проверяется скриптом: ни одна строка не содержит двух записей `KEY:`.

### Решение 7. Worker-реестр использует доменную ошибку

`worker-registry.ts:116-131` бросает `DomainError('RENDER_ADAPTER_UNAVAILABLE')`
с понятным сообщением вместо обычного `Error`. Проверка «worker не собран»
остаётся отдельным кодом, если он уже есть в реестре, иначе используется
`RENDER_ADAPTER_UNAVAILABLE` с уточнением в `details`.

### Решение 8. Схема получает пояснение, а не изменение

В `packages/database/src/schema/content-scope.ts` добавляются комментарии к
двум парам внешних ключей (`:226-239`, `:267-280`): составной ключ проверяет
границу проекта, простой — каскадное удаление сцены. Сами ограничения не
меняются.

## Проверки

- `tests/episode-profile-validation.test.mjs` (новый):
  - редактирование названия эпизода проходит, даже если профиль роли
    архивирован;
  - назначение роли с архивированным профилем отклоняется
    `OUTPUT_PROFILE_ROLE_MISSING`;
  - архивирование профиля, используемого эпизодом, отклоняется
    `OUTPUT_PROFILE_IN_USE`.
- `tests/scene-update-response.test.mjs` (новый): `PATCH /scenes/:id` с
  метаданными возвращает в ответе сохранённую композицию; повторный GET
  возвращает то же значение; аудит не содержит изменённых полей при
  идемпотентном PATCH.
- `tests/project-archive-read-policy.test.mjs` (новый): чтение сцен
  архивного проекта возвращает данные, а запись — отказ.
- `tests/production-settings-idempotent-patch.test.mjs` (новый): PATCH с
  текущим растром и новым FPS принимается; PATCH с другим растром отклоняется
  `MASTER_FORMAT_IMMUTABLE`.
- `tests/file-response-missing.test.mjs` (новый): запрос отсутствующего файла
  результата даёт 404 `NOT_FOUND`, а не 500.
- Регрессия: `npm test` (backend), `npm run typecheck`, `npm run check:deps`.

## Ограничения

- Решение 1 требует выбора владельца: отказ архивировать используемый профиль
  или явное состояние эпизода «профиль отсутствует». До выбора действует
  консервативный вариант.
- Решение 3 меняет поведение чтения для архивных проектов: если владелец
  считает, что архив должен быть полностью скрыт, список модулей в решении
  применяется целиком, а не по частям.
- Новый доменный код `OUTPUT_PROFILE_IN_USE` добавляется в единый реестр
  (`packages/contracts/src/errors.ts`) и в таблицу кодов
  `docs/ARCHITECTURE.md` §6.3.

## Открытые вопросы

1. Архивный проект: виден ли он в интерфейсе для чтения.
2. Что делать с эпизодом, у которого профиль роли архивирован: запрещать
   архивирование, переводить эпизод в отдельное состояние или оставлять
   как есть.

## Результат выполнения (11.12.2026)

Оба открытых вопроса закрыты консервативными решениями, не требующими
изменения модели данных:

- архивный проект читается во всех модулях, запись запрещена
  (`requireReadableProject` на чтении, `requireActiveProject` на записи);
- используемый профиль выдачи не архивируется: отказ `OUTPUT_PROFILE_IN_USE`
  вместо отдельного состояния эпизода «профиль отсутствует».

Реализовано:

| Находка | Изменение |
|---|---|
| 1 | `episode-service.update` проверяет роль только при фактическом назначении; `output-profile-service.archive` считает ссылки эпизодов по роли (`EpisodeRepository.countByProfileRole`) и отклоняет архивирование `OUTPUT_PROFILE_IN_USE`; код добавлен в `packages/contracts/src/errors.ts`, `apps/backend/src/http/error-mapper.ts` и `docs/ARCHITECTURE.md` §6.3 |
| 2 | `scene-service.update` отвечает сохранённым значением (`mergeSceneMetadata`), `changedFields` считается по факту изменения; сравнение JSON по содержимому — `apps/backend/src/infrastructure/json-equality.ts` |
| 3 | Проверка существования проекта на чтении через `requireReadableProject` во всех модулях: `projects`, `episodes`, `scenes`, `characters/canonical`, `output-profiles`, `assets` |
| 4 | `assertMasterFormatImmutable` сравнивает переданный растр с текущими значениями настроек |
| 5 | `file-response.ts` читает размер через `readFileSize`: `ENOENT`/`ENOTDIR` дают `NOT_FOUND` (HTTP 404) |
| 6 | `SAFE_MESSAGES` в `apps/backend/src/http/error-mapper.ts` содержит одну запись на строку |
| 7 | `worker-registry.ts` бросает `DomainError('RENDER_ADAPTER_UNAVAILABLE')` |
| 8 | `packages/database/src/schema/content-scope.ts`: добавлены поясняющие комментарии к дубльным внешним ключам `scene_characters` и `scene_assets`; схема не менялась |

Проверки: `tests/episode-profile-validation.test.mjs`,
`tests/scene-update-response.test.mjs`,
`tests/project-archive-read-policy.test.mjs`,
`tests/production-settings-idempotent-patch.test.mjs`,
`tests/file-response-missing.test.mjs`. Полный прогон: 410 pass / 0 fail /
1 skipped (411), `node scripts/workspace-tasks.mjs build` — 9/9,
`node scripts/workspace-tasks.mjs typecheck` — 9/9,
`node scripts/check-dependency-boundaries.mjs` — 11/11.
