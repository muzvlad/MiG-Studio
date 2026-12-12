/**
 * Сборка эпизода из готовых кадров через FFmpeg (Stage 17).
 *
 * Worker получает иммутабельный снимок сборки и соединяет уже отрендеренные
 * MP4 сцен в один файл: обычная склейка делается фильтром `concat`, переход —
 * `xfade` (видео) и `acrossfade` (звук). Аудиодорожки эпизода добавляются
 * задержкой, громкостью и общей сводкой.
 *
 * Монтаж ничего не рисует: кадр сцены собирает `render_scene`. Два набора
 * кода сборки кадра означали бы рассинхрон между ними.
 *
 * Границы безопасности соблюдаются дважды: worker проверяет, что каждый путь
 * лежит внутри storage root, а backend проверяет попадание ключевых объектов
 * в safe area профиля до постановки задачи (ADR-043, ADR-048).
 */
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, renameSync, statSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';

import type { EpisodeAssemblySnapshot } from '@mig-studio/contracts';
import { findFfmpeg, findFfprobe } from '@mig-studio/media-core';

/** Ошибка сборки эпизода с машинным кодом. */
export class AssemblyFailure extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'AssemblyFailure';
    this.code = code;
  }
}

/** Результат сборки эпизода. */
export interface AssembleEpisodeResult {
  /** Готовые файлы: имя внутри temp-каталога попытки и абсолютный путь. */
  readonly files: readonly {
    readonly fileName: string;
    readonly absolutePath: string;
  }[];
}

/** Параметры сборки эпизода. */
export interface AssembleEpisodeOptions {
  readonly snapshot: EpisodeAssemblySnapshot;
  /** Абсолютный путь temp-каталога попытки: единственный write target. */
  readonly attemptTempPath: string;
  /** Корень storage: все пути кадров должны лежать внутри него. */
  readonly storageRoot: string;
  /** Признак отмены: проверяется до и после сборки. */
  readonly isCancelled: () => boolean;
}

/** Имена файлов результата. */
export const EPISODE_MASTER_FILE_NAME = 'episode-master.mp4';
export const EPISODE_ADAPTED_FILE_NAME = 'episode-adapted.mp4';
export const EPISODE_PREVIEW_FILE_NAME = 'episode-preview.mp4';

/** Таймаут сборки эпизода, миллисекунды. */
const ASSEMBLY_TIMEOUT_MS = 60 * 60 * 1000;

/** Допуск при проверке длительности готового файла, миллисекунды. */
const DURATION_TOLERANCE_MS = 1500;

/**
 * Соответствие типов перехода фильтрам FFmpeg.
 *
 * Тип `cut` отсутствует: обычная склейка — это отсутствие перехода, а не
 * отдельный фильтр.
 */
const TRANSITION_FILTERS: Readonly<Record<string, string>> = {
  dissolve: 'fade',
  fade_to_black: 'fadeblack',
  wipe_left: 'wipeleft',
  wipe_right: 'wiperight',
};

/**
 * Собирает эпизод.
 *
 * Возвращает список готовых файлов: master, вертикальный выход и превью.
 * Отказ инструмента — ошибка с кодом `RENDER_ENGINE_UNAVAILABLE` или
 * `ASSEMBLY_FAILED`: пустой или обрезанный файл результатом не считается.
 */
