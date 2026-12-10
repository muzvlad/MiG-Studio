/**
 * Общие помощники тестов производственного конвейера (Stage 12).
 *
 * Помощники дают тестам настоящие медиафайлы и настоящие инструменты:
 * изображение собирается как валидный PNG, звук — как валидный PCM WAV, а
 * проверка результата выполняется `ffprobe`, а не по записи в базе.
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { repoRoot } from './backend-harness.mjs';

const mediaCoreEntry = join(repoRoot, 'packages', 'media-core', 'dist', 'index.js');

/**
 * Находит локальные инструменты производства.
 *
 * Используется тот же поиск, что и в студии: переменные окружения, каталог
 * `tools/` рядом с корнем workspace, затем `PATH`.
 */
export async function loadMediaTools() {
  const mediaCore = await import(pathToFileURL(mediaCoreEntry).href);
  return {
    ffmpeg: mediaCore.findFfmpeg(),
    ffprobe: mediaCore.findFfprobe(),
  };
}

/** Собирает multipart-тело запроса импорта. */
export function multipartBody(files) {
  const boundary = '----migstudioproduction';
  const chunks = [];

  for (const file of files) {
    chunks.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; ` +
          `filename="${file.name}"\r\nContent-Type: ${file.contentType ?? 'application/octet-stream'}\r\n\r\n`,
        'utf8',
      ),
      Buffer.isBuffer(file.content) ? file.content : Buffer.from(file.content),
      Buffer.from('\r\n', 'utf8'),
    );
  }

  chunks.push(Buffer.from(`--${boundary}--\r\n`, 'utf8'));
  return { body: Buffer.concat(chunks), boundary };
}

/**
 * Собирает настоящий PCM WAV-файл.
 *
 * Это не «звуковой файл-заглушка»: сигнал синтезируется как сумма синусов,
 * файл имеет корректный заголовок RIFF/WAVE, и его читает любой аудиодекодер.
 */
export function createWav({ seconds = 1.5, sampleRate = 22_050, frequency = 440 } = {}) {
  const samples = Math.round(seconds * sampleRate);
  const dataSize = samples * 2;
  const buffer = Buffer.alloc(44 + dataSize);

  buffer.write('RIFF', 0, 'ascii');
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8, 'ascii');
  buffer.write('fmt ', 12, 'ascii');
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20); // PCM
  buffer.writeUInt16LE(1, 22); // моно
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36, 'ascii');
  buffer.writeUInt32LE(dataSize, 40);

  for (let index = 0; index < samples; index += 1) {
    const t = index / sampleRate;
    // Мягкая огибающая: сигнал начинается и заканчивается без щелчка.
    const envelope = Math.min(1, t * 8, (seconds - t) * 8);
    const value = Math.sin(2 * Math.PI * frequency * t) * 0.35 * envelope;
    buffer.writeInt16LE(Math.round(value * 32_767), 44 + index * 2);
  }

  return buffer;
}

/** Запускает ffprobe и возвращает разобранный отчёт. */
export function probeMedia(ffprobePath, filePath) {
  const result = spawnSync(
    ffprobePath,
    [
      '-v',
      'error',
      '-print_format',
      'json',
      '-show_format',
      '-show_streams',
      filePath,
    ],
    { encoding: 'utf8', windowsHide: true, shell: false },
  );
  assert.equal(result.status, 0, `ffprobe завершился с ошибкой: ${result.stderr}`);
  return JSON.parse(result.stdout);
}

/** Возвращает видеопоток отчёта ffprobe. */
export function videoStream(report) {
  const stream = report.streams.find((item) => item.codec_type === 'video');
  assert.ok(stream !== undefined, 'в результате нет видеопотока');
  return stream;
}

/** Возвращает аудиопоток отчёта ffprobe. */
export function audioStream(report) {
  const stream = report.streams.find((item) => item.codec_type === 'audio');
  assert.ok(stream !== undefined, 'в результате нет аудиопотока');
  return stream;
}

/**
 * Извлекает кадр в заданный момент времени.
 *
 * Кадры сравниваются по SHA-256: одинаковые хеши означают, что анимация не
 * двигалась, разные — что шаблон анимации действительно применяется.
 */
export function extractFrame(ffmpegPath, filePath, atSeconds, outputPath) {
  const result = spawnSync(
    ffmpegPath,
    ['-y', '-hide_banner', '-loglevel', 'error', '-ss', String(atSeconds), '-i', filePath, '-frames:v', '1', outputPath],
    { encoding: 'utf8', windowsHide: true, shell: false },
  );
  assert.equal(result.status, 0, `ffmpeg не извлёк кадр: ${result.stderr}`);
  return outputPath;
}

/** Возвращает SHA-256 файла. */
export function sha256File(path) {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}
