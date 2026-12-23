/**
 * Тесты канонической сборки персонажа в композиторе.
 *
 * Персонаж собирается из частей по ригу: канонический риг задаёт состояние
 * костей и частей, композитор превращает его в прямоугольники кадра. Проверяется
 * именно это: порядок слоёв, опорная точка поворота, прозрачность и то, что
 * раскладка считается каноническим состоянием, а не собственной математикой
 * композитора.
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { test } from 'node:test';

const workerDist = fileURLToPath(new URL('../dist/scene-compositor.js', import.meta.url));
const bufferDist = fileURLToPath(new URL('../dist/frame-buffer.js', import.meta.url));
const sharedDist = fileURLToPath(
  new URL('../../../packages/shared/dist/index.js', import.meta.url),
);

for (const entry of [workerDist, bufferDist, sharedDist]) {
  if (!existsSync(entry)) {
    throw new Error(
      `собранные модули не найдены: ${entry}. Выполните ` +
        '`npm run build --workspace @mig-studio/shared && ' +
        'npm run build --workspace @mig-studio/media-worker`.',
    );
  }
}

const { composeFrame, computeCharacterPlacement } = await import(
  pathToFileURL(workerDist).href
);
const { createRgbaImage } = await import(pathToFileURL(bufferDist).href);
const shared = await import(pathToFileURL(sharedDist).href);

/** Прямоугольное изображение заданного цвета. */
function solidImage(width, height, color) {
  const image = createRgbaImage(width, height);
  for (let offset = 0; offset < image.data.length; offset += 4) {
    image.data[offset] = color[0];
    image.data[offset + 1] = color[1];
    image.data[offset + 2] = color[2];
    image.data[offset + 3] = color[3];
  }
  return image;
}

/** Изображение с отмеченной точкой опоры. */
function markedImage(width, height, mark) {
  const image = solidImage(width, height, [255, 255, 255, 255]);
  for (let row = mark[1] - 1; row <= mark[1] + 1; row += 1) {
    for (let column = mark[0] - 1; column <= mark[0] + 1; column += 1) {
      const offset = (row * width + column) * 4;
      image.data[offset] = 255;
      image.data[offset + 1] = 0;
      image.data[offset + 2] = 0;
      image.data[offset + 3] = 255;
    }
  }
  return image;
}

/** Профиль с корневой костью и одной частью. */
function createDocument(parts) {
  return {
    version: 1,
    canvas: { width: 100, height: 100 },
    bones: [
      {
        id: 'root',
        name: 'Корень',
        parentId: null,
        offsetX: 0.5,
        offsetY: 0.5,
        rotation: 0,
      },
    ],
    parts,
    poses: [],
    boneRoles: { body: 'root' },
    voice: { voiceModelId: null, speed: 1, pitch: 0, pauseMs: 0 },
  };
}

/** Часть профиля. */
function createPart(id, overrides = {}) {
  return {
    id,
    name: id,
    assetId: `asset-${id}`,
    boneId: 'root',
    pivotX: 0.5,
    pivotY: 0.5,
    offsetX: 0,
    offsetY: 0,
    rotation: 0,
    scale: 1,
    opacity: 1,
    zIndex: 1,
    ...overrides,
  };
}

/** Готовит слой персонажа с указанными изображениями частей. */
function characterLayer(document, partImages, options = {}) {
  return {
    layer: {
      id: 'character-layer',
      kind: 'character',
      name: 'Персонаж',
      characterId: 'character-1',
      sourcePath: null,
      positionX: options.positionX ?? 0.5,
      positionY: options.positionY ?? 0.5,
      scale: options.scale ?? 1,
      zIndex: 1,
      animation: 'none',
      startMs: 0,
      endMs: null,
      character: {
        profileVersionId: 'test',
        document,
        partPaths: [],
        segments: options.segments ?? [],
      },
    },
    image: null,
    partImages: new Map(Object.entries(partImages).map(([id, image]) => [id, { image }])),
  };
}

/** Пиксель кадра по координатам. */
function pixelAt(frame, x, y) {
  const offset = (y * frame.width + x) * 4;
  return [
    frame.data[offset],
    frame.data[offset + 1],
    frame.data[offset + 2],
    frame.data[offset + 3],
  ];
}

