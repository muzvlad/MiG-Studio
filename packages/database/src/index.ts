/**
 * Каркас инфраструктуры доступа к данным.
 *
 * Граница пакета (ADR-002, план §4.3): схема, миграции, DB client и transaction
 * helpers живут здесь; доменные правила — в backend-модулях, а не в пакете.
 *
 * На этапе 1 (workspace и toolchain base) схема БД и миграции ещё не создаются:
 * они появляются на этапе 2 «Data foundation». Здесь зафиксирован только тип
 * клиента, чтобы компилятор проверял совместимость Drizzle ORM и SQLite-драйвера
 * (`better-sqlite3` `13.2.0`, ADR-023) раньше, чем появится первая миграция.
 *
 * Драйвер `better-sqlite3` `13.2.0` поставляет готовые бинарники внутри
 * npm-пакета (`prebuilds/win32-x64.node`, NAPI 10) и при `npm ci` проходит
 * через синтезируемый npm скрипт `node-gyp rebuild`, одобренный точечно в root
 * `package.json` политикой `allowScripts`. Скрипт требует, чтобы node-gyp
 * нашёл установленный Visual Studio с MSVC-тулсетом и Windows SDK: без него
 * node-gyp прерывается на этапе configure, даже если компиляция аддона не
 * требуется. Требования к окружению и результаты проверок —
 * `docs/reports/SETUP_GATE_DECISIONS_REPORT.md` и ADR-023.
 */
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';

/**
 * Тип DB-клиента Drizzle поверх better-sqlite3.
 *
 * `Record<string, never>` — пустая схема: конкретные таблицы появятся вместе
 * с миграцией `0000_foundation` на этапе 2.
 */
export type DatabaseClient = BetterSQLite3Database<Record<string, never>>;
