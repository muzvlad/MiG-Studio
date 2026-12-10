import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';

const repoRoot = resolve('.');

function run(cmd, args, options = {}) {
  const res = spawnSync(cmd, args, {
    cwd: repoRoot,
    encoding: 'utf8',
    env: { ...process.env, ...options.env },
    shell: false,
  });
  return res;
}

function runNodeScript(script, args, env) {
  return run(process.execPath, [script, ...args], { env });
}

function makeTemp(prefix) {
  return mkdtempSync(join(tmpdir(), prefix));
}

function write(file, content) {
  mkdirSync(join(file, '..'), { recursive: true });
  writeFileSync(file, content);
}

function ensureDatabaseBuilt() {
  // npm test уже собирает @mig-studio/database; локальный запуск тоже должен быть самодостаточным.
  const dist = join(repoRoot, 'packages', 'database', 'dist', 'index.js');
  if (existsSync(dist)) return;
  const npmCli = process.env.npm_execpath;
  const cmd = npmCli ? process.execPath : (process.platform === 'win32' ? 'npm.cmd' : 'npm');
  const args = npmCli
    ? [npmCli, 'run', 'build', '--workspace', '@mig-studio/database']
    : ['run', 'build', '--workspace', '@mig-studio/database'];
  const res = spawnSync(cmd, args, { cwd: repoRoot, encoding: 'utf8', shell: false });
  assert.equal(res.status, 0, res.stderr + res.stdout);
}