test('части персонажа накладываются в порядке zIndex', () => {
  const document = createDocument([
    createPart('back', { zIndex: 1 }),
    createPart('front', { zIndex: 5 }),
  ]);
  const prepared = characterLayer(document, {
    back: solidImage(40, 40, [255, 0, 0, 255]),
    front: solidImage(40, 40, [0, 0, 255, 255]),
  });

  const frame = composeFrame(
    { width: 200, height: 200, backgroundColor: '#000000', layers: [] },
    [prepared],
    0,
  );

  const pixel = pixelAt(frame, 100, 100);
  assert.deepEqual(pixel, [0, 0, 255, 255], 'верхняя по zIndex часть закрывает нижнюю');
});

test('поворот части происходит вокруг её опорной точки', () => {
  const document = createDocument([createPart('rot', { pivotX: 0.5, pivotY: 0.5 })]);
  const prepared = characterLayer(document, {
    rot: markedImage(40, 40, [20, 20]),
  });
  prepared.layer.character.segments = [
    {
      clipId: 'turn',
      document: {
        version: 1,
        durationMs: 1000,
        loop: false,
        tracks: [
          {
            target: 'bone',
            role: 'body',
            keyframes: [
              {
                timeMs: 0,
                rotation: 0,
                offsetX: 0,
                offsetY: 0,
                scale: 1,
                opacity: 1,
                interpolation: 'linear',
              },
              {
                timeMs: 1000,
                rotation: 90,
                offsetX: 0,
                offsetY: 0,
                scale: 1,
                opacity: 1,
                interpolation: 'linear',
              },
            ],
          },
        ],
      },
      startMs: 0,
      endMs: 1000,
      speed: 1,
      transitionMs: 0,
    },
  ];

  const frame = composeFrame(
    { width: 200, height: 200, backgroundColor: '#000000', layers: [] },
    [prepared],
    1000,
  );

  const pixel = pixelAt(frame, 100, 100);
  assert.deepEqual(pixel, [255, 0, 0, 255], 'отмеченная точка осталась на опорной точке');
});

test('прозрачность части смешивается с кадром', () => {
  const document = createDocument([createPart('faint', { opacity: 0.5 })]);
  const prepared = characterLayer(document, {
    faint: solidImage(40, 40, [255, 255, 255, 255]),
  });

  const frame = composeFrame(
    { width: 200, height: 200, backgroundColor: '#000000', layers: [] },
    [prepared],
    0,
  );

  const pixel = pixelAt(frame, 100, 100);
  assert.ok(pixel[0] > 100 && pixel[0] < 155, `полупрозрачная часть смешана с фоном: ${pixel[0]}`);
});

test('раскладка персонажа считается по каноническому состоянию рига', () => {
  const document = createDocument([createPart('body', { offsetX: 0.2, offsetY: 0.1 })]);
  const rigState = shared.computeRigState(document, null);
  const partState = rigState.parts.get('body');
  assert.ok(partState !== undefined);

  const placement = computeCharacterPlacement(document, rigState, {
    frameWidth: 200,
    frameHeight: 200,
    positionX: 0.5,
    positionY: 0.5,
    scale: 1,
    partSizes: new Map([['body', { width: 40, height: 40 }]]),
  });

  assert.equal(placement.canvasWidth, 200);
  assert.equal(placement.canvasHeight, 200);
  assert.equal(placement.parts.length, 1);

  const part = placement.parts[0];
  assert.ok(Math.abs(part.anchorX - (100 + (partState.x - 0.5) * 200)) < 1e-9);
  assert.ok(Math.abs(part.anchorY - (100 + (partState.y - 0.5) * 200)) < 1e-9);
  assert.ok(Math.abs(part.pivotX - partState.pivotX * part.drawWidth) < 1e-9);
  assert.ok(Math.abs(part.pivotY - partState.pivotY * part.drawHeight) < 1e-9);
  assert.equal(part.angle, partState.angle);
  assert.equal(part.opacity, partState.opacity);
});
