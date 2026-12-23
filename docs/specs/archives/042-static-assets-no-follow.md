# Спецификация 042 — no-follow защита в static-assets, render-scene, assemble-episode

Статус: в работе  
Дата: 15.12.2026  
Предыдущая спецификация: `docs/specs/archives/041-job-state-machine-consistency.md`

## 1. Цель

Добавить проверку `assertNoFollow` (запрет следования символическим ссылкам) во все места, где backend и worker отдают или проверяют файлы из storage root, чтобы исключить чтение произвольных файлов ОС через symlink.

Продуктовый критерий приёмки: любой файл, отдаваемый через HTTP (`/renders/*`, `/assets/*`, статический frontend) или проверяемый worker'ом (`assertRenderedFileIsValid`), проходит `assertNoFollow` перед операцией чтения.

## 2. Диагностика (до изменений)

- `apps/backend/src/http/static-assets.ts:106-120` — `/renders/*` использует `resolveWithinRoot` для проверки обхода каталога, но не проверяет символические ссылки.
- `apps/backend/src/http/static-assets.ts:72-89` — статический frontend (`/*`) аналогично не проверяет symlink.
- `workers/media-worker/src/render-scene.ts:172` — `assertRenderedFileIsValid` проверяет файл через ffprobe, но не `assertNoFollow`.
- `workers/media-worker/src/assemble-episode.ts:442` — `assertRenderedFileIsValid` (эпизода) также без `assertNoFollow`.
- `apps/backend/src/modules/jobs/job-publisher.ts` — перемещение файлов через `atomicMove` уже защищено (media-core:35-36).

В отличие от asset-routes.ts:95-101 и canonical-routes.ts:94, где `assertNoFollow` вызывается явно.

## 3. Ограничения

- `assertNoFollow` бросает `InvalidStoragePathError` → в HTTP-слое мапится на `INTERNAL_ERROR` (нет отдельного кода, это приемлемо для защиты от symlink).
- Не менять семантику `atomicMove` — там `assertNoFollow` уже есть (media-core/filesystem.ts:35-36).
- Worker-валидация: ошибка `assertNoFollow` оборачивается в `RenderFailure`/`AssemblyFailure` с кодом `RENDER_SCENE_FAILED`/`ASSEMBLY_FAILED`.

## 4. Состав изменений

- `apps/backend/src/http/static-assets.ts` — импорт `assertNoFollow`, вызов в `registerStaticAssets` (перед `sendFile`) и `registerRenderAssets` (перед `sendFileWithRange`).
- `workers/media-worker/src/render-scene.ts` — импорт `assertNoFollow`, вызов в начале `assertRenderedFileIsValid`.
- `workers/media-worker/src/assemble-episode.ts` — импорт `assertNoFollow`, вызов в начале `assertRenderedFileIsValid`.

## 5. Порядок выполнения

1. Зафиксировать спецификацию.
2. Добавить `assertNoFollow` в static-assets.ts, render-scene.ts, assemble-episode.ts.
3. Прогнать typecheck, тесты.
4. Оформить отчёт, заархивировать спецификацию, сохранить решения в memory.

## 6. Критерий закрытия

- typecheck PASS.
- Все тесты PASS (608 pass, 0 fail, 1 skipped).
- Спецификация заархивирована, решения сохранены в memory.