# Stage 9 Report — Integration Registry и voice models

Дата: 2026-12-09

## Что реализовано

- Реализован Stage 9 поверх текущего репозитория без сброса существующих изменений (до старта был чистый `git status`; в процессе менялись только файлы Stage 9).
- Добавлен Integration Registry:
  - backend реестр интеграций с seed-записями `ffmpeg`, `comfyui`, `opentoonz`, `piper`, `remotion`;
  - хранение статусов в таблице `integrations` (`available/unavailable/misconfigured/error/not_checked`);
  - ручной refresh (`POST /api/v1/integrations/status/refresh`) и чтение статуса (`GET /api/v1/integrations/status`);
  - реальные локальные проверки: исполняемые файлы (`ffmpeg/piper/opentoonz`) с timeout, локальный endpoint ComfyUI (`127.0.0.1:8188/system_stats`, timeout), наличие optional Remotion renderer в workspace;
  - безопасная диагностика без абсолютных путей/секретов в API.
- Добавлен каталог voice-моделей (Piper/ADR-036):
  - `GET /api/v1/voices` (фильтр по projectId/includeGlobal/status);
  - `POST /api/v1/voices` создание;
  - `PATCH /api/v1/voices/:voiceId` обновление;
  - scope global/project, duplicate-конфликт маппится в `VOICE_MODEL_DUPLICATE` (409);
  - вычисляемая доступность локального файла модели (`availability: available/missing`) по безопасному имени файла внутри `storage/voices/<label>/` без утечки абсолютных путей.
- Frontend Settings расширен:
  - секция «Интеграции» со статусами и кнопкой ручного refresh (без авто-тяжёлых проверок при старте);
  - секция «Voice-модели (Piper)» с каталогом, формой create/update, отображением scope/status/commercial/license/file availability.
- Контракты/инфраструктура:
  - новые Zod-контракты в `packages/contracts` (`integrations`, `voices`);
  - расширены доменные error codes (`INTEGRATION_NOT_FOUND`, `VOICE_MODEL_DUPLICATE`, `VOICE_MODEL_NOT_FOUND`) в contracts и backend error mapper;
  - `packages/integrations` расширен под реальные adapter-контракты/детали probe/license summary.

## API/экраны

### API
- `GET /api/v1/integrations/status`
- `POST /api/v1/integrations/status/refresh`
- `GET /api/v1/voices`
- `POST /api/v1/voices`
- `PATCH /api/v1/voices/:voiceId`

### Экраны
- `Settings` (`/settings`): добавлены блоки Integration Registry и Voice models (Piper) поверх существующей diagnostics/production/storage панели.

## Проверки (результаты)

- `node --test tests/backend-integrations-voices.test.mjs` — PASS (2/2)
- `npm run typecheck` — PASS
- `npm run build` — PASS
- `npm run check:deps` — PASS (11/11)
- `npm run check:sqlite` — PASS (17/17)
- `npm audit --json` — PASS (`total: 0`)
- `npm test` — PASS (`292 pass, 0 fail, 1 skipped`)
- `npm run test:e2e` — PASS (`13 passed`)

## Ограничения / вопросы владельцу

- Проверки интеграций best-effort и локальные: если инструмент не установлен/не отвечает, UI/API показывают честный `unavailable/not_checked/error` без fake-success. Для некоторых инструментов версия может быть `null`.
- Автосканирование/автоустановка инструментов не делается (и не запускается на старте) — только ручной refresh.
- Voice-модели сейчас регистрируются по метаданным и имени файла; подбор `modelCardAssetId` в UI сделан полем ID (без asset picker). Это осознанно минимально для Stage 9.
- TTS-генерация/привязка voice model к сценам/озвучке и скачивание моделей — вне scope Stage 9.
- В репозитории нет `docs/API_SPECIFICATION.md`; API зафиксирован в `packages/contracts`, route handlers и этом отчёте.
