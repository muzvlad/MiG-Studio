#!/usr/bin/env node
/**
 * Production backup M&G Studio.
 *
 * Создаёт согласованный backup в отдельном каталоге:
 * - SQLite БД через backup API (WAL-safe) + integrity_check;
 * - каталоги storage/projects, storage/assets, storage/renders;
 * - manifest.json с checksum'ами, размером, версией схемы и временем.
 *
 * Backup не пишет в рабочий storage и не удаляет существующие данные.
 */
import { existsSync, mkdirSync, renameSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

import {
  collectDatabaseDiagnostics,
  createDatabaseBackup,
  openStorageConnection,
  resolveDatabasePath,
} from '@mig-studio/database';

import {
  copyFileEnsured,
  ensureEmptyDirectory,
  isSameOrInside,
  listFiles,
  relPosix,
  sha256File,
  writeJson,
} from './lib/backup-utils.mjs';
import { assertDatabasePackageBuilt, resolveStorageRoot } from './lib/storage-config.mjs';

assertDatabasePackageBuilt();

function parseArgs(argv) {
  const args = { out: undefined };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--out') {
      args.out = argv[i + 1];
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
    'Использование: node scripts/backup.mjs --out <каталог>\n' +
      'Переменные: MIG_STORAGE_ROOT - корень storage (по умолчанию ./storage)\n',
  );
}

const args = parseArgs(process.argv.slice(2));
if (args.help) {
  printUsage();
  process.exit(0);
}
if (!args.out) {
  printUsage();
  process.exit(2);
}

const storageRoot = resolveStorageRoot();
const databasePath = resolveDatabasePath({ storageRoot });
const outRoot = resolve(process.cwd(), args.out);
const payloadRoot = join(outRoot, 'storage');

if (isSameOrInside(storageRoot, outRoot)) {
  throw new Error('Каталог backup должен находиться вне storage root');
}

ensureEmptyDirectory(outRoot);
mkdirSync(payloadRoot, { recursive: true });

const includedDirectories = ['projects', 'assets', 'renders'];
const manifestEntries = [];

process.stdout.write(`storage root: ${storageRoot}\n`);
process.stdout.write(`каталог backup: ${outRoot}\n`);

let databaseBackup;
let schemaVersion = null;
let integrityCheck = null;

if (existsSync(databasePath)) {
  const connection = openStorageConnection({ storageRoot });
  try {
    const diagnostics = collectDatabaseDiagnostics(connection.sqlite, {
      databaseLabel: 'backup-source',
    });
    schemaVersion = diagnostics.schemaVersion ?? null;
    integrityCheck = diagnostics.integrityCheck;

    const dbDir = join(payloadRoot, 'database');
    mkdirSync(dbDir, { recursive: true });
    databaseBackup = await createDatabaseBackup(connection, {
      backupDirectory: dbDir,
      fileNamePrefix: 'mig-studio',
    });

    // Каноническое имя облегчает restore в отдельный storage root.
    const canonicalDbPath = join(dbDir, 'mig-studio.db');
    if (databaseBackup.backupPath !== canonicalDbPath) {
      renameSync(databaseBackup.backupPath, canonicalDbPath);
      databaseBackup = { ...databaseBackup, backupPath: canonicalDbPath };
    }
  } finally {
    connection.close();
  }

  const backupStat = statSync(databaseBackup.backupPath);
  manifestEntries.push({
    path: 'storage/database/mig-studio.db',
    sizeBytes: backupStat.size,
    sha256: sha256File(databaseBackup.backupPath),
  });
  process.stdout.write(
    `БД: ${databaseBackup.backupPath} (schema=${schemaVersion ?? 'нет'}, integrity_check=${databaseBackup.integrityCheck})\n`,
  );
} else {
  process.stdout.write('БД: файл не найден, backup БД пропущен\n');
}

for (const dir of includedDirectories) {
  const source = join(storageRoot, dir);
  const files = listFiles(source);
  for (const file of files) {
    const rel = relPosix(source, file);
    const destination = join(payloadRoot, dir, ...rel.split('/'));
    copyFileEnsured(file, destination);
    const st = statSync(file);
    manifestEntries.push({
      path: `storage/${dir}/${rel}`,
      sizeBytes: st.size,
      sha256: sha256File(file),
    });
  }
  process.stdout.write(`Каталог ${dir}: файлов ${files.length}\n`);
}

manifestEntries.sort((a, b) => a.path.localeCompare(b.path));

const manifest = {
  format: 'mig-studio-backup-v1',
  createdAt: new Date().toISOString(),
  sourceStorageRoot: storageRoot,
  schemaVersion,
  integrityCheck,
  database: databaseBackup
    ? {
        file: 'storage/database/mig-studio.db',
        pageCount: databaseBackup.pageCount,
        integrityCheck: databaseBackup.integrityCheck,
      }
    : null,
  directories: includedDirectories,
  fileCount: manifestEntries.length,
  totalBytes: manifestEntries.reduce((sum, e) => sum + e.sizeBytes, 0),
  files: manifestEntries,
};

writeJson(join(outRoot, 'manifest.json'), manifest);
process.stdout.write(`Манифест: ${join(outRoot, 'manifest.json')}\n`);
process.stdout.write(`Файлов в backup: ${manifest.fileCount}, байт: ${manifest.totalBytes}\n`);
