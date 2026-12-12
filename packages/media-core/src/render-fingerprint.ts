/**
 * Отпечаток кадра (Stage 18).
 *
 * Кадр сцены описывается снимком рендера: растр, FPS, длительность, слои,
 * материалы, клипы и реплики. Снимок — иммутабельное и полное описание
 * результата, поэтому одинаковый снимок даёт одинаковый кадр.
 *
 * Отпечаток — SHA-256 от канонического JSON снимка. Он позволяет отличить
 * «кадр уже нарисован» от «кадр устарел», не заводя отдельного хранилища
 * кэша: снимок и так лежит в `jobs.input_json` завершённой задачи рендера.
 *
 * Канонический JSON — тот же приём, что используется в worker'е для
 * контрольной суммы полезной нагрузки: ключи объектов отсортированы, порядок
 * элементов массивов значим.
 */
import { createHash } from 'node:crypto';

/**
 * Приводит значение к каноническому JSON.
 *
 * Ключи объектов сортируются, порядок элементов массивов сохраняется:
 * перестановка слоёв меняет кадр, а перестановка ключей — нет.
 */
export function canonicalJson(value: unknown): string {
  return JSON.stringify(sortKeys(value));
}

/**
 * Вычисляет отпечаток значения.
 *
 * Принимается любое значение: отпечаток — характеристика содержимого, а не
 * тип. Пустые значения и `undefined` приводятся к `null`, чтобы два
 * эквивалентных документа не отличались из-за отсутствующих ключей.
 */
export function computeRenderFingerprint(value: unknown): string {
  return createHash('sha256').update(canonicalJson(value), 'utf8').digest('hex');
}

/** Возвращает копию значения с отсортированными ключами объектов. */
function sortKeys(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => sortKeys(item));
  }
  if (typeof value !== 'object' || value === null) {
    return value;
  }

  const source = value as Record<string, unknown>;
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(source).sort()) {
    const item = source[key];
    sorted[key] = item === undefined ? null : sortKeys(item);
  }
  return sorted;
}
