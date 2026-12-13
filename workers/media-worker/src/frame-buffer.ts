/**
 * Буфер кадра RGBA и операции рисования.
 *
 * Worker собирает кадр сам: сначала кладёт фон, потом накладывает части
 * персонажа по ригу и клипу, затем предметы и остальные слои. FFmpeg после
 * этого только кодирует готовые кадры, поэтому анимация в кадре и в
 * предпросмотре считается одним кодом.
 *
 * Операции рисования работают с прямым альфа-каналом (как его выдаёт FFmpeg в
 * формате `rgba`): цвет смешивается с фоном по весу альфы, а при интерполяции
 * цвет считается в premultiplied-виде, чтобы края не давали ореол.
 */

/** Изображение в формате RGBA. */
export interface RgbaImage {
  /** Ширина изображения, пиксели. */
  readonly width: number;
  /** Высота изображения, пиксели. */
  readonly height: number;
  /** Пиксели: четыре байта на пиксель, красный, зелёный, синий, альфа. */
  readonly data: Buffer;
}

/** Цвет в формате RGBA, компоненты 0…255. */
export type RgbaColor = readonly [number, number, number, number];

/** Создаёт пустой буфер кадра. */
export function createRgbaImage(width: number, height: number): RgbaImage {
  return { width, height, data: Buffer.alloc(width * height * 4) };
}

/** Заливает изображение сплошным цветом. */
export function fillImage(image: RgbaImage, color: RgbaColor): void {
  const [red, green, blue, alpha] = color;
  for (let offset = 0; offset < image.data.length; offset += 4) {
    image.data[offset] = red;
    image.data[offset + 1] = green;
    image.data[offset + 2] = blue;
    image.data[offset + 3] = alpha;
  }
}

/**
 * Рисует изображение с прозрачностью поверх другого.
 *
 * Прямое копирование без поворота и масштаба: пиксели переносятся как есть,
 * смешивание выполняется по альфа-каналу источника. `opacity` умножает альфу
 * источника: 0 не трогает кадр, 1 не меняет поведение.
 */
export function drawImage(
  target: RgbaImage,
  source: RgbaImage,
  offsetX: number,
  offsetY: number,
  opacity: number = 1,
): void {
  const startX = Math.round(offsetX);
  const startY = Math.round(offsetY);

  for (let row = 0; row < source.height; row += 1) {
    const targetY = startY + row;
    if (targetY < 0 || targetY >= target.height) {
      continue;
    }

    for (let column = 0; column < source.width; column += 1) {
      const targetX = startX + column;
      if (targetX < 0 || targetX >= target.width) {
        continue;
      }

      const sourceOffset = (row * source.width + column) * 4;
      const alpha = source.data[sourceOffset + 3] ?? 0;
      const effectiveAlpha = Math.round(alpha * opacity);
      if (effectiveAlpha === 0) {
        continue;
      }
      if (effectiveAlpha === 255) {
        source.data.copy(target.data, (targetY * target.width + targetX) * 4, sourceOffset, sourceOffset + 4);
        continue;
      }

      blendPixel(target, targetX, targetY, source.data, sourceOffset, effectiveAlpha);
    }
  }
}

/**
 * Рисует изображение с поворотом и дополнительным масштабом.
 *
 * Опорная точка изображения — точка, которая остаётся на месте при повороте.
 * Масштаб `factor` применяется относительно опорной точки: единица означает
 * размер, в котором изображение было подготовлено.
 */