test('Stage 11: backup/restore/verify сохраняет БД и storage и проверяет checksum', async () => {
  ensureDatabaseBuilt();
  const root = makeTemp('mig-stage11-');
  const storage = join(root, 'storage');
  const backupOut = join(root, 'backup');
  const restoreOut = join(root, 'restore');

  try {
    // prepare storage
    mkdirSync(join(storage, 'database'), { recursive: true });
    mkdirSync(join(storage, 'projects', 'p1', 'scenes'), { recursive: true });
    mkdirSync(join(storage, 'assets'), { recursive: true });
    mkdirSync(join(storage, 'renders', 'job1'), { recursive: true });

    // create DB via sqlite node module by running a small script
    const dbPath = join(storage, 'database', 'mig-studio.db');
    const init = run(process.execPath, ['--input-type=module', '-e', `
      import { DatabaseSync } from 'node:sqlite';
      const db = new DatabaseSync(${JSON.stringify(dbPath)});
      db.exec("PRAGMA journal_mode=WAL; CREATE TABLE demo(id TEXT PRIMARY KEY, v TEXT); INSERT INTO demo(id,v) VALUES('1','hello');");
      db.close();
    `], { env: process.env });
    assert.equal(init.status, 0, init.stderr + init.stdout);

    writeFileSync(join(storage, 'projects', 'p1', 'scenes', 'scene.txt'), 'scene');
    writeFileSync(join(storage, 'assets', 'asset.bin'), Buffer.from([1,2,3,4]));
    writeFileSync(join(storage, 'renders', 'job1', 'out.txt'), 'render');

    const env = { ...process.env, MIG_STORAGE_ROOT: storage };

    const backup = runNodeScript('scripts/backup.mjs', ['--out', backupOut], env);
    assert.equal(backup.status, 0, backup.stderr + backup.stdout);
    assert.ok(existsSync(join(backupOut, 'manifest.json')));
    assert.ok(existsSync(join(backupOut, 'storage', 'database', 'mig-studio.db')));

    const manifest = JSON.parse(readFileSync(join(backupOut, 'manifest.json'), 'utf8'));
    assert.equal(manifest.format, 'mig-studio-backup-v1');
    assert.ok(manifest.files.some((f) => f.path === 'storage/projects/p1/scenes/scene.txt'));
    assert.ok(manifest.files.some((f) => f.path === 'storage/assets/asset.bin'));
    assert.ok(manifest.files.some((f) => f.path === 'storage/renders/job1/out.txt'));

    const verify = runNodeScript('scripts/verify-backup.mjs', ['--backup', backupOut], env);
    assert.equal(verify.status, 0, verify.stderr + verify.stdout);

    // tamper
    writeFileSync(join(backupOut, 'storage', 'assets', 'asset.bin'), Buffer.from([9,9,9]));
    const verifyBad = runNodeScript('scripts/verify-backup.mjs', ['--backup', backupOut], env);
    assert.notEqual(verifyBad.status, 0);
    assert.match(verifyBad.stderr + verifyBad.stdout, /Checksum|Размер/);

    // restore from untampered copy by recreating backup
    rmSync(backupOut, { recursive: true, force: true });
    const backup2 = runNodeScript('scripts/backup.mjs', ['--out', backupOut], env);
    assert.equal(backup2.status, 0, backup2.stderr + backup2.stdout);

    // restore must refuse existing non-empty target
    mkdirSync(restoreOut, { recursive: true });
    writeFileSync(join(restoreOut, 'keep.txt'), 'x');
    const restoreBad = runNodeScript('scripts/restore.mjs', ['--backup', backupOut, '--to', restoreOut], env);
    assert.notEqual(restoreBad.status, 0);

    rmSync(restoreOut, { recursive: true, force: true });
    const restore = runNodeScript('scripts/restore.mjs', ['--backup', backupOut, '--to', restoreOut], env);
    assert.equal(restore.status, 0, restore.stderr + restore.stdout);

    assert.equal(readFileSync(join(restoreOut, 'storage', 'projects', 'p1', 'scenes', 'scene.txt'), 'utf8'), 'scene');
    assert.deepEqual(readFileSync(join(restoreOut, 'storage', 'assets', 'asset.bin')), Buffer.from([1,2,3,4]));
    assert.equal(readFileSync(join(restoreOut, 'storage', 'renders', 'job1', 'out.txt'), 'utf8'), 'render');

    // restored DB readable
    const checkDb = run(process.execPath, ['--input-type=module', '-e', `
      import { DatabaseSync } from 'node:sqlite';
      const db = new DatabaseSync(${JSON.stringify(join(restoreOut, 'storage', 'database', 'mig-studio.db'))}, { readOnly: true });
      const row = db.prepare('SELECT v FROM demo WHERE id=?').get('1');
      console.log(row.v);
      db.close();
    `], { env: process.env });
    assert.equal(checkDb.status, 0, checkDb.stderr + checkDb.stdout);
    assert.match(checkDb.stdout, /hello/);

    // source untouched
    assert.equal(readFileSync(join(storage, 'projects', 'p1', 'scenes', 'scene.txt'), 'utf8'), 'scene');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('Stage 11: restore запрещён в рабочий storage root', async () => {
  ensureDatabaseBuilt();
  const root = makeTemp('mig-stage11-');
  const storage = join(root, 'storage');
  const backupOut = join(root, 'backup');
  try {
    mkdirSync(join(storage, 'database'), { recursive: true });
    writeFileSync(join(storage, 'database', 'mig-studio.db'), '');
    const env = { ...process.env, MIG_STORAGE_ROOT: storage };
    // backup will fail because db is invalid, so create valid db
    rmSync(join(storage, 'database', 'mig-studio.db'));
    const init = run(process.execPath, ['--input-type=module', '-e', `
      import { DatabaseSync } from 'node:sqlite';
      const db = new DatabaseSync(${JSON.stringify(join(storage,'database','mig-studio.db'))});
      db.exec('CREATE TABLE t(id INTEGER)');
      db.close();
    `]);
    assert.equal(init.status, 0, init.stderr);
    const backup = runNodeScript('scripts/backup.mjs', ['--out', backupOut], env);
    assert.equal(backup.status, 0, backup.stderr + backup.stdout);
    const restore = runNodeScript('scripts/restore.mjs', ['--backup', backupOut, '--to', storage], env);
    assert.notEqual(restore.status, 0);
    assert.match(restore.stderr + restore.stdout, /рабочий storage/i);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});





