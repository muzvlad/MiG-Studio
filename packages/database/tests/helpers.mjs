/**
 * Общие помощники тестов пакета `@mig-studio/database`.
 *
 * Тесты работают с реальными временными файлами SQLite: mock-драйвер не может
 * подтвердить поведение настоящей БД (внешние ключи, триггеры, WAL, миграции).
 *
 * Каждый тест получает собственный временный storage root и удаляет его после
 * завершения, поэтому тесты не делят состояние и не трогают рабочую студию.
 */
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const packageRoot = fileURLToPath(new URL('..', import.meta.url));

/** Каталог собранного пакета: тесты импортируют публичную границу `dist/index.js`. */
export const packageDistEntry = join(packageRoot, 'dist', 'index.js');

/**
 * Импорт публичной границы пакета.
 *
 * Тесты обращаются только к `dist/index.js`: внутренние файлы пакета из тестов
 * не импортируются, как и из других workspace (ADR-002).
 */
export async function importDatabasePackage() {
  if (!existsSync(packageDistEntry)) {
    throw new Error(
      `пакет @mig-studio/database не собран: отсутствует ${packageDistEntry}. ` +
        'Выполните `npm run build --workspace @mig-studio/database`.',
    );
  }
  return import(pathToFileURL(packageDistEntry).href);
}

/** Создаёт временный storage root. */
export function createTemporaryStorageRoot(prefix = 'mig-studio-db-test-') {
  return mkdtempSync(join(tmpdir(), prefix));
}

/** Удаляет временный storage root. */
export function removeTemporaryStorageRoot(storageRoot) {
  rmSync(storageRoot, { recursive: true, force: true });
}

/**
 * Выполняет проверку и возвращает её результат.
 *
 * Обёртка существует, чтобы каждый тест выглядел одинаково и чтобы при падении
 * в сообщении оставался контекст операции.
 */
export function check(description, operation) {
  try {
    const detail = operation();
    return { ok: true, description, detail: detail ?? 'ок' };
  } catch (error) {
    return {
      ok: false,
      description,
      detail: error instanceof Error ? error.message : String(error),
    };
  }
}

/** Создаёт проверку по списку строк, каждая из которых — результат `check`. */
export function assertAllPassed(results) {
  const failed = results.filter((result) => !result.ok);
  const report = results
    .map((result) => `[${result.ok ? 'PASS' : 'FAIL'}] ${result.description} :: ${result.detail}`)
    .join('\n');
  assert.equal(failed.length, 0, `${report}\n\nпровалено проверок: ${failed.length}`);
}
