/**
 * Композитор кадра сцены.
 *
 * Worker собирает кадр сам: сначала кладёт фон, потом накладывает части
 * персонажа по ригу и клипу, затем предметы и остальные слои. FFmpeg после
 * этого только кодирует готовые кадры, поэтому анимация в кадре и в
 * предпросмотре считается одним кодом (`@mig-studio/shared`).
 *
 * Материалы декодируются FFmpeg в raw RGBA один раз: повторный декод каждого
 * кадра съедал бы время рендера впустую.
 */
import { spawn } from 'node:child_process';

import type { AnimationClipDocument, SceneRenderSnapshot } from '@mig-studio/contracts';
import {
  applyCharacterTransform,
  blendAnimationStates,
  buildAnimationPose,
  computeRigState,
  evaluateAnimationClip,
  evaluateSceneLayerMotion,
  findActiveSegment,
  findPreviousSegment,
  orderPartsByLayer,
  type AnimationSegment,
  type AnimationState,
  type CharacterProfileDocument,
} from '@mig-studio/shared';

import {
  createRgbaImage,
  drawImage,
  drawImageTransformed,
  fillImage,
  scaleImage,
  type RgbaImage,
} from './frame-buffer.js';
import { RenderFailure } from './render-scene.js';

/**
 * Доля ширины холста профиля, которую занимает часть персонажа.
 *
 * Значение совпадает с предпросмотром в браузере: часть в кадре и в
 * предпросмотре занимает одинаковую долю холста.
 */
const PART_WIDTH_RATIO = 0.42;

/** Декодированный материал сцены. */
interface DecodedImage {
  /** Пиксели в формате RGBA. */
  readonly image: RgbaImage;
}

/** Сегмент клипа в снимке рендера: документ клипа несёт сам worker. */
type CharacterSegment = AnimationSegment & { readonly document: AnimationClipDocument };

/** Слой сцены, подготовленный к отрисовке. */
interface PreparedLayer {
  readonly layer: SceneRenderSnapshot['layers'][number];
  /** Материал плоского слоя; `null` — слой собран из частей персонажа. */
  readonly image: DecodedImage | null;
  /** Материалы частей персонажа по идентификатору части. */
  readonly partImages: ReadonlyMap<string, DecodedImage>;
}

/** Инструменты, которыми композитор пользуется. */
export interface CompositorTools {
  /** Путь к исполняемому файлу FFmpeg. */
  readonly ffmpegPath: string;
  /** Путь к исполняемому файлу ffprobe; `null` — размеры читать нечем. */
  readonly ffprobePath: string | null;
}

/**
 * Готовит материалы сцены к отрисовке.
 *
 * Декодирование выполняется один раз на слой: кадры собираются из готовых
 * пикселей, поэтому стоимость рендера не зависит от числа кадров.
 */
export async function prepareSceneLayers(
  snapshot: SceneRenderSnapshot,
  tools: CompositorTools,
): Promise<PreparedLayer[]> {
  const prepared: PreparedLayer[] = [];

  for (const layer of snapshot.layers) {
    if (layer.kind === 'background') {
      if (layer.sourcePath === null) {
        throw new RenderFailure(
          'RENDER_SCENE_FAILED',
          `Фоновый слой «${layer.name}» не ссылается на материал.`,
        );
      }

      // Фон занимает весь кадр: FFmpeg вписывает его с сохранением пропорций
      // и обрезает лишнее — так же, как это делал прежний конвейер.
      const image = await decodeImage(tools.ffmpegPath, layer.sourcePath, {
        width: snapshot.width,
        height: snapshot.height,
        filter: `scale=${snapshot.width}:${snapshot.height}:force_original_aspect_ratio=increase,crop=${snapshot.width}:${snapshot.height}`,
      });
      prepared.push({ layer, image: { image }, partImages: new Map() });
      continue;
    }

    if (layer.character !== null) {
      const partImages = new Map<string, DecodedImage>();
      for (const part of layer.character.partPaths) {
        const image = await decodeNativeImage(tools.ffmpegPath, tools.ffprobePath, part.sourcePath);
        partImages.set(part.partId, { image });
      }
      prepared.push({ layer, image: null, partImages });
      continue;
    }

    if (layer.sourcePath === null) {
      throw new RenderFailure(
        'RENDER_SCENE_FAILED',
        `Слой «${layer.name}» не ссылается на материал.`,
      );
    }

    const image = await decodeNativeImage(tools.ffmpegPath, tools.ffprobePath, layer.sourcePath);
    prepared.push({ layer, image: { image }, partImages: new Map() });
  }

  return prepared;
}

