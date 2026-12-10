/**
 * Сборка кадра сцены через FFmpeg (Stage 12).
 *
 * Worker получает иммутабельный снимок композиции и собирает настоящий MP4:
 * фон и слои накладываются выражениями по времени, поэтому шаблоны анимации
 * (`idle`, `talking`, жесты) дают реальное движение, а реплики сводятся в одну
 * аудиодорожку с задержкой по таймингу.
 *
 * Никакой нейросетевой генерации кадров нет: кадр собирается из изображений,
 * которые владелец студии загрузил в Asset Manager.
 *
 * Границы безопасности соблюдаются дважды: worker проверяет, что каждый путь
 * лежит внутри storage root, а backend проверяет попадание ключевых объектов
 * в safe area профиля до публикации результата (ADR-043, ADR-044).
 */
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync, renameSync, statSync } from 'node:fs';
import { isAbsolute, relative, resolve, sep } from 'node:path';

import type { SceneRenderSnapshot } from '@mig-studio/contracts';
import { findFfmpeg, findFfprobe } from '@mig-studio/media-core';

/** Ошибка сборки кадра с машинным кодом. */
export class RenderFailure extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'RenderFailure';
    this.code = code;
  }
}

/** Результат сборки кадра. */
export interface RenderSceneResult {
  /** Имя файла результата внутри temp-каталога попытки. */
  readonly fileName: string;
  /** Абсолютный путь файла результата. */
  readonly absolutePath: string;
}

/** Параметры сборки кадра. */
export interface RenderSceneOptions {
  readonly snapshot: SceneRenderSnapshot;
  /** Абсолютный путь temp-каталога попытки: единственный write target. */
  readonly attemptTempPath: string;
  /** Корень storage: все пути материалов должны лежать внутри него. */
  readonly storageRoot: string;
  /** Признак отмены: проверяется до и после сборки. */
  readonly isCancelled: () => boolean;
}

/** Имя файла результата. */
export const SCENE_VIDEO_FILE_NAME = 'scene.mp4';

/**
 * Имя промежуточного файла сборки.
 *
 * FFmpeg пишет в `.partial`-файл: имя `scene.mp4` появляется только после
 * проверки готового файла, поэтому оборванный кадр никогда не выдаётся за
 * результат.
 */
const SCENE_PARTIAL_FILE_NAME = 'scene.partial.mp4';

/** Таймаут сборки кадра, миллисекунды. */
const RENDER_TIMEOUT_MS = 30 * 60 * 1000;

/** Допуск при проверке длительности готового файла, миллисекунды. */
const DURATION_TOLERANCE_MS = 750;

/**
 * Активный процесс FFmpeg.
 *
 * Ссылка нужна для гарантированной остановки: при отмене задачи worker
 * завершается, а оставшийся `ffmpeg.exe` продолжал бы занимать процессор.
 */
let activeFfmpeg: ChildProcess | null = null;

/** Останавливает активный процесс FFmpeg, если он запущен. */
export function terminateActiveRender(): void {
  const child = activeFfmpeg;
  activeFfmpeg = null;
  if (child !== null && child.exitCode === null && child.signalCode === null) {
    child.kill();
  }
}

/**
 * Собирает кадр сцены.
 *
 * Возвращает путь к готовому MP4. Отказ инструмента — ошибка с кодом
 * `RENDER_ENGINE_UNAVAILABLE` или `RENDER_SCENE_FAILED`: пустой или обрезанный
 * файл результатом не считается.
 */
export async function renderScene(options: RenderSceneOptions): Promise<RenderSceneResult> {
  const ffmpeg = findFfmpeg();
  if (ffmpeg === null) {
    throw new RenderFailure(
      'RENDER_ENGINE_UNAVAILABLE',
      'FFmpeg не найден: установите его в каталог tools или задайте MIG_FFMPEG_PATH.',
    );
  }

  const snapshot = options.snapshot;
  assertPathsAreInsideStorage(snapshot, options.storageRoot);

  const absolutePath = resolve(options.attemptTempPath, SCENE_VIDEO_FILE_NAME);
  const partialPath = resolve(options.attemptTempPath, SCENE_PARTIAL_FILE_NAME);
  const plan = buildFfmpegPlan(snapshot, partialPath);

  if (options.isCancelled()) {
    throw new RenderFailure('CANCELLED', 'Сборка кадра отменена до запуска FFmpeg.');
  }

  const result = await runFfmpeg(ffmpeg.path, plan.args);

  if (options.isCancelled()) {
    throw new RenderFailure('CANCELLED', 'Сборка кадра отменена.');
  }

  if (result.code !== 0) {
    throw new RenderFailure(
      'RENDER_SCENE_FAILED',
      `FFmpeg завершился с кодом ${result.code}: ${result.stderr.trim().slice(-500)}`,
    );
  }

  if (!existsSync(partialPath)) {
    throw new RenderFailure('RENDER_SCENE_FAILED', 'FFmpeg не создал файл результата.');
  }

  // Готовый файл проверяется до переименования: оборванный или пустой кадр
  // результатом не считается.
  assertRenderedFileIsValid(partialPath, snapshot);

  renameSync(partialPath, absolutePath);

  return { fileName: SCENE_VIDEO_FILE_NAME, absolutePath };
}

