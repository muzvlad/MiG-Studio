/**
 * Тесты математики анимационных клипов.
 *
 * Математика клипа — общий код предпросмотра, сборки кадра и проверок
 * backend'а, поэтому проверяется именно он: интерполяция, зацикливание,
 * аддитивность к позе, кроссфейд и разрешение ролей на кости (TC-24-05,
 * `docs/TEST_SPECIFICATION.md`).
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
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

/** Ключевой кадр с нейтральными значениями. */
function keyframe(timeMs, overrides = {}) {
  return {
    timeMs,
    rotation: 0,
    offsetX: 0,
    offsetY: 0,
    scale: 1,
    interpolation: 'linear',
    ...overrides,
  };
}

/** Клип из одной дорожки с двумя ключевыми кадрами. */
function createClip(overrides = {}) {
  return {
    version: 1,
    durationMs: 1000,
    loop: false,
    tracks: [
      {
        target: 'character',
        keyframes: [keyframe(0, { rotation: 0 }), keyframe(1000, { rotation: 90 })],
      },
    ],
    ...overrides,
  };
}

/** Документ профиля с двумя костями и одной частью. */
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
        rotation: 10,
      },
      {
        id: 'arm',
        name: 'Рука',
        parentId: 'root',
        offsetX: 0.2,
        offsetY: 0,
        rotation: 5,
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
    ],
    poses: [],
    voice: { voiceModelId: null, speed: 1, pitch: 0, pauseMs: 0 },
    boneRoles: { body: 'root', arm_r: 'arm' },
  };
}

/** Сравнивает числа с допуском погрешности вычислений. */
function assertClose(actual, expected, message) {
  assert.ok(
    Math.abs(actual - expected) < 1e-9,
    `${message}: ожидалось ${expected}, получено ${actual}`,
  );
}

test('TC-24-05: интерполяция между ключевыми кадрами линейна', () => {
  const state = shared.evaluateAnimationClip(createClip(), 500);

  assertClose(state.character.rotation, 45, 'поворот в середине клипа');
});

test('TC-24-05: режим step удерживает значение левого кадра', () => {
  const clip = createClip();
  clip.tracks[0].keyframes[0].interpolation = 'step';

  const state = shared.evaluateAnimationClip(clip, 500);

  assertClose(state.character.rotation, 0, 'поворот до следующего кадра');
});

test('TC-24-05: зацикливаемый клип повторяется по длительности', () => {
  const clip = createClip({ loop: true });

  const state = shared.evaluateAnimationClip(clip, 1250);

  assertClose(state.character.rotation, 22.5, 'поворот во втором цикле');
});

test('TC-24-05: незацикливаемый клип удерживает последний кадр', () => {
  const state = shared.evaluateAnimationClip(createClip(), 5000);

  assertClose(state.character.rotation, 90, 'поворот после конца клипа');
});

test('TC-24-05: дорожка кости аддитивна к собственному повороту кости', () => {
  const document = createDocument();
  const clip = createClip({
    tracks: [
      {
        target: 'bone',
        role: 'arm_r',
        keyframes: [keyframe(0, { rotation: 20 }), keyframe(1000, { rotation: 40 })],
      },
    ],
  });

  const state = shared.evaluateAnimationClip(clip, 0);
  const pose = shared.buildAnimationPose(document, state);
  const transform = pose.transforms.find((item) => item.boneId === 'arm');

  assert.ok(transform !== undefined, 'кость руки попала в позу');
  // Собственный поворот руки — 5°, дельта клипа — 20°.
  assertClose(transform.rotation, 25, 'поворот руки с учётом клипа');
});

test('TC-24-05: кость, которой клип не касается, сохраняет собственные значения', () => {
  const document = createDocument();
  const clip = createClip({
    tracks: [
      {
        target: 'bone',
        role: 'arm_r',
        keyframes: [keyframe(0, { rotation: 20 })],
      },
    ],
  });

  const state = shared.evaluateAnimationClip(clip, 0);
  const pose = shared.buildAnimationPose(document, state);

  assert.equal(
    pose.transforms.some((item) => item.boneId === 'root'),
    false,
    'корень не попал в позу клипа',
  );

  const rig = shared.computeRigState(document, pose);
  assertClose(rig.bones.get('root').angle, 10, 'угол корня не изменился');
});

