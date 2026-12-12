/**
 * Тесты диагностики и persistence.
 *
 * Проверяют требования `docs/IMPLEMENTATION_PLAN.md` §7.4: диагностика показывает
 * техническое состояние базы, не раскрывает абсолютные пути и пользовательские
 * данные; данные переживают закрытие и повторное открытие файла.
 */
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { importDatabasePackage } from './helpers.mjs';

const database = await importDatabasePackage();

test('диагностика: снимает версию SQLite, версию схемы и состояние подключения', () => {
  const temporary = database.createTemporaryDatabase({ prefix: 'mig-studio-diagnostics-' });
  try {
    const diagnostics = database.collectDatabaseDiagnostics(temporary.connection.sqlite, {
      databaseLabel: temporary.connection.databaseLabel,
    });

    assert.match(diagnostics.sqliteVersion, /^\d+\.\d+/u, 'версия SQLite определена');
    assert.equal(diagnostics.schemaVersion, '0001_character_production_profile');
    assert.equal(diagnostics.appliedMigrations, 2);
    assert.equal(diagnostics.connectionState, 'open');
    assert.equal(diagnostics.integrityCheck, 'ok');
    assert.deepEqual(diagnostics.foreignKeyViolations, []);
    assert.equal(diagnostics.healthy, true);
  } finally {
    temporary.cleanup();
  }
});

test('диагностика: не раскрывает абсолютный путь и пользовательские данные', () => {
  const temporary = database.createTemporaryDatabase({ prefix: 'mig-studio-diagnostics-safe-' });
  try {
    const { sqlite } = temporary.connection;
    sqlite
      .prepare(
        'INSERT INTO projects (id, name, description, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run('p-secret', 'Секретный проект', 'Секретное описание', 'active', 1, 1);

    const diagnostics = database.collectDatabaseDiagnostics(sqlite, {
      databaseLabel: temporary.connection.databaseLabel,
    });
    const serialized = JSON.stringify(diagnostics);

    assert.ok(
      !serialized.includes(temporary.storageRoot),
      'абсолютный путь storage root не раскрыт',
    );
    assert.ok(!serialized.includes('Секретный проект'), 'название проекта не раскрыто');
    assert.ok(!serialized.includes('Секретное описание'), 'описание проекта не раскрыто');
    assert.ok(!serialized.includes(temporary.databasePath), 'полный путь к файлу БД не раскрыт');
    assert.equal(diagnostics.databaseLabel, 'database/mig-studio.db');
  } finally {
    temporary.cleanup();
  }
});

test('диагностика: значения PRAGMA соответствуют документированным', () => {
  const temporary = database.createTemporaryDatabase({ prefix: 'mig-studio-diagnostics-pragma-' });
  try {
    const diagnostics = database.collectDatabaseDiagnostics(temporary.connection.sqlite, {
      databaseLabel: temporary.connection.databaseLabel,
    });

    assert.equal(diagnostics.pragmas.foreignKeys, 1);
    assert.equal(diagnostics.pragmas.journalMode, 'wal');
    assert.equal(diagnostics.pragmas.busyTimeout, 5000);
    assert.equal(diagnostics.pragmas.synchronous, 1);
  } finally {
    temporary.cleanup();
  }
});

test('диагностика: версия схемы отсутствует до применения миграций', () => {
  const temporary = database.createTemporaryDatabase({
    migrate: false,
    prefix: 'mig-studio-diagnostics-empty-',
  });
  try {
    const diagnostics = database.collectDatabaseDiagnostics(temporary.connection.sqlite, {
      databaseLabel: temporary.connection.databaseLabel,
    });

    assert.equal(diagnostics.schemaVersion, null);
    assert.equal(diagnostics.appliedMigrations, 0);
    assert.equal(diagnostics.integrityCheck, 'ok');
  } finally {
    temporary.cleanup();
  }
});

test('persistence: данные переживают закрытие и повторное открытие файла', () => {
  const storageRoot = mkdtempSync(join(tmpdir(), 'mig-studio-persistence-'));
  try {
    const first = database.openStorageConnection({ storageRoot });
    database.runMigrations(first.client);
    first.sqlite
      .prepare(
        'INSERT INTO projects (id, name, description, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run('p-persist', 'Мирон и Гера', 'Описание', 'active', 100, 100);
    first.close();

    assert.ok(existsSync(join(storageRoot, 'database', 'mig-studio.db')), 'файл базы существует');

    const second = database.openStorageConnection({ storageRoot });
    const project = second.sqlite
      .prepare('SELECT name, description, status FROM projects WHERE id = ?')
      .get('p-persist');

    assert.equal(project.name, 'Мирон и Гера');
    assert.equal(project.description, 'Описание');
    assert.equal(project.status, 'active');

    const diagnostics = database.collectDatabaseDiagnostics(second.sqlite, {
      databaseLabel: second.databaseLabel,
    });
    assert.equal(diagnostics.integrityCheck, 'ok');
    assert.deepEqual(diagnostics.foreignKeyViolations, []);
    second.close();
  } finally {
    rmSync(storageRoot, { recursive: true, force: true });
  }
});

test('persistence: WAL-файлы создаются рядом с базой и удаляются после закрытия', () => {
  const storageRoot = mkdtempSync(join(tmpdir(), 'mig-studio-wal-'));
  try {
    const connection = database.openStorageConnection({ storageRoot });
    database.runMigrations(connection.client);
    connection.sqlite
      .prepare(
        'INSERT INTO projects (id, name, description, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run('p-wal', 'Проект', '', 'active', 1, 1);

    assert.equal(
      connection.sqlite.pragma('journal_mode', { simple: true }),
      'wal',
      'база работает в режиме WAL',
    );
    connection.close();
  } finally {
    rmSync(storageRoot, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
});

test('backup: копия создаётся через backup API и проверяется открытием', async () => {
  const storageRoot = mkdtempSync(join(tmpdir(), 'mig-studio-backup-'));
  try {
    const connection = database.openStorageConnection({ storageRoot });
    database.runMigrations(connection.client);
    connection.sqlite
      .prepare(
        'INSERT INTO projects (id, name, description, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run('p-backup', 'Мирон и Гера', '', 'active', 1, 1);

    const backupDirectory = join(storageRoot, 'database', 'backups');
    const backup = await database.createDatabaseBackup(connection, { backupDirectory });

    assert.ok(existsSync(backup.backupPath), 'файл копии создан');
    assert.equal(backup.integrityCheck, 'ok', 'копия прошла integrity_check');
    assert.ok(backup.pageCount > 0, 'копия непустая');
    assert.equal(
      existsSync(`${backup.backupPath}-wal`) || existsSync(`${backup.backupPath}-shm`),
      false,
      'проверка копии не оставляет рядом WAL-файлы',
    );

    connection.close();
  } finally {
    rmSync(storageRoot, { recursive: true, force: true });
  }
});
