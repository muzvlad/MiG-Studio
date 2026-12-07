# Отчёт о закрытии решений Setup Gate: SQLite-драйвер, Windows toolchain, Remotion

**Дата:** 2026-12-06
**Основание:** решения владельца проекта от 06.12.2026 (основной драйвер — `better-sqlite3@13.2.0`; нативная компиляция через MSVC Build Tools разрешена; глобальный `npm ci --ignore-scripts` не принимается; Remotion остаётся изолированным и необязательным, его advisory фиксируются в RISKS и проверяются отдельно перед этапом 9).
**Закрывает:** вопросы `docs/reports/STAGE_01_REPORT.md` §12.3 (пункты 1–3) и §11.1–§11.2.
**Границы:** этап 2 не начинался; Remotion и React не устанавливались; advisory не исправлялись; commit и push не выполнялись.

**Итоговый статус: `READY FOR STAGE 2`.**

---

## 1. Результат диагностики node-gyp

### 1.1. Что было известно до диагностики

Stage 1 зафиксировал (`docs/reports/STAGE_01_REPORT.md` §11.1): root `npm ci` с `better-sqlite3 13.2.0` в зависимостях падал на этой машине; первая установка (`npm install`) проходила; причина в отчёте названа предположительно — «npm синтезирует `node-gyp rebuild`, MSVC Build Tools отсутствуют». Владелец потребовал не делать выводов только по сообщению об отсутствии MSVC.

Полный debug-лог неудачного `npm ci` этапа 1 **не сохранился**: npm хранит в `D:\npm-cache\_logs` только последние 10 debug-логов, и к моменту диагностики они были ротированы. Поэтому причина восстанавливалась по трём независимым источникам: коду npm/arborist и node-gyp, манифесту пакета и воспроизводимым экспериментам.

### 1.2. Механизм синтеза `node-gyp rebuild`

Источник: `D:\tools\node-v24.23.0-win-x64\node_modules\npm\node_modules\@npmcli\arborist\lib\install-scripts.js`, строки 65–72:

```js
const hasExplicitGypGate = !!(collected.preinstall || collected.install)
if (
  !hasExplicitGypGate &&
  pkg.gypfile !== false &&
  await isNodeGypPackage(node.path).catch(() => false)
) {
  collected.install = 'node-gyp rebuild'
}
```

Условия одновременного выполнения:

1. у узла нет собственных `preinstall`/`install`;
2. в метаданных узла поле `gypfile` **не равно** `false`;
3. на диске по пути узла присутствует `binding.gyp`.

Манифест `better-sqlite3@13.2.0` (проверен в распакованном пакете):

```json
{
  "version": "13.2.0",
  "gypfile": false,
  "engines": { "node": ">=22" },
  "dependencies": { "node-addon-api": "^8.0.0" },
  "scripts": {
    "build-release": "node-gyp clean && node-gyp rebuild --release --force_build=1",
    "build-debug": "node-gyp clean && node-gyp rebuild --debug --force_build=1"
  }
}
```

Собственного `install`/`preinstall` у пакета нет; `gypfile: false` в опубликованном `package.json` означает «сборка не нужна».

### 1.3. Почему `npm install` проходит, а `npm ci` падает

Асимметрия подтверждена экспериментально в чистом временном каталоге (`C:\Users\user\AppData\Local\Temp\opencode\bs3-msvc`):

| Команда | Результат |
|---|---|
| `npm install better-sqlite3@13.2.0 --save-exact --foreground-scripts` | PASS за 692 ms, `node-gyp rebuild` **не выполнялся** |
| `npm ci --foreground-scripts` (тот же каталог, lockfile-driven) | `node-gyp rebuild` выполнялся и доходил до configure/build |

Причина: при установке из registry npm строит дерево по метаданным packument, где присутствует полный `package.json` с `gypfile: false`, — условие оптоута выполняется, синтез не происходит. При `npm ci` дерево строится по lockfile, а lockfile поле `gypfile` **не хранит**; после распаковки tarball на диске появляется `binding.gyp`, а поле `gypfile` в метаданных узла отсутствует (`undefined !== false`), поэтому синтез срабатывает.