test('поворот всего персонала учитывает пропорции холста', () => {
  const document = createDocument();
  document.canvas = { width: 330, height: 750 };
  document.bones[0].offsetX = 0.5;
  document.bones[0].offsetY = 0.52;
  document.bones[0].rotation = 0;

  const rig = shared.computeRigState(document, null);
  const transformed = shared.applyCharacterTransform(
    rig,
    { rotation: 10, offsetX: 0, offsetY: 0, scale: 1 },
    document.canvas,
  );
  const root = transformed.bones.get('root');
  const radians = (10 * Math.PI) / 180;
  const pixelY = (0.52 - 0.5) * 750;

  assertClose(root.x, 0.5 + (-pixelY * Math.sin(radians)) / 330, 'корень по X');
  assertClose(root.y, 0.5 + (pixelY * Math.cos(radians)) / 750, 'корень по Y');
  assertClose(root.angle, 10, 'угол корня');
});

test('TC-24-05: кроссфейд смешивает состояния двух клипов', () => {
  const from = shared.evaluateAnimationClip(
    createClip({ tracks: [{ target: 'character', keyframes: [keyframe(0, { rotation: 0 })] }] }),
    0,
  );
  const to = shared.evaluateAnimationClip(
    createClip({ tracks: [{ target: 'character', keyframes: [keyframe(0, { rotation: 100 })] }] }),
    0,
  );

  const blended = shared.blendAnimationStates(from, to, 0.25);

  assertClose(blended.character.rotation, 25, 'поворот на четверти перехода');
});

test('TC-24-05: роль клипа разрешается в кость профиля', () => {
  const document = createDocument();

  const bone = shared.findBoneByRole(document, 'arm_r');

  assert.ok(bone !== null, 'кость руки найдена по роли');
  assert.equal(bone.id, 'arm');
  assert.equal(shared.isAnimationRoleSupported(document, 'arm_r'), true);
  assert.equal(shared.isAnimationRoleSupported(document, 'arm_l'), false);
});

test('TC-24-05: клипы по умолчанию синхронизированы с репликами', () => {
  const segments = shared.resolveDefaultAnimationSegments({
    layerStartMs: 0,
    layerEndMs: null,
    idleClipId: 'idle-1',
    talkClipId: 'talk-1',
    characterId: 'char-1',
    dialogue: [
      { characterId: 'char-1', startMs: 1000, durationMs: 2000 },
      { characterId: 'char-2', startMs: 1500, durationMs: 500 },
    ],
    sceneDurationMs: 5000,
  });

  const idle = segments.find((segment) => segment.clipId === 'idle-1');
  const talk = segments.find((segment) => segment.clipId === 'talk-1');

  assert.ok(idle !== undefined, 'фоновый клип подставлен');
  assert.equal(idle.startMs, 0);
  assert.equal(idle.endMs, 5000);

  assert.ok(talk !== undefined, 'разговорный клип подставлен');
  assert.equal(talk.startMs, 1000);
  assert.equal(talk.endMs, 3000);
  assert.equal(
    segments.filter((segment) => segment.clipId === 'talk-1').length,
    1,
    'реплика другого персонажа не породила сегмент',
  );
});

test('TC-24-05: активный сегмент вытесняется более поздним', () => {
  const segments = [
    { clipId: 'idle', startMs: 0, endMs: 5000, speed: 1, transitionMs: 0 },
    { clipId: 'talk', startMs: 1000, endMs: 2000, speed: 1, transitionMs: 0 },
  ];

  const active = shared.findActiveSegment(segments, 1500);

  assert.ok(active !== null, 'активный сегмент найден');
  assert.equal(active.clipId, 'talk');
});

/** Клип с одной дорожкой части. */
function createPartClip(overrides = {}) {
  return {
    version: 1,
    durationMs: 1000,
    loop: false,
    tracks: [
      {
        target: 'part',
        partId: 'hand',
        keyframes: [keyframe(0, { opacity: 0 }), keyframe(1000, { opacity: 1 })],
      },
    ],
    ...overrides,
  };
}

test('ключевой кадр без поля прозрачности считается непрозрачным', () => {
  const clip = createPartClip({
    tracks: [
      {
        target: 'part',
        partId: 'hand',
        keyframes: [keyframe(0), keyframe(1000, { opacity: 0 })],
      },
    ],
  });

  const state = shared.evaluateAnimationClip(clip, 0);

  assert.equal(state.parts.get('hand'), 1, 'прозрачность без поля — единица');
});

test('дорожка части возвращает прозрачность части по идентификатору', () => {
  const state = shared.evaluateAnimationClip(createPartClip(), 0);

  assert.equal(state.parts.get('hand'), 0, 'прозрачность в начале клипа');
  assert.equal(shared.evaluateAnimationClip(createPartClip(), 1000).parts.get('hand'), 1, 'прозрачность в конце клипа');
  assert.equal(shared.evaluateAnimationClip(createPartClip(), 2000).parts.get('hand'), 1, 'после конца клипа — последний кадр');
});

