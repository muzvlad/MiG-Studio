/**
 * Сборка кадра сцены через FFmpeg (Stage 12, синтез слоёв — Stage 15).
 *
 * Worker получает иммутабельный снимок композиции и собирает настоящий MP4.
 * Слои, персонаж из частей и движение собирает сам worker: кадр
 * декодируется в raw RGBA, складывается в буфер и передаётся FFmpeg через
 * stdin. FFmpeg кодирует готовые кадры и сводит реплики в одну аудиодорожку с
 * задержкой по таймингу.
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
import { assertNoFollow, findFfmpeg, findFfprobe } from '@mig-studio/media-core';

import { composeFrame, prepareSceneLayers } from './scene-compositor.js';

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

  if (options.isCancelled()) {
    throw new RenderFailure('CANCELLED', 'Сборка кадра отменена до запуска FFmpeg.');
  }

  // Материалы декодируются один раз: кадры собираются из готовых пикселей.
  const ffprobe = findFfprobe();
  const layers = await prepareSceneLayers(snapshot, {
    ffmpegPath: ffmpeg.path,
    ffprobePath: ffprobe?.path ?? null,
  });

  const plan = buildFfmpegPlan(snapshot, partialPath);

  const result = await runFfmpeg(ffmpeg.path, plan.args, async (writeFrame) => {
    const frameCount = Math.max(1, Math.round((snapshot.durationMs / 1000) * snapshot.fps));

    for (let index = 0; index < frameCount; index += 1) {
      if (options.isCancelled()) {
        throw new RenderFailure('CANCELLED', 'Сборка кадра отменена.');
      }

      const timeMs = (index * 1000) / snapshot.fps;
      const frame = composeFrame(snapshot, layers, timeMs);
      await writeFrame(frame.data);
    }
  });

  if (options.isCancelled()) {
    throw new RenderFailure('CANCELLED', 'Сборка кадра отменена.');
  }

  if (result.code !== 0) {
    throw new RenderFailure(
      'RENDER_SCENE_FAILED',
      `FFmpeg завершился с кодом ${result.code}.`,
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
  assertNoFollow(path);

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
      'ffprobe не смог проверить собранный файл.',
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
 * Видео принимается через stdin: worker сам складывает кадр и отдаёт готовые
 * пиксели. Звук собирается из `adelay` + `amix`: реплики начинаются в своих
 * таймингах и смешиваются в одну дорожку.
 */
export function buildFfmpegPlan(snapshot: SceneRenderSnapshot, outputPath: string): FfmpegPlan {
  const { width, height, fps, durationMs } = snapshot;
  const durationSeconds = durationMs / 1000;

  const args: string[] = ['-y', '-hide_banner', '-loglevel', 'error'];

  // Кадры сцены приходят из stdin: `-f rawvideo` без аргументов читает
  // непрерывный поток кадров заданного размера.
  args.push(
    '-f',
    'rawvideo',
    '-pix_fmt',
    'rgba',
    '-s',
    `${width}x${height}`,
    '-r',
    String(fps),
    '-i',
    'pipe:0',
  );

  // Номер входа FFmpeg считается по количеству `-i`, а не по длине массива
  // аргументов: в массиве лежат и флаги (`-f`, путь), и они не увеличивают
  // номер входа.
  let inputCount = 1;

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

  // Пики реплик Piper иногда достигают нуля dBFS. Ограничитель оставляет
  // безопасный запас до кодирования AAC, чтобы в итоговом файле не было
  // перегрузки и пиков выше допустимого уровня.
  filters.push(
    '[aout]alimiter=limit=0.75:attack=5:release=50:level=false:latency=true[alimited]',
  );
  args.push('-filter_complex', filters.join(';'));
  args.push('-map', '0:v', '-map', '[alimited]');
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
    ...snapshot.layers.flatMap((layer) => [
      ...(layer.sourcePath === null ? [] : [layer.sourcePath]),
      ...(layer.character === null
        ? []
        : layer.character.partPaths.map((part) => part.sourcePath)),
    ]),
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

/** Функция, отдающая кадры в stdin FFmpeg. */
type FrameProducer = (writeFrame: (data: Buffer) => Promise<void>) => Promise<void>;

/**
 * Запускает FFmpeg и ждёт завершения.
 *
 * Кадры передаются через stdin: `writeFrame` ждёт готовности канала, поэтому
 * медленный поток не переполняет буфер и FFmpeg получает кадры по порядку.
 */
async function runFfmpeg(
  command: string,
  args: readonly string[],
  produceFrames?: FrameProducer,
): Promise<FfmpegResult> {
  return new Promise<FfmpegResult>((resolvePromise, reject) => {
    const child = spawn(command, [...args], {
      shell: false,
      windowsHide: true,
      stdio: [produceFrames === undefined ? 'ignore' : 'pipe', 'ignore', 'pipe'],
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

    if (produceFrames === undefined || child.stdin === null) {
      return;
    }

    const writeFrame = (data: Buffer): Promise<void> =>
      new Promise<void>((resolveWrite, rejectWrite) => {
        const canContinue = child.stdin?.write(data) ?? false;
        if (canContinue) {
          resolveWrite();
          return;
        }
        child.stdin?.once('drain', () => {
          resolveWrite();
        });
        child.stdin?.once('error', (error: unknown) => {
          rejectWrite(
            new RenderFailure('RENDER_SCENE_FAILED', `FFmpeg закрыл канал кадров: ${String(error)}`),
          );
        });
      });

    void produceFrames(writeFrame)
      .then(() => {
        child.stdin?.end();
      })
      .catch((error: unknown) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          child.kill();
          reject(
            error instanceof RenderFailure
              ? error
              : new RenderFailure('RENDER_SCENE_FAILED', `Кадры не переданы в FFmpeg: ${String(error)}`),
          );
        }
      });
  });
}