export function drawImageTransformed(
  target: RgbaImage,
  source: RgbaImage,
  anchorX: number,
  anchorY: number,
  pivotX: number,
  pivotY: number,
  angleDegrees: number,
  factor: number,
  opacity: number = 1,
): void {
  const radians = (angleDegrees * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const safeFactor = factor > 0 ? factor : 1;

  // Углы прямоугольника изображения после поворота: по ним считается область
  // кадра, которую вообще имеет смысл обходить.
  const corners: Array<readonly [number, number]> = [
    [0, 0],
    [source.width, 0],
    [source.width, source.height],
    [0, source.height],
  ];

  let minX = Number.POSITIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;

  for (const [cornerX, cornerY] of corners) {
    const localX = (cornerX - pivotX) * safeFactor;
    const localY = (cornerY - pivotY) * safeFactor;
    const rotatedX = anchorX + localX * cos - localY * sin;
    const rotatedY = anchorY + localX * sin + localY * cos;
    minX = Math.min(minX, rotatedX);
    minY = Math.min(minY, rotatedY);
    maxX = Math.max(maxX, rotatedX);
    maxY = Math.max(maxY, rotatedY);
  }

  const startX = Math.max(0, Math.floor(minX));
  const startY = Math.max(0, Math.floor(minY));
  const endX = Math.min(target.width - 1, Math.ceil(maxX));
  const endY = Math.min(target.height - 1, Math.ceil(maxY));

  if (startX > endX || startY > endY) {
    return;
  }

  const inverseCos = cos;
  const inverseSin = -sin;

  for (let targetY = startY; targetY <= endY; targetY += 1) {
    for (let targetX = startX; targetX <= endX; targetX += 1) {
      const deltaX = targetX + 0.5 - anchorX;
      const deltaY = targetY + 0.5 - anchorY;

      // Обратное преобразование: из точки кадра в точку исходного изображения.
      const localX = (deltaX * inverseCos - deltaY * inverseSin) / safeFactor + pivotX;
      const localY = (deltaX * inverseSin + deltaY * inverseCos) / safeFactor + pivotY;

      if (localX < 0 || localY < 0 || localX >= source.width || localY >= source.height) {
        continue;
      }

      sampleBilinear(source, localX - 0.5, localY - 0.5, target, targetX, targetY, opacity);
    }
  }
}

/**
 * Масштабирует изображение билинейной интерполяцией.
 *
 * Масштабирование выполняется один раз на материал: дальше изображение
 * переносится в кадр без изменения размера.
 */
export function scaleImage(source: RgbaImage, width: number, height: number): RgbaImage {
  const targetWidth = Math.max(1, Math.round(width));
  const targetHeight = Math.max(1, Math.round(height));

  if (targetWidth === source.width && targetHeight === source.height) {
    return { width: targetWidth, height: targetHeight, data: Buffer.from(source.data) };
  }

  const target = createRgbaImage(targetWidth, targetHeight);
  const scaleX = source.width / targetWidth;
  const scaleY = source.height / targetHeight;

  for (let row = 0; row < targetHeight; row += 1) {
    const sourceY = (row + 0.5) * scaleY - 0.5;
    for (let column = 0; column < targetWidth; column += 1) {
      const sourceX = (column + 0.5) * scaleX - 0.5;
      sampleBilinear(source, sourceX, sourceY, target, column, row, 1);
    }
  }

  return target;
}

/**
 * Смешивает пиксель источника с пикселем кадра.
 *
 * Источник читается с прямой альфой: цвет смешивается с фоном по весу альфы.
 */
function blendPixel(
  target: RgbaImage,
  targetX: number,
  targetY: number,
  sourceData: Buffer,
  sourceOffset: number,
  alpha: number,
): void {
  const targetOffset = (targetY * target.width + targetX) * 4;
  const weight = alpha / 255;
  const inverse = 1 - weight;

  target.data[targetOffset] = Math.round(
    sourceData[sourceOffset]! * weight + target.data[targetOffset]! * inverse,
  );
  target.data[targetOffset + 1] = Math.round(
    sourceData[sourceOffset + 1]! * weight + target.data[targetOffset + 1]! * inverse,
  );
  target.data[targetOffset + 2] = Math.round(
    sourceData[sourceOffset + 2]! * weight + target.data[targetOffset + 2]! * inverse,
  );
  target.data[targetOffset + 3] = Math.round(
    alpha + target.data[targetOffset + 3]! * inverse,
  );
}

/**
 * Билинейная выборка пикселя с premultiplied-альфой и прозрачностью части.
 *
 * Интерполяция считается в premultiplied-виде: так полупрозрачные края не
 * темнеют при смешивании с фоном. `opacity` умножает интерполированную альфу:
 * 0 не трогает кадра, 1 не меняет поведения, без ореолов и непрозрачных остатков.
 */
function sampleBilinear(
  source: RgbaImage,
  sourceX: number,
  sourceY: number,
  target: RgbaImage,
  targetX: number,
  targetY: number,
  opacity: number,
): void {
  const x0 = Math.floor(sourceX);
  const y0 = Math.floor(sourceY);
  const fractionX = sourceX - x0;
  const fractionY = sourceY - y0;

  const x1 = Math.min(source.width - 1, x0 + 1);
  const y1 = Math.min(source.height - 1, y0 + 1);
  const clampedX0 = Math.min(source.width - 1, Math.max(0, x0));
  const clampedY0 = Math.min(source.height - 1, Math.max(0, y0));

  const offset00 = (clampedY0 * source.width + clampedX0) * 4;
  const offset10 = (clampedY0 * source.width + x1) * 4;
  const offset01 = (y1 * source.width + clampedX0) * 4;
  const offset11 = (y1 * source.width + x1) * 4;

  const alpha00 = source.data[offset00 + 3]!;
  const alpha10 = source.data[offset10 + 3]!;
  const alpha01 = source.data[offset01 + 3]!;
  const alpha11 = source.data[offset11 + 3]!;

  const alpha =
    alpha00 * (1 - fractionX) * (1 - fractionY) +
    alpha10 * fractionX * (1 - fractionY) +
    alpha01 * (1 - fractionX) * fractionY +
    alpha11 * fractionX * fractionY;

  if (alpha <= 0) {
    return;
  }

  const effectiveAlpha = Math.round(alpha * opacity);
  if (effectiveAlpha <= 0) {
    return;
  }

  const red =
    source.data[offset00]! * alpha00 * (1 - fractionX) * (1 - fractionY) +
    source.data[offset10]! * alpha10 * fractionX * (1 - fractionY) +
    source.data[offset01]! * alpha01 * (1 - fractionX) * fractionY +
    source.data[offset11]! * alpha11 * fractionX * fractionY;
  const green =
    source.data[offset00 + 1]! * alpha00 * (1 - fractionX) * (1 - fractionY) +
    source.data[offset10 + 1]! * alpha10 * fractionX * (1 - fractionY) +
    source.data[offset01 + 1]! * alpha01 * (1 - fractionX) * fractionY +
    source.data[offset11 + 1]! * alpha11 * fractionX * fractionY;
  const blue =
    source.data[offset00 + 2]! * alpha00 * (1 - fractionX) * (1 - fractionY) +
    source.data[offset10 + 2]! * alpha10 * fractionX * (1 - fractionY) +
    source.data[offset01 + 2]! * alpha01 * (1 - fractionX) * fractionY +
    source.data[offset11 + 2]! * alpha11 * fractionX * fractionY;

  const targetOffset = (targetY * target.width + targetX) * 4;
  const weight = effectiveAlpha / 255;
  const inverse = 1 - weight;

  target.data[targetOffset] = Math.round((red / alpha) * weight + target.data[targetOffset]! * inverse);
  target.data[targetOffset + 1] = Math.round(
    (green / alpha) * weight + target.data[targetOffset + 1]! * inverse,
  );
  target.data[targetOffset + 2] = Math.round(
    (blue / alpha) * weight + target.data[targetOffset + 2]! * inverse,
  );
  target.data[targetOffset + 3] = Math.round(
    effectiveAlpha + target.data[targetOffset + 3]! * inverse,
  );
}
