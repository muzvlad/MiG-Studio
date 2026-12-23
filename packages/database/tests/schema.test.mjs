/**
 * Тесты состава схемы: таблицы, колонки, nullability, индексы, триггеры.
 *
 * Состав сверяется с каноническим описанием `docs/DATABASE_SCHEMA.md`
 * (разделы 4, 2.5.1 и 7.2), а не с заранее выписанными константами: иначе
 * расхождение схемы и документа обнаруживалось бы только глазами.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { importDatabasePackage } from './helpers.mjs';
import {
  parseDocumentedIndexNames,
  parseDocumentedTables,
  parseDocumentedTriggerNames,
  parseNullableRegistry,
} from './schema-document.mjs';

const database = await importDatabasePackage();

/** Создаёт временную базу с применёнными миграциями. */
function createMigratedDatabase() {
  return database.createTemporaryDatabase({ prefix: 'mig-studio-schema-' });
}

/** Возвращает список таблиц пользовательской схемы. */
function readTableNames(sqlite) {
  return sqlite
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
    .all()
    .map((row) => row.name)
    .filter((name) => name !== database.MIGRATIONS_TABLE_NAME)
    .sort();
}

/** Возвращает описание колонок таблицы из `PRAGMA table_info`. */
function readColumns(sqlite, table) {
  return sqlite.pragma(`table_info(\`${table}\`)`).map((column) => ({
    name: column.name,
    nullable: column.notnull === 0,
    type: column.type,
    primaryKey: column.pk > 0,
  }));
}

/** Возвращает имена индексов таблицы. */
function readIndexNames(sqlite, table) {
  return sqlite
    .prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = ? AND sql IS NOT NULL")
    .all(table)
    .map((row) => row.name);
}

/** Возвращает имена триггеров. */
function readTriggerNames(sqlite) {
  return sqlite
    .prepare("SELECT name FROM sqlite_master WHERE type = 'trigger'")
    .all()
    .map((row) => row.name)
    .sort();
}

test('схема: состав таблиц совпадает с документом', () => {
  const temporary = createMigratedDatabase();
  try {
    const documented = parseDocumentedTables().map((table) => table.name).sort();
    const actual = readTableNames(temporary.connection.sqlite);

    assert.equal(documented.length, 34, 'документ описывает 34 таблицы');
    assert.equal(actual.length, 34, `в базе ${actual.length} таблиц`);
    assert.deepEqual(actual, documented, 'состав таблиц совпадает с документом');
  } finally {
    temporary.cleanup();
  }
});

test('схема: состав колонок каждой таблицы совпадает с документом', () => {
  const temporary = createMigratedDatabase();
  try {
    const documentedTables = parseDocumentedTables();
    const problems = [];

    for (const documentedTable of documentedTables) {
      const actualColumns = readColumns(temporary.connection.sqlite, documentedTable.name);
      const actualNames = actualColumns.map((column) => column.name);
      const documentedNames = documentedTable.columns.map((column) => column.name);

      if (actualNames.length !== documentedNames.length) {
        problems.push(
          `${documentedTable.name}: колонок ${actualNames.length}, в документе ${documentedNames.length}`,
        );
        continue;
      }

      for (let index = 0; index < documentedNames.length; index += 1) {
        if (actualNames[index] !== documentedNames[index]) {
          problems.push(
            `${documentedTable.name}: позиция ${index} — ${actualNames[index]} вместо ${documentedNames[index]}`,
          );
        }
      }
    }

    assert.deepEqual(problems, [], 'состав и порядок колонок совпадают с документом');
  } finally {
    temporary.cleanup();
  }
});

