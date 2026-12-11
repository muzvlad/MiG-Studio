/**
 * Измерение длительности аудиофайла.
 *
 * Модуль находится в инфраструктуре, потому что длительность нужна и менеджеру
 * ассетов (при импорте), и производственному конвейеру (при сборке снимка
 * рендера). Порядок измерения: WAV разбирается по заголовку (без запуска
 * внешних инструментов), остальные форматы измеряются `ffprobe`.
 *
 * Измерение всегда асинхронное: внешний процесс не должен выполняться внутри
 * транзакции БД и не должен блокировать event loop.
 */
import { closeSync, openSync, readSync, statSync } from 'node:fs';

import { findFfprobe } from '@mig-studio/media-core';

import { createProcessRunner, type ProcessRunner } from './process-runner.js';

/** Таймаут измерения длительности, миллисекунды. */
const MEASURE_TIMEOUT_MS = 30_000;

/** Предел чтения заголовка WAV: 64 КБ. */
const WAV_HEADER_BYTES = 64 * 1024;

/** Опции измерения длительности. */
export interface MediaDurationOptions {
  /** Подменяемый запускатель процесса. */
  readonly runner?: ProcessRunner;
  /** Корень workspace для поиска `ffprobe`. */
  readonly workspaceRoot?: string | null;
}

/**
 * Измеряет длительность аудиофайла, миллисекунды.
 *
 * @param absolutePath абсолютный путь аудиофайла.
 * @param fallback значение из композиции, если измерение не удалось.
 */
export async function measureAudioDurationMs(
  absolutePath: string,
  fallback: number | null,
  options: MediaDurationOptions = {},
): Promise<number> {
  const wavDuration = readWavDurationMs(absolutePath);
  if (wavDuration !== null && wavDuration > 0) {
    return wavDuration;
  }

  const runner = options.runner ?? createProcessRunner();
  const ffprobe =
    options.workspaceRoot === undefined ? findFfprobe() : findFfprobe(options.workspaceRoot);
  if (ffprobe !== null) {
    try {
      const result = await runner.run(
        ffprobe.path,
        [
          '-v',
          'error',
          '-show_entries',
          'format=duration',
          '-of',
          'default=nw=1:nk=1',
          absolutePath,
        ],
        { timeoutMs: MEASURE_TIMEOUT_MS },
      );
      const seconds = Number.parseFloat(result.stdout.trim());
      if (result.code === 0 && Number.isFinite(seconds) && seconds > 0) {
        return Math.round(seconds * 1000);
      }
    } catch {
      // Инструмент недоступен: используется значение из композиции.
    }
  }

  return fallback ?? 0;
}

/**
 * Читает длительность WAV-файла по заголовку.
 *
 * Поддерживается PCM WAV: этого достаточно для вывода системного синтезатора и
 * Piper. Возвращает `null`, если формат не распознан. Читается только начало
 * файла: заголовок лежит в первых килобайтах, а сам звук в память не попадает.
 *
 * Размер аудиоданных берётся из заголовка чанка и ограничивается размером
 * файла: сам заголовок читается только частично, поэтому обрезание данных по
 * размеру прочитанного буфера дало бы заниженную длительность.
 */
export function readWavDurationMs(path: string): number | null {
  const buffer = readFileHeader(path);
  if (buffer === null) {
    return null;
  }

  if (buffer.length < 44 || buffer.toString('ascii', 0, 4) !== 'RIFF') {
    return null;
  }

  const fileSize = readFileSize(path);
  let offset = 12;
  let byteRate = 0;
  let dataSize = 0;

  while (offset + 8 <= buffer.length) {
    const chunkId = buffer.toString('ascii', offset, offset + 4);
    const chunkSize = buffer.readUInt32LE(offset + 4);
    const body = offset + 8;

    if (chunkId === 'fmt ' && body + 16 <= buffer.length) {
      byteRate = buffer.readUInt32LE(body + 8);
    } else if (chunkId === 'data') {
      const declared = chunkSize;
      dataSize =
        fileSize === null ? declared : Math.min(declared, Math.max(0, fileSize - body));
    }

    offset = body + chunkSize + (chunkSize % 2);
  }

  if (byteRate <= 0) {
    return null;
  }
  return Math.round((dataSize / byteRate) * 1000);
}

/** Размер файла; `null` — файл недоступен. */
function readFileSize(path: string): number | null {
  try {
    return statSync(path).size;
  } catch {
    return null;
  }
}

/** Читает начало файла; `null` — файл недоступен. */
function readFileHeader(path: string): Buffer | null {
  let descriptor: number | null = null;
  try {
    descriptor = openSync(path, 'r');
    const buffer = Buffer.alloc(WAV_HEADER_BYTES);
    const read = readSync(descriptor, buffer, 0, WAV_HEADER_BYTES, 0);
    return buffer.subarray(0, read);
  } catch {
    return null;
  } finally {
    if (descriptor !== null) {
      try {
        closeSync(descriptor);
      } catch {
        // Дескриптор уже закрыт: ошибка закрытия не влияет на результат.
      }
    }
  }
}
