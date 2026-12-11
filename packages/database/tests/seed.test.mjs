/**
 * Тесты идемпотентности seed-команды.
 *
 * Seed — отдельная bootstrap-команда, а не миграция (`docs/DATABASE_SCHEMA.md`
 * §7.1). Тест запускает корневой скрипт `scripts/db-seed.mjs` на временном
 * storage root и проверяет, что повторный запуск не создаёт дубликатов и не
 * создаёт запрещённых сущностей.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { importDatabasePackage } from './helpers.mjs';

const database = await importDatabasePackage();

const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));

/** Выполняет команду корневого скрипта на указанном storage root. */
function runRepoScript(scriptName, storageRoot) {
  return execFileSync(process.execPath, [join(repoRoot, 'scripts', scriptName)], {
    env: { ...process.env, MIG_STORAGE_ROOT: storageRoot },
    encoding: 'utf8',
  });
}

/** Готовит мигрированную базу и запускает seed-команду. */
function prepareAndRunSeed(storageRoot) {
  runRepoScript('migrate.mjs', storageRoot);
  return runRepoScript('db-seed.mjs', storageRoot);
}

/** Повторно запускает seed-команду на уже мигрированной базе. */
function runSeed(storageRoot) {
  return runRepoScript('db-seed.mjs', storageRoot);
}

test('seed: создаёт проект, Bible, Production Settings, два профиля и реестр интеграций', () => {
  const storageRoot = mkdtempSync(join(tmpdir(), 'mig-studio-seed-'));
  try {
    prepareAndRunSeed(storageRoot);

    const connection = database.openStorageConnection({ storageRoot });
    const { sqlite } = connection;

    const project = sqlite.prepare('SELECT id, name, status FROM projects').get();
    assert.equal(project.name, 'Мирон и Гера');
    assert.equal(project.status, 'active');

    const bible = sqlite.prepare('SELECT * FROM project_bible WHERE project_id = ?').get(project.id);
    assert.ok(bible !== undefined, 'Bible создана');
    const visualStyle = JSON.parse(bible.visual_style_json);
    assert.equal(visualStyle.coreStyle, '', 'раздел визуального стиля пуст и редактируем');
    assert.ok(Array.isArray(visualStyle.colorPalette));

    const production = sqlite
      .prepare('SELECT * FROM production_settings WHERE project_id = ?')
      .get(project.id);
    assert.equal(production.master_width, 1920);
    assert.equal(production.master_height, 1080);
    assert.equal(production.master_aspect_ratio, '16:9');
    assert.equal(production.fps, 24);

    const profiles = sqlite
      .prepare('SELECT role, aspect_ratio, width, height FROM output_profiles WHERE project_id = ?')
      .all(project.id);
    assert.equal(profiles.length, 2, 'создано ровно два профиля выдачи');
    const master = profiles.find((profile) => profile.role === 'master');
    const adapted = profiles.find((profile) => profile.role === 'adapted');
    assert.equal(master.aspect_ratio, '16:9');
    assert.equal(master.width, 1920);
    assert.equal(master.height, 1080);
    assert.equal(adapted.aspect_ratio, '9:16');
    assert.equal(adapted.width, 1080);
    assert.equal(adapted.height, 1920);

    const integrations = sqlite.prepare('SELECT key, status FROM integrations ORDER BY key').all();
    assert.deepEqual(
      integrations.map((integration) => integration.key),
      ['comfyui', 'ffmpeg', 'opentoonz', 'piper', 'remotion'],
      'реестр интеграций соответствует перечню первого этапа',
    );
    assert.ok(
      integrations.every((integration) => integration.status === 'not_checked'),
      'интеграции ещё не проверены',
    );

    const settings = sqlite.prepare('SELECT key FROM app_settings ORDER BY key').all();
    const keys = settings.map((setting) => setting.key);
    assert.ok(keys.includes('active_project_id'));
    assert.ok(keys.includes('import_limits'));
    assert.ok(keys.includes('log_retention_days'), 'срок хранения журналов задан по умолчанию');
    assert.ok(
      !keys.includes('quarantine_policy'),
      'политика карантина не создаётся: срок хранения не назначен владельцем',
    );

    connection.close();
  } finally {
    rmSync(storageRoot, { recursive: true, force: true });
  }
});