export async function assembleEpisode(
  options: AssembleEpisodeOptions,
): Promise<AssembleEpisodeResult> {
  const ffmpeg = findFfmpeg();
  if (ffmpeg === null) {
    throw new AssemblyFailure(
      'RENDER_ENGINE_UNAVAILABLE',
      'FFmpeg не найден: установите его в каталог tools или задайте MIG_FFMPEG_PATH.',
    );
  }

  const snapshot = options.snapshot;
  assertPathsAreInsideStorage(snapshot, options.storageRoot);

  if (options.isCancelled()) {
    throw new AssemblyFailure('CANCELLED', 'Сборка эпизода отменена до запуска FFmpeg.');
  }

  const ffprobe = findFfprobe();
  const durations = await probeShotDurations(snapshot, ffprobe?.path ?? null);

  const masterPath = resolve(options.attemptTempPath, EPISODE_MASTER_FILE_NAME);
  const masterPartial = resolve(options.attemptTempPath, 'episode-master.partial.mp4');
  await runFfmpeg(ffmpeg.path, buildMasterPlan(snapshot, durations, masterPartial));
  assertRenderedFileIsValid(masterPartial, {
    width: snapshot.width,
    height: snapshot.height,
    fps: snapshot.fps,
    durationMs: snapshot.totalDurationMs,
  }, ffprobe?.path ?? null);
  renameSync(masterPartial, masterPath);

  const files: { fileName: string; absolutePath: string }[] = [
    { fileName: EPISODE_MASTER_FILE_NAME, absolutePath: masterPath },
  ];

  if (snapshot.adapted !== null) {
    const adaptedPath = resolve(options.attemptTempPath, EPISODE_ADAPTED_FILE_NAME);
    const adaptedPartial = resolve(options.attemptTempPath, 'episode-adapted.partial.mp4');
    await runFfmpeg(
      ffmpeg.path,
      buildAdaptPlan(snapshot, masterPath, adaptedPartial),
    );
    assertRenderedFileIsValid(
      adaptedPartial,
      {
        width: snapshot.adapted.width,
        height: snapshot.adapted.height,
        fps: snapshot.fps,
        durationMs: snapshot.totalDurationMs,
      },
      ffprobe?.path ?? null,
    );
    renameSync(adaptedPartial, adaptedPath);
    files.push({ fileName: EPISODE_ADAPTED_FILE_NAME, absolutePath: adaptedPath });
  }

  if (snapshot.preview !== null) {
    const previewPath = resolve(options.attemptTempPath, EPISODE_PREVIEW_FILE_NAME);
    const previewPartial = resolve(options.attemptTempPath, 'episode-preview.partial.mp4');
    await runFfmpeg(
      ffmpeg.path,
      buildPreviewPlan(snapshot, masterPath, previewPartial),
    );
    assertRenderedFileIsValid(
      previewPartial,
      {
        width: snapshot.preview.width,
        height: snapshot.preview.height,
        fps: snapshot.fps,
        durationMs: snapshot.totalDurationMs,
      },
      ffprobe?.path ?? null,
    );
    renameSync(previewPartial, previewPath);
    files.push({ fileName: EPISODE_PREVIEW_FILE_NAME, absolutePath: previewPath });
  }

  if (options.isCancelled()) {
    throw new AssemblyFailure('CANCELLED', 'Сборка эпизода отменена.');
  }

  return { files };
}

/** План запуска FFmpeg. */
export interface FfmpegPlan {
  readonly args: readonly string[];
}

/**
 * Строит план сборки master-файла.
 *
 * Кадры нормализуются по timebase и PTS: без этого смешивание `concat` и
 * `xfade` падает на несовпадении timebase входов.
 */
