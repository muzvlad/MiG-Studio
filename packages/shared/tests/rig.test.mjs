/**
 * Тесты математики рига персонажа.
 *
 * Один и тот же код считает трансформации для предпросмотра в браузере и для
 * сборки кадра в worker'е, поэтому проверяется именно он: pivot, накопленный
 * угол, поза и порядок наложения (TC-23-16, `docs/TEST_SPECIFICATION.md`).
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { test } from 'node:test';

const packageDistEntry = fileURLToPath(new URL('../dist/index.js', import.meta.url));

if (!existsSync(packageDistEntry)) {
  throw new Error(
    `пакет @mig-studio/shared не собран: отсутствует ${packageDistEntry}. ` +
      'Выполните `npm run build --workspace @mig-studio/shared`.',
  );
}

const shared = await import(pathToFileURL(packageDistEntry).href);

/** Документ профиля с корневой костью и одной частью. */
function createDocument() {
  return {
    version: 1,
    canvas: { width: 1024, height: 1024 },
    bones: [
      {
        id: 'root',
        name: 'Корень',
        parentId: null,
        offsetX: 0.5,
        offsetY: 0.5,
        rotation: 0,
      },
      {
        id: 'arm',
        name: 'Рука',
        parentId: 'root',
        offsetX: 0.2,
        offsetY: 0,
        rotation: 0,
      },
    ],
    parts: [
      {
        id: 'hand',
        name: 'Кисть',
        assetId: 'asset-1',
        boneId: 'arm',
        pivotX: 0.5,
        pivotY: 0.5,
        offsetX: 0,
        offsetY: 0,
        rotation: 0,
        scale: 1,
        zIndex: 5,
      },
      {
        id: 'body',
        name: 'Торс',
        assetId: 'asset-2',
        boneId: 'root',
        pivotX: 0.5,
        pivotY: 0.5,
        offsetX: 0,
        offsetY: 0,
        rotation: 0,
        scale: 1,
        zIndex: 1,
      },
    ],
    poses: [],
    voice: { voiceModelId: null, speed: 1, pitch: 0, pauseMs: 0 },
  };
}

/** Сравнивает числа с допуском погрешности вычислений. */
function assertClose(actual, expected, message) {
  assert.ok(
    Math.abs(actual - expected) < 1e-9,
    `${message}: ожидалось ${expected}, получено ${actual}`,
  );
}

test('TC-23-16: pivot кости — точка родителя плюс собственный сдвиг', () => {
  const state = shared.computeRigState(createDocument(), null);

  const root = state.bones.get('root');
  assertClose(root.x, 0.5, 'pivot корня');
  assertClose(root.y, 0.5, 'pivot корня');

  const arm = state.bones.get('arm');
  assertClose(arm.x, 0.7, 'pivot руки');
  assertClose(arm.y, 0.5, 'pivot руки');
});

test('TC-23-16: угол кости — сумма углов цепочки', () => {
  const document = createDocument();
  document.bones[0].rotation = 90;

  const state = shared.computeRigState(document, null);

  assertClose(state.bones.get('root').angle, 90, 'угол корня');
  assertClose(state.bones.get('arm').angle, 90, 'угол руки');
});

test('TC-23-16: поворот родителя поворачивает сдвиг ребёнка', () => {
  const document = createDocument();
  document.bones[0].rotation = 90;

  const state = shared.computeRigState(document, null);

  const arm = state.bones.get('arm');
  // Сдвиг (0.2, 0) при повороте на 90° становится (0, 0.2).
  assertClose(arm.x, 0.5, 'pivot руки по X');
  assertClose(arm.y, 0.7, 'pivot руки по Y');
});

test('неквадратный холст поворачивает смещение кости в пикселях', () => {
  const document = createDocument();
  document.canvas = { width: 330, height: 750 };
  document.bones[0].offsetX = 0.5;
  document.bones[0].offsetY = 0.52;
  document.bones[0].rotation = 10;
  document.bones[1].offsetX = 11 / 330;
  document.bones[1].offsetY = -216 / 750;

  const state = shared.computeRigState(document, null);
  const arm = state.bones.get('arm');
  const radians = (10 * Math.PI) / 180;
  const pixelX = (11 / 330) * 330;
  const pixelY = (-216 / 750) * 750;

  assertClose(
    arm.x,
    0.5 + (pixelX * Math.cos(radians) - pixelY * Math.sin(radians)) / 330,
    'pivot руки по X',
  );
  assertClose(
    arm.y,
    0.52 + (pixelX * Math.sin(radians) + pixelY * Math.cos(radians)) / 750,
    'pivot руки по Y',
  );
});

