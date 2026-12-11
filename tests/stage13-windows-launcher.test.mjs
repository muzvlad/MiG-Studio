import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { test } from 'node:test';

const repoRoot = resolve('.');

/**
 * Запускает лаунчер и возвращает результат.
 *
 * @param {readonly string[]} args аргументы лаунчера.
 * @param {NodeJS.ProcessEnv} env окружение.
 */
function runLauncher(args, env = {}) {
  return spawnSync(process.execPath, ['scripts/start.mjs', ...args], {
    cwd: repoRoot,
    encoding: 'utf8',
    env: { ...process.env, ...env },
    shell: false,
  });
}

test('Stage 13: start.bat только ASCII и передаёт сценарий в Node.js', () => {
  const source = readFileSync(join(repoRoot, 'start.bat'));
  const text = source.toString('latin1');

  // cmd.exe читает batch-файл в кодовой странице консоли: не-ASCII символы
  // ломают парсер (команды распадаются на случайные фрагменты).
  for (const byte of source) {
    assert.ok(byte < 128, `start.bat содержит не-ASCII байт ${byte}`);
  }

  assert.match(text, /scripts\\start\.mjs/);
  assert.match(text, /%\\*/);
  assert.match(text, /--no-open/);
  assert.match(text, /where node/);
});

test('Stage 13: сценарий лаунчера существует и запускает production-сборку', () => {
  const source = readFileSync(join(repoRoot, 'scripts', 'start.mjs'), 'utf8');

  assert.match(source, /npm run build|runNpm\(\['run', 'build'\]\)/);
  assert.match(source, /migrate/);
  assert.match(source, /db:seed/);
  assert.match(source, /MIG_STORAGE_ROOT/);
  assert.match(source, /MIG_BACKEND_PORT/);
});

test('Stage 13: некорректный порт отклоняется до сборки', () => {
  const result = runLauncher(['--no-open'], { MIG_BACKEND_PORT: 'abc' });

  assert.equal(result.status, 1);
  assert.match(result.stderr, /MIG_BACKEND_PORT/);
  assert.doesNotMatch(result.stdout, /Сборка студии/);
});

test('Stage 13: порт вне диапазона отклоняется до сборки', () => {
  const result = runLauncher(['--no-open'], { MIG_BACKEND_PORT: '70000' });

  assert.equal(result.status, 1);
  assert.match(result.stderr, /MIG_BACKEND_PORT/);
  assert.doesNotMatch(result.stdout, /Сборка студии/);
});