export function buildMasterPlan(
  snapshot: EpisodeAssemblySnapshot,
  durations: readonly number[],
  outputPath: string,
): FfmpegPlan {
  const args: string[] = ['-y', '-hide_banner', '-loglevel', 'error'];

  for (const shot of snapshot.shots) {
    args.push('-i', shot.sourcePath);
  }
  const trackInputStart = snapshot.shots.length;
  for (const track of snapshot.audioTracks) {
    args.push('-i', track.sourcePath);
  }

  const filters: string[] = [];
  let videoLabel = '';
  let audioLabel = '';
  let accumulatedMs = 0;

  snapshot.shots.forEach((shot, index) => {
    const durationMs = durations[index] ?? shot.durationMs;
    const videoLabelIn = `v${index}`;
    const audioLabelIn = `a${index}`;
    filters.push(
      `[${index}:v]settb=AVTB,setpts=PTS-STARTPTS,format=yuv420p[${videoLabelIn}]`,
      `[${index}:a]asetpts=N/SR/TB[${audioLabelIn}]`,
    );

    if (index === 0) {
      videoLabel = videoLabelIn;
      audioLabel = audioLabelIn;
      accumulatedMs = durationMs;
      return;
    }

    const previousDurationMs = durations[index - 1] ?? snapshot.shots[index - 1]?.durationMs ?? 0;
    // Переход хранится у кадра, **после** которого он идёт: стык между
    // предыдущим и текущим кадром задаёт переход предыдущего.
    const transition = snapshot.shots[index - 1]?.transition ?? null;
    const transitionMs =
      transition === null
        ? 0
        : Math.max(
            0,
            Math.min(
              transition.durationMs,
              previousDurationMs,
              durationMs,
            ),
          );

    const videoLabelOut = `vx${index}`;
    const audioLabelOut = `ax${index}`;

    if (transitionMs > 0 && transition !== null) {
      const filter = TRANSITION_FILTERS[transition.type] ?? 'fade';
      const offsetSeconds = Math.max(0, (accumulatedMs - transitionMs) / 1000);
      filters.push(
        `[${videoLabel}][${videoLabelIn}]xfade=transition=${filter}:` +
          `duration=${(transitionMs / 1000).toFixed(3)}:offset=${offsetSeconds.toFixed(3)}[${videoLabelOut}]`,
      );
      filters.push(
        `[${audioLabel}][${audioLabelIn}]acrossfade=d=${(transitionMs / 1000).toFixed(3)}:` +
          `c1=tri:c2=tri[${audioLabelOut}]`,
      );
      accumulatedMs = accumulatedMs + durationMs - transitionMs;
    } else {
      filters.push(`[${videoLabel}][${videoLabelIn}]concat=n=2:v=1:a=0[${videoLabelOut}]`);
      filters.push(`[${audioLabel}][${audioLabelIn}]concat=n=2:v=0:a=1[${audioLabelOut}]`);
      accumulatedMs = accumulatedMs + durationMs;
    }

    videoLabel = videoLabelOut;
    audioLabel = audioLabelOut;
  });

  const totalSeconds = Math.max(0.001, accumulatedMs / 1000);

  // Формат звука приводится к общему виду: кадры и дорожки могут быть
  // записаны с разной частотой дискретизации, а сводка требует одного формата.
  filters.push(
    `[${audioLabel}]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo[ascene]`,
  );
  audioLabel = 'ascene';

  if (snapshot.audioTracks.length > 0) {
    const labels: string[] = [`[${audioLabel}]`];
    snapshot.audioTracks.forEach((track, index) => {
      const inputIndex = trackInputStart + index;
      const label = `tr${index}`;
      filters.push(
        `[${inputIndex}:a]aformat=sample_fmts=fltp:sample_rates=48000:channel_layouts=stereo,` +
          `adelay=${Math.max(0, Math.round(track.startMs))}:all=1,` +
          `volume=${track.volume.toFixed(3)},apad,atrim=0:${totalSeconds.toFixed(3)},` +
          `asetpts=N/SR/TB[${label}]`,
      );
      labels.push(`[${label}]`);
    });
    filters.push(
      `${labels.join('')}amix=inputs=${labels.length}:duration=first:normalize=0,` +
        `alimiter=limit=0.95[amixout]`,
    );
    audioLabel = 'amixout';
  }

  args.push('-filter_complex', filters.join(';'));
  args.push('-map', `[${videoLabel}]`, '-map', `[${audioLabel}]`);
  args.push('-t', totalSeconds.toFixed(3));
  args.push('-r', String(snapshot.fps));
  args.push('-c:v', 'libx264');
  args.push('-preset', 'veryfast');
  args.push('-crf', '20');
  args.push('-pix_fmt', 'yuv420p');
  args.push('-c:a', 'aac');
  args.push('-b:a', '192k');
  args.push('-ar', '48000');
  args.push('-ac', '2');
  args.push('-movflags', '+faststart');
  args.push(outputPath);

  return { args };
}

/** Строит план вертикального выхода: перекадрирование собранного master. */
export function buildAdaptPlan(
  snapshot: EpisodeAssemblySnapshot,
  masterPath: string,
  outputPath: string,
): FfmpegPlan {
  const adapted = snapshot.adapted;
  if (adapted === null) {
    throw new AssemblyFailure('ASSEMBLY_FAILED', 'Вертикальный выход не задан снимком.');
  }

  const width = adapted.width;
  const height = adapted.height;
  let filter: string;

  if (adapted.policy === 'letterbox') {
    filter =
      `scale=${width}:${height}:force_original_aspect_ratio=decrease,` +
      `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=black`;
  } else if (adapted.policy === 'fit_center_safe_area') {
    const safeArea = adapted.safeArea;
    const safeWidth =
      safeArea === null
        ? width
        : Math.max(16, Math.round(width * (1 - safeArea.left - safeArea.right)));
    const safeHeight =
      safeArea === null
        ? height
        : Math.max(16, Math.round(height * (1 - safeArea.top - safeArea.bottom)));
    filter =
      `scale=${safeWidth}:${safeHeight}:force_original_aspect_ratio=decrease,` +
      `pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=black`;
  } else {
    filter = `scale=${width}:${height}:force_original_aspect_ratio=increase,crop=${width}:${height}`;
  }

  const args = [
    '-y',
    '-hide_banner',
    '-loglevel',
    'error',
    '-i',
    masterPath,
    '-vf',
    filter,
    '-map',
    '0:v',
    '-map',
    '0:a',
    '-t',
    (snapshot.totalDurationMs / 1000).toFixed(3),
    '-r',
    String(snapshot.fps),
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    '20',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-b:a',
    '192k',
    '-ar',
    '48000',
    '-ac',
    '2',
    '-movflags',
    '+faststart',
    outputPath,
  ];

  return { args };
}

