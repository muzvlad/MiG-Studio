# Исследование совместимости инструментов

**Дата исследования:** 2026-12-05  
**Репозиторий:** D:\Projects\MiG-Studio (пустой, исследовательская часть спецификации M&G Studio)  
**Источник:** только первичные/first-party сайты, реестры npm/PyPI и официальные release pages. Сторонние агрегаторы и пересказы не использовались для фактов.  
**Установка пакетов:** не выполнялась. Приложение, база и миграции не создавались.  
**Обновление:** 2026-12-05 — документ дополнен проектными решениями по соглаласованию от 05.12.2026 (ADR-003, ADR-004, ADR-005, ADR-012, ADR-021, ADR-023, ADR-024, ADR-025, ADR-026, ADR-028). Факты разделов 1–3 не переписывались: изменения добавляют новые подтверждённые данные и фиксируют решение проекта.

**Обновление:** 2026-12-06 — после установки MSVC Build Tools 2026 и проверки по ADR-023 exact-версия `better-sqlite3` зафиксирована (`13.2.0`); в разделах 1.9 и 1.11 добавлены подтверждённые факты проверки установки, требования к Windows toolchain и результат полного root `npm ci`. Факты разделов 1–3 не переписывались: изменения добавляют новые подтверждённые данные и фиксируют решение проекта.

## Методология

Каждое утверждение сопровождается URL первичного источника и датой проверки (2026-12-05, если не указано иное). Отдельно помечены подтверждённые факты и рекомендации (мнение исследователя).

---

## 1. Актуальные стабильные версии и требования Node.js, npm, Vue 3, Vite, TypeScript, React, Remotion, Drizzle ORM, better-sqlite3, Fastify/Express

### 1.1 Node.js

Latest upstream LTS и project baseline различаются: latest upstream на дату проверки — Node 26.14.0, но текущий проект фиксирует Node 24.23.0 как более консервативный target. Ниже приведены подтверждённые upstream releases, а не две одновременно выбранные версии.

**Подтверждённые факты:**
- Стабильная LTS версия: Node.js v26.14.0 (codename Lithium), релиз 2026-05-05, последнее обновление 2026-11-30, статус LTS (поддержка до ~2029-05). Источник: https://nodejs.org/en/about/releases (проверено 2026-12-05).
- Node.js v24 (Krypton): первый релиз 2025-05-06, последний v24.23.0 от 2026-11-30, статус LTS. Источник: https://nodejs.org/en/about/previous-releases (проверено 2026-12-05).
- Node.js v27 (alpha): первый релиз 2026-10-29, статус Alpha, не для продакшена. Источник: https://nodejs.org/en/about/releases (проверено 2026-12-05).
- Лицензия Node.js: MIT-like разрешительная лицензия (OpenJS Foundation), дополнительные библиотеки под MIT/BSD/Apache-2.0/Unicode/ICU. Источник: https://raw.githubusercontent.com/nodejs/node/main/LICENSE (проверено 2026-12-05).

### 1.2 npm

**Подтверждённые факты:**
- npm v12.2.3, опубликован в декабре 2026 (требует Node.js ≥22.22.2, ≥24.15.0 или ≥26.0.0). Источник: https://registry.npmjs.org/npm/latest (проверено 2026-12-05).
- Лицензия npm: Artistic-2.0. Источник: https://registry.npmjs.org/npm/latest (проверено 2026-12-05).

### 1.3 Vue 3

**Подтверждённые факты:**
- Стабильная версия: Vue 3.5.47 (релиз 2026-12-02 по данным npm). Источник: https://registry.npmjs.org/vue/latest (проверено 2026-12-05), https://github.com/vuejs/core/releases (проверено 2026-12-05).
- Лицензия: MIT. Источник: https://registry.npmjs.org/vue/latest (поле license) (проверено 2026-12-05).
- Требование к Node.js: `^22.18.0 || >=24.12.0` (Quick Start). Источник: https://vuejs.org/guide/quick-start (проверено 2026-12-05).
- НЕ требует Remotion/React — это отдельный стек для фронтенда.

### 1.4 Vite

**Подтверждённые факты:**
- Стабильная версия: Vite 8.4.1 (релиз 2026-12-02). Источник: https://registry.npmjs.org/vite/latest (проверено 2026-12-05), https://github.com/vitejs/vite/releases/tag/v8.4.1 (проверено 2026-12-05).
- Лицензия: MIT. Источник: https://registry.npmjs.org/vite/latest (проверено 2026-12-05).
- Требует Node.js `^20.19.0 || >=22.12.0` (поле engines). Источник: https://registry.npmjs.org/vite/latest и https://vite.dev/guide/ (проверено 2026-12-05).
- Сборка production через Rolldown (внутренний бандлер Vite 8).

### 1.5 TypeScript

**Подтверждённые факты:**
- Актуальный `latest` dist-tag: TypeScript 7.0.2 (опубликовано 2026-12-02). Источник: https://registry.npmjs.org/typescript/latest (проверено 2026-12-05).
- Последняя стабильная ветка 6.x: TypeScript 6.0.3 (опубликовано 2026-04-16). Источник: `npm view typescript@6 version` → `6.0.2`, `6.0.3`; https://registry.npmjs.org/typescript (проверено 2026-12-05).
- Прочие dist-tags на дату проверки: `beta` 7.1.0-beta, `rc` 7.1.1-rc, `next` 7.2.0-dev.20261205.1. Источник: https://registry.npmjs.org/typescript (проверено 2026-12-05).
- Лицензия: Apache-2.0. Источник: https://registry.npmjs.org/typescript/latest (проверено 2026-12-05).
- Требует Node.js `>=16.20.0` (поле engines). Источник: https://registry.npmjs.org/typescript/latest (проверено 2026-12-05).

**Решение проекта:** baseline — стабильная `6.0.3`, совместимая с Vue 3, Vite и vue-tsc. TypeScript 7.x не используется до отдельного ADR-040, который будет оформлен после появления стабильной поддержки в Vue/Volar. Нестабильные dist-tags (`beta`, `rc`, `next`) и экспериментальные мосты не применяются.

### 1.5a vue-tsc

**Подтверждённые факты:**
- Стабильная версия: vue-tsc 3.4.0. Источник: https://registry.npmjs.org/vue-tsc/latest (проверено 2026-12-05).
- peerDependency: `typescript >=5.0.0` — совместим с baseline `6.0.3`. Источник: https://registry.npmjs.org/vue-tsc/latest (проверено 2026-12-05).
- Зависит от `@vue/language-core 3.4.0` и `@volar/typescript 2.4.32`. Источник: https://registry.npmjs.org/vue-tsc/latest (проверено 2026-12-05).
- Лицензия: MIT. Источник: https://registry.npmjs.org/vue-tsc/latest (проверено 2026-12-05).

