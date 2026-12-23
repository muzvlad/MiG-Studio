#!/usr/bin/env node
/**
 * Restore production backup M&G Studio в отдельный каталог.
 *
 * Проверяет manifest checksum'ы, затем копирует payload в целевой каталог.
 * Рабочая студия не перезаписывается: restore разрешён только в пустой/новый каталог.
 */
import { existsSync, mkdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

import {
  canonicalizeManifestPath,
  copyFileEnsured,
  ensureEmptyDirectory,
  isSameOrInside,
  readJson,
  relPosix,
  sha256File,
} from './lib/backup-utils.mjs';
import { resolveStorageRoot } from './lib/storage-config.mjs';

function parseArgs(argv) {
  const args = { backup: undefined, to: undefined, force: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--backup') {
      args.backup = argv[i + 1];
      i += 1;
      continue;
    }
    if (arg === '--to') {
      args.to = argv[i + 1];
      i += 1;
      continue;
    }
    if (arg === '--help' || arg === '-h') {
      args.help = true;
      continue;
    }
    throw new Error(`Неизвестный аргумент: ${arg}`);
  }
  return args;
}

function printUsage() {
  process.stdout.write(
    'Использование: node scripts/restore.mjs --backup <каталог-backup> --to <новый-каталог>\n' +
      'Каталог назначения должен быть пустым или не существовать и не совпадать с рабочим storage root.\n',
  );
}

const args = parseArgs(process.argv.slice(2));
if (args.help) {
  printUsage();
  process.exit(0);
}
if (!args.backup || !args.to) {
  printUsage();
  process.exit(2);
}

const backupRoot = resolve(process.cwd(), args.backup);
const targetRoot = resolve(process.cwd(), args.to);
const manifestPath = join(backupRoot, 'manifest.json');
const storageRoot = resolveStorageRoot();

if (!existsSync(manifestPath)) {
  throw new Error(`manifest.json не найден: ${manifestPath}`);
}
if (isSameOrInside(storageRoot, targetRoot)) {
  throw new Error('Restore запрещён в рабочий storage root или его подкаталог');
}
if (resolve(targetRoot) === resolve(storageRoot)) {
  throw new Error('Restore запрещён в рабочий storage root');
}
if (existsSync(targetRoot)) {
  ensureEmptyDirectory(targetRoot);
} else {
  mkdirSync(targetRoot, { recursive: true });
}

const manifest = readJson(manifestPath);
if (manifest.format !== 'mig-studio-backup-v1') {
  throw new Error(`Неизвестный формат манифеста: ${String(manifest.format)}`);
}
if (!Array.isArray(manifest.files)) {
  throw new Error('Манифест повреждён: поле files отсутствует');
}

process.stdout.write(`backup: ${backupRoot}\n`);
process.stdout.write(`target: ${targetRoot}\n`);

let restored = 0;
for (const entry of manifest.files) {
  if (!entry || typeof entry.path !== 'string' || typeof entry.sha256 !== 'string') {
    throw new Error('Манифест повреждён: некорректная запись файла');
  }
  // Канонизируем путь из манифеста: защита от path traversal
  const canonicalPath = canonicalizeManifestPath(entry.path);
  const source = join(backupRoot, ...canonicalPath.split('/'));
  // Источник обязан лежать внутри каталога backup
  if (!isSameOrInside(backupRoot, source)) {
    throw new Error(`Путь из манифеста выходит за пределы каталога backup: ${entry.path}`);
  }
  if (!existsSync(source)) {
    throw new Error(`Файл из манифеста отсутствует: ${entry.path}`);
  }
  const actual = await sha256File(source);
  if (actual !== entry.sha256) {
    throw new Error(`Checksum не совпал: ${entry.path}`);
  }
  const targetPath = join(targetRoot, ...canonicalPath.split('/'));
  // Цель обязана лежать внутри каталога назначения
  if (!isSameOrInside(targetRoot, targetPath)) {
    throw new Error(`Путь назначения выходит за пределы каталога restore: ${entry.path}`);
  }
  copyFileEnsured(source, targetPath);
  const restoredHash = await sha256File(targetPath);
  if (restoredHash !== entry.sha256) {
    throw new Error(`Checksum после restore не совпал: ${entry.path}`);
  }
  restored += 1;
}

process.stdout.write(`Восстановлено файлов: ${restored}\n`);
process.stdout.write(`Schema version: ${manifest.schemaVersion ?? 'нет'}\n`);