/** Строит план превью: уменьшенная копия master-файла. */
export function buildPreviewPlan(
  snapshot: EpisodeAssemblySnapshot,
  masterPath: string,
  outputPath: string,
): FfmpegPlan {
  const preview = snapshot.preview;
  if (preview === null) {
    throw new AssemblyFailure('ASSEMBLY_FAILED', 'Превью не задано снимком.');
  }

  const args = [
    '-y',
    '-hide_banner',
    '-loglevel',
    'error',
    '-i',
    masterPath,
    '-vf',
    `scale=${preview.width}:${preview.height}:force_original_aspect_ratio=decrease,` +
      `pad=${preview.width}:${preview.height}:(ow-iw)/2:(oh-ih)/2:color=black`,
    '-map',
    '0:v',
    '-map',
    '0:a',
    '-t',
    (snapshot.totalDurationMs / 1000).toFixed(3),
    '-r',
    String(snapshot.fps),
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    '22',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-b:a',
    '128k',
    '-ar',
    '48000',
    '-ac',
    '2',
    '-movflags',
    '+faststart',
    outputPath,
  ];

  return { args };
}

/**
 * Проверяет собранный файл.
 *
 * Проверяется то, что обещает результат: разрешение, частота кадров, наличие
 * аудиопотока и длительность. Если `ffprobe` недоступен, остаётся проверка
 * размера файла.
 */
export function assertRenderedFileIsValid(
  path: string,
  expected: {
    readonly width: number;
    readonly height: number;
    readonly fps: number;
    readonly durationMs: number;
  },
  ffprobePath: string | null,
): void {
  const size = statSync(path).size;
  if (size === 0) {
    throw new AssemblyFailure('ASSEMBLY_FAILED', 'Собранный файл пуст.');
  }

  if (ffprobePath === null) {
    return;
  }

  const report = runFfprobe(ffprobePath, path);
  const streams = report['streams'];
  if (!Array.isArray(streams)) {
    throw new AssemblyFailure('ASSEMBLY_FAILED', 'ffprobe не вернул список потоков.');
  }

  const video = streams.find(
    (stream) => isRecord(stream) && stream['codec_type'] === 'video',
  );
  if (!isRecord(video)) {
    throw new AssemblyFailure('ASSEMBLY_FAILED', 'В собранном файле нет видеопотока.');
  }
  if (video['width'] !== expected.width || video['height'] !== expected.height) {
    throw new AssemblyFailure(
      'ASSEMBLY_FAILED',
      `Разрешение собранного файла ${String(video['width'])}×${String(video['height'])} ` +
        `не совпадает с планом ${expected.width}×${expected.height}.`,
    );
  }

  const fps = readFrameRate(video['avg_frame_rate']);
  if (fps !== null && Math.abs(fps - expected.fps) > 0.5) {
    throw new AssemblyFailure(
      'ASSEMBLY_FAILED',
      `Частота кадров собранного файла ${fps} не совпадает с планом ${expected.fps}.`,
    );
  }

  const audio = streams.find(
    (stream) => isRecord(stream) && stream['codec_type'] === 'audio',
  );
  if (!isRecord(audio)) {
    throw new AssemblyFailure('ASSEMBLY_FAILED', 'В собранном файле нет аудиопотока.');
  }

  const durationMs = readDurationMs(report);
  if (durationMs !== null && Math.abs(durationMs - expected.durationMs) > DURATION_TOLERANCE_MS) {
    throw new AssemblyFailure(
      'ASSEMBLY_FAILED',
      `Длительность собранного файла ${durationMs} мс отличается от плана ${expected.durationMs} мс.`,
    );
  }
}

/** Проверяет, что пути кадров лежат внутри storage root. */
export function assertPathsAreInsideStorage(
  snapshot: EpisodeAssemblySnapshot,
  storageRoot: string,
): void {
  const root = resolve(storageRoot);
  const prefix = root.endsWith(sep) ? root : `${root}${sep}`;

  const paths = [
    ...snapshot.shots.map((shot) => shot.sourcePath),
    ...snapshot.audioTracks.map((track) => track.sourcePath),
  ];

  for (const path of paths) {
    if (!isAbsolute(path)) {
      throw new AssemblyFailure('ASSEMBLY_FAILED', 'Путь кадра должен быть абсолютным.');
    }
    const absolute = resolve(path);
    if (!absolute.startsWith(prefix)) {
      throw new AssemblyFailure(
        'ASSEMBLY_FAILED',
        `Кадр находится за пределами хранилища: ${relative(root, absolute)}`,
      );
    }
    if (!existsSync(absolute)) {
      throw new AssemblyFailure('ASSEMBLY_FAILED', 'Файл кадра не найден.');
    }
  }
}

