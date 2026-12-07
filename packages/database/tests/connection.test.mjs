/**
 * Тесты подключения к SQLite и его жизненного цикла.
 *
 * Покрывают требования `docs/IMPLEMENTATION_PLAN.md` §7.4 и TC-12-01…TC-12-08:
 * открытие существующей и отсутствующей базы, создание каталога, применение
 * PRAGMA при каждом открытии, корректное закрытие, повторное открытие и
 * обработку ошибок.
 */
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import {
  createTemporaryStorageRoot,
  importDatabasePackage,
  removeTemporaryStorageRoot,
} from './helpers.mjs';

const database = await importDatabasePackage();

test('подключение: база создаётся, каталог создаётся, PRAGMA применены', () => {
  const storageRoot = createTemporaryStorageRoot('mig-studio-connection-');
  try {
    const connection = database.openStorageConnection({ storageRoot });

    assert.ok(existsSync(connection.databasePath), 'файл базы данных создан');
    assert.ok(
      statSync(connection.databasePath).size > 0,
      'файл базы данных не пуст после открытия',
    );
    assert.equal(
      connection.databasePath,
      join(storageRoot, 'database', 'mig-studio.db'),
      'путь выведен из storage root по документированной раскладке',
    );

    assert.equal(connection.sqlite.pragma('foreign_keys', { simple: true }), 1);
    assert.equal(connection.sqlite.pragma('journal_mode', { simple: true }), 'wal');
    assert.equal(connection.sqlite.pragma('busy_timeout', { simple: true }), 5000);
    assert.equal(connection.sqlite.pragma('synchronous', { simple: true }), 1);

    assert.equal(connection.isOpen, true);
    connection.close();
    assert.equal(connection.isOpen, false);
  } finally {
    removeTemporaryStorageRoot(storageRoot);
  }
});

test('подключение: повторное открытие существующей базы сохраняет данные', () => {
  const storageRoot = createTemporaryStorageRoot('mig-studio-reopen-');
  try {
    const first = database.openStorageConnection({ storageRoot });
    first.sqlite
      .prepare('CREATE TABLE probe (id INTEGER PRIMARY KEY, value TEXT NOT NULL)')
      .run();
    first.sqlite.prepare('INSERT INTO probe (value) VALUES (?)').run('kept');
    first.close();

    const second = database.openStorageConnection({ storageRoot });
    const row = second.sqlite.prepare('SELECT value FROM probe').get();
    assert.equal(row.value, 'kept', 'данные пережили закрытие и повторное открытие');
    second.close();
  } finally {
    removeTemporaryStorageRoot(storageRoot);
  }
});

test('подключение: закрытие идемпотентно', () => {
  const storageRoot = createTemporaryStorageRoot('mig-studio-close-');
  try {
    const connection = database.openStorageConnection({ storageRoot });
    connection.close();
    assert.doesNotThrow(() => connection.close(), 'повторное закрытие не бросает исключение');
    assert.equal(connection.isOpen, false);
  } finally {
    removeTemporaryStorageRoot(storageRoot);
  }
});

test('подключение: ошибка открытия обрабатывается без утечки соединения', () => {
  const storageRoot = createTemporaryStorageRoot('mig-studio-error-');
  try {
    // Путь внутри каталога, который невозможно открыть как файл базы:
    // по этому пути уже существует каталог.
    const blockedPath = join(storageRoot, 'blocked');
    mkdirSync(blockedPath, { recursive: true });

    assert.throws(
      () =>
        database.openDatabaseConnection({
          config: { storageRoot, databasePath: blockedPath },
        }),
      (error) => {
        assert.ok(error instanceof database.DatabaseConnectionError);
        assert.match(error.message, /не удалось открыть базу данных|не удалось создать каталог/u);
        return true;
      },
      'ошибка открытия обёрнута в DatabaseConnectionError',
    );
  } finally {
    removeTemporaryStorageRoot(storageRoot);
  }
});

test('подключение: PRAGMA применяются при каждом открытии, а не только при миграции', () => {
  const storageRoot = createTemporaryStorageRoot('mig-studio-pragma-');
  try {
    const connection = database.openStorageConnection({ storageRoot });

    // Имитация внешнего изменения PRAGMA: следующее открытие обязано вернуть
    // документированные значения.
    connection.sqlite.pragma('foreign_keys = OFF');
    connection.close();

    const reopened = database.openStorageConnection({ storageRoot });
    assert.equal(reopened.sqlite.pragma('foreign_keys', { simple: true }), 1);
    assert.equal(reopened.sqlite.pragma('busy_timeout', { simple: true }), 5000);
    assert.equal(reopened.sqlite.pragma('synchronous', { simple: true }), 1);
    reopened.close();
  } finally {
    removeTemporaryStorageRoot(storageRoot);
  }
});

test('подключение: путь к базе выводится из конфигурации, а не зашит в исходники', () => {
  const storageRoot = createTemporaryStorageRoot('mig-studio-config-');
  try {
    const customPath = join(storageRoot, 'custom', 'studio.db');
    const connection = database.openDatabaseConnection({
      config: { storageRoot, databasePath: customPath },
    });
    assert.equal(connection.databasePath, customPath);
    connection.close();

    assert.equal(
      database.resolveDatabasePath({ storageRoot }),
      join(storageRoot, 'database', 'mig-studio.db'),
    );
  } finally {
    removeTemporaryStorageRoot(storageRoot);
  }
});

test('подключение: относительная метка файла не раскрывает абсолютный путь', () => {
  const storageRoot = createTemporaryStorageRoot('mig-studio-label-');
  try {
    const connection = database.openStorageConnection({ storageRoot });
    assert.equal(connection.databaseLabel, 'database/mig-studio.db');
    assert.ok(
      !connection.databaseLabel.includes(storageRoot),
      'метка не содержит абсолютный путь пользователя',
    );
    connection.close();
  } finally {
    removeTemporaryStorageRoot(storageRoot);
  }
});
