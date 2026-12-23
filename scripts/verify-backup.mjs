#!/usr/bin/env node
/**
 * Проверка целостности backup M&G Studio.
 *
 * Не изменяет рабочую студию: только читает backup и сверяет checksum'ы.
 */
import { existsSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

import { canonicalizeManifestPath, isSameOrInside, readJson, sha256File } from './lib/backup-utils.mjs';

function parseArgs(argv) {
  const args = { backup: undefined };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--backup') {
      args.backup = argv[i + 1];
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

const args = parseArgs(process.argv.slice(2));
if (args.help || !args.backup) {
  process.stdout.write('Использование: node scripts/verify-backup.mjs --backup <каталог-backup>\n');
  process.exit(args.help ? 0 : 2);
}

const backupRoot = resolve(process.cwd(), args.backup);
const manifestPath = join(backupRoot, 'manifest.json');
if (!existsSync(manifestPath)) {
  throw new Error(`manifest.json не найден: ${manifestPath}`);
}

const manifest = readJson(manifestPath);
if (manifest.format !== 'mig-studio-backup-v1') {
  throw new Error(`Неизвестный формат манифеста: ${String(manifest.format)}`);
}

let ok = 0;
for (const entry of manifest.files ?? []) {
  const canonicalPath = canonicalizeManifestPath(entry.path);
  const source = join(backupRoot, ...canonicalPath.split('/'));
  // Файл обязан лежать внутри каталога backup
  if (!isSameOrInside(backupRoot, source)) {
    throw new Error(`Путь из манифеста выходит за пределы каталога backup: ${entry.path}`);
  }
  if (!existsSync(source)) {
    throw new Error(`Отсутствует файл: ${entry.path}`);
  }
  const size = statSync(source).size;
  if (size !== entry.sizeBytes) {
    throw new Error(`Размер не совпал: ${entry.path}`);
  }
  const actual = await sha256File(source);
  if (actual !== entry.sha256) {
    throw new Error(`Checksum не совпал: ${entry.path}`);
  }
  ok += 1;
}

process.stdout.write(`Backup проверен: ${ok} файлов, checksum OK\n`);