/** Измеряет длительность готовых кадров сцены. */
async function probeShotDurations(
  snapshot: EpisodeAssemblySnapshot,
  ffprobePath: string | null,
): Promise<number[]> {
  if (ffprobePath === null) {
    return snapshot.shots.map((shot) => shot.durationMs);
  }

  const durations: number[] = [];
  for (const shot of snapshot.shots) {
    const report = runFfprobe(ffprobePath, shot.sourcePath);
    const durationMs = readDurationMs(report);
    durations.push(durationMs === null || durationMs <= 0 ? shot.durationMs : durationMs);
  }
  return durations;
}

/** Запускает ffprobe и разбирает его JSON-отчёт. */
function runFfprobe(command: string, path: string): Record<string, unknown> {
  const result = spawnSync(
    command,
    ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', path],
    {
      encoding: 'utf8',
      windowsHide: true,
      shell: false,
      timeout: 60_000,
    },
  );

  if (result.status !== 0) {
    throw new AssemblyFailure(
      'ASSEMBLY_FAILED',
      `ffprobe не смог проверить собранный файл: ${String(result.stderr).trim().slice(-300)}`,
    );
  }

  try {
    const parsed = JSON.parse(result.stdout) as unknown;
    if (!isRecord(parsed)) {
      throw new Error('не объект');
    }
    return parsed;
  } catch {
    throw new AssemblyFailure('ASSEMBLY_FAILED', 'ffprobe вернул нечитаемый отчёт.');
  }
}

/** Читает длительность файла из отчёта ffprobe, миллисекунды. */
function readDurationMs(report: Record<string, unknown>): number | null {
  const format = report['format'];
  if (!isRecord(format)) {
    return null;
  }
  const duration = format['duration'];
  if (typeof duration !== 'string' && typeof duration !== 'number') {
    return null;
  }
  const seconds = Number.parseFloat(String(duration));
  return Number.isFinite(seconds) ? Math.round(seconds * 1000) : null;
}

/** Читает частоту кадров из отчёта ffprobe. */
function readFrameRate(value: unknown): number | null {
  if (typeof value !== 'string') {
    return null;
  }
  const [numerator, denominator] = value.split('/');
  const top = Number.parseFloat(numerator ?? '');
  const bottom = Number.parseFloat(denominator ?? '1');
  if (!Number.isFinite(top) || !Number.isFinite(bottom) || bottom === 0) {
    return null;
  }
  return top / bottom;
}

/** Проверяет, что значение — объект. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Результат запуска FFmpeg. */
interface FfmpegResult {
  readonly code: number;
  readonly stderr: string;
}

/** Запускает FFmpeg и ждёт завершения. */
async function runFfmpeg(command: string, plan: FfmpegPlan): Promise<void> {
  const result = await new Promise<FfmpegResult>((resolvePromise, reject) => {
    const child = spawn(command, [...plan.args], {
      shell: false,
      windowsHide: true,
      stdio: ['ignore', 'ignore', 'pipe'],
    });

    let stderr = '';
    let settled = false;

    const timer = setTimeout(() => {
      if (settled) {
        return;
      }
      settled = true;
      child.kill();
      reject(new AssemblyFailure('ASSEMBLY_FAILED', 'FFmpeg не завершился вовремя.'));
    }, ASSEMBLY_TIMEOUT_MS);

    child.stderr?.on('data', (chunk) => {
      stderr += String(chunk);
      if (stderr.length > 16_384) {
        stderr = stderr.slice(-8_192);
      }
    });

    child.on('error', (error) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      reject(
        new AssemblyFailure(
          'RENDER_ENGINE_UNAVAILABLE',
          `Не удалось запустить FFmpeg: ${String(error)}`,
        ),
      );
    });

    child.on('close', (code) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      resolvePromise({ code: code ?? -1, stderr });
    });
  });

  if (result.code !== 0) {
    throw new AssemblyFailure(
      'ASSEMBLY_FAILED',
      `FFmpeg завершился с кодом ${result.code}: ${result.stderr.trim().slice(-500)}`,
    );
  }
}
