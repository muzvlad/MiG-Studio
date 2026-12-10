import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';

const repoRoot = resolve('.');

function runNode(args, env = {}) {
  return spawnSync(process.execPath, args, {
    cwd: repoRoot,
    encoding: 'utf8',
    env: { ...process.env, ...env },
    shell: false,
  });
}

function ensureDbBuilt() {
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

test('Stage 11: setup.mjs фиксирует offline/install факты', () => {
  const res = runNode(['scripts/setup.mjs', '--json']);
  assert.equal(res.status, 0, res.stderr + res.stdout);
  const report = JSON.parse(res.stdout);
  assert.equal(report.offlineInstall.supported, true);
  assert.match(report.offlineInstall.mode, /npm ci --offline/);
  assert.equal(report.offlineInstall.portableSingleFile, false);
  assert.equal(report.lockfile, true);
  assert.equal(report.rendererLockfile, true);
});

test('Stage 11: check-offline-install.mjs подтверждает предусловия офлайн-установки', () => {
  const res = runNode(['scripts/check-offline-install.mjs']);
  assert.equal(res.status, 0, res.stderr + res.stdout);
  assert.match(res.stdout, /OFFLINE-LOCKFILE: package-lock\.json найден/);
  assert.match(res.stdout, /OFFLINE-LOCK-NO-RENDERER/);
  assert.match(res.stdout, /OFFLINE-NODE-MODULES-CLEAN/);
  assert.match(res.stdout, /провалено: 0/);
});

test('Stage 11: diagnostics.mjs собирает отчёт по storage', () => {
  ensureDbBuilt();
  const root = mkdtempSync(join(tmpdir(), 'mig-diag-'));
  const storage = join(root, 'storage');
  try {
    mkdirSync(join(storage, 'database'), { recursive: true });
    const init = spawnSync(process.execPath, ['--input-type=module', '-e', `
      import { DatabaseSync } from 'node:sqlite';
      const db = new DatabaseSync(${JSON.stringify(join(storage,'database','mig-studio.db'))});
      db.exec('CREATE TABLE t(id INTEGER)');
      db.close();
    `], { encoding: 'utf8' });
    assert.equal(init.status, 0, init.stderr + init.stdout);

    const res = runNode(['scripts/diagnostics.mjs', '--json'], { MIG_STORAGE_ROOT: storage });
    assert.equal(res.status, 0, res.stderr + res.stdout);
    const report = JSON.parse(res.stdout);
    assert.equal(report.databaseExists, true);
    assert.equal(report.storage.projects.exists, false);
    assert.ok(report.database);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
