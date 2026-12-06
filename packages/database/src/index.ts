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
 * Нативный драйвер `better-sqlite3` в зависимости пакета на этапе 1
 * отсутствует намеренно: npm 11 при установке пакета с `binding.gyp`
 * синтезирует `node-gyp rebuild`, а сборка нативного модуля требует MSVC
 * Build Tools, которого в toolchain base нет. Драйвер подключается на этапе 2
 * вместе с решением владельца по нативной сборке (см.
 * `docs/reports/STAGE_01_REPORT.md`, раздел «Отклонения»).
 */
import type { BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';

/**
 * Тип DB-клиента Drizzle поверх better-sqlite3.
 *
 * `Record<string, never>` — пустая схема: конкретные таблицы появятся вместе
 * с миграцией `0000_foundation` на этапе 2.
 */
export type DatabaseClient = BetterSQLite3Database<Record<string, never>>;
