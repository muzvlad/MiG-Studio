# Спецификация 019: Stage 9 — Integration Registry и управление Voice Models

## Цель

Реализовать рабочий Stage 9: реестр интеграций с проверкой доступности и диагностикой, а также управление voice-моделями (каталог, проверка доступности, lifecycle-операции) в границах `docs/IMPLEMENTATION_PLAN.md` §7.11, `docs/ARCHITECTURE.md` §6.2/§11 и `docs/DATABASE_SCHEMA.md` §4.14/§4.18.

## Ограничения

- Не менять применённые миграции; использовать существующие таблицы `integrations` и `voice_models`.
- Не запускать тяжёлые проверки при старте приложения; статус интеграций обновляется по явному refresh или лениво по API.
- Не отдавать абсолютные локальные пути через публичный API; только labels/имена/безопасные детали.
- Offline-first: отсутствие инструмента/модели — честные статусы `unavailable`/`not_checked`/`missing`, без fake `available`.
- Не ломать Stage 1–8.

## Объём

### Backend

- `packages/contracts`: схемы/типы для `GET/POST /api/v1/integrations/status(/refresh)` и `GET/POST/PATCH /api/v1/voices`.
- `packages/integrations`: расширить контракты adapter/registry под реальный status model (`available|unavailable|misconfigured|error|not_checked`), probe result и license summary metadata.
- `apps/backend/src/modules/integrations`:
  - repository для `integrations` (upsert/list/get by key);
  - service/registry: seed default entries (`ffmpeg`, `comfyui`, `opentoonz`, `piper`, `remotion`), probe on refresh, persist status/version/last_checked_at/details_json;
  - probes: ffmpeg/piper/opentoonz через executable lookup + `--version`/`-version` (без shell), comfyui через HTTP endpoint check (только при явном refresh), remotion через наличие optional entrypoint/package marker;
  - routes: list status, refresh.
- `apps/backend/src/modules/voices` (или `modules/integrations/voice-*` в существующем домене, но отдельный модуль предпочтителен для границ):
  - repository/service/routes для voice models;
  - list с фильтром по project scope (`projectId` query: omit/all/global/project-specific behavior по API-контракту), create, patch;
  - валидация identity/duplicate -> `VOICE_MODEL_DUPLICATE`;
  - проверка доступности модели (наличие model file в voices root label + model file name) при list/get/refresh-safe path check; статус доступности в ответе, не в БД-статусе модели.

### Frontend

- `apps/frontend/src/shared/api/client.ts`: методы integrations/voices.
- `apps/frontend/src/modules/settings/SettingsPage.vue`: секции “Интеграции” и “Голосовые модели”.
  - Интеграции: таблица/список статусов, кнопка “Проверить”, отображение версии/времени проверки/деталей/статуса.
  - Голосовые модели: список, создание, редактирование статуса/метаданных, отображение scope и доступности.

### Тесты

- Backend API tests: integrations status/refresh, voice models CRUD/duplicate/scope/no-absolute-path leakage.
- При необходимости unit tests для probe normalization/voice availability.

## Проверка

- `npm test`
- `npm run typecheck`
- `npm run build`
- `npm run check:deps`
- `npm run check:sqlite`
- `npm audit`
- `npm run test:e2e`

## Документация/закрытие

- Обновить `docs/API_SPECIFICATION.md` (если есть расхождения), `docs/IMPLEMENTATION_PLAN.md` статус Stage 9 не менять преждевременно кроме факта реализации в отчёте/спеке по правилам проекта.
- Перенести spec в `docs/specs/archives/019-stage-9-integration-registry.md`.
- Создать `docs/reports/STAGE_09_REPORT.md`.
- Обновить memory.
