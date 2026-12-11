/**
 * Тесты различения причин отказа.
 *
 * Проверяется главное свойство типологии ошибок: интерфейс не выдаёт
 * «Backend недоступен» там, где backend ни при чём, и не показывает отмену
 * запроса как ошибку.
 */
import { describe, expect, it, vi } from 'vitest';

import {
  ApiError,
  BACKEND_UNAVAILABLE_CODE,
  CLIENT_ERROR_CODE,
  REQUEST_ABORTED_CODE,
  TransportError,
  toApiError,
} from './errors';

describe('toApiError', () => {
  it('доменный отказ возвращается как есть', () => {
    const original = new ApiError({
      code: 'NOT_FOUND',
      message: 'Сцена не найдена.',
      status: 404,
    });

    expect(toApiError(original)).toBe(original);
  });

  it('отмена запроса получает отдельный код', () => {
    const error = toApiError(new DOMException('The operation was aborted.', 'AbortError'));

    expect(error.code).toBe(REQUEST_ABORTED_CODE);
    expect(error.isAborted).toBe(true);
    expect(error.isBackendUnavailable).toBe(false);
  });

  it('ошибка транспорта означает недоступность backend', () => {
    const error = toApiError(new TransportError(new TypeError('Failed to fetch')));

    expect(error.code).toBe(BACKEND_UNAVAILABLE_CODE);
    expect(error.isBackendUnavailable).toBe(true);
  });

  it('прочие ошибки относятся к коду интерфейса, а не к backend', () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});

    const error = toApiError(new TypeError('нельзя прочитать свойство'));

    expect(error.code).toBe(CLIENT_ERROR_CODE);
    expect(error.isBackendUnavailable).toBe(false);
    expect(error.message).toContain('Внутренняя ошибка интерфейса');
    expect(consoleError).toHaveBeenCalled();
  });
});
