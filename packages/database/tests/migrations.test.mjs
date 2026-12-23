/**
 * Тесты миграционного контура.
 *
 * Покрывают требования `docs/IMPLEMENTATION_PLAN.md` §7.4 и
 * `docs/DATABASE_SCHEMA.md` §7.2: применение миграций к чистой базе,
 * последовательность, безопасный повторный запуск, сохранность данных при
 * повторном открытии и корректная обработка ошибки миграции.
 */
import assert from 'node:assert/strict';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { importDatabasePackage, removeTemporaryDirectory } from './helpers.mjs';

const database = await importDatabasePackage();

test('миграции: применяются к чистой базе и создают полную схему', () => {
  const temporary = database.createTemporaryDatabase({
    migrate: false,
    prefix: 'mig-studio-migrate-clean-',
  });
  try {
    assert.equal(
      database.listAppliedMigrations(temporary.connection.sqlite).length,
      0,
      'до миграции metadata-таблицы нет',
    );

    database.runMigrations(temporary.connection.client);

    const applied = database.listAppliedMigrations(temporary.connection.sqlite);
    assert.equal(applied.length, 8, `применена ${applied.length} миграций`);

    const tables = temporary.connection.sqlite
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
      .all()
      .map((row) => row.name);
    assert.equal(tables.length, 35, '34 таблицы схемы и metadata-таблица миграций');
    assert.ok(tables.includes('projects'));
    assert.ok(tables.includes('deletion_manifest_entries'));
    assert.ok(tables.includes('character_production_profiles'));
    assert.ok(tables.includes('animation_clips'));
    assert.ok(tables.includes('episode_scripts'));
    assert.ok(tables.includes('locations'));
    assert.ok(tables.includes('script_lines'));
    assert.ok(tables.includes('episode_transitions'));
    assert.ok(tables.includes('episode_audio_tracks'));
    assert.ok(tables.includes('generation_models'));
  } finally {
    temporary.cleanup();
  }
});

