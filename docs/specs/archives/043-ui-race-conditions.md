# Спецификация 043 — Устранение гонок UI при редактировании композиции

Статус: в работе  
Дата: 15.12.2026  
Предыдущая спецификация: `docs/specs/archives/042-static-assets-no-follow.md`

## 1. Цель

Устранить три проблемы в редакторе сцен:
1. **Blind read-modify-write** в `composition-repository.drizzle.ts:44-63` — сохранение композиции без проверки версии приводит к потере параллельных правок (last-write-wins).
2. **Гонка в SceneComposer.vue:190-238** — несохранённые пользовательские правки теряются при автосохранении или переключении вкладок.
3. **Отсутствие request-token** в `use-resource.ts:50-69` — ответы могут прийти не в том порядке, перезаписывая свежие данные старыми.

Продуктовый критерий приёмки: два пользователя (или две вкладки) редактируют одну композицию — правки не теряются, конфликт детектируется и показывается пользователю.

## 2. Диагностика (до изменений)

### 2.1. Composition Repository (backend)
`apps/backend/src/modules/production/composition-repository.drizzle.ts:44-63` — `saveComposition` делает `UPDATE` без `WHERE version = ?`. Два параллельных запроса: оба читают версию 1, оба пишут версию 2, вторая перезаписывает первую.

### 2.2. SceneComposer.vue (frontend)
`apps/frontend/src/modules/episodes/SceneComposer.vue:190-238` — `saveComposition` отправляет PATCH без ETag/версии. При быстром переключении слоёв/клипов несохранённые изменения в локальном состоянии перезаписываются ответом сервера.

### 2.3. use-resource.ts (frontend)
`apps/frontend/src/shared/api/use-resource.ts:50-69` — `fetchResource` не использует request token / AbortController для отмены устаревших запросов. Ответ от медленного запроса может прийти после быстрого и перезаписать данные.

## 3. Ограничения

- Backend: оптимистичная блокировка через `version` (integer, инкремент при каждом сохранении). Конфликт → `409 CONFLICT` с текущей версией.
- Frontend: при `409` показать модалку «Композиция изменена, обновите страницу» или автоматически смержить (MVP — модалка).
- `use-resource`: добавить `requestId` (инкремент), игнорировать ответы со старым `requestId`.
- Не вводить pessimistic locking — не нужен для редких коллизий.

## 4. Состав изменений

### Backend
- `apps/backend/src/modules/production/composition-repository.ts` — добавить `version` в `CompositionRecord` и в `saveComposition` условие `WHERE version = ?`.
- `apps/backend/src/modules/production/composition-repository.drizzle.ts` — реализация с `version`.
- Миграция: добавить колонку `version INTEGER NOT NULL DEFAULT 1` в `scene_compositions`.

### Frontend
- `apps/frontend/src/modules/episodes/SceneComposer.vue` — хранить `version` в состоянии, отправлять `If-Match: <version>` или в теле, при `409` — модалка конфликта.
- `apps/frontend/src/shared/api/use-resource.ts` — добавить `requestId` (ref), инкремент перед fetch, проверка в ответе.

## 5. Порядок выполнения

1. Зафиксировать спецификацию.
2. Backend: миграция + repository с версией.
3. Frontend: `use-resource` request token.
4. Frontend: `SceneComposer` версия + conflict handling.
5. Тесты: typecheck, unit, e2e.
6. Оформить отчёт, заархивировать спецификацию, сохранить решения в memory.

## 6. Критерий закрытия

- typecheck PASS.
- Все тесты PASS.
- Конкурентное редактирование композиции не теряет правки.
- Спецификация заархивирована, решения сохранены в memory.