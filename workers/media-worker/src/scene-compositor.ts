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

import type { SceneRenderSnapshot } from '@mig-studio/contracts';
import {
  applyCharacterTransform,
  applyPartAnimationOpacity,
  buildAnimationPose,
  computeRigState,
  evaluateCharacterState,
  evaluateSceneLayerMotion,
  orderPartsByLayer,
  type CharacterAnimationSegment,
  type CharacterProfileDocument,
  type CharacterProfileRigState,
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

/** Размер изображения части в пикселях. */
export interface CharacterPartImageSize {
  /** Ширина изображения, пиксели. */
  readonly width: number;
  /** Высота изображения, пиксели. */
  readonly height: number;
}

/** Место части в кадре: размер, опорная точка и угол поворота. */
export interface CharacterPartPlacement {
  /** Идентификатор части. */
  readonly partId: string;
  /** Ширина части в кадре, пиксели. */
  readonly drawWidth: number;
  /** Высота части в кадре, пиксели. */
  readonly drawHeight: number;
  /** Опорная точка части в кадре, пиксели. */
  readonly anchorX: number;
  /** Опорная точка части в кадре, пиксели. */
  readonly anchorY: number;
  /** Опорная точка внутри изображения, пиксели. */
  readonly pivotX: number;
  /** Опорная точка внутри изображения, пиксели. */
  readonly pivotY: number;
  /** Угол поворота части, градусы. */
  readonly angle: number;
  /** Прозрачность части. */
  readonly opacity: number;
  /** Порядок наложения. */
  readonly zIndex: number;
}

/** Раскладка персонажа в кадре. */
export interface CharacterPlacement {
  /** Ширина холста профиля в кадре, пиксели. */
  readonly canvasWidth: number;
  /** Высота холста профиля в кадре, пиксели. */
  readonly canvasHeight: number;
  /** Части в порядке наложения: от дальних к ближним. */
  readonly parts: readonly CharacterPartPlacement[];
}

/** Параметры раскладки персонажа в кадре. */
export interface CharacterPlacementOptions {
  /** Ширина кадра, пиксели. */
  readonly frameWidth: number;
  /** Высота кадра, пиксели. */
  readonly frameHeight: number;
  /** Горизонтальное положение холста персонажа, доля кадра. */
  readonly positionX: number;
  /** Вертикальное положение холста персонажа, доля кадра. */
  readonly positionY: number;
  /** Масштаб слоя персонажа. */
  readonly scale: number;
  /** Размеры изображений частей по идентификатору части. */
  readonly partSizes: ReadonlyMap<string, CharacterPartImageSize>;
}

/**
 * Считает раскладку персонажа в кадре.
 *
 * Единственное место, где части превращаются в прямоугольники кадра: и
 * сборщик кадра, и контрольный рендер считают раскладку этой функцией, поэтому
 * отчёт о позе и сам кадр не могут разойтись.
 */
export function computeCharacterPlacement(
  document: CharacterProfileDocument,
  rigState: CharacterProfileRigState,
  options: CharacterPlacementOptions,
): CharacterPlacement {
  // Холст профиля вписывается в кадр по высоте слоя: так масштаб слоя
  // работает одинаково для персонажа из частей и для плоской картинки.
  const canvasHeight = Math.max(2, Math.round(options.scale * options.frameHeight));
  const canvasWidth = Math.max(
    2,
    Math.round((canvasHeight * document.canvas.width) / Math.max(1, document.canvas.height)),
  );
  const centerX = options.positionX * options.frameWidth;
  const centerY = options.positionY * options.frameHeight;

  const parts: CharacterPartPlacement[] = [];
  for (const partState of orderPartsByLayer(document, rigState.parts)) {
    const size = options.partSizes.get(partState.id);
    if (size === undefined) {
      continue;
    }

    const drawWidth = Math.max(
      1,
      Math.round(canvasWidth * PART_WIDTH_RATIO * partState.scale),
    );
    const drawHeight = Math.max(
      1,
      Math.round((drawWidth * size.height) / Math.max(1, size.width)),
    );

    parts.push({
      partId: partState.id,
      drawWidth,
      drawHeight,
      anchorX: centerX + (partState.x - 0.5) * canvasWidth,
      anchorY: centerY + (partState.y - 0.5) * canvasHeight,
      pivotX: partState.pivotX * drawWidth,
      pivotY: partState.pivotY * drawHeight,
      angle: partState.angle,
      opacity: partState.opacity,
      zIndex: partState.zIndex,
    });
  }

  return { canvasWidth, canvasHeight, parts };
}

/**
 * Считает состояние персонажа в момент времени.
 *
 * Состояние считается каноническим кодом: поза клипа накладывается на риг,
 * к персонажу применяется общее преобразование, а прозрачность частей
 * приходит из анимации. Сборщик кадра и контрольный рендер считают состояние
 * одной функцией, поэтому отчёт о позе совпадает с картинкой.
 */
export function computeCharacterRigState(
  document: CharacterProfileDocument,
  segments: readonly CharacterAnimationSegment[],
  timeMs: number,
): CharacterProfileRigState {
  const state = evaluateCharacterState(segments, timeMs);
  const pose = buildAnimationPose(document, state);
  return applyPartAnimationOpacity(
    applyCharacterTransform(
      computeRigState(document, pose),
      state.character,
      document.canvas,
    ),
    state.parts,
  );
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
  const rigState = computeCharacterRigState(document, character.segments, timeMs);

  const partSizes = new Map<string, CharacterPartImageSize>();
  for (const [partId, decoded] of prepared.partImages) {
    partSizes.set(partId, { width: decoded.image.width, height: decoded.image.height });
  }

  const placement = computeCharacterPlacement(document, rigState, {
    frameWidth: frame.width,
    frameHeight: frame.height,
    positionX: layer.positionX,
    positionY: layer.positionY,
    scale: layer.scale,
    partSizes,
  });

  for (const part of placement.parts) {
    const decoded = prepared.partImages.get(part.partId);
    if (decoded === undefined) {
      continue;
    }
    const scaled = scaleImage(decoded.image, part.drawWidth, part.drawHeight);

    drawImageTransformed(
      frame,
      scaled,
      part.anchorX,
      part.anchorY,
      part.pivotX,
      part.pivotY,
      part.angle,
      1,
      part.opacity,
    );
  }
}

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
    let settled = false;

    child.stdout.on('data', (chunk: Buffer) => {
      chunks.push(chunk);
    });
    child.stderr.resume();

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
            `Инструмент завершился с кодом ${code ?? -1}.`,
          ),
        );
        return;
      }
      resolvePromise(Buffer.concat(chunks));
    });
  });
}