**Решение проекта:** `vue-tsc 3.4.0` фиксируется exact-версией вместе с TypeScript `6.0.3`; фактический typecheck/build выполняется после установки.

### 1.6 React

**Подтверждённые факты:**
- Стабильная версия: React 19.3.1 (релиз 2026-10-14). Источник: https://registry.npmjs.org/react/latest, https://react.dev/versions (проверено 2026-12-05).
- Лицензия: MIT. Источник: https://registry.npmjs.org/react/latest (проверено 2026-12-05).
- Требует Node.js `>=0.10.0` (поле engines — формальное минимум). Источник: https://registry.npmjs.org/react/latest (проверено 2026-12-05).

### 1.7 Remotion

**Подтверждённые факты:**
- Стабильная версия: Remotion 4.0.548 (релиз 2026-11-30). Источник: https://registry.npmjs.org/remotion/latest, https://github.com/remotion-dev/remotion/releases/tag/v4.0.548 (проверено 2026-12-05).
- Лицензия: SEE LICENSE IN LICENSE.md — двух уровневая (Free / Company). Текст лицензии: https://remotion.dev/license (проверено 2026-12-05).
- Требует Node.js ≥16 (документация установки). Источник: https://www.remotion.dev/docs/ (проверено 2026-12-05).
- Требует ffmpeg и ffprobe минимум v4.1 для рендеринга видео. Remotion может скачивать бинарники автоматически в `node_modules` через `ensureFfmpeg()` / `ensureFfprobe()`. Источник: https://remotion.dev/docs/renderer/ensure-ffmpeg, https://remotion.dev/docs/ffmpeg (проверено 2026-12-05).
- Установка в существующий проект (Vite, Next.js, Create React App, server-only Node.js): `npm i --save-exact remotion@4.0.548 @remotion/cli@4.0.548`. Источник: https://www.remotion.dev/docs/brownfield (проверено 2026-12-05).
- peerDependencies: `react >=16.8.0`, `react-dom >=16.8.0`. Источник: https://registry.npmjs.org/remotion/latest (проверено 2026-12-05).
- Free License покрывает физическое лицо, организацию или команду до трёх человек, non-profit организацию и оценку пригодности инструмента; функциональных ограничений нет, аккаунт не требуется, renders не тарифицируются. Источник: https://www.remotion.dev/docs/license/pricing, https://www.remotion.dev/docs/license/faq (проверено 2026-12-05).
- Remotion for Automators: `$0.01` за render с шагом 1000 renders, минимальный месячный платёж `$100`; требуется при несоответствии критериям Free License. Источник: https://www.remotion.dev/docs/license/pricing (проверено 2026-12-05).
- Automation определяется как владение кодом, вызывающим `renderMedia()`, `renderStill()`, `renderFrames()`, `npx remotion render` или `Player`; при Free License автоматизация разрешена, при несоответствии — тарификация по renders. Источник: https://www.remotion.dev/docs/license/faq (проверено 2026-12-05).
- Запрещён сценарий загрузки пользовательского Remotion-кода на сторонний render server; разрешено давать пользователям рендерить собственное видео по вашему шаблону. Источник: https://www.remotion.dev/docs/license/faq (проверено 2026-12-05).
- Telemetry: client-side rendering — включена по умолчанию и неотключаема; server-side rendering — добровольная для Free License и Creators; для Automators обязательна с Remotion 5.0. Источник: https://www.remotion.dev/docs/license/faq, https://www.remotion.dev/docs/telemetry (проверено 2026-12-05).
- Лицензия Remotion не покрывает патенты третьих лиц (H.264/AVC, HEVC, AAC). Источник: https://www.remotion.dev/docs/license/faq (проверено 2026-12-05).
- Remotion — source-available, но не open source по OSI. Источник: https://remotion.dev/license (проверено 2026-12-05).

**Решение проекта:** Remotion не входит в обязательный dependency set до письменного подтверждения применимости Free License. `RenderAdapter` сохраняется как обязательный интерфейс, renderer — optional-компонент. Полный разбор сценария: `docs/research/REMOTION_LICENSE_ANALYSIS.md`; инженерное решение — ADR-024.

**Граница установки (ADR-031):** renderer находится в каталоге `optional/remotion-renderer`, который **не объявлен** в root npm workspaces. У него собственный `package.json` и lockfile, поэтому root `npm ci` не строит его dependency graph и не устанавливает `remotion`, `@remotion/*`, `react` и `react-dom`. Установка выполняется отдельно (`cd optional/remotion-renderer && npm ci`) и только после письменного подтверждения применимости Free License. Отсутствие renderer'а не блокирует запуск студии и не входит в acceptance criteria Foundation. Проверяемый критерий — состав root `package-lock.json` и `npm ls` в корне, а не наличие отдельного каталога.

### 1.8 Drizzle ORM

**Подтверждённые факты:**
- Стабильная версия: drizzle-orm 0.45.4 (релиз 2026-10-08). Источник: https://registry.npmjs.org/drizzle-orm/latest (проверено 2026-12-05), https://orm.drizzle.team/docs/latest-releases (проверено 2026-12-05).
- Лицензия: Apache-2.0. Источник: https://registry.npmjs.org/drizzle-orm/latest (поле license) (проверено 2026-12-05).
- Есть встроенный драйвер для SQLite: `drizzle-orm/better-sqlite3` (поддержка better-sqlite3 из коробки). Источник: https://registry.npmjs.org/drizzle-orm/latest (exports `./better-sqlite3`) (проверено 2026-12-05).
- Требует Node.js — не указано жестко в engines (package.json не содержит engines для drizzle-orm). Источник: https://registry.npmjs.org/drizzle-orm/latest (проверено 2026-12-05).

### 1.9 better-sqlite3 (SQLite driver для Node.js)

**Подтверждённые факты:**
- Стабильная версия: better-sqlite3 13.2.0. Источник: https://registry.npmjs.org/better-sqlite3/latest (проверено 2026-12-05).
- Лицензия: MIT. Источник: https://registry.npmjs.org/better-sqlite3/latest (поле license) (проверено 2026-12-05).
- Требует Node.js `>=22` (поле engines). Источник: https://registry.npmjs.org/better-sqlite3/latest (проверено 2026-12-05).
- Нативный addon (C++ через node-addon-api), поставляется с предустановленными бинарниками (prebuilds) для win32-x64, darwin-x64/arm64, linux-x64/arm64, linuxmusl. Источник: https://registry.npmjs.org/better-sqlite3/latest (exports по платформам) (проверено 2026-12-05).
- Встроенный SQLite движок внутри пакета (не требует отдельной установки SQLite в системе). Источник: https://github.com/WiseLibs/better-sqlite3 (README, описание "fastest and simplest library for SQLite in Node.js") (проверено 2026-12-05).

