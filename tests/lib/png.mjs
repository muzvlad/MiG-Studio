/**
 * Генерация настоящих PNG-файлов для тестов.
 *
 * Тесту нужен не «файл с расширением .png», а изображение, которое FFmpeg
 * действительно декодирует: иначе проверка рендера прошла бы на пустом кадре.
 * Картинка собирается прямо здесь — без бинарных вложений и без внешних
 * зависимостей.
 */
import { deflateSync, crc32 } from 'node:zlib';

/** Собирает PNG заданного размера и цвета. */
export function createPng(width, height, color = { r: 200, g: 120, b: 60 }) {
  const signature = Buffer.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  ]);

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.writeUInt8(8, 8); // глубина битового канала
  ihdr.writeUInt8(2, 9); // тип цвета: truecolor RGB
  ihdr.writeUInt8(0, 10); // схема сжатия
  ihdr.writeUInt8(0, 11); // метод фильтрации
  ihdr.writeUInt8(0, 12); // без чередования

  // Каждая строка изображения предваряется байтом фильтра 0.
  const stride = width * 3 + 1;
  const raw = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y += 1) {
    const rowStart = y * stride;
    raw[rowStart] = 0;
    for (let x = 0; x < width; x += 1) {
      const pixel = rowStart + 1 + x * 3;
      raw[pixel] = color.r;
      raw[pixel + 1] = color.g;
      raw[pixel + 2] = color.b;
    }
  }

  return Buffer.concat([
    signature,
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** Собирает PNG-чанк с длиной и контрольной суммой. */
function chunk(type, body) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(body.length, 0);
  const typeBytes = Buffer.from(type, 'ascii');
  const checksum = Buffer.alloc(4);
  checksum.writeUInt32BE(crc32(Buffer.concat([typeBytes, body])) >>> 0, 0);
  return Buffer.concat([length, typeBytes, body, checksum]);
}
