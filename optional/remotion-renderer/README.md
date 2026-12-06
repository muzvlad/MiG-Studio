# optional/remotion-renderer

Remotion renderer — **необязательная** интеграция, отдельный React-процесс.

## Границы (ADR-024, ADR-031)

- каталог **не входит** в root npm workspaces: root `package.json` объявляет только `apps/*`, `packages/*`, `workers/*`;
- renderer имеет собственный `package.json` и собственный `package-lock.json`;
- root `npm ci` не устанавливает `remotion`, `@remotion/*`, `react` и `react-dom` и не меняет root lockfile;
- renderer не участвует в root `typecheck` и `build`;
- backend не импортирует код renderer'а: связь только через контракт `RenderAdapter` и CLI-контракт отдельного процесса.

## Установка

Установка выполняется отдельно и только после письменного подтверждения применимости
Remotion Free License к сценарию локального single-user automation tool (ADR-024):

```powershell
cd optional/remotion-renderer
npm ci
```

На момент этапа 1 (`docs/reports/STAGE_01_REPORT.md`) renderer **не установлен**: отсутствие
renderer'а не блокирует запуск студии, а job типа `render_scene` отклоняется с
`409 RENDER_ADAPTER_UNAVAILABLE`.

## Состояние

`package-lock.json` зафиксирует версии Remotion-пакетов (TC-03-03), но React-композиции и
render entrypoint появятся вместе с этапом Animation and Render. Root lockfile при этом
не меняется.
