#!/usr/bin/env node
/**
 * Проверка готовности офлайн-установки из исходников (Stage 11).
 *
 * Offline source install опирается на заранее подготовленный npm `_cacache`
 * и `npm ci --offline`. Скрипт не выполняет установку и не скачивает пакеты:
 * он проверяет предусловия, без которых офлайн-установка невозможна.
 *
 * Проверяется:
 * - root lockfile существует и не содержит Remotion/React-зависимостей;
 * - renderer изолирован собственным lockfile и не установлен в root;
 * - npm cache указывает на каталог с `_cacache`;
 * - в root `node_modules` нет renderer-пакетов.
 */
import { existsSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));

const RENDERER_DIRECTORY = 'optional/remotion-renderer';
const RENDERER_PACKAGES = ['remotion', 'react', 'react-dom'];

const checks = [];

/**
 * Добавляет результат проверки.
 *
 * @param {string} id Идентификатор проверки.
 * @param {boolean} passed Признак успеха.
 * @param {string} detail Пояснение.
 */
function add(id, passed, detail) {
  checks.push({ id, passed, detail });
}

/** Возвращает содержимое root lockfile. */
function readRootLockfile() {
  const lockPath = join(repoRoot, 'package-lock.json');
  if (!existsSync(lockPath)) {
    return null;
  }
  return readFileSync(lockPath, 'utf8');
}

/** Возвращает путь npm cache. */
function resolveNpmCache() {
  const fromEnv = process.env['npm_config_cache'];
  if (fromEnv !== undefined && fromEnv.trim() !== '') {
    return fromEnv.trim();
  }

  const npmExecPath = process.env['npm_execpath'];
  if (npmExecPath !== undefined && npmExecPath.trim() !== '') {
    try {
      const output = execFileSync(process.execPath, [npmExecPath, 'config', 'get', 'cache'], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      });
      return output.trim();
    } catch {
      return null;
    }
  }

  try {
    const output = execFileSync(
      process.platform === 'win32' ? 'npm.cmd' : 'npm',
      ['config', 'get', 'cache'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], shell: process.platform === 'win32' },
    );
    return output.trim();
  } catch {
    return null;
  }
}

const lockText = readRootLockfile();
add(
  'OFFLINE-LOCKFILE',
  lockText !== null,
  lockText === null ? 'package-lock.json не найден' : 'package-lock.json найден',
);

if (lockText !== null) {
  const rendererEntries = Object.keys(
    JSON.parse(lockText).packages ?? {},
  ).filter((entry) =>
    RENDERER_PACKAGES.some((name) => entry.includes(`node_modules/${name}`)),
  );
  add(
    'OFFLINE-LOCK-NO-RENDERER',
    rendererEntries.length === 0,
    rendererEntries.length === 0
      ? 'root lockfile не содержит Remotion/React'
      : `root lockfile содержит: ${rendererEntries.join(', ')}`,
  );
}

const rendererLockPath = join(repoRoot, RENDERER_DIRECTORY, 'package-lock.json');
add(
  'OFFLINE-RENDERER-LOCK',
  existsSync(rendererLockPath),
  existsSync(rendererLockPath)
    ? 'renderer изолирован собственным lockfile'
    : 'у renderer нет собственного lockfile',
);

const rendererInstalled = existsSync(join(repoRoot, RENDERER_DIRECTORY, 'node_modules'));
add(
  'OFFLINE-RENDERER-NOT-INSTALLED',
  !rendererInstalled,
  rendererInstalled
    ? 'renderer установлен в root-дереве'
    : 'renderer не установлен в root-дереве',
);

const npmCache = resolveNpmCache();
const cacachePath = npmCache === null ? null : join(npmCache, '_cacache');
add(
  'OFFLINE-NPM-CACHE',
  cacachePath !== null && existsSync(cacachePath),
  cacachePath === null
    ? 'не удалось определить npm cache'
    : existsSync(cacachePath)
      ? `npm cache с _cacache: ${cacachePath}`
      : `в npm cache нет _cacache: ${cacachePath}`,
);

const installedRenderer = RENDERER_PACKAGES.filter((name) =>
  existsSync(join(repoRoot, 'node_modules', name)),
);
add(
  'OFFLINE-NODE-MODULES-CLEAN',
  installedRenderer.length === 0,
  installedRenderer.length === 0
    ? 'root node_modules без renderer-пакетов'
    : `root node_modules содержит: ${installedRenderer.join(', ')}`,
);

let failed = 0;
for (const check of checks) {
  const status = check.passed ? 'PASS' : 'FAIL';
  if (!check.passed) {
    failed += 1;
  }
  process.stdout.write(`[${status}] ${check.id}: ${check.detail}\n`);
}

process.stdout.write(`\nпроверок: ${checks.length}, провалено: ${failed}\n`);

if (failed > 0) {
  process.exitCode = 1;
}
