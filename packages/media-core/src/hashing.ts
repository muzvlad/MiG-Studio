/**
 * Хеширование файлов и потоков (SHA-256).
 *
 * Граница пакета (ADR-002, план §4.4): хеширование не знает про доменные
 * таблицы и не зависит от способа доставки данных. Содержимое файла не
 * попадает в память целиком: файл читается потоком, чанками фиксированного
 * размера.
 */
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import type { Readable } from 'node:stream';

/** Размер чанка чтения: файл целиком в память не загружается. */
const CHUNK_SIZE = 64 * 1024;

/**
 * Вычисляет SHA-256 файла.
 *
 * @param path путь к файлу
 * @returns hex-строка из 64 символов в нижнем регистре
 */
export async function hashFile(path: string): Promise<string> {
  const hash = createHash('sha256');
  const stream = createReadStream(path, { highWaterMark: CHUNK_SIZE });

  for await (const chunk of stream) {
    hash.update(chunk as Buffer);
  }

  return hash.digest('hex');
}

/**
 * Вычисляет SHA-256 потока.
 *
 * Поток читается до конца; ошибка чтения пробрасывается наружу, чтобы
 * вызывающий код не зафиксировал checksum недочитанного файла.
 */
export async function hashStream(stream: Readable): Promise<string> {
  const hash = createHash('sha256');

  for await (const chunk of stream) {
    hash.update(chunk as Buffer);
  }

  return hash.digest('hex');
}
