#!/usr/bin/env node
/**
 * Финализация миграции `0000_foundation`.
 *
 * Шаги, которые выполняет скрипт после `drizzle-kit generate`:
 *
 * 1. Переименовывает сгенерированный файл миграции в `drizzle/0000_foundation.sql`
 *    и синхронизирует тег в `drizzle/meta/_journal.json`.
 * 2. Переставляет блоки создания таблиц и их индексов в порядок, зафиксированный
 *    в `docs/IMPLEMENTATION_PLAN.md` §9.2 (порядок по графу внешних ключей).
 * 3. Дописывает DDL триггеров из `src/schema/triggers.sql` — единственного источника
 *    текста триггеров.
 *
 * Скрипт идемпотентен: повторный запуск на уже финализированной миграции даёт
 * тот же результат. Нумерация миграций при этом не меняется.
 */
import { readFile, readdir, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const packageRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const drizzleDir = join(packageRoot, 'drizzle');
const metaDir = join(drizzleDir, 'meta');
const journalPath = join(metaDir, '_journal.json');
const triggersPath = join(packageRoot, 'src', 'schema', 'triggers.sql');

const FOUNDATION_TAG = '0000_foundation';
const BREAKPOINT = '--> statement-breakpoint';
const TRIGGERS_MARKER = '-- >>> triggers appended by scripts/finalize-foundation-migration.mjs';

/**
 * Порядок создания таблиц внутри `0000_foundation`
 * (`docs/IMPLEMENTATION_PLAN.md` §9.2). Список полный: новая таблица обязана
 * появиться здесь явно, а не попасть в конец файла молча.
 */
const TABLE_ORDER = [
  'app_settings',
  'integrations',
  'projects',
  'project_bible',
  'production_settings',
  'output_profiles',
  'characters',
  'canonical_assets',
  'canonical_asset_versions',
  'assets',
  'episodes',
  'scenes',
  'scene_characters',
  'scene_assets',
  'scene_canonical_references',
  'voice_models',
  'jobs',
  'job_attempts',
  'job_logs',
  'audit_logs',
  'deletion_operations',
  'deletion_manifest_entries',
];

const CREATE_TABLE_PATTERN = /^CREATE TABLE `([^`]+)`/i;
const CREATE_INDEX_PATTERN = /^CREATE (?:UNIQUE )?INDEX `[^`]+` ON `([^`]+)`/i;

function fail(message) {
  process.stderr.write(`finalize-foundation-migration: ${message}\n`);
  process.exit(1);
}

/** Делит SQL на отдельные операторы по маркеру `statement-breakpoint`. */
function splitStatements(sql) {
  return sql
    .split(BREAKPOINT)
    .map((statement) => statement.trim())
    .filter((statement) => statement.length > 0);
}

/** Определяет таблицу, к которой относится оператор. */
function tableOf(statement) {
  const tableMatch = CREATE_TABLE_PATTERN.exec(statement);
  if (tableMatch !== null) {
    return tableMatch[1];
  }
  const indexMatch = CREATE_INDEX_PATTERN.exec(statement);
  if (indexMatch !== null) {
    return indexMatch[1];
  }
  return null;
}

/**
 * Группирует операторы по таблицам: `CREATE TABLE` и следующие за ним индексы
 * этой таблицы попадают в один блок.
 */
function groupByTable(statements) {
  const groups = new Map();
  let currentTable = null;

  for (const statement of statements) {
    const table = tableOf(statement);
    if (table === null) {
      fail(`оператор не относится ни к одной таблице: ${statement.slice(0, 80)}`);
    }
    if (CREATE_TABLE_PATTERN.test(statement)) {
      if (groups.has(table)) {
        fail(`таблица ${table} создаётся повторно`);
      }
      groups.set(table, []);
      currentTable = table;
    } else if (currentTable !== table) {
      fail(`индекс для ${table} расположен вне блока своей таблицы`);
    }
    groups.get(table).push(statement);
  }

  return groups;
}

/** Переставляет блоки таблиц в документированном порядке. */
function reorder(statements) {
  const groups = groupByTable(statements);

  const unknown = [...groups.keys()].filter((table) => !TABLE_ORDER.includes(table));
  if (unknown.length > 0) {
    fail(`таблицы отсутствуют в документированном порядке §9.2: ${unknown.join(', ')}`);
  }
  const missing = TABLE_ORDER.filter((table) => !groups.has(table));
  if (missing.length > 0) {
    fail(`в миграции нет таблиц из документированного порядка §9.2: ${missing.join(', ')}`);
  }

  const ordered = [];
  for (const table of TABLE_ORDER) {
    ordered.push(...groups.get(table));
  }
  return ordered;
}

async function main() {
  const journal = JSON.parse(await readFile(journalPath, 'utf8'));
  const entries = journal.entries ?? [];

  if (entries.length === 0) {
    fail('в журнале миграций нет записей');
  }

  const foundationEntry = entries.find((entry) => entry.idx === 0);
  if (foundationEntry === undefined) {
    fail('в журнале миграций нет записи с idx = 0');
  }

  const generatedTag = foundationEntry.tag;
  const generatedPath = join(drizzleDir, `${generatedTag}.sql`);

  const files = await readdir(drizzleDir);
  const foundationPath = join(drizzleDir, `${FOUNDATION_TAG}.sql`);

  let sourcePath = generatedPath;
  if (!files.includes(`${generatedTag}.sql`)) {
    if (!files.includes(`${FOUNDATION_TAG}.sql`)) {
      fail(`не найден файл миграции ${generatedTag}.sql`);
    }
    sourcePath = foundationPath;
  }

  const raw = await readFile(sourcePath, 'utf8');
  const markerIndex = raw.indexOf(TRIGGERS_MARKER);
  const generatedPart = markerIndex === -1 ? raw : raw.slice(0, markerIndex);

  const statements = reorder(splitStatements(generatedPart));
  const triggers = (await readFile(triggersPath, 'utf8')).trim();

  const header = [
    '-- Миграция 0000_foundation: полная схема M&G Studio.',
    '--',
    '-- Файл сгенерирован `drizzle-kit generate` из `src/schema/index.ts`, затем',
    '-- переставлен в порядок `docs/IMPLEMENTATION_PLAN.md` §9.2 и дополнен DDL',
    '-- триггеров из `src/schema/triggers.sql` скриптом',
    '-- `scripts/finalize-foundation-migration.mjs`.',
    '--',
    '-- Правки в этот файл после первого применения запрещены: destructive change',
    '-- проходит через expand/migrate/contract (§9.3, правило 8).',
  ].join('\n');

  const body = statements.map((statement) => `${statement};`).join(`\n${BREAKPOINT}\n`);
  const result = `${header}\n${body}\n${BREAKPOINT}\n\n${TRIGGERS_MARKER}\n${triggers}\n`;

  // Переименование выполняется до записи: иначе rename перезаписал бы
  // уже подготовленное содержимое исходным сгенерированным файлом.
  if (sourcePath !== foundationPath) {
    await rename(sourcePath, foundationPath);
  }
  await writeFile(foundationPath, result, 'utf8');

  foundationEntry.tag = FOUNDATION_TAG;
  await writeFile(journalPath, `${JSON.stringify(journal, null, 2)}\n`, 'utf8');

  process.stdout.write(
    `finalize-foundation-migration: ${statements.length} операторов, ` +
      `порядок таблиц по §9.2, триггеры из src/schema/triggers.sql\n`,
  );
}

await main();