Проверка гипотезы: в lockfile изолированного каталога в запись `node_modules/better-sqlite3` вручную добавлено `"gypfile": false`, после чего `npm ci --foreground-scripts` **не** запустил `node-gyp rebuild` (установка прошла за 1 s, 0 уязвимостей). Механизм подтверждён: отказ вызван потерей поля `gypfile` при lockfile-driven установке.

Практическое следствие: `npm ci` требует C++-toolchain не из-за потребности в компиляции, а из-за того, что node-gyp всё равно обязан дойти до стадии configure.

### 1.4. Нужна ли на самом деле компиляция

Нет. `binding.gyp` пакета при наличии готового бинарника переводит targets в `type: none`:

```
prebuild_exists → targets: [ { "type": "none" } ]
```

`lib/binding.js` пакета в рантайме загружает `prebuilds/win32-x64.node` (NAPI 10) и никогда не обращается к `build/Release/better_sqlite3.node`. Это подтверждено фактически: после успешного `npm ci` каталог `build/Release` создан (node-gyp отработал), но файла `better_sqlite3.node` в нём нет — аддон взят из packaged prebuild.

Вывод: prebuilt binary для Node.js `24.23.0` / Windows x64 **существует и совместим**; отсутствие MSVC ломало не использование драйвера, а шаг установки.

### 1.5. Требования node-gyp к Visual Studio

`node-gyp 12.4.0` (входит в npm `11.21.3`) ищет Visual Studio в `lib/find-visualstudio.js`. Поддержка новой мажорной линейки заложена в самом node-gyp:

```js
if (ret.versionMajor === 18) {
  ret.versionYear = 2026
}
```

То есть Visual Studio 2026 (major `18`) поддерживается штатно; собирать или патчить node-gyp не требуется. Без найденной Visual Studio node-gyp прекращает работу на стадии configure — до какой-либо компиляции, — что и приводило к падению `npm ci`.

### 1.6. Политика install-скриптов npm 11.21.3