**Решение проекта:** драйвер better-sqlite3 одобрен, exact-версия зафиксирована 06.12.2026 — `13.2.0` (ADR-023, ADR-005). Проверка по ADR-023 выполнена 06.12.2026 и пройдена: фактические версии `node v24.23.0` / `npm 11.21.3`, изолированная установка `better-sqlite3@13.2.0` (`npm ci --foreground-scripts`) и полный root `npm ci --strict-allow-scripts` (115 пакетов, 0 уязвимостей) проходят; функциональная проверка драйвера — 17/17 PASS (загрузка аддона, реальный файл SQLite, `PRAGMA journal_mode=WAL`, `PRAGMA foreign_keys=ON`, CRUD, транзакция commit/rollback, `PRAGMA integrity_check=ok`, закрытие и повторное открытие с сохранностью данных), SQLite `3.54.1`.

**Подтверждённая совместимость с Node.js `24.23.0`:** пакет поставляет готовый аддон `prebuilds/win32-x64.node` (NAPI 10) и при `prebuild_exists=1` не компилирует targets (`type: none`), поэтому пересборка под конкретную версию Node не требуется; `engines: >=22` выполнено.

**Требования к Windows toolchain (фактически проверены):** Visual Studio Build Tools 2026 (`18.12.12412.261`) с компонентом `Microsoft.VisualStudio.Component.VC.Tools.x86.x64` (`cl.exe 14.52.37025`), MSBuild (`Microsoft.VisualStudio.VC.MSBuild.Base`), Windows SDK `10.0.26100.0` (`Microsoft.VisualStudio.Component.Windows11SDK.26100`) и Python 3.x в PATH. node-gyp `12.4.0` из состава npm `11.21.3` поддерживает Visual Studio 18, отдельная сборка node-gyp не требуется. Причина падения `npm ci` на этапе 1 — отсутствие этого тулсетина, а не несовместимость пакета: npm синтезирует `node-gyp rebuild` для пакетов с `binding.gyp` (`@npmcli/arborist/lib/install-scripts.js`, строки 65–72), и node-gyp обязан дойти до стадии configure даже при наличии prebuild. Глобальный `npm ci --ignore-scripts` не используется: одобрение install-скрипта фиксируется в root `package.json` политикой `allowScripts: { "better-sqlite3@13.2.0": true }`. Подробности и логи — `docs/reports/SETUP_GATE_DECISIONS_REPORT.md`.

### 1.10 Fastify vs Express (выбор для REST)

**Подтверждённые факты (Fastify):**
- Стабильная версия: Fastify 5.12.8. Источник: https://registry.npmjs.org/fastify/latest (проверено 2026-12-05).
- Лицензия: MIT. Источник: https://registry.npmjs.org/fastify/latest (проверено 2026-12-05).
- Требует Node.js 20+ (главная страница fastify.dev). LTS v5 тестируется на Node.js 20, 22. Источник: https://fastify.dev (проверено 2026-12-05), https://fastify.dev/docs/latest/Reference/LTS/ (проверено 2026-12-05).
- Встроенная схема валидации (JSON Schema), логирование pino, TypeScript поддержка из коробки.

**Подтверждённые факты (Express):**
- Стабильная версия: Express 5.3.0 (релиз 2026-10-09). Источник: https://registry.npmjs.org/express/latest, https://github.com/expressjs/express/releases/tag/v5.3.0 (проверено 2026-12-05).
- Лицензия: MIT. Источник: https://registry.npmjs.org/express/latest (проверено 2026-12-05).
- Требует Node.js `>= 18` (поле engines). Поддержка v5 ongoing с сентября 2024. Источник: https://expressjs.com/en/support/ (проверено 2026-12-05), https://registry.npmjs.org/express/latest (проверено 2026-12-05).

**Рекомендация (мнение исследователя): Fastify.**
Обоснование:
1. Fastify v5 требует Node.js 20+, что совместимо с целевым Node.js 24.11/26. Express v5 требует ≥18 — тоже совместимо, но Express менее современен по архитектуре.
2. Fastify имеет встроенную валидацию схем (JSON Schema) и сериализацию, что снижает необходимость в сторонних middleware (например, ajv, express-validator).
3. Fastify имеет лучшую производительность (low overhead) и встроенное логирование (pino) — важно для REST API микросервиса.
4. Fastify имеет чёткую LTS-политику и тестируется на актуальных Node.js LTS. Express v5 поддерживается, но развитие менее интенсивное.
5. Оба MIT — лицензионных препятствий нет.
Риск: Fastify экосистема плагинов меньше, чем у Express; но для REST API достаточно встроенного функционала.

**Решение проекта:** Fastify 5.12.8 одобрен как REST framework (ADR-004). Express 5.3.0 остаётся отклонённой альтернативой; пересмотр возможен только отдельным ADR.

### 1.11 SQLite (движок)

**Подтверждённые факты:**
- Стабильная версия: SQLite 3.54.1 (релиз 2026-10-16). Источник: https://www.sqlite.org/ (проверено 2026-12-05).
- Лицензия: public domain (бесплатно для любого использования). Источник: https://www.sqlite.org/ (проверено 2026-12-05).
- better-sqlite3 13.2.0 embeds свою сборку SQLite — отдельная установка SQLite в ОС не требуется. Источник: https://registry.npmjs.org/better-sqlite3/latest (проверено 2026-12-05).

**Рекомендация:** better-sqlite3 — зрелая, зрелейшая нативная альтернатива для локального SQLite в Node.js. Допустимые alternatives (sql.js, @sqlite.org/sqlite-wasm, libsql) либо WASM (медленнее для синхронного API), либо не нативные под Node.js. better-sqlite3 выбран как лучшая зрелая локальная альтернатива.

**Решение проекта:** драйвер better-sqlite3 одобрен (ADR-005), exact-версия зафиксирована 06.12.2026 — `13.2.0` по результатам пройденной проверки ADR-023. Fallback-альтернативы (`node:sqlite`, libSQL) не применяются: проверка под Node.js `24.23.0` на Windows прошла, root `npm ci --strict-allow-scripts` проходит; отдельный build path (Visual Studio Build Tools 2026 + Windows SDK `10.0.26100.0`) является обязательной частью окружения, а не запасным вариантом.

---

## 2. Совместимость Node.js 24.11 с Vite, Drizzle/better-sqlite3 и Remotion

**Резюме:** Node.js 24 (Krypton, LTS) совместим с Vite, Drizzle/better-sqlite3 и Remotion. Конкретная версия 24.11.0 — промежуточный релиз линейки 24.x. Последний патч линейки 24 — v24.23.0 (2026-11-30). Для полного стека нужно учитывать отдельное требование Vue `>=24.12.0`, поэтому production baseline — v24.23.0, а не 24.11.0.

