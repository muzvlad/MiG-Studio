/**
 * Отдача файлов с поддержкой HTTP Range.
 *
 * Медиа в студии смотрят и слушают прямо в интерфейсе: `<video>` и `<audio>`
 * без поддержки `Range` не умеют перематывать запись, а большой файл
 * приходится отдавать целиком. Ответчик поддерживает один диапазон
 * `bytes=<start>-<end>`, как требует браузер плеера.
 *
 * Правила:
 *
 * - файл отдаётся целиком (`200`), если диапазон не запрошен или не разобран;
 * - запрошенный диапазон отдаётся частично (`206`) с заголовком
 *   `Content-Range` и `Accept-Ranges: bytes`;
 * - диапазон за границами файла — `416` с заголовком `Content-Range` и
 *   полным размером файла.
 */
import { createReadStream, statSync } from 'node:fs';
import type { FastifyReply, FastifyRequest } from 'fastify';

import { DomainError } from '../modules/domain-error.js';

/** Параметры ответа с файлом. */
export interface FileResponseOptions {
  readonly contentType: string;
  readonly cacheControl: string;
}

/**
 * Отправляет файл целиком или запрошенный диапазон.
 *
 * Размер файла определяется на диске: клиент не может указать длину ответа.
 * Отсутствующий файл — доменный отказ `404 NOT_FOUND`: пользователь удалил
 * результат, карантин очищен или файл перемещён, и это не сбой сервера.
 */
export function sendFileWithRange(
  request: FastifyRequest,
  reply: FastifyReply,
  path: string,
  options: FileResponseOptions,
): FastifyReply {
  const size = readFileSize(path);
  const range = readRange(request.headers.range, size);

  reply.header('accept-ranges', 'bytes');
  reply.header('cache-control', options.cacheControl);

  if (range === 'invalid') {
    reply.header('content-range', `bytes */${size}`);
    return reply.status(416).send();
  }

  if (range === null) {
    reply.header('content-type', options.contentType);
    reply.header('content-length', String(size));
    return reply.send(createReadStream(path));
  }

  reply.status(206);
  reply.header('content-type', options.contentType);
  reply.header('content-length', String(range.end - range.start + 1));
  reply.header('content-range', `bytes ${range.start}-${range.end}/${size}`);
  return reply.send(createReadStream(path, { start: range.start, end: range.end }));
}

/**
 * Читает размер файла на диске.
 *
 * Исчезнувший путь — `404`, остальные ошибки чтения остаются сбоем сервера.
 */
function readFileSize(path: string): number {
  try {
    return statSync(path).size;
  } catch (error: unknown) {
    const code = (error as NodeJS.ErrnoException | null)?.code;
    if (code === 'ENOENT' || code === 'ENOTDIR') {
      throw new DomainError('NOT_FOUND');
    }
    throw error;
  }
}

/**
 * Разбирает заголовок `Range`.
 *
 * Возвращает `null`, если диапазон не запрошен или не разобран (файл
 * отдаётся целиком), `'invalid'`, если диапазон выходит за границы файла.
 */
function readRange(
  header: string | string[] | undefined,
  size: number,
): { readonly start: number; readonly end: number } | null | 'invalid' {
  const value = Array.isArray(header) ? header[0] : header;
  if (value === undefined || value === '') {
    return null;
  }

  const match = /^bytes=(\d*)-(\d*)$/.exec(value.trim());
  if (match === null) {
    return null;
  }

  const startText = match[1] ?? '';
  const endText = match[2] ?? '';
  if (startText === '' && endText === '') {
    return null;
  }

  if (startText === '') {
    // Суффиксный диапазон: последние N байт файла.
    const suffix = Number.parseInt(endText, 10);
    if (!Number.isFinite(suffix) || suffix <= 0) {
      return 'invalid';
    }
    const start = Math.max(0, size - suffix);
    return { start, end: size - 1 };
  }

  const start = Number.parseInt(startText, 10);
  if (!Number.isFinite(start) || start >= size) {
    return 'invalid';
  }

  const end = endText === '' ? size - 1 : Math.min(Number.parseInt(endText, 10), size - 1);
  if (!Number.isFinite(end) || end < start) {
    return 'invalid';
  }

  return { start, end };
}