В npm `11.21.3` install-скрипты зависимостей по умолчанию **блокируются**: скрипт выполняется, только если для пакета есть запись в `allowScripts` в root `package.json` (RFC npm/rfcs#868). Проверено:

- `npm ci --strict-allow-scripts` без одобрения → `ESTRICTALLOWSCRIPTS`: `better-sqlite3@13.2.0 (install: node-gyp rebuild)` не покрыт политикой, код выхода `1`;
- `npm install-scripts approve better-sqlite3@13.2.0` → в root `package.json` появилось `"allowScripts": { "better-sqlite3@13.2.0": true }`;
- `npm ci --strict-allow-scripts` после одобрения → код выхода `0`.

Это позволило обойтись без глобального `--ignore-scripts`: одобрение точечное, версионно-привязанное и попадает в репозиторий.

---

## 2. Требования к MSVC

Проверено фактически через `vswhere` и по файловой системе.

| Компонент | Идентификатор / путь | Фактическое значение |
|---|---|---|
| Visual Studio Build Tools | `Microsoft.VisualStudio.Product.BuildTools`, `C:\Program Files (x86)\Microsoft Visual Studio\18\BuildTools` | `18.12.12412.261` (Visual Studio Build Tools 2026), установлен 06.12.2026 22:05:36Z, `isComplete: true`, `isRebootRequired: false` |
| MSVC toolset | `Microsoft.VisualStudio.Component.VC.Tools.x86.x64` | `cl.exe 14.52.37025` |
| MSBuild | `Microsoft.VisualStudio.VC.MSBuild.Base` | `MSBuild\Current\Bin\MSBuild.exe`, версия `18.12.3-1.26559.12` |
| Windows SDK | `Microsoft.VisualStudio.Component.Windows11SDK.26100` | `10.0.26100.0`: заголовки `Include\10.0.26100.0\{um,shared,ucrt}`, библиотеки `Lib\10.0.26100.0\{ucrt,um}` |
| vcvars | `VC\Auxiliary\Build\vcvars64.bat` | присутствует |
| Python | используется node-gyp | `3.14.0` (`C:\Users\user\AppData\Local\Python\pythoncore-3.14-64\python.exe`) |
| Node.js | baseline проекта | `24.23.0` (portable, `D:\tools\node-v24.23.0-win-x64`) |
| npm | `packageManager` | `11.21.3` (включает node-gyp `12.4.0`) |

Минимальный набор для установки `better-sqlite3@13.2.0` на Windows: **Visual Studio Build Tools 2026 с workload «Desktop development with C++»** (MSVC v143 x64/x86, MSBuild, Windows SDK 10.0.26100.0) и Python 3.x в PATH. Отдельная установка полной Visual Studio IDE не требуется.

Дополнительно: node-gyp использует кэш заголовков Node.js в `%LOCALAPPDATA%\node-gyp\Cache\<version>`; для Node `24.23.0` кэш присутствует.

---

## 3. Результат проверки better-sqlite3

### 3.1. Изолированная установка (вне репозитория)

Каталог `C:\Users\user\AppData\Local\Temp\opencode\bs3-msvc`, Node `24.23.0` / npm `11.21.3`:

```
> better-sqlite3@13.2.0 install
> node-gyp rebuild
gyp info using node-gyp@12.4.0
gyp info using node@24.23.0 | win32 | x64
gyp info find VS using VS2026 (18.12.12412.261) found at:
gyp info find VS "C:\Program Files (x86)\Microsoft Visual Studio\18\BuildTools"
gyp info spawn C:\Program Files (x86)\Microsoft Visual Studio\18\BuildTools\MSBuild\Current\Bin\MSBuild.exe
gyp info ok
```

node-gyp нашёл Visual Studio 2026 самостоятельно, configure и build завершились успешно.

### 3.2. Функциональная проверка — 17/17 PASS

Проверялось на реальном файле SQLite (не `:memory:`):

| # | Проверка | Результат |
|---:|---|---|
| 1 | node-gyp отработал (каталог `build/Release` создан) | PASS |
| 2 | prebuild `prebuilds/win32-x64.node` присутствует (2 021 888 байт) | PASS |
| 3 | рантайм использует packaged prebuild, а не собранный бинарник | PASS |
| 4 | модуль загружается | PASS |
| 5 | открыт реальный файл базы | PASS |
| 6 | `PRAGMA journal_mode = WAL` → `wal` | PASS |
| 7 | `PRAGMA foreign_keys = ON` → `1` | PASS |
| 8 | CRUD: вставка и чтение (2 строки) | PASS |
| 9 | CRUD: обновление (`changes = 1`) | PASS |
| 10 | CRUD: удаление (`changes = 1`) | PASS |
| 11 | транзакция: `ROLLBACK` отменяет изменения | PASS |
| 12 | транзакция: `COMMIT` фиксирует изменения | PASS |
| 13 | `PRAGMA integrity_check` → `ok` | PASS |
| 14 | внешний ключ отклоняет сироту | PASS |
| 15 | `db.close()` закрывает базу | PASS |
| 16 | данные сохранены после повторного открытия | PASS |
| 17 | версия SQLite `3.54.1` | PASS |

### 3.3. Проверка в контексте root workspace — 17/17 PASS

Та же программа, запущенная из корня монорепозитория (модуль разрешается из root `node_modules`, база — файл в рабочем каталоге): те же 17 проверок, все PASS. Драйвер в root lockfile и в `packages/database` — один и тот же экземпляр `13.2.0`.

### 3.4. Воспроизводимая проверка в репозитории

Проверка сохранена как скрипт `scripts/verify-sqlite-driver.mjs` с командой `npm run check:sqlite`: модуль разрешается из workspace-пакета `packages/database`, база создаётся во временном каталоге ОС и удаляется после проверки. Скрипт не подключён к `npm test` и не влияет на сборку; он нужен для повторной проверки при смене версии Node.js или toolchain (mitigation R-15).

---

## 4. Результат npm ci в корне проекта

### 4.1. Изменения в конфигурации

- `packages/database/package.json`: в `dependencies` возвращён `"better-sqlite3": "13.2.0"` (exact pin); `@types/better-sqlite3 9.6.0` остался в `devDependencies`.
- root `package.json`: добавлено одобрение install-скрипта `"allowScripts": { "better-sqlite3@13.2.0": true }` — через `npm install-scripts approve better-sqlite3@13.2.0`.
- root `package-lock.json`: добавлены `better-sqlite3@13.2.0` и транзитивный `node-addon-api@8.9.2`.

Глобальный `--ignore-scripts` не используется.

### 4.2. Результаты команд

| Команда | Результат |
|---|---|
| `npm ci --strict-allow-scripts --foreground-scripts` | **PASS**, код выхода `0`; `added 115 packages, and audited 125 packages in 14s`; `found 0 vulnerabilities`; `node-gyp rebuild` отработал, node-gyp нашёл VS 2026, `gyp info ok` |
| `npm ls --all` | PASS, код выхода `0` (все workspace разрешены) |
| `npm audit --audit-level=low` | `found 0 vulnerabilities` |
| `npm run typecheck` | PASS, `завершено для 9 workspace за 4788 мс` |
| `npm run build` | PASS, `завершено для 9 workspace за 2329 мс` |
| `npm test` | PASS, `tests 13, pass 13, fail 0` |
| `npm run check:deps` | PASS, `проверок: 11, провалено: 0` |
| `npm run check:sqlite` | PASS, `проверок: 17, провалено: 0` (воспроизводимая проверка драйвера, `scripts/verify-sqlite-driver.mjs`) |

Состав root-дерева: `better-sqlite3@13.2.0` и `drizzle-orm@0.45.4` под `packages/database`; React, Remotion и `@remotion/*` в root не появились.

---

## 5. Изменения документации

Правки точечные, существующая структура и история решений сохранены.

| Документ | Изменение |
|---|---|
| `docs/TECHNICAL_DECISIONS.md` | ADR-005 и ADR-023 в реестре: статус дополнен фактом фиксации `13.2.0`; в ADR-005 уточнены пункты про версию и последствия; в разделе 25 добавлено «Уточнение от 06.12.2026» с диагностикой, требованиями к toolchain, результатами проверки драйвера и `npm ci`; в таблицах лицензий и открытых решений версия заменена на `13.2.0` с отсылкой к проверке |
| `docs/ROADMAP.md` | В baseline `better-sqlite3` → `13.2.0`; добавлены §3.2 «Требования к Windows toolchain для `better-sqlite3 13.2.0`» и §3.3 «Результат чистой установки после решения владельца»; в подэтапе 1.3 и критерии 22 зафиксирован результат проверки; в §13 добавлена запись о закрытии вопроса 3 |
| `docs/RISKS.md` | В §2.4 и §3.1 заменены статусы на «проверено 06.12.2026»; R-15 и R-39 переведены в «закрыт 06.12.2026» с указанием причины и требований к toolchain; добавлена запись **R-76** о 6 High advisory в дереве `@remotion/renderer@4.0.548`; в §5.1 добавлен пункт про advisory; в release gates Foundation и Render добавлены соответствующие пункты; в §9 ограничения аудита обновлены (проверка выполнена; прикладная схема ещё не реализована); в §10 вопрос 3 закрыт |
| `docs/research/TOOLING_COMPATIBILITY.md` | Добавлена строка обновления от 2026-12-06; в §1.9 и §1.11 решение проекта дополнено подтверждённой совместимостью с Node.js `24.23.0`, требованиями к Windows toolchain и результатами `npm ci`; в §2.2 добавлен факт фактической проверки под Node `24.23.0` |

Новый ADR не создавался: решение не менялось, оно уточнено фактами проверки. ADR-005, ADR-017, ADR-021, ADR-031 и остальные не затрагивались.

---

## 6. Решение по Remotion

Remotion и React **не устанавливались**. Каталог `optional/remotion-renderer` не входит в root npm workspaces, `node_modules` в нём отсутствует, root `npm ci` его не затрагивает — это подтверждено проверками `npm run check:deps` (TC-03-01…TC-03-04) и `npm ls`.

Зафиксировано в `docs/RISKS.md`:

- новая запись **R-76**: «Дерево `@remotion/renderer@4.0.548` содержит 6 High advisory (`ws 8.0.0–8.22.2`)», уровень Medium, gate — «до установки renderer (этап 9)»;
- renderer изолирован от основного workspace (ADR-031, собственный lockfile, root `npm ci` его не устанавливает);
- установка отложена до этапа 9;
- перед установкой обязательны отдельный аудит advisory и проверка совместимости;
- автоматическое обновление с breaking changes (`npm audit fix`, смена мажорной версии Remotion) запрещено без анализа;
- advisory сейчас не исправлялись;
- в §5.1 и в release gate «Render и distribution» добавлены соответствующие пункты.

Контекст: advisory относятся к транзитивному `ws 8.0.0–8.22.2` внутри `@remotion/renderer@4.0.548`. Исправленная версия `ws` доступна, но её подъём означает breaking-откат версии Remotion, поэтому решение отложено до отдельного аудита перед этапом 9.

---

## 7. Оставшиеся блокировки

Блокировок, мешающих началу этапа 2, не осталось.

| Вопрос | Статус |
|---|---|
| Fallback persistence-драйвера (`node:sqlite`) | Не применяется: проверка `better-sqlite3@13.2.0` пройдена, fallback не потребовался |
| Синхронизация ADR-023 / ROADMAP / RISKS / TOOLING_COMPATIBILITY под версию `13.2.0` | Выполнена (раздел 5) |
| Политика по advisory renderer'а | Зафиксирована в RISKS (R-76); проверка отложена до этапа 9 по решению владельца |
| Нативная сборка SQLite-драйвера | Решена: MSVC Build Tools 2026 + Windows SDK `10.0.26100.0` установлены, `npm ci` проходит |

Остаточные ограничения (не блокирующие этап 2):

1. SQLite не подключён к приложению: схема, миграции и реальные запросы появляются на этапе 2; на этом этапе проверен только драйвер.
2. Отладка Windows требует наличия MSVC на машине разработчика — это требование окружения, а не проблема кода.
3. Advisory renderer'а остаются необработанными до этапа 9 — решение владельца, зафиксированное в RISKS.
4. Debug-логи npm ротируются (в `D:\npm-cache\_logs` хранится только 10 последних), поэтому лог неудачной установки этапа 1 не сохранился; причина восстановлена по исходникам npm/arborist/node-gyp, манифесту пакета и воспроизводимым экспериментам (раздел 1).

---

## Приложение A. Использованные команды

```powershell
$env:PATH="D:\tools\node-v24.23.0-win-x64;$env:PATH"

# диагностика окружения
& "C:\Program Files (x86)\Microsoft Visual Studio\Installer\vswhere.exe" -all -products * -format json
& "C:\Program Files (x86)\Microsoft Visual Studio\Installer\vswhere.exe" -all -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -format value -property installationPath

# изолированная проверка драйвера
npm init -y
npm install better-sqlite3@13.2.0 --save-exact --foreground-scripts
npm ci --foreground-scripts
npm ci --strict-allow-scripts
npm install-scripts approve better-sqlite3@13.2.0
node verify.mjs

# корень проекта
npm install --foreground-scripts
npm install-scripts approve better-sqlite3@13.2.0
npm ci --strict-allow-scripts --foreground-scripts
npm ls --all
npm audit --audit-level=low
npm run typecheck
npm run build
npm test
npm run check:deps
npm run check:sqlite
```

## Приложение B. Границы отчёта

- Remotion, React и `@remotion/*` не устанавливались; advisory не исправлялись; lockfile renderer'а не менялся.
- Этап 2 не начинался: схема БД, миграции, `scripts/migrate` и `scripts/db-seed` не создавались; SQLite не подключён к backend.
- Изменения ограничены: `package.json` (root и `packages/database`), `package-lock.json`, `packages/database/src/index.ts` (комментарий), `scripts/verify-sqlite-driver.mjs` (новая воспроизводимая проверка драйвера), документация.
- Commit и push не выполнялись — требуется отдельное разрешение владельца.
- Фактические версии Node.js и npm: `v24.23.0` / `11.21.3` (portable `D:\tools\node-v24.23.0-win-x64`), npm cache `D:\npm-cache`.