test('миграции: повторный запуск не применяет миграции заново и не ломает данные', () => {
  const temporary = database.createTemporaryDatabase({ prefix: 'mig-studio-migrate-repeat-' });
  try {
    temporary.connection.sqlite
      .prepare(
        'INSERT INTO projects (id, name, description, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run('p-repeat', 'Мирон и Гера', '', 'active', 1, 1);

    const before = database.listAppliedMigrations(temporary.connection.sqlite);
    database.runMigrations(temporary.connection.client);
    const after = database.listAppliedMigrations(temporary.connection.sqlite);

    assert.equal(after.length, before.length, 'число применённых миграций не изменилось');
    assert.deepEqual(
      after.map((migration) => migration.hash),
      before.map((migration) => migration.hash),
      'хеши применённых миграций не изменились',
    );

    const project = temporary.connection.sqlite
      .prepare('SELECT name FROM projects WHERE id = ?')
      .get('p-repeat');
    assert.equal(project.name, 'Мирон и Гера', 'данные пережили повторный запуск мигратора');
  } finally {
    temporary.cleanup();
  }
});

test('миграции: версия схемы отслеживается', () => {
  const temporary = database.createTemporaryDatabase({ prefix: 'mig-studio-migrate-version-' });
  try {
    assert.equal(
      database.resolveAppliedSchemaVersion(temporary.connection.sqlite),
      '0007_video_generation',
      'после миграции известна версия схемы',
    );
    assert.deepEqual(
      database.listMigrationTags(database.resolveMigrationsFolder()),
      [
        '0000_foundation',
        '0001_character_production_profile',
        '0002_animation_clips',
        '0003_script_storyboard',
        '0004_episode_assembly',
        '0005_generation_models',
        '0006_composition_version',
        '0007_video_generation',
      ],
      'журнал миграций содержит восемь записей с ожидаемыми тегами',
    );
  } finally {
    temporary.cleanup();
  }
});

test('миграции: повторное открытие уже мигрированной базы не требует действий', () => {
  const storageRoot = mkdtempSync(join(tmpdir(), 'mig-studio-migrate-restart-'));
  try {
    const first = database.openStorageConnection({ storageRoot });
    database.runMigrations(first.client);
    first.sqlite
      .prepare(
        'INSERT INTO projects (id, name, description, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)',
      )
      .run('p-restart', 'Мирон и Гера', '', 'active', 10, 10);
    first.close();

    const second = database.openStorageConnection({ storageRoot });
    const applied = database.listAppliedMigrations(second.sqlite);
    assert.equal(applied.length, 8, 'после перезапуска миграции остаются применёнными');

    const project = second.sqlite.prepare('SELECT name FROM projects WHERE id = ?').get('p-restart');
    assert.equal(project.name, 'Мирон и Гера', 'данные сохранены после рестарта');
    second.close();
  } finally {
    removeTemporaryDirectory(storageRoot);
  }
});

test('миграции: ошибка миграции обрабатывается без повреждения базы', () => {
  const storageRoot = mkdtempSync(join(tmpdir(), 'mig-studio-migrate-failure-'));
  const migrationsFolder = mkdtempSync(join(tmpdir(), 'mig-studio-migrate-broken-'));
  try {
    // Каталог миграций с одной заведомо ошибочной миграцией.
    mkdirSync(join(migrationsFolder, 'meta'), { recursive: true });
    writeFileSync(
      join(migrationsFolder, '0000_broken.sql'),
      'CREATE TABLE `broken` (`id` text PRIMARY KEY NOT NULL);\n' +
        '--> statement-breakpoint\n' +
        "INSERT INTO `missing_table` (`id`) VALUES ('x');\n",
      'utf8',
    );
    writeFileSync(
      join(migrationsFolder, 'meta', '_journal.json'),
      JSON.stringify({
        version: '7',
        dialect: 'sqlite',
        entries: [{ idx: 0, version: '6', when: 1, tag: '0000_broken', breakpoints: true }],
      }),
      'utf8',
    );

    const connection = database.openStorageConnection({ storageRoot });
    assert.throws(
      () => database.runMigrations(connection.client, { migrationsFolder }),
      'ошибка миграции пробрасывается наружу',
    );

    // База остаётся пригодной к использованию: следующий корректный запуск
    // мигратора проходит, а целостность не нарушена.
    assert.equal(
      connection.sqlite.pragma('integrity_check', { simple: true }),
      'ok',
      'после неудачной миграции файл базы цел',
    );

    database.runMigrations(connection.client);
    const applied = database.listAppliedMigrations(connection.sqlite);
    assert.equal(applied.length, 8, 'после устранения ошибки миграции применяются');
    connection.close();
  } finally {
    removeTemporaryDirectory(storageRoot);
    removeTemporaryDirectory(migrationsFolder);
  }
});

test('миграции: каталог миграций существует и содержит SQL-файлы', () => {
  const migrationsFolder = database.resolveMigrationsFolder();
  assert.ok(existsSync(migrationsFolder), 'каталог миграций найден');
  assert.doesNotThrow(() => database.assertMigrationsFolder(migrationsFolder));

  const journal = JSON.parse(
    readFileSync(join(migrationsFolder, 'meta', '_journal.json'), 'utf8'),
  );
  assert.equal(journal.entries.length, 8, 'в журнале восемь записей');
  assert.equal(journal.entries[0].tag, '0000_foundation');
  assert.equal(journal.entries[1].tag, '0001_character_production_profile');
  assert.equal(journal.entries[2].tag, '0002_animation_clips');
  assert.equal(journal.entries[3].tag, '0003_script_storyboard');
  assert.equal(journal.entries[4].tag, '0004_episode_assembly');
  assert.equal(journal.entries[5].tag, '0005_generation_models');
  assert.equal(journal.entries[6].tag, '0006_composition_version');
  assert.equal(journal.entries[7].tag, '0007_video_generation');
});

test('миграции: миграция содержит DDL триггеров, которые Drizzle ORM не выражает', () => {
  const migrationPath = join(database.resolveMigrationsFolder(), '0000_foundation.sql');
  const migration = readFileSync(migrationPath, 'utf8');
  const triggers = [...migration.matchAll(/CREATE TRIGGER `?([a-z0-9_]+)`?/gu)].map(
    (match) => match[1],
  );

  assert.equal(triggers.length, 9, `триггеров в миграции ${triggers.length}, ожидалось 9`);
  assert.ok(triggers.includes('trg_canonical_version_status_transition'));
  assert.ok(triggers.includes('trg_canonical_version_content_immutable'));
  assert.ok(triggers.includes('trg_canonical_projection_insert_consistent'));
});