/**
 * Собирает кадр сцены в момент времени.
 *
 * @param snapshot снимок сцены.
 * @param layers подготовленные материалы слоёв.
 * @param timeMs момент времени кадра, миллисекунды.
 */
export function composeFrame(
  snapshot: SceneRenderSnapshot,
  layers: readonly PreparedLayer[],
  timeMs: number,
): RgbaImage {
  const frame = createRgbaImage(snapshot.width, snapshot.height);
  fillImage(frame, parseBackgroundColor(snapshot.backgroundColor));

  for (const prepared of layers) {
    const { layer } = prepared;
    if (timeMs < layer.startMs) {
      continue;
    }
    if (layer.endMs !== null && timeMs >= layer.endMs) {
      continue;
    }

    if (layer.character !== null) {
      drawCharacter(frame, prepared, timeMs);
      continue;
    }

    if (prepared.image === null) {
      continue;
    }

    const motion = evaluateSceneLayerMotion(layer.animation, timeMs);
    const layerHeight = Math.max(2, Math.round(layer.scale * snapshot.height));
    const scaled = scaleImage(
      prepared.image.image,
      Math.max(1, Math.round((prepared.image.image.width * layerHeight) / prepared.image.image.height)),
      layerHeight,
    );
    const centerX = layer.positionX * snapshot.width + motion.offsetX * snapshot.height;
    const centerY = layer.positionY * snapshot.height + motion.offsetY * snapshot.height;
    drawImage(frame, scaled, centerX - scaled.width / 2, centerY - scaled.height / 2);
  }

  return frame;
}

/** Рисует персонажа, собранного из частей по ригу и клипу. */
function drawCharacter(
  frame: RgbaImage,
  prepared: PreparedLayer,
  timeMs: number,
): void {
  const { layer } = prepared;
  const character = layer.character;
  if (character === null) {
    return;
  }

  const document = character.document as CharacterProfileDocument;
  const state = evaluateCharacterState(character.segments, timeMs);
  const pose = buildAnimationPose(document, state);
  const rigState = applyCharacterTransform(computeRigState(document, pose), state.character);

  // Холст профиля вписывается в кадр по высоте слоя: так масштаб слоя
  // работает одинаково для персонажа из частей и для плоской картинки.
  const canvasHeight = Math.max(2, Math.round(layer.scale * frame.height));
  const canvasWidth = Math.max(
    2,
    Math.round((canvasHeight * document.canvas.width) / Math.max(1, document.canvas.height)),
  );
  const centerX = layer.positionX * frame.width;
  const centerY = layer.positionY * frame.height;

  const partsById = new Map(document.parts.map((part) => [part.id, part]));

  for (const partState of orderPartsByLayer(document, rigState.parts)) {
    const part = partsById.get(partState.id);
    const decoded = prepared.partImages.get(partState.id);
    if (part === undefined || decoded === undefined) {
      continue;
    }

    const drawWidth = Math.max(
      1,
      Math.round(canvasWidth * PART_WIDTH_RATIO * partState.scale),
    );
    const drawHeight = Math.max(
      1,
      Math.round((drawWidth * decoded.image.height) / Math.max(1, decoded.image.width)),
    );
    const scaled = scaleImage(decoded.image, drawWidth, drawHeight);

    const anchorX = centerX + (partState.x - 0.5) * canvasWidth;
    const anchorY = centerY + (partState.y - 0.5) * canvasHeight;

    drawImageTransformed(
      frame,
      scaled,
      anchorX,
      anchorY,
      partState.pivotX * drawWidth,
      partState.pivotY * drawHeight,
      partState.angle,
      1,
    );
  }
}

/** Считает состояние анимации персонажа в момент времени. */
function evaluateCharacterState(
  segments: readonly CharacterSegment[],
  timeMs: number,
): AnimationState {
  const active = findActiveSegment(segments, timeMs);
  if (active === null) {
    return evaluateAnimationClip(EMPTY_CLIP, 0);
  }

  const clipTime = (timeMs - active.startMs) * active.speed;
  const current = evaluateAnimationClip(active.document, clipTime);

  if (active.transitionMs > 0 && timeMs < active.startMs + active.transitionMs) {
    const previous = findPreviousSegment(segments, active);
    if (previous !== null) {
      const previousState = evaluateAnimationClip(
        previous.document,
        (previous.endMs - previous.startMs) * previous.speed,
      );
      const ratio = (timeMs - active.startMs) / active.transitionMs;
      return blendAnimationStates(previousState, current, ratio);
    }
  }

  return current;
}

