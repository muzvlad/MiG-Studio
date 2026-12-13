/**
 * Тесты буфера кадра worker'а.
 *
 * Проверяется наложение прозрачности частей при прямом и trasformном
 * рисовании: наложение с нулевой прозрачностью не меняет кадр, с единичной —
 * изменяет его, без ореолов и непрозрачных остатков.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createRgbaImage, drawImage, drawImageTransformed, fillImage } from '../dist/frame-buffer.js';

/** Серый кадр: цвет фона под наложением части. */
function grayFrame() {
  const frame = createRgbaImage(64, 64);
  fillImage(frame, [100, 100, 100, 255]);
  return frame;
}

/** Красный непрозрачный источник: материал части. */
function redSource() {
  const source = createRgbaImage(8, 8);
  fillImage(source, [255, 0, 0, 255]);
  return source;
}

test('наложение с прозрачностью 0 не меняет кадр', () => {
  const frame = grayFrame();
  const before = Buffer.from(frame.data);
  const source = redSource();

  drawImage(frame, source, 10, 10, 0);
  drawImageTransformed(frame, source, 40, 40, 4, 4, 30, 1, 0);

  assert.ok(frame.data.equals(before), 'кадр не изменился при нулевой прозрачности');
});

test('наложение с прозрачностью 1 меняет кадр при прямом рисовании', () => {
  const frame = grayFrame();
  const source = redSource();

  drawImage(frame, source, 10, 10, 1);

  const offset = (10 * frame.width + 10) * 4;
  assert.deepEqual([...frame.data.subarray(offset, offset + 4)], [255, 0, 0, 255]);
});

test('прозрачность между 0 и 1 смешивает цвета при прямом рисовании', () => {
  const frame = grayFrame();
  const source = redSource();

  drawImage(frame, source, 10, 10, 0.5);

  const offset = (10 * frame.width + 10) * 4;
  assert.deepEqual([...frame.data.subarray(offset, offset + 4)], [178, 50, 50, 255]);
});

test('наложение с прозрачностью 0 не меняет кадр при повороте и билинейной выборке', () => {
  const frame = grayFrame();
  const before = Buffer.from(frame.data);
  const source = redSource();

  drawImageTransformed(frame, source, 40, 40, 4, 4, 30, 1, 0);

  assert.ok(frame.data.equals(before), 'кадр не изменился при нулевой прозрачности');
});

test('наложение с прозрачностью 1 меняет кадр при повороте и билинейной выборке', () => {
  const frame = grayFrame();
  const source = redSource();

  drawImageTransformed(frame, source, 40, 40, 4, 4, 30, 1, 1);

  assert.ok(!frame.data.equals(Buffer.from(grayFrame().data)), 'кадр изменился при единичной прозрачности');
  const offset = (40 * frame.width + 40) * 4;
  assert.deepEqual([...frame.data.subarray(offset, offset + 4)], [255, 0, 0, 255]);
});