test('схема: nullability каждой колонки совпадает с документом', () => {
  const temporary = createMigratedDatabase();
  try {
    const problems = [];
    let nullableCount = 0;
    let notNullCount = 0;

    for (const documentedTable of parseDocumentedTables()) {
      const actualColumns = readColumns(temporary.connection.sqlite, documentedTable.name);
      const actualByName = new Map(actualColumns.map((column) => [column.name, column]));

      for (const documentedColumn of documentedTable.columns) {
        const actual = actualByName.get(documentedColumn.name);
        if (actual === undefined) {
          problems.push(`${documentedTable.name}.${documentedColumn.name}: колонка отсутствует`);
          continue;
        }
        if (actual.nullable) {
          nullableCount += 1;
        } else {
          notNullCount += 1;
        }
        if (actual.nullable !== documentedColumn.nullable) {
          problems.push(
            `${documentedTable.name}.${documentedColumn.name}: фактически ` +
              `${actual.nullable ? 'NULL' : 'NOT NULL'}, в документе ` +
              `${documentedColumn.nullable ? 'yes' : 'no'}`,
          );
        }
      }
    }

    assert.deepEqual(problems, [], 'nullability каждой колонки совпадает с документом');
    assert.equal(nullableCount, 56, `nullable-колонок ${nullableCount}, ожидалось 56`);
    assert.equal(notNullCount, 323, `NOT NULL колонок ${notNullCount}, ожидалось 323`);
    assert.equal(nullableCount + notNullCount, 379, 'всего колонок 379');
  } finally {
    temporary.cleanup();
  }
});

test('схема: nullable-колонки полностью совпадают с реестром §2.5.1', () => {
  const temporary = createMigratedDatabase();
  try {
    const registry = parseNullableRegistry();
    const documentedNullable = new Map();
    for (const [table, columns] of registry) {
      documentedNullable.set(table, columns);
    }

    const problems = [];
    let documentedTotal = 0;

    for (const [table, columns] of documentedNullable) {
      documentedTotal += columns.size;
      const actualColumns = readColumns(temporary.connection.sqlite, table);
      const actualNullable = new Set(
        actualColumns.filter((column) => column.nullable).map((column) => column.name),
      );

      for (const column of columns) {
        if (!actualNullable.has(column)) {
          problems.push(`${table}.${column}: документ допускает NULL, схема — NOT NULL`);
        }
      }
      for (const column of actualNullable) {
        if (!columns.has(column)) {
          problems.push(`${table}.${column}: схема допускает NULL, в реестре §2.5.1 колонки нет`);
        }
      }
    }

    assert.deepEqual(problems, [], 'реестр nullable-полей совпадает со схемой');
    assert.equal(documentedTotal, 56, `в реестре ${documentedTotal} колонок, ожидалось 56`);
  } finally {
    temporary.cleanup();
  }
});

test('схема: состав индексов совпадает с документом', () => {
  const temporary = createMigratedDatabase();
  try {
    const documented = parseDocumentedIndexNames();
    const actual = new Set();
    for (const table of readTableNames(temporary.connection.sqlite)) {
      for (const name of readIndexNames(temporary.connection.sqlite, table)) {
        actual.add(name);
      }
    }

    assert.equal(actual.size, 100, `индексов ${actual.size}, ожидалось 100`);

    const missing = [...documented].filter((name) => !actual.has(name)).sort();
    assert.deepEqual(missing, [], 'все документированные индексы созданы');

    const undocumented = [...actual].filter((name) => !documented.has(name)).sort();
    assert.deepEqual(undocumented, [], 'нет индексов, отсутствующих в документе');
  } finally {
    temporary.cleanup();
  }
});

test('схема: состав триггеров совпадает с документом', () => {
  const temporary = createMigratedDatabase();
  try {
    const documented = parseDocumentedTriggerNames();
    const actual = readTriggerNames(temporary.connection.sqlite);

    assert.equal(actual.length, 9, `триггеров ${actual.length}, ожидалось 9`);

    const missing = [...documented].filter((name) => !actual.includes(name)).sort();
    assert.deepEqual(missing, [], 'все документированные триггеры созданы');
  } finally {
    temporary.cleanup();
  }
});