**Подтверждённые факты:**
- Node.js v24.11.0 (Krypton) — release, переход линейки 24.x в LTS. Источник: https://nodejs.org/en/blog/release/v24.11.0 (проверено 2026-12-05).
- Node.js v24 последний патч v24.23.0 от 2026-11-30, статус LTS. Источник: https://nodejs.org/en/about/releases (проверено 2026-12-05).

### 2.1 Vite + Node.js 24.11
- Vite 8.4.1 требует Node.js `^20.19.0 || >=22.12.0` (engines). 24.11 попадает в диапазон `>=22.12.0`. Совместим.
- Источник: https://registry.npmjs.org/vite/latest (проверено 2026-12-05).

### 2.2 Drizzle ORM + better-sqlite3 + Node.js 24.11
- better-sqlite3 13.2.0 требует Node.js `>=22` (engines). 24.11 >= 22. Совместим.
- better-sqlite3 13.x перешёл на N-API (v13.0.0, июль 2026) — предустановленные бинарники должны работать без пересборки под новые Node.js. Источник: https://github.com/WiseLibs/better-sqlite3/releases/tag/v13.0.0 (проверено 2026-12-05).
- Фактическая проверка 06.12.2026 под Node.js `24.23.0` (win32-x64): загружается packaged prebuild `prebuilds/win32-x64.node` (NAPI 10) без пересборки; изолированная установка и полный root `npm ci --strict-allow-scripts` проходят, функциональная проверка — 17/17 PASS (см. раздел 1.9).
- Drizzle ORM 0.45.4 не жестко ограничивает Node.js (нет поля engines), поддерживает `./better-sqlite3` драйвер. Совместим.
- Источник: https://registry.npmjs.org/better-sqlite3/latest, https://registry.npmjs.org/drizzle-orm/latest (проверено 2026-12-05).

### 2.3 Remotion + Node.js 24.11
- Remotion требует Node.js ≥16 (документация установки). 24.11 >= 16. Совместим.
- peerDependencies Remotion: `react >=16.8.0`, `react-dom >=16.8.0`. React 19.3.1 удовлетворяет. Совместим.
- Remotion renderer может использовать локально доступные или автоматически загруженные FFmpeg/ffprobe; для автономной установки binary provenance фиксируется отдельно. Источник: https://remotion.dev/docs/renderer/ensure-ffmpeg (проверено 2026-12-05).
- Лицензия Remotion: Free License позволяет коммерческое создание видео для подходящих entity; exact eligibility описана в разделе 5.

### 2.4 Вывод по разделу 2
Node.js 24.11 совместим с Vite 8.4.1, better-sqlite3 13.2.0, Drizzle ORM 0.45.4 и Remotion 4.0.548, но не проходит текущий Node prerequisite Vue 3.5.47 (`>=24.12.0`). Для полного стека используется последний patch ветки 24 — v24.23.0.

## 3. Лицензии (таблица)

| Инструмент | Стабильная версия | Лицензия | Источник (первичный) | Дата проверки | Коммерческое использование |
|---|---|---|---|---|---|
| Node.js | v26.14.0 LTS (v24.23.0 LTS) | MIT-like (OpenJS Foundation) | https://nodejs.org/en/about/releases, raw .../node/main/LICENSE | 2026-12-05 | Разрешено |
| npm | v12.2.3 | Artistic-2.0 | https://registry.npmjs.org/npm/latest | 2026-12-05 | Разрешено |
| Vue 3 | 3.5.47 | MIT | https://registry.npmjs.org/vue/latest | 2026-12-05 | Разрешено |
| Vite | 8.4.1 | MIT | https://registry.npmjs.org/vite/latest | 2026-12-05 | Разрешено |
| TypeScript | 6.0.3 (baseline; `latest` — 7.0.2) | Apache-2.0 | https://registry.npmjs.org/typescript/latest, https://registry.npmjs.org/typescript | 2026-12-05 | Разрешено |
| vue-tsc | 3.4.0 | MIT | https://registry.npmjs.org/vue-tsc/latest | 2026-12-05 | Разрешено |
| React | 19.3.1 | MIT | https://registry.npmjs.org/react/latest | 2026-12-05 | Разрешено |
| Remotion | 4.0.548 (optional) | SEE LICENSE IN LICENSE.md (Free / Company) | https://registry.npmjs.org/remotion/latest, https://remotion.dev/license | 2026-12-05 | Free License при выполнении eligibility conditions; иначе Company License. Не обязательная зависимость до письменного подтверждения |
| Drizzle ORM | 0.45.4 | Apache-2.0 | https://registry.npmjs.org/drizzle-orm/latest | 2026-12-05 | Разрешено |
| better-sqlite3 | 13.2.0 | MIT | https://registry.npmjs.org/better-sqlite3/latest | 2026-12-05 | Разрешено |
| SQLite (движок) | 3.54.1 | Public domain | https://www.sqlite.org/ | 2026-12-05 | Разрешено |
| Fastify | 5.12.8 | MIT | https://registry.npmjs.org/fastify/latest | 2026-12-05 | Разрешено |
| Express | 5.3.0 | MIT | https://registry.npmjs.org/express/latest | 2026-12-05 | Разрешено |
| FFmpeg | 9.1 (2026-11-20) | LGPL v2.1+ (основной код), опциональные части GPL v2 | https://ffmpeg.org/legal.html, https://ffmpeg.org/download.html | 2026-12-05 | Разрешено при соблюдении LGPL (dynamical linking, раскрытие исходников); GPL части накладывают copyleft |
| OpenToonz | `1.8.0` | BSD 3-Clause (New BSD) | https://github.com/opentoonz/opentoonz/releases/tag/v1.8.0, https://github.com/opentoonz/opentoonz/blob/master/LICENSE.txt | 2026-12-05 | Разрешено (в т.ч. коммерческое), с third-party notices |
| ComfyUI | `0.47.0` | GPL-3.0 | https://github.com/Comfy-Org/ComfyUI/releases/tag/v0.47.0, https://github.com/comfy-org/comfyui | 2026-12-05 | GPL-3.0 copyleft; output и custom nodes требуют отдельного rights/redistribution analysis |
| Piper TTS (engine) | `piper-tts 1.9.0` (архив rhasspy/piper 06.10.2025; поддержка перешла в OHF-Voice/piper1-gpl) | rhasspy/piper: MIT (архив); OHF-Voice/piper1-gpl: GPL-3.0-or-later | https://pypi.org/project/piper-tts/1.9.0/, https://github.com/rhasspy/piper (архив), https://github.com/OHF-Voice/piper1-gpl | 2026-12-05 | Engine GPL-3.0 (copyleft); голосовые модели — отдельные лицензии (см. раздел 6) |

