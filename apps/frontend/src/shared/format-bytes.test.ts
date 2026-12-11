/**
 * Тесты форматирования размера файла.
 *
 * Проверяется единый формат для всех экранов: материал больше гигабайта
 * показывается гигабайтами, а не «1024.0 МБ».
 */
import { describe, expect, it } from 'vitest';

import { formatBytes } from './format-bytes';

describe('formatBytes', () => {
  it('байты, килобайты и мегабайты форматируются по единому правилу', () => {
    expect(formatBytes(0)).toBe('0 Б');
    expect(formatBytes(512)).toBe('512 Б');
    expect(formatBytes(2048)).toBe('2.0 КБ');
    expect(formatBytes(5 * 1024 * 1024)).toBe('5.0 МБ');
  });

  it('гигабайты показываются гигабайтами', () => {
    expect(formatBytes(1024 * 1024 * 1024)).toBe('1.00 ГБ');
    expect(formatBytes(2.5 * 1024 * 1024 * 1024)).toBe('2.50 ГБ');
  });

  it('некорректный размер не показывается числом', () => {
    expect(formatBytes(-1)).toBe('—');
    expect(formatBytes(Number.NaN)).toBe('—');
  });
});
