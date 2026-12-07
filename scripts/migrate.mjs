#!/usr/bin/env node
/**
 * Применение миграций к базе данных студии.
 *
 * Команда `npm run migrate`:
 *
 * 1. разрешает storage root (`MIG_STORAGE_ROOT`, по умолчанию `storage/` в репозитории);
 * 2. создаёт документированную раскладку каталогов storage;
 * 3. открывает подключение с документированными PRAGMA;
 * 4. при наличии существующей базы создаёт локальную страховочную копию через
 *    SQLite backup API и проверяет её открытием;
 * 5. применяет версионируемые миграции из `packages/database/drizzle`;
 * 6. выводит отчёт о версии схемы и состоянии целостности.
 *
 * Повторный запуск безопасен: уже применённые миграции повторно не выполняются.
 *
 * Локальная страховочная копия — не политика production-backup: целевой диск и
 * срок хранения не утверждены владельцем (ADR-046, ROADMAP §13.5).
 */
import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';

import {
  BACKUP_DIRECTORY_NAME,
  collectDatabaseDiagnostics,
  createDatabaseBackup,
  listAppliedMigrations,
  openStorageConnection,
  resolveDatabasePath,
  resolveMigrationsFolder,
  runMigrations,
} from '@mig-studio/database';

import { assertDatabasePackageBuilt, resolveStorageRoot } from './lib/storage-config.mjs';

assertDatabasePackageBuilt();

const storageRoot = resolveStorageRoot();
const databasePath = resolveDatabasePath({ storageRoot });

process.stdout.write(`storage root: ${storageRoot}\n`);
process.stdout.write(`база данных: ${databasePath}\n`);

const migrationsFolder = resolveMigrationsFolder();
if (!existsSync(migrationsFolder)) {
  process.stderr.write(
    `каталог миграций не найден: ${migrationsFolder}\n` +
      'Пакет @mig-studio/database собран неполностью — выполните `npm run build`.\n',
  );
  process.exit(1);
}

// Наличие проверяется до открытия: openStorageConnection создаёт пустой файл,
// и проверка после открытия принимала бы новую базу за существующую.
const databaseExistsBeforeOpen =
  existsSync(databasePath) && statSync(databasePath).size > 0;

const connection = openStorageConnection({ storageRoot });

try {
  const appliedBefore = listAppliedMigrations(connection.sqlite);

  // Страховочная копия нужна только когда база уже существует: пустой файл
  // без применённых миграций не содержит данных, которые можно потерять.
  if (databaseExistsBeforeOpen) {
    const backupDirectory = join(storageRoot, 'database', BACKUP_DIRECTORY_NAME);
    const backup = await createDatabaseBackup(connection, { backupDirectory });
    process.stdout.write(
      `страховочная копия: ${backup.backupPath} ` +
        `(страниц: ${backup.pageCount}, integrity_check: ${backup.integrityCheck})\n`,
    );
  } else {
    process.stdout.write('страховочная копия: не требуется, база создаётся с нуля\n');
  }

  process.stdout.write(`применённых миграций до запуска: ${appliedBefore.length}\n`);

  runMigrations(connection.client);

  const appliedAfter = listAppliedMigrations(connection.sqlite);
  process.stdout.write(`применённых миграций после запуска: ${appliedAfter.length}\n`);

  const diagnostics = collectDatabaseDiagnostics(connection.sqlite, {
    databaseLabel: connection.databaseLabel,
  });

  process.stdout.write(`версия схемы: ${diagnostics.schemaVersion ?? 'нет миграций'}\n`);
  process.stdout.write(`версия SQLite: ${diagnostics.sqliteVersion}\n`);
  process.stdout.write(
    `PRAGMA: foreign_keys=${diagnostics.pragmas.foreignKeys}, ` +
      `journal_mode=${diagnostics.pragmas.journalMode}, ` +
      `busy_timeout=${diagnostics.pragmas.busyTimeout}, ` +
      `synchronous=${diagnostics.pragmas.synchronous}\n`,
  );
  process.stdout.write(`integrity_check: ${diagnostics.integrityCheck}\n`);
  process.stdout.write(
    `foreign_key_check: ${
      diagnostics.foreignKeyViolations.length === 0
        ? 'нарушений нет'
        : diagnostics.foreignKeyViolations
            .map((violation) => `${violation.table} -> ${violation.parentTable}`)
            .join('; ')
    }\n`,
  );

  if (!diagnostics.healthy) {
    process.stderr.write('миграции применены, но состояние базы нездоровое\n');
    process.exitCode = 1;
  }
} catch (error) {
  process.stderr.write(
    `ошибка миграции: ${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.exitCode = 1;
} finally {
  connection.close();
}
