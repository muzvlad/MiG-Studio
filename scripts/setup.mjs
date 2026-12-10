#!/usr/bin/env node
/**
 * Печать фактов setup для воспроизводимой локальной установки.
 *
 * Скрипт не устанавливает зависимости и не скачивает пакеты.
 * Он фиксирует версии/пути, которые нужны для offline/install gate.
 */
import { execSync } from 'node:child_process';
import { existsSync, statfsSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { resolveStorageRoot } from './lib/storage-config.mjs';

function parseArgs(argv) {
  const args = { json: false };
  for (const arg of argv) {
    if (arg === '--json') args.json = true;
    else if (arg === '--help' || arg === '-h') args.help = true;
    else throw new Error(`Неизвестный аргумент: ${arg}`);
  }
  return args;
}

function tryCmd(command) {
  try {
    return execSync(command, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return null;
  }
}

function diskInfo(path) {
  try {
    const st = statfsSync(path);
    const free = Number(st.bavail) * Number(st.bsize);
    const total = Number(st.blocks) * Number(st.bsize);
    return { freeBytes: free, totalBytes: total };
  } catch {
    return null;
  }
}

const args = parseArgs(process.argv.slice(2));
if (args.help) {
  process.stdout.write('Использование: node scripts/setup.mjs [--json]\n');
  process.exit(0);
}

const storageRoot = resolveStorageRoot();
const repoRoot = process.cwd();
const npmCache = tryCmd('npm config get cache');
const report = {
  generatedAt: new Date().toISOString(),
  node: process.version,
  npm: tryCmd('npm --version'),
  platform: process.platform,
  arch: process.arch,
  repoRoot,
  storageRoot,
  npmCache,
  lockfile: existsSync(join(repoRoot, 'package-lock.json')),
  rendererLockfile: existsSync(join(repoRoot, 'optional', 'remotion-renderer', 'package-lock.json')),
  storageRootDisk: diskInfo(storageRoot),
  repoDisk: diskInfo(repoRoot),
  offlineInstall: {
    supported: true,
    mode: 'source + заранее подготовленный npm cache (_cacache) + npm ci --offline',
    portableSingleFile: false,
  },
};

if (args.json) {
  process.stdout.write(JSON.stringify(report, null, 2) + '\n');
} else {
  process.stdout.write(`Node.js: ${report.node}\n`);
  process.stdout.write(`npm: ${report.npm ?? 'не найден'}\n`);
  process.stdout.write(`storage root: ${report.storageRoot}\n`);
  process.stdout.write(`npm cache: ${report.npmCache ?? 'неизвестно'}\n`);
  process.stdout.write(`lockfile: ${report.lockfile ? 'есть' : 'нет'}\n`);
  process.stdout.write(`renderer lockfile: ${report.rendererLockfile ? 'есть' : 'нет'}\n`);
  process.stdout.write('offline install: source + заранее подготовленный npm cache + npm ci --offline\n');
}