test('TC-23-16: часть наследует состояние кости', () => {
  const document = createDocument();
  document.bones[1].rotation = 30;
  document.parts[0].rotation = 15;
  document.parts[0].scale = 2;

  const state = shared.computeRigState(document, null);

  const hand = state.parts.get('hand');
  assertClose(hand.angle, 45, 'угол части');
  assertClose(hand.scale, 2, 'масштаб части');
  assertClose(hand.x, 0.7, 'позиция части');
});

test('TC-23-16: поза накладывается на риг, остальные кости сохраняют состояние', () => {
  const document = createDocument();
  const pose = {
    id: 'wave',
    name: 'Приветствие',
    transforms: [{ boneId: 'arm', rotation: 45, offsetX: 0, offsetY: 0, scale: 1 }],
  };

  const state = shared.computeRigState(document, pose);

  assertClose(state.bones.get('arm').angle, 45, 'угол кости в позе');
  assertClose(state.bones.get('root').angle, 0, 'корень вне позы не изменился');
});

test('TC-23-16: части упорядочиваются по слою наложения', () => {
  const document = createDocument();
  const state = shared.computeRigState(document, null);

  const order = shared.orderPartsByLayer(document, state.parts).map((part) => part.id);
  assert.deepEqual(order, ['body', 'hand']);
});

test('TC-23-16: пустой документ не даёт состояния костей и частей', () => {
  const document = shared.createEmptyCharacterProfileDocument();
  const state = shared.computeRigState(document, null);

  assert.equal(state.bones.size, 0);
  assert.equal(state.parts.size, 0);
  assert.equal(document.voice.voiceModelId, null);
  assert.equal(document.voice.speed, 1);
});

test('прозрачность части попадает в состояние рига', () => {
  const document = createDocument();
  document.parts[0].opacity = 0.25;

  const state = shared.computeRigState(document, null);

  assert.equal(state.parts.get('hand').opacity, 0.25, 'эффективная прозрачность части');
});

test('часть без поля прозрачности получает единицу в состоянии рига', () => {
  const document = createDocument();
  delete document.parts[0].opacity;

  const state = shared.computeRigState(document, null);

  assert.equal(state.parts.get('hand').opacity, 1, 'прозрачность старого документа по умолчанию');
});

test('анимационная прозрачность умножает прозрачность части профиля', () => {
  const document = createDocument();
  document.parts[0].opacity = 0.5;

  const rig = shared.computeRigState(document, null);
  const styled = shared.applyPartAnimationOpacity(rig, new Map([['hand', 0.5]]));

  assert.equal(styled.parts.get('hand').opacity, 0.25, 'прозрачность профиля умножена на анимационную');
  assert.equal(styled.parts.get('hand').zIndex, 5, 'остальные поля состояния не изменились');
});

test('часть без анимации оставляет прозрачность профиля', () => {
  const document = createDocument();
  document.parts.push({
    id: 'body',
    name: 'Торс',
    assetId: 'asset-2',
    boneId: 'root',
    pivotX: 0.5,
    pivotY: 0.5,
    offsetX: 0,
    offsetY: 0,
    rotation: 0,
    scale: 1,
    opacity: 0.5,
    zIndex: 1,
  });

  const rig = shared.computeRigState(document, null);
  const styled = shared.applyPartAnimationOpacity(rig, new Map([['hand', 0]]));

  assert.equal(styled.parts.get('hand').opacity, 0, 'анимированная часть получила нуль');
  assert.equal(styled.parts.get('body').opacity, 0.5, 'часть без анимации оставила прозрачность профиля');
});

test('нулевая прозрачность профиля означает скрытую по умолчанию часть', () => {
  const document = createDocument();
  document.parts[0].opacity = 0;

  const rig = shared.computeRigState(document, null);
  const styled = shared.applyPartAnimationOpacity(rig, new Map());

  assert.equal(styled.parts.get('hand').opacity, 0, 'часть без анимации осталась скрытой');
});

test('клип показывает часть с нулевой прозрачностью профиля', () => {
  const document = createDocument();
  document.parts[0].opacity = 0;

  const rig = shared.computeRigState(document, null);
  const styled = shared.applyPartAnimationOpacity(rig, new Map([['hand', 1]]));

  assert.equal(styled.parts.get('hand').opacity, 1, 'клип включил скрытую по умолчанию часть');
});

test('клип может скрыть часть с нулевой прозрачностью профиля', () => {
  const document = createDocument();
  document.parts[0].opacity = 0;

  const rig = shared.computeRigState(document, null);
  const styled = shared.applyPartAnimationOpacity(rig, new Map([['hand', 0]]));

  assert.equal(styled.parts.get('hand').opacity, 0, 'часть осталась скрытой');
});