test('схема: внешние ключи объявлены с ожидаемыми действиями', () => {
  const temporary = createMigratedDatabase();
  try {
    const rows = temporary.connection.sqlite
      .prepare("SELECT name, sql FROM sqlite_master WHERE type = 'table'")
      .all();

    const foreignKeyCount = rows.reduce(
      (total, row) => total + (row.sql.match(/FOREIGN KEY/gu) ?? []).length,
      0,
    );
    assert.equal(foreignKeyCount, 59, `внешних ключей ${foreignKeyCount}, ожидалось 59`);

    // Каскады, зафиксированные в документе: удаление проекта уносит его
    // содержимое, но не канонические материалы и не журнал действий.
    const sqlByTable = new Map(rows.map((row) => [row.name, row.sql]));

    assert.match(
      sqlByTable.get('project_bible'),
      /ON UPDATE no action ON DELETE cascade/u,
      'project_bible удаляется каскадом вместе с проектом',
    );
    assert.match(
      sqlByTable.get('canonical_assets'),
      /ON UPDATE no action ON DELETE restrict/u,
      'canonical_assets защищён от каскадного удаления',
    );
    assert.match(
      sqlByTable.get('audit_logs'),
      /ON UPDATE no action ON DELETE set null/u,
      'audit_logs сохраняет историю при удалении проекта',
    );
    assert.match(
      sqlByTable.get('jobs'),
      /ON UPDATE no action ON DELETE no action/u,
      'jobs.project_id имеет ON DELETE NO ACTION (ADR-049)',
    );
    assert.match(
      sqlByTable.get('voice_models'),
      /ON UPDATE no action ON DELETE set null/u,
      'voice_models.project_id обнуляется при удалении проекта',
    );
  } finally {
    temporary.cleanup();
  }
});

test('схема: CHECK-constraints присутствуют на enum-, JSON- и числовых полях', () => {
  const temporary = createMigratedDatabase();
  try {
    const sql = temporary.connection.sqlite
      .prepare("SELECT sql FROM sqlite_master WHERE type = 'table'")
      .all()
      .map((row) => row.sql)
      .join('\n');

    assert.match(sql, /chk_projects_status/u);
    assert.match(sql, /chk_characters_approval_status/u);
    assert.match(sql, /chk_canonical_asset_versions_status/u);
    assert.match(sql, /chk_assets_is_canonical/u);
    assert.match(sql, /chk_assets_canonical_linkage/u);
    assert.match(sql, /chk_jobs_episode_requires_project/u);
    assert.match(sql, /chk_jobs_scene_requires_project/u);
    assert.match(sql, /chk_output_profiles_role_aspect_ratio/u);
    assert.match(sql, /chk_production_settings_master_width/u);
    assert.match(sql, /json_valid/u);

    // `deletion_operations.state` — allowlist контролируется сервисным слоем,
    // CHECK-constraint в БД не выражается (ADR-048).
    const deletionSql = temporary.connection.sqlite
      .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'deletion_operations'")
      .get().sql;
    assert.doesNotMatch(deletionSql, /chk_deletion_operations_state/u);

    // `jobs.type` и роли профиля в эпизоде — текст без CHECK-ограничения.
    const jobsSql = temporary.connection.sqlite
      .prepare("SELECT sql FROM sqlite_master WHERE type = 'table' AND name = 'jobs'")
      .get().sql;
    assert.doesNotMatch(jobsSql, /chk_jobs_type/u);
  } finally {
    temporary.cleanup();
  }
});

test('схема: типы колонок соответствуют документу (TEXT/INTEGER/REAL)', () => {
  const temporary = createMigratedDatabase();
  try {
    const problems = [];
    for (const table of readTableNames(temporary.connection.sqlite)) {
      for (const column of readColumns(temporary.connection.sqlite, table)) {
        const expected = column.name === 'id' || column.name === 'seq' ? null : undefined;
        if (expected === null) {
          continue;
        }
        // `REAL` используется только для долей: громкости аудиодорожки.
        if (!['TEXT', 'INTEGER', 'REAL'].includes(column.type)) {
          problems.push(`${table}.${column.name}: тип ${column.type}`);
        }
      }
    }
    assert.deepEqual(problems, [], 'использованы только TEXT, INTEGER и REAL');
  } finally {
    temporary.cleanup();
  }
});
