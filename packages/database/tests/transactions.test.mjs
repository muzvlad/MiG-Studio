/**
 * Тесты transaction helpers.
 *
 * Покрывают требования `docs/IMPLEMENTATION_PLAN.md` §7.4 и §6.1:
 * COMMIT, ROLLBACK, вложенные вызовы в одной транзакции, поведение при
 * исключении и отсутствие частично применённых изменений.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { importDatabasePackage } from './helpers.mjs';

const database = await importDatabasePackage();

/** Создаёт временную базу с применёнными миграциями. */
function createMigratedDatabase() {
  return database.createTemporaryDatabase({ prefix: 'mig-studio-tx-' });
}

/** Вставляет проект напрямую SQL — транзакционные тесты не зависят от ORM. */
function insertProject(sqlite, id, name) {
  sqlite
    .prepare(
      'INSERT INTO projects (id, name, description, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
    )
    .run(id, name, '', 'active', 1, 1);
}

test('транзакции: COMMIT фиксирует изменения', () => {
  const temporary = createMigratedDatabase();
  try {
    database.withTransaction(temporary.connection.client, (tx) => {
      insertProject(temporary.connection.sqlite, 'p-commit', 'Мирон и Гера');
      return tx;
    });

    const project = temporary.connection.sqlite
      .prepare('SELECT name FROM projects WHERE id = ?')
      .get('p-commit');
    assert.equal(project.name, 'Мирон и Гера', 'изменение зафиксировано');
  } finally {
    temporary.cleanup();
  }
});

test('транзакции: ROLLBACK отменяет изменения при исключении', () => {
  const temporary = createMigratedDatabase();
  try {
    assert.throws(
      () =>
        database.withTransaction(temporary.connection.client, () => {
          insertProject(temporary.connection.sqlite, 'p-rollback', 'Мирон и Гера');
          throw new Error('принудительный откат');
        }),
      /принудительный откат/u,
      'исключение пробрасывается наружу',
    );

    const project = temporary.connection.sqlite
      .prepare('SELECT id FROM projects WHERE id = ?')
      .get('p-rollback');
    assert.equal(project, undefined, 'изменения откачены');
  } finally {
    temporary.cleanup();
  }
});

test('транзакции: вложенный вызов продолжает внешнюю транзакцию', () => {
  const temporary = createMigratedDatabase();
  try {
    database.withTransaction(temporary.connection.client, (outerTx) => {
      insertProject(temporary.connection.sqlite, 'p-outer', 'Внешний');
      database.withTransaction(outerTx, (innerTx) => {
        insertProject(temporary.connection.sqlite, 'p-inner', 'Внутренний');
        return innerTx;
      });
      return outerTx;
    });

    const rows = temporary.connection.sqlite
      .prepare('SELECT id FROM projects ORDER BY id')
      .all()
      .map((row) => row.id);
    assert.deepEqual(rows, ['p-inner', 'p-outer'], 'обе записи в одной транзакции');
  } finally {
    temporary.cleanup();
  }
});

test('транзакции: откат внешней транзакции отменяет и вложенные изменения', () => {
  const temporary = createMigratedDatabase();
  try {
    assert.throws(() =>
      database.withTransaction(temporary.connection.client, (outerTx) => {
        insertProject(temporary.connection.sqlite, 'p-outer-rollback', 'Внешний');
        database.withTransaction(outerTx, () => {
          insertProject(temporary.connection.sqlite, 'p-inner-rollback', 'Внутренний');
        });
        throw new Error('откат внешней транзакции');
      }),
    );

    const rows = temporary.connection.sqlite.prepare('SELECT COUNT(*) AS n FROM projects').get();
    assert.equal(rows.n, 0, 'ни внешняя, ни вложенная запись не сохранились');
  } finally {
    temporary.cleanup();
  }
});

test('транзакции: ошибка внутри вложенного вызова откатывает всю внешнюю транзакцию', () => {
  const temporary = createMigratedDatabase();
  try {
    assert.throws(() =>
      database.withTransaction(temporary.connection.client, (outerTx) => {
        insertProject(temporary.connection.sqlite, 'p-outer-kept', 'Внешний');

        // Drizzle/better-sqlite3 не создаёт SAVEPOINT для вложенных transaction():
        // вложенный вызов использует ту же SQLite-транзакцию, поэтому ошибка
        // откатывает весь объём работы, а не только внутренний блок.
        database.withTransaction(outerTx, () => {
          insertProject(temporary.connection.sqlite, 'p-inner-failed', 'Внутренний');
          throw new Error('откат вложенной операции');
        });
      }),
    );

    const rows = temporary.connection.sqlite.prepare('SELECT COUNT(*) AS n FROM projects').get();
    assert.equal(rows.n, 0, 'без savepoint ошибка откатывает всю внешнюю транзакцию');
  } finally {
    temporary.cleanup();
  }
});

test('транзакции: результат операции возвращается вызывающему коду', () => {
  const temporary = createMigratedDatabase();
  try {
    const result = database.withTransaction(temporary.connection.client, (tx) => {
      insertProject(temporary.connection.sqlite, 'p-result', 'Мирон и Гера');
      return tx;
    });

    assert.ok(result !== undefined, 'значение операции возвращено');
  } finally {
    temporary.cleanup();
  }
});
