/**
 * Разбор канонического описания схемы из `docs/DATABASE_SCHEMA.md`.
 *
 * Документ — источник истины для состава таблиц, колонок и nullability
 * (`docs/DATABASE_SCHEMA.md` §2.5, §7.2). Тесты сверяют с ним фактическую
 * схему SQLite, поэтому расхождение обнаруживается автоматически, а не
 * сообщением в отчёте.
 *
 * Модуль не зависит от внешних пакетов: используется только Node.js API.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Корень репозитория. */
export const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));

/** Путь к каноническому описанию схемы. */
export const schemaDocumentPath = join(repoRoot, 'docs', 'DATABASE_SCHEMA.md');

/** Текст канонического описания схемы. */
export const schemaDocumentText = readFileSync(schemaDocumentPath, 'utf8');

/**
 * @typedef {Object} DocumentedTable
 * @property {string} name Имя таблицы.
 * @property {Array<{ name: string, nullable: boolean }>} columns Колонки в порядке документа.
 */

/**
 * Извлекает описание таблиц из раздела 4 документа.
 *
 * Разбираются подзаголовки вида `### 4.1. \`projects\`` и следующая за ними
 * таблица с колонками. Колонки с `Null = yes` помечаются как nullable.
 */
export function parseDocumentedTables(documentText = schemaDocumentText) {
  const lines = documentText.split(/\r?\n/);
  const tables = [];
  let current = null;
  let inColumnTable = false;

  for (const line of lines) {
    const headingMatch = /^###\s+4\.\d+\.\s+`([a-z_]+)`\s*$/.exec(line);
    if (headingMatch !== null) {
      if (current !== null) {
        tables.push(current);
      }
      current = { name: headingMatch[1], columns: [] };
      inColumnTable = false;
      continue;
    }

    if (current === null) {
      continue;
    }

    if (/^\|\s*Колонка\s*\|/.test(line)) {
      inColumnTable = true;
      continue;
    }

    if (inColumnTable) {
      if (!line.startsWith('|')) {
        inColumnTable = false;
        continue;
      }
      if (/^\|\s*-{2,}/.test(line)) {
        continue;
      }
      const cells = line.split('|').slice(1, -1).map((cell) => cell.trim());
      if (cells.length < 3) {
        continue;
      }
      const nameMatch = /^`([a-z0-9_]+)`$/.exec(cells[0]);
      if (nameMatch === null) {
        continue;
      }
      const nullable = cells[2] === 'yes';
      current.columns.push({ name: nameMatch[1], nullable });
    }
  }

  if (current !== null) {
    tables.push(current);
  }

  return tables;
}

/**
 * Извлекает реестр nullable-полей (§2.5.1).
 *
 * Возвращает отображение `таблица → множество nullable-колонок`. Реестр —
 * независимое перечисление: сверка с ним подтверждает, что nullable-колонки
 * перечислены в документе полностью и без лишних.
 */
export function parseNullableRegistry(documentText = schemaDocumentText) {
  const lines = documentText.split(/\r?\n/);
  const registry = new Map();
  let inRegistry = false;

  for (const line of lines) {
    if (/^####\s+2\.5\.1\./.test(line)) {
      inRegistry = true;
      continue;
    }
    if (inRegistry && /^#{3,4}\s/.test(line)) {
      break;
    }
    if (!inRegistry) {
      continue;
    }
    if (!line.startsWith('|')) {
      continue;
    }
    if (/^\|\s*-+/.test(line) || /^\|\s*Таблица\s*\|/.test(line)) {
      continue;
    }
    const cells = line.split('|').slice(1, -1).map((cell) => cell.trim());
    if (cells.length < 2) {
      continue;
    }
    const tableMatch = /^`([a-z0-9_]+)`$/.exec(cells[0]);
    const columnMatch = /^`([a-z0-9_]+)`$/.exec(cells[1]);
    if (tableMatch === null || columnMatch === null) {
      continue;
    }
    const columns = registry.get(tableMatch[1]) ?? new Set();
    columns.add(columnMatch[1]);
    registry.set(tableMatch[1], columns);
  }

  return registry;
}

/**
 * Возвращает список имён индексов, объявленных в документе.
 *
 * Имена извлекаются из строк вида ``- unique `uq_name` (...)`` и
 * ``- `idx_name` (...)`` в разделах «Индексы».
 */
export function parseDocumentedIndexNames(documentText = schemaDocumentText) {
  const names = new Set();
  const pattern = /`(idx_[a-z0-9_]+|uq_[a-z0-9_]+)`/g;
  for (const match of documentText.matchAll(pattern)) {
    names.add(match[1]);
  }
  return names;
}

/**
 * Возвращает список имён триггеров, объявленных в документе.
 *
 * Имена собраны по упоминаниям `trg_canonical_*`; состав проверяется отдельно
 * по фактической схеме SQLite.
 */
export function parseDocumentedTriggerNames(documentText = schemaDocumentText) {
  const names = new Set();
  const pattern = /`(trg_[a-z0-9_]+)`/g;
  for (const match of documentText.matchAll(pattern)) {
    names.add(match[1]);
  }
  return names;
}
