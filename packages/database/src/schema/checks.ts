/**
 * Помощники построения CHECK-ограничений.
 *
 * Ограничения строятся из тех же закрытых перечней, что используются как
 * TypeScript-типы колонок (`packages/shared/src/enums.ts`), поэтому список
 * допустимых значений не дублируется вручную ни в схеме, ни в SQL.
 *
 * Имя колонки берётся из самого объекта колонки Drizzle, а не из строкового
 * литерала: опечатка в имени колонки сделала бы ограничение молча неработающим.
 */
import { sql, type SQL } from 'drizzle-orm';

/** Минимальная структура, достаточная для получения имени SQL-колонки. */
export interface NamedColumn {
  readonly name: string;
}

/**
 * `CHECK (column in (...))` — значение колонки входит в закрытый перечень.
 */
export function inListCheck(column: NamedColumn, values: readonly string[]): SQL {
  const list = values.map((value) => `'${value}'`).join(', ');
  return sql.raw(`${column.name} in (${list})`);
}

/**
 * `CHECK (json_valid(column))` — содержимое является корректным JSON.
 *
 * Для nullable-колонки `NULL` даёт `NULL`, а CHECK-constraint в SQLite считается
 * выполненным при `NULL`-результате: отсутствие значения допустимо, невалидный
 * JSON — нет.
 */
export function jsonValidCheck(column: NamedColumn): SQL {
  return sql.raw(`json_valid(${column.name})`);
}

/**
 * `CHECK (column >= reference)` — момент изменения не раньше момента создания.
 */
export function notEarlierThanCheck(column: NamedColumn, reference: NamedColumn): SQL {
  return sql.raw(`${column.name} >= ${reference.name}`);
}

/**
 * `CHECK (length(column) = 64)` — значение является SHA-256 в hex-форме.
 */
export function sha256LengthCheck(column: NamedColumn): SQL {
  return sql.raw(`length(${column.name}) = 64`);
}

/**
 * `CHECK (column >= 0)` — размер или счётчик неотрицателен.
 */
export function nonNegativeCheck(column: NamedColumn): SQL {
  return sql.raw(`${column.name} >= 0`);
}

/**
 * `CHECK (column > 0)` — положительное числовое значение.
 */
export function positiveCheck(column: NamedColumn): SQL {
  return sql.raw(`${column.name} > 0`);
}

/**
 * `CHECK (column > 0 AND column % 2 = 0)` — положительное чётное значение.
 */
export function positiveEvenCheck(column: NamedColumn): SQL {
  return sql.raw(`${column.name} > 0 and ${column.name} % 2 = 0`);
}

/**
 * `CHECK (column in (0, 1))` — булево значение, хранимое как `INTEGER`.
 */
export function booleanCheck(column: NamedColumn): SQL {
  return sql.raw(`${column.name} in (0, 1)`);
}

/**
 * `CHECK (column BETWEEN low AND high)` — числовое значение в диапазоне включительно.
 */
export function rangeCheck(column: NamedColumn, low: number, high: number): SQL {
  return sql.raw(`${column.name} between ${low} and ${high}`);
}

/**
 * `CHECK (column >= min)` — значение не меньше заданной границы.
 */
export function atLeastCheck(column: NamedColumn, min: number): SQL {
  return sql.raw(`${column.name} >= ${min}`);
}

/**
 * `CHECK` для формата битрейта `^\d+(\.\d+)?[kKmM]$` (`output_profiles.bitrate`, §4.19).
 *
 * SQLite не имеет регулярных выражений, поэтому формат выражен через `GLOB`
 * и `instr`: суффикс `k`/`K`/`m`/`M`, тело из цифр с не более чем одной точкой,
 * после точки — хотя бы одна цифра.
 */
export function bitrateFormatCheck(column: NamedColumn): SQL {
  const body = `substr(${column.name}, 1, length(${column.name}) - 1)`;
  return sql.raw(
    `length(${column.name}) >= 2` +
      ` and substr(${column.name}, -1) in ('k', 'K', 'm', 'M')` +
      ` and ${body} not glob '*[^0-9.]*'` +
      ` and ${body} not glob '.*.*'` +
      ` and ${body} glob '[0-9]*'` +
      ` and (instr(${body}, '.') = 0 or ${body} glob '*.[0-9]*')`,
  );
}
