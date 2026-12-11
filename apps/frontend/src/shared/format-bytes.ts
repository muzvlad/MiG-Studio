/**
 * Форматирование размера файла.
 *
 * Единая реализация для всех экранов: размер материала больше гигабайта
 * должен показываться гигабайтами, а не «1024.0 МБ» (ADR-059).
 */

/** Единицы измерения размера: байты, килобайты, мегабайты, гигабайты. */
const UNITS = ['Б', 'КБ', 'МБ', 'ГБ'] as const;

/** Форматирует размер файла в человекочитаемом виде. */
export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) {
    return '—';
  }
  if (bytes < 1024) {
    return `${bytes} Б`;
  }

  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }

  const digits = unit >= 3 ? 2 : 1;
  return `${value.toFixed(digits)} ${UNITS[unit]}`;
}