test('прозрачность части интерполируется линейно между кадрами', () => {
  const state = shared.evaluateAnimationClip(createPartClip(), 500);

  assert.equal(state.parts.get('hand'), 0.5, 'прозрачность в середине клипа');
});

test('режим step удерживает прозрачность левого кадра части', () => {
  const clip = createPartClip();
  clip.tracks[0].keyframes[0].interpolation = 'step';

  const state = shared.evaluateAnimationClip(clip, 999);

  assert.equal(state.parts.get('hand'), 0, 'прозрачность до следующего кадра');
  assert.equal(shared.evaluateAnimationClip(clip, 1000).parts.get('hand'), 1, 'прозрачность на правом кадре');
});

test('дорожки разных частей не затирают друг друга', () => {
  const clip = createPartClip({
    tracks: [
      {
        target: 'part',
        partId: 'hand',
        keyframes: [keyframe(0, { opacity: 0 })],
      },
      {
        target: 'part',
        partId: 'body',
        keyframes: [keyframe(0, { opacity: 1 })],
      },
    ],
  });

  const state = shared.evaluateAnimationClip(clip, 0);

  assert.equal(state.parts.get('hand'), 0, 'кисть прозрачна');
  assert.equal(state.parts.get('body'), 1, 'торс непрозрачен');
  assert.equal(state.parts.size, 2, 'обе части в состоянии');
});

test('прозрачность частей смешивается при кроссфейде', () => {
  const from = shared.evaluateAnimationClip(createPartClip(), 0);
  const to = shared.evaluateAnimationClip(
    createPartClip({
      tracks: [
        {
          target: 'part',
          partId: 'hand',
          keyframes: [keyframe(0, { opacity: 1 })],
        },
      ],
    }),
    0,
  );

  const blended = shared.blendAnimationStates(from, to, 0.5);

  assert.equal(blended.parts.get('hand'), 0.5, 'прозрачность на половине перехода');
});

test('часть без анимации сохраняет прозрачность при кроссфейде', () => {
  const from = shared.evaluateAnimationClip(createPartClip(), 0);
  const to = shared.evaluateAnimationClip(
    {
      version: 1,
      durationMs: 1000,
      loop: false,
      tracks: [],
    },
    0,
  );

  const blended = shared.blendAnimationStates(from, to, 0.5);

  assert.equal(blended.parts.get('hand'), 0, 'часть без дорожки в следующем клипе остаётся прозрачной');
});

/** Профиль с оверлеем мимики и частью тела. */
function createProfileWithOverlay() {
  const document = createDocument();
  document.parts[0].opacity = 1;
  document.parts.push({
    id: 'blink',
    name: 'Моргание',
    assetId: 'asset-2',
    boneId: 'arm',
    pivotX: 0.5,
    pivotY: 0.5,
    offsetX: 0,
    offsetY: 0,
    rotation: 0,
    scale: 1,
    opacity: 0,
    zIndex: 6,
  });
  return document;
}

test('разрыв между сегментами оставляет оверлеи скрытыми, а части тела видимыми', () => {
  const document = createProfileWithOverlay();
  const segments = [
    {
      clipId: 'wave',
      startMs: 500,
      endMs: 2300,
      speed: 1,
      transitionMs: 0,
      document: createClip(),
    },
  ];

  const state = shared.evaluateCharacterState(segments, 100);
  const rig = shared.computeRigState(document, shared.buildAnimationPose(document, state));
  const styled = shared.applyPartAnimationOpacity(rig, state.parts);

  assert.equal(styled.parts.get('blink').opacity, 0, 'оверлей мимики в разрыве скрыт');
  assert.equal(styled.parts.get('hand').opacity, 1, 'часть тела в разрыве видима');
});

test('клип показывает оверлей с нулевой профильной прозрачностью', () => {
  const document = createProfileWithOverlay();
  const segments = [
    {
      clipId: 'talk',
      startMs: 500,
      endMs: 2300,
      speed: 1,
      transitionMs: 0,
      document: createPartClip({
        tracks: [
          {
            target: 'part',
            partId: 'blink',
            keyframes: [keyframe(0, { opacity: 1 })],
          },
        ],
      }),
    },
  ];

  const state = shared.evaluateCharacterState(segments, 1000);
  const rig = shared.computeRigState(document, shared.buildAnimationPose(document, state));
  const styled = shared.applyPartAnimationOpacity(rig, state.parts);

  assert.equal(styled.parts.get('blink').opacity, 1, 'оверлей показан клипом');
  assert.equal(styled.parts.get('hand').opacity, 1, 'часть тела осталась видимой');
});
