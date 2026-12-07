/**
 * Конфигурация генератора миграций Drizzle.
 *
 * Схема — единственный источник правды (`src/schema`), SQL-миграции генерируются
 * из неё и коммитятся в репозиторий (`drizzle/`, §4 «Схема» DATABASE_SCHEMA.md).
 */
import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'sqlite',
  schema: './src/schema/index.ts',
  out: './drizzle',
  strict: true,
  verbose: true,
});
