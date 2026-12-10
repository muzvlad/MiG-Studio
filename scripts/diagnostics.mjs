#!/usr/bin/env node
/**
 * Диагностика M&G Studio.
 *
 * Собирает безопасный отчёт о среде и storage: версии, пути, наличие БД,
 * состояние миграций/integrity и размер ключевых каталогов.
 * Отчёт не содержит секретов и не печатает абсолютные пути вне рабочей машины
 * в UI-контексте; это локальный CLI для владельца.
 */
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

import {
  collectDatabaseDiagnostics,
  listAppliedMigrations,
  openStorageConnection,
  resolveDatabasePath,
} from '@mig-studio/database';

import { assertDatabasePackageBuilt, resolveStorageRoot } from './lib/storage-config.mjs';

assertDatabasePackageBuilt();

function parseArgs(argv) {
  const args = { json: false };
  for (const arg of argv) {
    if (arg === '--json') args.json = true;
    else if (arg === '--help' || arg === '-h') args.help = true;
    else throw new Error(`Неизвестный аргумент: ${arg}`);
  }
  return args;
}

function dirStats(root) {
  if (!existsSync(root)) {
    return { exists: false, files: 0, bytes: 0 };
  }
  let files = 0;
  let bytes = 0;
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const abs = join(dir, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) walk(abs);
      else if (entry.isFile()) {
        files += 1;
        bytes += statSync(abs).size;
      }
    }
  };
  walk(root);
  return { exists: true, files, bytes };
}

const args = parseArgs(process.argv.slice(2));
if (args.help) {
  process.stdout.write('Использование: node scripts/diagnostics.mjs [--json]\n');
  process.exit(0);
}

const storageRoot = resolveStorageRoot();
const databasePath = resolveDatabasePath({ storageRoot });
const report = {
  generatedAt: new Date().toISOString(),
  node: process.version,
  npm: process.env.npm_config_user_agent ?? null,
  platform: process.platform,
  arch: process.arch,
  cwd: process.cwd(),
  storageRoot,
  databasePath,
  databaseExists: existsSync(databasePath),
  storage: {
    projects: dirStats(join(storageRoot, 'projects')),
    assets: dirStats(join(storageRoot, 'assets')),
    renders: dirStats(join(storageRoot, 'renders')),
    temp: dirStats(join(storageRoot, 'temp')),
    quarantine: dirStats(join(storageRoot, 'quarantine')),
  },
  database: null,
};

if (report.databaseExists) {
  const connection = openStorageConnection({ storageRoot });
  try {
    const diagnostics = collectDatabaseDiagnostics(connection.sqlite, {
      databaseLabel: 'diagnostics',
    });
    report.database = {
      schemaVersion: diagnostics.schemaVersion,
      sqliteVersion: diagnostics.sqliteVersion,
      integrityCheck: diagnostics.integrityCheck,
      foreignKeyViolations: diagnostics.foreignKeyViolations.length,
      appliedMigrations: listAppliedMigrations(connection.sqlite).length,
      pragmas: diagnostics.pragmas,
      healthy: diagnostics.healthy,
    };
  } finally {
    connection.close();
  }
}

if (args.json) {
  process.stdout.write(JSON.stringify(report, null, 2) + '\n');
} else {
  process.stdout.write(`storage root: ${report.storageRoot}\n`);
  process.stdout.write(`database: ${report.databasePath} (${report.databaseExists ? 'есть' : 'нет'})\n`);
  for (const [name, stats] of Object.entries(report.storage)) {
    process.stdout.write(`${name}: files=${stats.files} bytes=${stats.bytes} exists=${stats.exists}\n`);
  }
  if (report.database) {
    process.stdout.write(`schema: ${report.database.schemaVersion ?? 'нет'}\n`);
    process.stdout.write(`integrity_check: ${report.database.integrityCheck}\n`);
    process.stdout.write(`applied migrations: ${report.database.appliedMigrations}\n`);
  }
}