/**
 * Проверяет собранный файл.
 *
 * Проверяется то, что обещает результат: разрешение кадра, кодеки и
 * длительность. Если `ffprobe` недоступен, остаётся проверка размера файла:
 * подтвердить содержимое без инструмента нельзя, но и пропускать пустой файл
 * нельзя.
 */
export function assertRenderedFileIsValid(path: string, snapshot: SceneRenderSnapshot): void {
  const size = statSync(path).size;
  if (size === 0) {
    throw new RenderFailure('RENDER_SCENE_FAILED', 'Собранный файл пуст.');
  }

  const ffprobe = findFfprobe();
  if (ffprobe === null) {
    return;
  }

  const report = runFfprobe(ffprobe.path, path);
  const streams = report['streams'];
  if (!Array.isArray(streams)) {
    throw new RenderFailure('RENDER_SCENE_FAILED', 'ffprobe не вернул список потоков.');
  }

  const video = streams.find(
    (stream) => isRecord(stream) && stream['codec_type'] === 'video',
  );
  if (!isRecord(video)) {
    throw new RenderFailure('RENDER_SCENE_FAILED', 'В собранном файле нет видеопотока.');
  }
  if (video['width'] !== snapshot.width || video['height'] !== snapshot.height) {
    throw new RenderFailure(
      'RENDER_SCENE_FAILED',
      `Разрешение собранного кадра ${String(video['width'])}×${String(video['height'])} не совпадает с планом ${snapshot.width}×${snapshot.height}.`,
    );
  }

  const audio = streams.find(
    (stream) => isRecord(stream) && stream['codec_type'] === 'audio',
  );
  if (!isRecord(audio)) {
    throw new RenderFailure('RENDER_SCENE_FAILED', 'В собранном файле нет аудиопотока.');
  }

  const durationMs = readDurationMs(report);
  if (durationMs !== null && Math.abs(durationMs - snapshot.durationMs) > DURATION_TOLERANCE_MS) {
    throw new RenderFailure(
      'RENDER_SCENE_FAILED',
      `Длительность собранного кадра ${durationMs} мс отличается от плана ${snapshot.durationMs} мс.`,
    );
  }
}

