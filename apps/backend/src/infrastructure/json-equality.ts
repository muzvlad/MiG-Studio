/**
 * Сравнение JSON-значений по содержимому.
 *
 * Ответ API и запись в БД должны совпадать: «изменилось поле» значит
 * «изменилось значение», а не «поле передали». Сравнение по содержимому
 * не считает перестановку ключей изменением: пользовательский JSON не имеет
 * канонического порядка ключей (ADR-058).
 */

/** Проверяет, что два JSON-значения равны по содержимому. */
export function isSameJson(left: unknown, right: unknown): boolean {
  if (left === right) {
    return true;
  }
  if (typeof left !== 'object' || typeof right !== 'object' || left === null || right === null) {
    return false;
  }
  if (Array.isArray(left) || Array.isArray(right)) {
    if (!Array.isArray(left) || !Array.isArray(right) || left.length !== right.length) {
      return false;
    }
    return left.every((item, index) => isSameJson(item, right[index]));
  }

  const leftRecord = left as Record<string, unknown>;
  const rightRecord = right as Record<string, unknown>;
  const leftKeys = Object.keys(leftRecord);
  if (leftKeys.length !== Object.keys(rightRecord).length) {
    return false;
  }
  return leftKeys.every(
    (key) => key in rightRecord && isSameJson(leftRecord[key], rightRecord[key]),
  );
}