/** Пустой клип: состояние без движения. */
const EMPTY_CLIP: AnimationClipDocument = {
  version: 1,
  durationMs: 1,
  loop: false,
  tracks: [],
};

/** Разбирает цвет фона в формате `#RRGGBB`. */
function parseBackgroundColor(color: string): readonly [number, number, number, number] {
  const match = /^#([0-9a-f]{6})$/i.exec(color);
  if (match === null || match[1] === undefined) {
    return [0, 0, 0, 255];
  }
  const value = Number.parseInt(match[1], 16);
  return [(value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff, 255];
}

/** Декодирует материал в RGBA с заданным размером и фильтром. */
async function decodeImage(
  ffmpegPath: string,
  filePath: string,
  options: {
    readonly width: number;
    readonly height: number;
    readonly filter?: string;
  },
): Promise<RgbaImage> {
  const args = ['-v', 'error', '-i', filePath];
  if (options.filter !== undefined) {
    args.push('-vf', options.filter);
  }
  args.push('-f', 'rawvideo', '-pix_fmt', 'rgba', '-');

  const data = await runFfmpegCapture(ffmpegPath, args);
  const expected = options.width * options.height * 4;
  if (data.length < expected) {
    throw new RenderFailure(
      'RENDER_SCENE_FAILED',
      `FFmpeg вернул ${data.length} байт вместо ${expected}: материал повреждён.`,
    );
  }

  return {
    width: options.width,
    height: options.height,
    data: data.subarray(0, expected),
  };
}

/** Декодирует материал в его собственном разрешении. */
async function decodeNativeImage(
  ffmpegPath: string,
  ffprobePath: string | null,
  filePath: string,
): Promise<RgbaImage> {
  const size = await probeImageSize(ffprobePath, filePath);
  return decodeImage(ffmpegPath, filePath, {
    width: size.width,
    height: size.height,
    filter: 'format=rgba',
  });
}

/** Определяет размер изображения через ffprobe. */
async function probeImageSize(
  ffprobePath: string | null,
  filePath: string,
): Promise<{ readonly width: number; readonly height: number }> {
  if (ffprobePath === null) {
    throw new RenderFailure(
      'RENDER_ENGINE_UNAVAILABLE',
      'FFprobe не найден: без него нельзя определить размер материалов сцены.',
    );
  }

  const output = await runFfmpegCapture(ffprobePath, [
    '-v',
    'error',
    '-select_streams',
    'v:0',
    '-show_entries',
    'stream=width,height',
    '-of',
    'csv=p=0:s=x',
    filePath,
  ]);

  const text = output.toString('utf8').trim();
  const [widthText, heightText] = text.split('x');
  const width = Number.parseInt(widthText ?? '', 10);
  const height = Number.parseInt(heightText ?? '', 10);
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new RenderFailure(
      'RENDER_SCENE_FAILED',
      'Не удалось определить размер материала сцены.',
    );
  }

  return { width, height };
}

/** Запускает инструмент и собирает его вывод. */
async function runFfmpegCapture(command: string, args: readonly string[]): Promise<Buffer> {
  return new Promise<Buffer>((resolvePromise, reject) => {
    const child = spawn(command, [...args], {
      shell: false,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const chunks: Buffer[] = [];
    let stderr = '';
    let settled = false;

    child.stdout.on('data', (chunk: Buffer) => {
      chunks.push(chunk);
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
      if (stderr.length > 8_192) {
        stderr = stderr.slice(-4_096);
      }
    });

    child.on('error', (error: unknown) => {
      if (settled) {
        return;
      }
      settled = true;
      reject(new RenderFailure('RENDER_ENGINE_UNAVAILABLE', `Не удалось запустить инструмент: ${String(error)}`));
    });

    child.on('close', (code: number | null) => {
      if (settled) {
        return;
      }
      settled = true;
      if (code !== 0) {
        reject(
          new RenderFailure(
            'RENDER_SCENE_FAILED',
            `Инструмент завершился с кодом ${code ?? -1}: ${stderr.trim().slice(-300)}`,
          ),
        );
        return;
      }
      resolvePromise(Buffer.concat(chunks));
    });
  });
}