/** Запускает ffprobe и разбирает его JSON-отчёт. */
function runFfprobe(command: string, path: string): Record<string, unknown> {
  const result = spawnSync(command, [
    '-v',
    'error',
    '-print_format',
    'json',
    '-show_format',
    '-show_streams',
    path,
  ], {
    encoding: 'utf8',
    windowsHide: true,
    shell: false,
    timeout: 60_000,
  });

  if (result.status !== 0) {
    throw new RenderFailure(
      'RENDER_SCENE_FAILED',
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
    throw new RenderFailure('RENDER_SCENE_FAILED', 'ffprobe вернул нечитаемый отчёт.');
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

/** Проверяет, что значение — объект. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** План запуска FFmpeg. */
export interface FfmpegPlan {
  readonly args: readonly string[];
  /** Ожидаемая длительность сборки, для оценки прогресса. */
  readonly progress: { readonly totalMs: number };
}

/**
 * Строит командную строку FFmpeg.
 *
 * Фильтры идут в одном графе: база (фон или цвет), подготовленные слои и
 * цепочка `overlay` с выражениями позиции по времени. Звук собирается из
 * `adelay` + `amix`: реплики начинаются в своих таймингах и смешиваются в одну
 * дорожку.
 */
export function buildFfmpegPlan(snapshot: SceneRenderSnapshot, outputPath: string): FfmpegPlan {
  const { width, height, fps, durationMs } = snapshot;
  const durationSeconds = durationMs / 1000;

  const background = snapshot.layers.find((layer) => layer.kind === 'background');
  const foreground = snapshot.layers.filter((layer) => layer.kind !== 'background');

  const args: string[] = ['-y', '-hide_banner', '-loglevel', 'error'];

  // Номер входа FFmpeg считается по количеству `-i`, а не по длине массива
  // аргументов: в массиве лежат и флаги (`-loop`, `-f`, путь), и они не
  // увеличивают номер входа.
  let inputCount = 0;

  // База кадра: фон или сплошной цвет.
  if (background === undefined) {
    args.push('-f', 'lavfi', '-i', `color=c=${snapshot.backgroundColor}:s=${width}x${height}:r=${fps}`);
  } else {
    args.push('-loop', '1', '-i', background.sourcePath);
  }
  inputCount += 1;

  const layerInputIndexes: number[] = [];
  for (const layer of foreground) {
    args.push('-loop', '1', '-i', layer.sourcePath);
    layerInputIndexes.push(inputCount);
    inputCount += 1;
  }

  const dialogueInputIndexes: number[] = [];
  for (const line of snapshot.dialogue) {
    args.push('-i', line.sourcePath);
    dialogueInputIndexes.push(inputCount);
    inputCount += 1;
  }

  let audioInputIndex: number | null = null;
  if (dialogueInputIndexes.length === 0) {
    args.push('-f', 'lavfi', '-i', `anullsrc=channel_layout=stereo:sample_rate=48000`);
    audioInputIndex = inputCount;
    inputCount += 1;
  }

  const filters: string[] = [];

  // База: вписывается в кадр с сохранением пропорций и обрезкой лишнего.
  filters.push(
    `[0:v]scale=${width}:${height}:force_original_aspect_ratio=increase,` +
      `crop=${width}:${height},setsar=1,fps=${fps}[base]`,
  );

  // Слои: масштаб по высоте кадра, альфа-канал сохраняется, частота кадров
  // совпадает с базой — иначе наложение «дёргалось» бы на стыках кадров.
  foreground.forEach((layer, index) => {
    const layerHeight = Math.max(2, Math.round(layer.scale * height));
    filters.push(
      `[${layerInputIndexes[index]}:v]scale=-2:${layerHeight},format=rgba,fps=${fps}[ov${index}]`,
    );
  });

  // Наложение слоёв: позиция вычисляется по времени, окно показа ограничено.
  let current = 'base';
  foreground.forEach((layer, index) => {
    const next = `v${index}`;
    const position = buildOverlayPosition(layer);
    const endSeconds =
      layer.endMs === null ? durationSeconds : Math.min(durationSeconds, layer.endMs / 1000);
    filters.push(
      `[${current}][ov${index}]overlay=x='${position.x}':y='${position.y}':` +
        `enable='between(t,${layer.startMs / 1000},${endSeconds})'[${next}]`,
    );
    current = next;
  });

  // Аудио: задержка по таймингу реплики и смешивание в одну дорожку.
  if (dialogueInputIndexes.length === 0 && audioInputIndex !== null) {
    filters.push(
      `[${audioInputIndex}:a]atrim=0:${durationSeconds},asetpts=N/SR/TB[aout]`,
    );
  } else {
    const labels: string[] = [];
    snapshot.dialogue.forEach((line, index) => {
      const inputIndex = dialogueInputIndexes[index] ?? 0;
      const delay = Math.max(0, Math.round(line.startMs));
      filters.push(
        `[${inputIndex}:a]adelay=${delay}:all=1,apad,atrim=0:${durationSeconds},` +
          `asetpts=N/SR/TB[aud${index}]`,
      );
      labels.push(`[aud${index}]`);
    });
    filters.push(
      `${labels.join('')}amix=inputs=${labels.length}:duration=longest:normalize=0[aout]`,
    );
  }

  args.push('-filter_complex', filters.join(';'));
  args.push('-map', `[${current}]`, '-map', '[aout]');
  args.push('-t', durationSeconds.toFixed(3));
  args.push('-r', String(fps));
  args.push('-c:v', 'libx264');
  args.push('-preset', 'veryfast');
  args.push('-crf', '20');
  args.push('-pix_fmt', 'yuv420p');
  args.push('-c:a', 'aac');
  args.push('-b:a', '192k');
  args.push('-ar', '48000');
  args.push('-movflags', '+faststart');
  args.push(outputPath);

  return { args, progress: { totalMs: durationMs } };
}

/**
 * Строит выражения позиции слоя.
 *
 * Выражения вычисляются FFmpeg для каждого кадра, поэтому шаблон анимации
 * даёт настоящее движение: `idle` — медленное дыхание, `talking` — частый
 * кивок, жесты — заметное смещение.
 */
function buildOverlayPosition(layer: {
  readonly positionX: number;
  readonly positionY: number;
  readonly animation: string;
}): { readonly x: string; readonly y: string } {
  const px = layer.positionX.toFixed(6);
  const py = layer.positionY.toFixed(6);
  const baseX = `(W*${px}-overlay_w/2)`;
  const baseY = `(H*${py}-overlay_h/2)`;

  switch (layer.animation) {
    case 'idle':
      return {
        x: `${baseX}+4*sin(t*2*PI/3)`,
        y: `${baseY}+6*sin(t*2*PI/3)`,
      };
    case 'talking':
      return {
        x: `${baseX}+3*sin(t*2*PI/0.7)`,
        y: `${baseY}+7*sin(t*2*PI/0.35)`,
      };
    case 'gesture_wave':
      return {
        x: `${baseX}+45*sin(t*2*PI/0.9)`,
        y: `${baseY}+8*sin(t*2*PI/1.8)`,
      };
    case 'gesture_point':
      return {
        x: `${baseX}+55*sin(t*PI/1.5)`,
        y: `${baseY}-12*sin(t*PI/1.5)`,
      };
    case 'gesture_nod':
      return {
        x: `${baseX}+4*sin(t*2*PI/1.1)`,
        y: `${baseY}+16*sin(t*2*PI/1.1)`,
      };
    case 'static':
    default:
      return { x: baseX, y: baseY };
  }
}

/**
 * Проверяет, что пути материалов лежат внутри storage root.
 *
 * Снимок приходит из базы, но путь в нём — это данные: проверка обязательна,
 * иначе worker читал бы произвольные файлы (ADR-048).
 */
export function assertPathsAreInsideStorage(
  snapshot: SceneRenderSnapshot,
  storageRoot: string,
): void {
  const root = resolve(storageRoot);
  const prefix = root.endsWith(sep) ? root : `${root}${sep}`;

  const paths = [
    ...snapshot.layers.map((layer) => layer.sourcePath),
    ...snapshot.dialogue.map((line) => line.sourcePath),
  ];

  for (const path of paths) {
    if (!isAbsolute(path)) {
      throw new RenderFailure(
        'RENDER_SCENE_FAILED',
        'Путь материала сцены должен быть абсолютным.',
      );
    }
    const absolute = resolve(path);
    if (!absolute.startsWith(prefix)) {
      throw new RenderFailure(
        'RENDER_SCENE_FAILED',
        `Материал сцены находится за пределами хранилища: ${relative(root, absolute)}`,
      );
    }
    if (!existsSync(absolute)) {
      throw new RenderFailure('RENDER_SCENE_FAILED', 'Файл материала сцены не найден.');
    }
  }
}

/** Результат запуска FFmpeg. */
interface FfmpegResult {
  readonly code: number;
  readonly stderr: string;
}

/** Запускает FFmpeg и ждёт завершения. */
async function runFfmpeg(
  command: string,
  args: readonly string[],
): Promise<FfmpegResult> {
  return new Promise<FfmpegResult>((resolvePromise, reject) => {
    const child = spawn(command, [...args], {
      shell: false,
      windowsHide: true,
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    activeFfmpeg = child;

    let stderr = '';
    let settled = false;

    const timer = setTimeout(() => {
      if (settled) {
        return;
      }
      settled = true;
      child.kill();
      reject(new RenderFailure('RENDER_SCENE_FAILED', 'FFmpeg не завершился вовремя.'));
    }, RENDER_TIMEOUT_MS);

    child.stderr.on('data', (chunk) => {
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
      reject(new RenderFailure('RENDER_ENGINE_UNAVAILABLE', `Не удалось запустить FFmpeg: ${String(error)}`));
    });

    child.on('close', (code) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timer);
      if (activeFfmpeg === child) {
        activeFfmpeg = null;
      }
      resolvePromise({ code: code ?? -1, stderr });
    });
  });
}