**Примечания к лицензиям:**
- Node.js лицензия MIT-like, но включает внешние библиотеки под разными лицензиями (ICU — Unicode-3.0, swc — Apache-2.0 и др.). Для распространения бинарника Node.js необходимо соблюдать все вложенные лицензии (указано в LICENSE файла nodejs/node).
- Remotion не standard open-source лицензия: это кастомная двух-уровневая лицензия (Free / Company). См. раздел 5 для деталей и `docs/research/REMOTION_LICENSE_ANALYSIS.md` для разбора применимости к нашему сценарию.
- better-sqlite3 — нативный C++ addon с предустановленными бинарниками (prebuilds). MIT лицензия разрешительная, нет copyleft. Exact-версия фиксируется после проверки установки и запуска под Node.js `24.23.0` на Windows (ADR-023).
- FFmpeg: официальная позиция — не доступен под proprietary/commercial лицензией даже за плату (https://ffmpeg.org/legal.html). Бинарная сборка не встраивается в приложение и не распространяется вместе с ним (ADR-025).
- Piper: лицензия engine (GPL-3.0-or-later) не определяет права на голосовую модель. Права определяются датасетом голоса и цепочкой обучения до модели, обученной с нуля (ADR-026).

## 4. Обоснование выбора инструментов (кратко)

- **Фронтенд:** Vue 3 + Vite + TypeScript 6.0.3 — официально поддерживаемый Vue.js stack (create-vue scaffold на Vite). TypeScript 7.x отложен до отдельного ADR-040.
- **Бэкенд REST:** Fastify (MIT, Node.js 20+, встроенная валидация, pino-логирование, LTS-политика) вместо Express (альтернатива с сопоставимой лицензией).
- **БД:** SQLite через better-sqlite3 + Drizzle ORM — локальный файловый движок, public domain, не требует отдельного сервера БД, встроенная поддержка better-sqlite3 в Drizzle. Exact-версия драйвера — после проверки по ADR-023.
- **Видео:** Remotion (React-based программное создание видео) + FFmpeg/ffprobe, подготовленные локально. Remotion — optional до письменного подтверждения применимости Free License; `RenderAdapter` обязателен всегда.
- **Анимация:** OpenToonz (BSD 3-Clause, свободное, коммерчески разрешимое).
- **Генерация изображений/видео через ИИ:** ComfyUI (GPL-3.0 — copyleft, требует осторожности при коммерческом распространении производных).
- **TTS:** Piper TTS как отдельный локальный инструмент (engine GPL-3.0-or-later в поддерживаемом форке OHF-Voice/piper1-gpl; голосовые модели имеют собственные лицензии и проверяются по MODEL_CARD chain).
- **FFmpeg:** не встраивается в приложение; устанавливается пользователем отдельно, путь задаётся в настройках (ADR-025).
- **Установка:** обычная структура каталогов, пользовательские данные отдельно от исполняемых файлов; portable single-file поставка не реализуется (ADR-028).

## 5. Условия Remotion free license (размер команды / коммерческое использование) и пригодность для локального production tool

**Подтверждённые факты:**
- Remotion лицензия: двух-уровневая (Free License / Company License). Текст: https://remotion.dev/license (проверено 2026-12-05). В npm package: `license: "SEE LICENSE IN LICENSE.md"`. Источник: https://registry.npmjs.org/remotion/latest (проверено 2026-12-05).
- **Free License** разрешен если: физическое лицо; для-profit организация с до 3 сотрудников; некоммерческая организация; оценка подходит ли Remotion, но пока не используется коммерчески. Источник: https://remotion.dev/license (раздел Free License, Eligibility) (проверено 2026-12-05).
- Разрешено использовать коммерчески и некоммерчески для создания видео и изображений, модифицировать ПО под свои нужды, contributing bug fixes. Источник: https://remotion.dev/license (раздел Allowed use cases) (проверено 2026-12-05).
- Запрещено копировать или модифицировать код Remotion с целью продажи, аренды, лицензирования, релицензирования или сублицензирования собственного производного от Remotion. Источник: https://remotion.dev/license (раздел Disallowed use cases) (проверено 2026-12-05).
- **Company License** требуется, если организация не подпадает под Free License. Для for-profit threshold — более 3 сотрудников. Даёт те же права + приоритетную поддержку. Для организаций, не подпадающих под Free License, официально различаются тарифы для Creators и Automators. Источник: https://remotion.dev/docs/license/pricing, https://www.remotion.dev/docs/license/faq (проверено 2026-12-05).
- В Remotion 5.0 лицензия немного изменится (PR #3750). Источник: https://remotion.dev/license (проверено 2026-12-05).

**Пригодность для локального production tool (мнение исследователя):**
- Подходит, если размер команды разработки ≤ 3 человек (for-profit) — тогда Free License покрывает коммерческое создание видео локально.
- FAQ прямо разрешает автоматизировать любое число renders локально или в cloud, если entity удовлетворяет Free License. Если entity не eligible, для automation product/service действует тариф Remotion for Automators; exact pricing опубликован на официальной pricing page. Источник: https://www.remotion.dev/docs/license/faq (проверено 2026-12-05).
- Remotion требует React >=16.8.0 и ffmpeg/ffprobe ≥4.1 — оба условия выполнимы в локальном production (React 19.3.1, FFmpeg 9.1).
- Remotion может сам скачивать ffmpeg бинарники в `node_modules` через `ensureFfmpeg()` / `ensureFfprobe()` — упрощает автономную установку, но требует доступа к интернету при первом запуске (или предварительного vendoring бинарников).
- Риск: лицензия Remotion кастомная, не standard OSI-approved. При росте команды свыше 3 человек возникнет необходимость в покупке Company License или переходе на альтернативу (например, FFmpeg напрямую без Remotion).

**Дополнительные подтверждённые факты (проверено 2026-12-05):**
- Free License не ограничивает функциональность: набор возможностей совпадает с Company License, аккаунт для использования не требуется, renders не тарифицируются. Источник: https://www.remotion.dev/docs/license/faq.
- Для правительственных, публичных, образовательных, коммерческих subsidiary, отраслевых и профессиональных ассоциаций и организаций, работающих преимущественно в коммерческих интересах, Free License требует письменного разрешения Remotion. Источник: https://www.remotion.dev/docs/license/faq.
- Remotion for Creators — `$25` в месяц за одно место; Remotion for Automators — `$0.01` за render с шагом 1000 renders (`$10`), минимальный месячный платёж `$100`. Источник: https://www.remotion.dev/docs/license/pricing.
- Company License требуется только при несоответствии критериям Free License; при совпадении критериев платить не нужно даже при automation, SaaS или коммерческом использовании. Источник: https://www.remotion.dev/docs/license/faq.
- Если клиент агентства получает только готовый видеофайл и никогда не запускает Remotion, клиент не считается пользователем Remotion Software. Источник: https://www.remotion.dev/docs/license/faq.
- В Remotion 5.0 server-side telemetry станет обязательной для Automators; при невозможности включения требуется ежемесячный проверяемый отчёт о рендерах. Источник: https://www.remotion.dev/docs/license/faq.

**Разбор сценария студии:** `docs/research/REMOTION_LICENSE_ANALYSIS.md` — сопоставление опубликованных условий со сценарием (один пользователь, локальная программа, собственные мультфильмы, без SaaS, без продажи доступа к генерации, без приёма чужого Remotion-кода). Вывод: по состоянию на 05.12.2026 сценарий соответствует критериям Free License, но письменного подтверждения нет.

**Решение проекта:** Remotion не входит в обязательный dependency set до письменного подтверждения применимости Free License (ADR-024). При изменении любого условия сценария выполняется повторный license review.

## 6. Лицензионные риски FFmpeg builds (LGPL/GPL/non-free) и отдельные model licenses Piper

### 6.1 FFmpeg

**Подтверждённые факты:**
- Основной код FFmpeg: GNU LGPL v2.1 или позже. Источник: https://ffmpeg.org/legal.html (проверено 2026-12-05).
- Опциональные части и оптимизации: GNU GPL v2 или позже. Если используются — GPL применяется ко всему FFmpeg. Источник: https://ffmpeg.org/legal.html (проверено 2026-12-05).
- FFmpeg не доступен под proprietary/commercial лицензией, даже за плату. Источник: https://ffmpeg.org/legal.html (проверено 2026-12-05).
- Стабильный релиз: FFmpeg 9.1 "Gauss" (2026-11-20). Также 9.0.3 (2026-11-28), 8.1.4 (2026-11-30), 8.0.4 (2026-12-01), 7.1.6 (2026-12-01), 6.1.7 (2026-12-02). Источник: https://ffmpeg.org/download.html (проверено 2026-12-05).
- FFmpeg поставляется только исходным кодом; бинарные сборки предоставляются третьими сторонами (BtbN, gyan.dev, evermeet.cx и др.) — их лицензионный состав может отличаться (включать GPL/non-free компоненты). Источник: https://ffmpeg.org/download.html (проверено 2026-12-05).

**Лицензионные риски FFmpeg builds (мнение исследователя):**
1. **LGPL vs GPL:** Сборка FFmpeg без `--enable-gpl` и без `--enable-nonfree` сохраняет LGPL-режим. Условия distribution и linking зависят от способа интеграции; официальный checklist рекомендует dynamic linking, распространение точного source и notice. Сборка с GPL-опциями (например, некоторые кодеки/библиотеки) переводит FFmpeg под GPL. Решение для конкретного distribution model требует отдельного compliance review.
2. **Non-free компоненты:** `--enable-nonfree` включает компоненты с ограничительными лицензиями — такие сборки нельзя считать пригодными для свободного коммерческого распространения без отдельных соглашений.
3. **Третьи бинарные сборки:** Бинарники с gyan.dev/BtbN/evermeet.cx могут содержать GPL/non-free компоненты по умолчанию. Перед использованием в commercial продукте необходимо проверить набор включённых библиотек каждой сборки.
4. **Патентные риски:** FFmpeg поддерживает форматы с потенциально патентованными алгоритмами (H.264, MPEG-4 и др.). FFmpeg проект не даёт гарантий относительно патентов. Источник: https://ffmpeg.org/legal.html (Patent Mini-FAQ) (проверено 2026-12-05).
5. **Рекомендация:** Для локального production tool выбрать LGPL-compatible build без `--enable-gpl` и `--enable-nonfree`; сохранить configure line, version, notices и source availability plan. Если FFmpeg распространяется вместе с продуктом, выполнить checklist официальной страницы LGPL compliance.

**Решение проекта:** FFmpeg не встраивается в приложение и не распространяется вместе с ним (ADR-025). Пользователь устанавливает сборку отдельно и задаёт путь к executable в `app_settings.tool_paths` (с переопределением через переменную окружения). Приложение проверяет доступность, `-version`, `-buildconf` и необходимые capabilities и выдаёт понятное сообщение об отсутствии. Конкретная сборка и решение по codec patents (H.264/HEVC/AAC) остаются открытым вопросом до этапа Render и distribution.

### 6.2 Piper TTS — отдельные model licenses

**Подтверждённые факты:**
- Репозиторий rhasspy/piper архивирован владельцем 06.10.2025, read-only. Разработка перешла в OHF-Voice/piper1-gpl. Источник: https://github.com/rhasspy/piper (страница репозитория, надпись "This repository was archived by the owner on Oct 6, 2025") (проверено 2026-12-05).
- OHF-Voice/piper1-gpl: лицензия GPL-3.0-or-later (движок). Источник: https://github.com/OHF-Voice/piper1-gpl (Resource: GPL-3.0 license) (проверено 2026-12-05).
- rhasspy/piper LICENSE.md: MIT (архивный репозиторий). Источник: https://raw.githubusercontent.com/rhasspy/piper/master/LICENSE.md (проверено 2026-12-05).
- Piper project не даёт лицензию на голосовые модели. Права на модель определяются её обучающими данными. Каждый голос поставляется с `MODEL_CARD`, где поле `License` описывает лицензию датасета этого голоса. Источник: https://github.com/OHF-Voice/piper1-gpl/blob/main/docs/LICENSING.md (проверено 2026-12-05).
- Некоторые голоса обучались на Lessac Blizzard 2013 корпорасе (лицензия ограничивает использование "research and exploration of speech technologies", исключает коммерческое использование синтеза). Множество голосов — fine-tune от lessac, соответственно наследуют ограничения. Источник: https://github.com/OHF-Voice/piper1-gpl/blob/main/docs/LICENSING.md (проверено 2026-12-05).
- Список голосов, подходящих для коммерческого использования (вся цепочка обучения на разрешительных лицензиях): https://github.com/OHF-Voice/piper1-gpl/blob/main/docs/COMMERCIAL_USE.md (проверено 2026-12-05). Включает голоса на базах rdh (CC0) и hifi_tts_92 (CC BY 4.0), требует атрибуции для CC BY.
- При распространении `.onnx` файлов голосов конечным пользователям — это редистрибуция, необходимо поставлять `MODEL_CARD` с каждым голосом. Источник: https://github.com/OHF-Voice/piper1-gpl/blob/main/docs/LICENSING.md (раздел If you redistribute voices) (проверено 2026-12-05).

**Риски (мнение исследователя):**
1. Движок Piper (OHF-Voice/piper1-gpl) под GPL-3.0-or-later — copyleft. Если модифицированный или распространяемый engine поставляется вместе с продуктом, необходимо выполнить GPL compliance obligations; не модифицированный optional binary можно запускать как отдельный локальный tool, но это не отменяет obligations при distribution.
2. Голосовые модели — это отдельный правовой вопрос. Неизвестно, является ли trained model производным произведением обучающего корпуса (Piper не берет на себя ответственность). Для коммерческого использования необходимо проверять цепочку лицензий каждого голоса через MODEL_CARD и COMMERCIAL_USE.md.
3. Поле `License` в MODEL_CARD относится только к датасету самого голоса. Поле `Training` указывает базовую модель — цепочку обучения необходимо пройти до голоса, обученного с нуля. Голоса, дообученные на lessac-корпусе, допустимы только для research/exploration.

**Подтверждённая цепочка `ru_RU-denis-medium` (проверено 2026-12-05):**
- MODEL_CARD: `ru/ru_RU/denis/medium/MODEL_CARD`, собственный датасет голоса — CC0; в поле `Training` указана дообучка из `nl_BE-rdh-medium`. Источник: https://huggingface.co/rhasspy/piper-voices/raw/main/ru/ru_RU/denis/medium/MODEL_CARD.
- База `nl_BE-rdh-medium` — rdh-корпус, лицензия CC0, обучен с нуля. Источник: https://github.com/OHF-Voice/piper1-gpl/blob/main/docs/COMMERCIAL_USE.md.
- Следствие: вся цепочка допускает коммерческое использование. Голос `ru_RU-denis-medium` пригоден для production, но копия, сделанная до ретрейна 2026 года (lessac-версия), для коммерческого использования не подходит: перед approval проверяется, что локальная копия соответствует rdh-версии.
- При распространении голоса обязателен `MODEL_CARD`; в проекте MODEL_CARD хранится как обычный ассет (ADR-026, `voice_models`).

**Решение проекта:** Piper используется как отдельный локальный инструмент через `TtsProviderAdapter`; код движка не импортируется и не связывается с backend. Для каждого голоса фиксируются название, язык, версия, MODEL_CARD, лицензия датасета, происхождение базовой модели и цепочка обучения. Лицензия engine и лицензия модели учитываются раздельно.

## 7. Что необходимо для автономной установки и переносимости

**Подтверждённые факты:**
- Node.js распространяется как предсобранные бинарники для win32-x64, darwin-x64/arm64, linux-x64/arm64 и т.д. (https://nodejs.org/download/release/latest/) — можно скачать один раз и использовать без интернета.
- npm v12.2.3 распространяется через npm registry; конкретная bundled-версия зависит от установленного Node.js distribution.
- better-sqlite3 13.2.0 поставляется с prebuilds (предустановленными бинарниками) для основных платформ — node-gyp сборка не обязательна при наличии подходящего prebuild. Источник: https://registry.npmjs.org/better-sqlite3/latest (exports по платформам) (проверено 2026-12-05).
- Vite 8.4.1 — чистый JS/ESM пакет, не требует компиляции при установке.
- Remotion 4.0.548 — чистый JS пакет, но требует ffmpeg/ffprobe бинарники для рендеринга. Remotion может скачать их автоматически (`ensureFfmpeg()`), иначе необходима предустановка ffmpeg в систему или vendoring бинарников в `node_modules`. Источник: https://remotion.dev/docs/renderer/ensure-ffmpeg (проверено 2026-12-05).
- FFmpeg поставляется только исходным кодом официально; бинарные сборки — от третьих сторон (BtbN static builds, gyan.dev, evermeet.cx). Для автономной установки необходимо скачать статический бинарник ffmpeg+ffprobe и положить рядом с приложением или в `node_modules`. Источник: https://ffmpeg.org/download.html (проверено 2026-12-05).
- OpenToonz `1.8.0` — официальный Windows installer в GitHub release, около 60 MB; для автономной установки скачивается один раз. Источник: https://github.com/opentoonz/opentoonz/releases/tag/v1.8.0 (проверено 2026-12-05).
- ComfyUI `0.47.0` — GitHub repository, требует Python + dependencies + models; официальный Windows NVIDIA portable archive в release занимает около 2.1 GB, а weights скачиваются отдельно. Для полностью автономной установки необходимы предустановленные модели и зависимости. Источник: https://github.com/Comfy-Org/ComfyUI/releases/tag/v0.47.0 (проверено 2026-12-05).
- Piper TTS `piper-tts 1.9.0` — Python package с Windows x64 wheel и voices (`.onnx` + `.onnx.json` + `MODEL_CARD`) из piper-voices. Wheel требует Python `>=3.9`; установленный Python 3.11.9 подходит. Для автономной установки модели и dependencies скачиваются один раз. Источник: https://pypi.org/project/piper-tts/1.9.0/, https://github.com/OHF-Voice/piper1-gpl/releases/tag/v1.9.0 (проверено 2026-12-05).
- SQLite движок встроен в better-sqlite3 — отдельная установка SQLite в ОС не требуется.

**Рекомендация для автономной установки (мнение исследователя):**
1. На connected machine выполнить `npm ci` для точного lockfile и перенести `package-lock.json` вместе с npm `_cacache`; на target выполнить `npm ci --offline --ignore-scripts`, затем отдельно проверить approved native dependency. Это воспроизводимый source-based offline install для той же OS/architecture.
2. Подготовить ffmpeg+ffprobe binaries с проверкой происхождения и лицензионного состава; не считать стороннюю static build LGPL-совместимой без проверки. FFmpeg устанавливается пользователем отдельно и в приложение не встраивается.
3. Подготовить выбранные Piper voices вместе с MODEL_CARD; конкретные voices утверждаются после отдельного license review.
4. Для ComfyUI заранее подготовить Python environment, custom nodes и models, так как models могут скачиваться в runtime и быть недоступны офлайн.
5. Хранить npm cache и temp на диске с достаточным свободным местом; в текущем окружении cache по умолчанию находится на C: (14.47 GB free), поэтому рекомендуется перенос на D:.
6. Подготовить локальные browser/FFmpeg binaries для Remotion заранее; Remotion остаётся optional до подтверждения применимости Free License. Отдельно переносятся каталог `optional/remotion-renderer`, его lockfile и его npm cache: renderer не входит в root npm workspaces, поэтому базовый offline install от Remotion не зависит (ADR-031).

**Решение проекта:** поддерживается один offline-install путь — source + перенесённый npm `_cacache` + `npm ci --offline` (ADR-012). Prepared portable bundle и portable single-file поставка исключены (ADR-028). Приложение устанавливается обычной структурой каталогов; пользовательские данные (database, projects, assets, renders, quarantine, cache, temp) хранятся отдельно от исполняемых файлов, в storage root, задаваемом `MIG_STORAGE_ROOT`. Перенос выполняется копированием storage root и lockfile с проверкой checksums.

## 8. Матрица рисков и совместимые диапазоны версий для package.json

### 8.1 Матрица рисков

| Инструмент | Риск лицензий | Риск совместимости Node 24 | Риск автономности | Комментарий |
|---|---|---|---|---|
| Node.js 24.x | Низкий (MIT-like) | Низкий | Низкий (бинарники доступны) | Использовать последний патч v24.x |
| Vite 8.x | Низкий (MIT) | Низкий | Низкий | Чистый ESM пакет |
| Vue 3 | Низкий (MIT) | Низкий | Низкий | Официальный стек проекта |
| TypeScript 6.x | Низкий (Apache-2.0) | Низкий | Низкий | Baseline `6.0.3`; TypeScript 7.x отложен до ADR-040 |
| vue-tsc 3.x | Низкий (MIT) | Низкий | Низкий | peer `typescript >=5.0.0`; baseline `3.4.0` |
| React 19.x | Низкий (MIT) | Низкий | Низкий | peerDependency Remotion |
| Remotion 4.x | **Высокий** (кастомная лицензия, Free только до 3 сотрудников for-profit) | Низкий (требует Node ≥16) | Средний (требует ffmpeg, возможен автоматический скачинг) | Optional до письменного подтверждения Free License; при росте команды >3 — Company License |
| Drizzle ORM | Низкий (Apache-2.0) | Низкий | Низкий | better-sqlite3 драйвер встроен |
| better-sqlite3 | Низкий (MIT) | Низкий (≥22) | Средний (prebuilds, но нативный addon — нужна совместимая ABI) | node-addon-api; exact-версия фиксируется после проверки под Node 24.23.0 на Windows |
| Fastify 5.x | Низкий (MIT) | Низкий (Node 20+) | Низкий | Выбран для REST |
| Express 5.x | Низкий (MIT) | Низкий (Node ≥18) | Низкий | Альтернатива, менее современная |
| FFmpeg | **Высокий** (LGPL/GPL/non-free, патенты на кодеки) | Низкий | Средний (требует бинарники, официально не распространяются) | LGPL-чистая сборка; устанавливается пользователем отдельно, в приложение не встраивается |
| OpenToonz | Низкий (BSD 3-Clause) | Н/А (десктоп ПО) | Низкий | |
| ComfyUI | **Высокий** (GPL-3.0 copyleft) | Н/А (Python) | Высокий (модели скачиваются в runtime) | Осторожно при коммерческом распространении |
| Piper TTS | **Высокий** (engine GPL-3.0, модели — отдельные лицензии) | Н/А (Python) | Средний (нужны модели + MODEL_CARD) | Отдельный локальный инструмент; проверять каждый голос по MODEL_CARD chain |

### 8.2 Совместимые диапазоны версий для package.json (рекомендация)

```json
{
  "dependencies": {
    "vue": "3.5.47",
    "drizzle-orm": "0.45.4",
    "fastify": "5.12.8"
  },
  "devDependencies": {
    "vite": "8.4.1",
    "typescript": "6.0.3",
    "vue-tsc": "3.4.0"
  },
  "engines": {
    "node": ">=24.23.0 <25",
    "npm": ">=11.6.0 <13"
  }
}
```

**Пояснения:**
- `typescript` зафиксирован на стабильной `6.0.3`; TypeScript 7.0.2 не используется до отдельного ADR-040. `vue-tsc 3.4.0` совместим с baseline, его peer requirement — `typescript >=5.0.0`.
- Remotion-пакеты (`remotion`, `@remotion/cli`, `@remotion/renderer`, `react`, `react-dom`) не входят в обязательный dependency set до подтверждения применимости Free License. При включении все `@remotion/*` фиксируются одной exact-версией без caret, как рекомендует Remotion (https://remotion.dev/docs/upgrading) (проверено 2026-12-05). Они также не входят в root npm workspaces: renderer живёт в `optional/remotion-renderer` со своим lockfile, поэтому root `npm ci` их не устанавливает (ADR-031).
- `better-sqlite3` в примере отсутствует: exact-версия фиксируется после проверки установки и запуска под Node.js `24.23.0` на Windows (ADR-023).
- `engines.node: ">=24.23.0 <25"` соответствует требованию Vue 3 (`^22.18.0 || >=24.12.0`) и Vite (`^20.19.0 || >=22.12.0`), а также одобренному baseline Node.js; supporting dev dependencies должны получить own exact versions до установки. Фактические версии node/npm проверяются перед установкой.
- FFmpeg, OpenToonz, ComfyUI, Piper — не npm-пакеты, устанавливаются отдельно (системные бинарники / Python окружение), не включаются в `package.json` и не встраиваются в поставку приложения.

---

**Заключение:** Стек Vue 3 + Vite 8 + TypeScript 6.0.3 + vue-tsc 3.4.0 + Fastify 5 + Drizzle ORM + better-sqlite3 совместим с Node.js 24.23 LTS. Установленный 24.11 требует обновления из-за Vue prerequisite `>=24.12.0`; обновление до 24.23.0 одобрено, а фактические версии node/npm проверяются перед установкой. TypeScript 7.0.2 остаётся `latest`, но не baseline: переход выполняется отдельным ADR-040 после стабильной поддержки в Vue/Volar. Exact-версия better-sqlite3 фиксируется только после отдельной проверки под Node 24.23.0 на Windows. Remotion (React 19 + Remotion 4) совместим по версиям, но не является обязательной зависимостью до письменного подтверждения применимости Free License; `RenderAdapter` сохраняется. Основные риски — лицензионные: Remotion (Free/Company license, codec patents), FFmpeg (LGPL/GPL/non-free сборки и codec patents), ComfyUI (GPL-3.0 и отдельные custom nodes/models), Piper TTS (GPL-3.0 engine + отдельные лицензии голосовых моделей). Для автономной установки необходимо заранее подготовить npm cache, FFmpeg binaries и выбранные voice models с MODEL_CARD; поддерживается один offline-install путь через `npm ci --offline`, portable single-file поставка не реализуется.

**Источники (первичные, проверено 2026-12-05):**
- https://nodejs.org/en/about/releases
- https://registry.npmjs.org/{vue,vite,typescript,vue-tsc,react,remotion,drizzle-orm,better-sqlite3,fastify,express,npm}/latest
- https://vuejs.org/guide/quick-start
- https://vite.dev/guide/
- https://remotion.dev/license, https://www.remotion.dev/docs/license/pricing, https://www.remotion.dev/docs/license/faq, https://www.remotion.dev/docs/telemetry, https://www.remotion.dev/docs/brownfield, https://remotion.dev/docs/renderer/ensure-ffmpeg
- https://www.sqlite.org/
- https://ffmpeg.org/legal.html, https://ffmpeg.org/download.html
- https://github.com/opentoonz/opentoonz/blob/master/LICENSE.txt
- https://github.com/comfy-org/comfyui
- https://github.com/rhasspy/piper (архив), https://github.com/OHF-Voice/piper1-gpl + docs/LICENSING.md, docs/COMMERCIAL_USE.md
- https://raw.githubusercontent.com/rhasspy/piper/master/LICENSE.md
- https://raw.githubusercontent.com/nodejs/node/main/LICENSE
- https://huggingface.co/rhasspy/piper-voices/raw/main/ru/ru_RU/denis/medium/MODEL_CARD