test('seed: не создаёт персонажей, биографии, изображения и фиктивные episode/job data', () => {
  const storageRoot = mkdtempSync(join(tmpdir(), 'mig-studio-seed-scope-'));
  try {
    prepareAndRunSeed(storageRoot);

    const connection = database.openStorageConnection({ storageRoot });
    const { sqlite } = connection;

    const counts = {
      characters: sqlite.prepare('SELECT COUNT(*) AS n FROM characters').get().n,
      canonicalAssets: sqlite.prepare('SELECT COUNT(*) AS n FROM canonical_assets').get().n,
      canonicalVersions: sqlite.prepare('SELECT COUNT(*) AS n FROM canonical_asset_versions').get().n,
      assets: sqlite.prepare('SELECT COUNT(*) AS n FROM assets').get().n,
      episodes: sqlite.prepare('SELECT COUNT(*) AS n FROM episodes').get().n,
      scenes: sqlite.prepare('SELECT COUNT(*) AS n FROM scenes').get().n,
      jobs: sqlite.prepare('SELECT COUNT(*) AS n FROM jobs').get().n,
      jobAttempts: sqlite.prepare('SELECT COUNT(*) AS n FROM job_attempts').get().n,
      voiceModels: sqlite.prepare('SELECT COUNT(*) AS n FROM voice_models').get().n,
    };

    assert.deepEqual(
      counts,
      {
        characters: 0,
        canonicalAssets: 0,
        canonicalVersions: 0,
        assets: 0,
        episodes: 0,
        scenes: 0,
        jobs: 0,
        jobAttempts: 0,
        voiceModels: 0,
      },
      'seed не создаёт пользовательских данных',
    );

    connection.close();
  } finally {
    rmSync(storageRoot, { recursive: true, force: true });
  }
});

test('seed: повторный запуск идемпотентен', () => {
  const storageRoot = mkdtempSync(join(tmpdir(), 'mig-studio-seed-repeat-'));
  try {
    prepareAndRunSeed(storageRoot);
    const firstOutput = runSeed(storageRoot);

    assert.match(
      firstOutput,
      /project=0, bible=0, production_settings=0, output_profiles=0/u,
      'повторный запуск не создаёт новых записей',
    );

    const connection = database.openStorageConnection({ storageRoot });
    const { sqlite } = connection;

    assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM projects').get().n, 1);
    assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM project_bible').get().n, 1);
    assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM production_settings').get().n, 1);
    assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM output_profiles').get().n, 2);
    assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM integrations').get().n, 5);
    assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM app_settings').get().n, 7);
    assert.equal(sqlite.prepare('SELECT COUNT(*) AS n FROM audit_logs').get().n, 1);

    connection.close();
  } finally {
    rmSync(storageRoot, { recursive: true, force: true });
  }
});

test('seed: пользовательские правы Bible не перезаписываются повторным запуском', () => {
  const storageRoot = mkdtempSync(join(tmpdir(), 'mig-studio-seed-preserve-'));
  try {
    prepareAndRunSeed(storageRoot);

    const connection = database.openStorageConnection({ storageRoot });
    const projectId = connection.sqlite.prepare('SELECT id FROM projects').get().id;
    connection.sqlite
      .prepare('UPDATE project_bible SET visual_style_json = ? WHERE project_id = ?')
      .run(JSON.stringify({ coreStyle: 'Плоский стиль' }), projectId);
    connection.close();

    runSeed(storageRoot);

    const reopened = database.openStorageConnection({ storageRoot });
    const bible = reopened.sqlite
      .prepare('SELECT visual_style_json FROM project_bible WHERE project_id = ?')
      .get(projectId);
    assert.equal(
      JSON.parse(bible.visual_style_json).coreStyle,
      'Плоский стиль',
      'правки пользователя сохранены',
    );
    reopened.close();
  } finally {
    rmSync(storageRoot, { recursive: true, force: true });
  }
});
