import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { findFfmpeg, findFfprobe } from '@mig-studio/media-core';

/**
 * Локальный контроль качества анимации Мирона и Геры.
 *
 * Кадры собираются тем же композитором, что и производственный ролик. Скрипт
 * не меняет профиль и ассеты: он только читает manifest и создаёт одинаковый
 * набор контрольных материалов для варианта `before` или `after`.
 */

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const artRoot = join(repoRoot, 'docs', 'art', 'characters', 'miron-gera');
const manifestPath = join(artRoot, 'manifest.json');
const frameWidth = 540;
const frameHeight = 810;
const fps = 24;
const backgroundColor = '#20242c';

const { prepareSceneLayers, composeFrame } = await import(
  new URL('../workers/media-worker/dist/scene-compositor.js', import.meta.url)
);

const FACE_FOCUS = {
  miron: { x: 176 / 330, y: 174 / 750 },
  gera: { x: 116 / 270, y: 202 / 660 },
};

const JOINT_FOCUS = {
  miron: [
    { id: 'shoulder-l', x: 78 / 330, y: 205 / 750 },
    { id: 'elbow-l', x: 96 / 330, y: 250 / 750 },
    { id: 'wrist-l', x: 218 / 330, y: 246 / 750 },
    { id: 'shoulder-r', x: 220 / 330, y: 205 / 750 },
    { id: 'elbow-r', x: 241 / 330, y: 275 / 750 },
    { id: 'wrist-r', x: 128 / 330, y: 286 / 750 },
    { id: 'hip-l', x: 116 / 330, y: 520 / 750 },
    { id: 'knee-l', x: 110 / 330, y: 607 / 750 },
    { id: 'ankle-l', x: 91 / 330, y: 682 / 750 },
    { id: 'hip-r', x: 195 / 330, y: 520 / 750 },
    { id: 'knee-r', x: 202 / 330, y: 607 / 750 },
    { id: 'ankle-r', x: 208 / 330, y: 682 / 750 },
  ],
  gera: [
    { id: 'shoulder-l', x: 60 / 270, y: 225 / 660 },
    { id: 'elbow-l', x: 76 / 270, y: 260 / 660 },
    { id: 'wrist-l', x: 158 / 270, y: 260 / 660 },
    { id: 'shoulder-r', x: 174 / 270, y: 222 / 660 },
    { id: 'elbow-r', x: 168 / 270, y: 275 / 660 },
    { id: 'wrist-r', x: 104 / 270, y: 296 / 660 },
    { id: 'hip-l', x: 86 / 270, y: 510 / 660 },
    { id: 'knee-l', x: 86 / 270, y: 584 / 660 },
    { id: 'ankle-l', x: 82 / 270, y: 638 / 660 },
    { id: 'hip-r', x: 150 / 270, y: 510 / 660 },
    { id: 'knee-r', x: 160 / 270, y: 584 / 660 },
    { id: 'ankle-r', x: 162 / 270, y: 638 / 660 },
  ],
};

const BONE_ROLES = {
  body: 'body',
  head: 'head',
  'arm-l-upper': 'arm_l',
  'arm-l-lower': 'arm_l_forearm',
  'arm-l-hand': 'arm_l_hand',
  'arm-r-upper': 'arm_r',
  'arm-r-lower': 'arm_r_forearm',
  'arm-r-hand': 'arm_r_hand',
  'leg-l': 'leg_l',
  'leg-l-lower': 'leg_l_lower',
  'leg-l-foot': 'leg_l_foot',
  'leg-r': 'leg_r',
  'leg-r-lower': 'leg_r_lower',
  'leg-r-foot': 'leg_r_foot',
};

/** Разбирает аргументы командной строки. */
function parseArgs() {
  const args = process.argv.slice(2);
  let label = 'after';
  let character = null;
  for (let index = 0; index < args.length; index += 1) {
    const value = args[index];
    if (value === '--label') {
      label = args[index + 1] ?? label;
      index += 1;
      continue;
    }
    if (value === '--character') {
      character = args[index + 1] ?? character;
      index += 1;
      continue;
    }
    throw new Error(`Неизвестный аргумент: ${value}`);
  }
  if (!['before', 'after'].includes(label)) {
    throw new Error('Метка должна быть before или after.');
  }
  if (character !== null && !['miron', 'gera'].includes(character)) {
    throw new Error('Персонаж должен быть miron или gera.');
  }
  return { label, character };
}

/** Ключевой кадр анимации. */
function keyframe(timeMs, values = {}, interpolation = 'linear') {
  return {
    timeMs,
    rotation: values.rotation ?? 0,
    offsetX: values.offsetX ?? 0,
    offsetY: values.offsetY ?? 0,
    scale: values.scale ?? 1,
    opacity: values.opacity ?? 1,
    interpolation,
  };
}

/** Клип из набора дорожек. */
function clipDocument(durationMs, tracks, loop = false) {
  return { version: 1, durationMs, loop, tracks };
}

/** Дорожка поворота кости по семантической роли. */
function boneTrack(role, values) {
  return {
    target: 'bone',
    role,
    keyframes: values.map(([timeMs, rotation]) =>
      keyframe(timeMs, { rotation }, 'linear'),
    ),
  };
}

/** Дорожка прозрачности части со ступенчатым переключением. */
function opacityTrack(partId, values) {
  return {
    target: 'part',
    partId,
    keyframes: values.map(([timeMs, opacity]) =>
      keyframe(timeMs, { opacity }, 'step'),
    ),
  };
}

/** Строит производственный профиль только для чтения из manifest. */
function buildProfile(character) {
  const parts = [...character.parts, ...character.overlays].map((part) => ({
    id: part.id,
    name: part.name,
    assetId: part.path,
    boneId: part.boneId,
    pivotX: part.pivotX,
    pivotY: part.pivotY,
    offsetX: part.offsetX,
    offsetY: part.offsetY,
    rotation: 0,
    scale: part.scale,
    zIndex: part.zIndex,
    opacity: 1,
  }));
  return {
    version: 1,
    canvas: character.canvas,
    bones: character.bones.map((bone) => ({ ...bone })),
    parts,
    poses: [],
    boneRoles: Object.fromEntries(
      Object.entries(BONE_ROLES)
        .filter(([boneId]) => character.bones.some((bone) => bone.id === boneId))
        .map(([boneId, role]) => [role, boneId]),
    ),
    voice: { voiceModelId: null, speed: 1, pitch: 0, pauseMs: 0 },
  };
}

/** Создаёт снимок сцены для локального рендера. */
function buildSnapshot(character, profile) {
  const partPaths = profile.parts.map((part) => ({
    partId: part.id,
    sourcePath: join(artRoot, part.assetId),
  }));
  return {
    sceneId: `qc-${character.characterId}`,
    projectId: 'qc',
    episodeId: 'qc',
    width: frameWidth,
    height: frameHeight,
    fps,
    durationMs: 1000,
    plannedDurationMs: 1000,
    backgroundColor,
    layers: [
      {
        id: `qc-${character.characterId}`,
        kind: 'character',
        name: character.displayName,
        characterId: character.characterId,
        sourcePath: null,
        positionX: 0.5,
        positionY: 0.5,
        scale: 1,
        zIndex: 1,
        animation: 'none',
        startMs: 0,
        endMs: null,
        character: {
          profileVersionId: 'qc',
          document: profile,
          partPaths,
          segments: [],
        },
      },
    ],
    dialogue: [],
    composition: { keyObjects: [] },
  };
}

/** Камера, удерживающая точку персонажа в центре кадра. */
function cameraForFocus(focus, scale) {
  return {
    positionX: 0.5 - (focus.x - 0.5) * scale,
    positionY: 0.5 - (focus.y - 0.5) * scale,
    scale,
  };
}

/** Заменяет слой и сегмент подготовленного персонажа. */
function layerFor(baseLayer, camera, clips) {
  const segments = clips.map((clip, index) => ({
    clipId: `qc-${index}`,
    document: clip.document,
    startMs: clip.startMs,
    endMs: clip.endMs,
    speed: 1,
    transitionMs: 0,
  }));
  return {
    ...baseLayer,
    layer: {
      ...baseLayer.layer,
      positionX: camera.positionX,
      positionY: camera.positionY,
      scale: camera.scale,
      character: {
        ...baseLayer.layer.character,
        segments,
      },
    },
  };
}

/** Рендерит один кадр. */
function renderFrame(snapshot, baseLayer, camera, clips, timeMs) {
  return composeFrame(snapshot, [layerFor(baseLayer, camera, clips)], timeMs);
}

/** Запускает FFmpeg и передаёт кадры через stdin. */
function encodeFrames(ffmpegPath, frames, outputPath, options = {}) {
  return new Promise((resolvePromise, rejectPromise) => {
    const args = [
      '-hide_banner',
      '-loglevel',
      'error',
      '-y',
      '-f',
      'rawvideo',
      '-pix_fmt',
      'rgba',
      '-s',
      `${frameWidth}x${frameHeight}`,
      '-r',
      String(fps),
      '-i',
      'pipe:0',
      '-c:v',
      'libx264',
      '-preset',
      'veryfast',
      '-crf',
      '18',
      '-pix_fmt',
      'yuv420p',
      '-movflags',
      '+faststart',
      '-t',
      String(options.durationSeconds ?? frames.length / fps),
      outputPath,
    ];
    const child = spawn(ffmpegPath, args, { windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'] });
    let stderr = '';
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });
    child.on('error', rejectPromise);
    child.on('close', (code) => {
      if (code === 0) {
        resolvePromise();
        return;
      }
      rejectPromise(new Error(`FFmpeg завершился с кодом ${code}: ${stderr}`));
    });

    void (async () => {
      try {
        for (const frame of frames) {
          if (!child.stdin.write(frame.data)) {
            await new Promise((resolveWrite) => child.stdin.once('drain', resolveWrite));
          }
        }
        child.stdin.end();
      } catch (error) {
        child.stdin.destroy();
        rejectPromise(error);
      }
    })();
  });
}

/** Сохраняет один RGBA-кадр в PNG. */
async function writePng(ffmpegPath, frame, outputPath) {
  await new Promise((resolvePromise, rejectPromise) => {
    const child = spawn(
      ffmpegPath,
      [
        '-hide_banner',
        '-loglevel',
        'error',
        '-y',
        '-f',
        'rawvideo',
        '-pix_fmt',
        'rgba',
        '-s',
        `${frameWidth}x${frameHeight}`,
        '-r',
        String(fps),
        '-i',
        'pipe:0',
        '-frames:v',
        '1',
        outputPath,
      ],
      { windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'] },
    );
    let stderr = '';
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString();
    });
    child.on('error', rejectPromise);
    child.on('close', (code) => {
      if (code === 0) {
        resolvePromise();
        return;
      }
      rejectPromise(new Error(`FFmpeg не сохранил PNG: ${stderr}`));
    });
    child.stdin.end(frame.data);
  });
}

/** Собирает изображения в contact sheet через FFmpeg tile. */
function buildTile(ffmpegPath, sourcePattern, outputPath, columns, rows) {
  const result = spawnSync(
    ffmpegPath,
    [
      '-hide_banner',
      '-loglevel',
      'error',
      '-y',
      '-framerate',
      '1',
      '-start_number',
      '1',
      '-i',
      sourcePattern,
      '-vf',
      `scale=360:-1,tile=${columns}x${rows}:padding=8:margin=8:color=0x20242c`,
      '-frames:v',
      '1',
      outputPath,
    ],
    { encoding: 'utf8', windowsHide: true },
  );
  if (result.status !== 0) {
    throw new Error(`FFmpeg не собрал contact sheet: ${result.stderr}`);
  }
}

/** Возвращает дорожки моргания для доступных накладок. */
function blinkTracks(character) {
  const stages = character.overlays
    .filter((part) => part.id.startsWith('blink-stage-'))
    .map((part) => part.id)
    .sort((left, right) => left.localeCompare(right, 'en', { numeric: true }));
  const hasClosed = character.overlays.some((part) => part.id === 'blink');
  const timing = character.characterId === 'miron'
    ? { events: [320, 1120], step: 42, hold: 54 }
    : { events: [480, 1320], step: 48, hold: 64 };
  const tracks = [];

  if (stages.length === 0) {
    const values = [[0, 0]];
    for (const start of timing.events) {
      values.push([start, 1], [start + 130, 0]);
    }
    tracks.push(opacityTrack('blink', values));
    return tracks;
  }

  for (const [index, stage] of stages.entries()) {
    const values = [[0, 0]];
    for (const start of timing.events) {
      const closeStart = start + index * timing.step;
      const closeEnd = closeStart + timing.step;
      const closedStart = start + stages.length * timing.step;
      const closedEnd = closedStart + timing.hold;
      const openStart = closedEnd + (stages.length - 1 - index) * timing.step;
      const openEnd = openStart + timing.step;
      values.push(
        [closeStart, 1],
        [closeEnd, 0],
        [openStart, 1],
        [openEnd, 0],
      );
    }
    tracks.push(opacityTrack(stage, values));
  }

  if (hasClosed) {
    const values = [[0, 0]];
    for (const start of timing.events) {
      const closedStart = start + stages.length * timing.step;
      const closedEnd = closedStart + timing.hold;
      values.push([closedStart, 1], [closedEnd, 0]);
    }
    tracks.push(opacityTrack('blink', values));
  }

  return tracks;
}

/** Скрывает мимические накладки, которые не участвуют в клипе. */
function hiddenOverlayTracks(character, visibleIds = new Set()) {
  return character.overlays
    .filter((part) => !visibleIds.has(part.id))
    .map((part) => opacityTrack(part.id, [[0, 0]]));
}

/** Клип полного цикла моргания для крупного плана. */
function blinkClip(character) {
  return clipDocument(
    1800,
    [
      ...blinkTracks(character),
      ...hiddenOverlayTracks(
        character,
        new Set([
          'blink-stage-1',
          'blink-stage-2',
          'blink-stage-3',
          'blink',
        ]),
      ),
    ],
  );
}

/** Клип поднятия руки. */
function armRaiseClip(character) {
  return clipDocument(1800, [
    boneTrack('arm_l', [
      [0, 0],
      [420, -72],
      [820, -66],
      [1220, -72],
      [1800, 0],
    ]),
    boneTrack('arm_l_forearm', [
      [0, 0],
      [420, 18],
      [820, 28],
      [1220, 18],
      [1800, 0],
    ]),
    ...hiddenOverlayTracks(character),
  ]);
}

/** Клип приветствия. */
function waveClip(character) {
  return clipDocument(2400, [
    boneTrack('arm_l', [
      [0, 0],
      [360, -68],
      [620, -48],
      [880, -68],
      [1140, -48],
      [1400, -68],
      [1800, 0],
      [2400, 0],
    ]),
    boneTrack('arm_l_forearm', [
      [0, 0],
      [360, 12],
      [620, 32],
      [880, 12],
      [1140, 32],
      [1400, 12],
      [1800, 0],
      [2400, 0],
    ]),
    ...hiddenOverlayTracks(character),
  ]);
}

/** Клип движения ног. */
function legClip(character) {
  const tracks = [
    boneTrack('leg_l', [
      [0, 0],
      [500, -18],
      [1000, 0],
      [1500, 12],
      [2000, 0],
    ]),
    boneTrack('leg_r', [
      [0, 0],
      [500, 12],
      [1000, 0],
      [1500, -14],
      [2000, 0],
    ]),
  ];
  if (character.bones.some((bone) => bone.id === 'leg-l-lower')) {
    tracks.push(
      boneTrack('leg_l_lower', [
        [0, 0],
        [500, 32],
        [1000, 4],
        [1500, 18],
        [2000, 0],
      ]),
    );
  }
  if (character.bones.some((bone) => bone.id === 'leg-r-lower')) {
    tracks.push(
      boneTrack('leg_r_lower', [
        [0, 0],
        [500, 8],
        [1000, 26],
        [1500, 4],
        [2000, 0],
      ]),
    );
  }
  if (character.bones.some((bone) => bone.id === 'leg-l-foot')) {
    tracks.push(
      boneTrack('leg_l_foot', [
        [0, 0],
        [500, -12],
        [1000, 4],
        [1500, -8],
        [2000, 0],
      ]),
    );
  }
  if (character.bones.some((bone) => bone.id === 'leg-r-foot')) {
    tracks.push(
      boneTrack('leg_r_foot', [
        [0, 0],
        [500, 8],
        [1000, -6],
        [1500, 10],
        [2000, 0],
      ]),
    );
  }
  tracks.push(...hiddenOverlayTracks(character));
  return clipDocument(2000, tracks);
}

/** Короткая последовательность движений. */
function sequenceClip(character) {
  return clipDocument(6000, [
    boneTrack('body', [
      [0, 0],
      [1200, 0],
      [2400, 2],
      [3600, -1],
      [4800, 1],
      [6000, 0],
    ]),
    boneTrack('head', [
      [0, 0],
      [1200, -4],
      [2400, 3],
      [3600, -2],
      [4800, 4],
      [6000, 0],
    ]),
    boneTrack('arm_l', [
      [0, 0],
      [800, -68],
      [1400, -50],
      [2000, -68],
      [2600, 0],
      [6000, 0],
    ]),
    boneTrack('arm_l_forearm', [
      [0, 0],
      [800, 18],
      [1400, 28],
      [2000, 18],
      [2600, 0],
      [6000, 0],
    ]),
    ...blinkTracks(character),
    ...hiddenOverlayTracks(
      character,
      new Set([
        'blink-stage-1',
        'blink-stage-2',
        'blink-stage-3',
        'blink',
      ]),
    ),
  ]);
}

/** Рендерит видео из одного клипа. */
async function renderVideo(ffmpegPath, snapshot, baseLayer, camera, clip, outputPath) {
  const frameCount = Math.round((clip.durationMs / 1000) * fps);
  const frames = [];
  for (let index = 0; index < frameCount; index += 1) {
    const timeMs = (index * 1000) / fps;
    frames.push(
      renderFrame(
        snapshot,
        baseLayer,
        camera,
        [{ document: clip, startMs: 0, endMs: clip.durationMs }],
        timeMs,
      ),
    );
  }
  await encodeFrames(ffmpegPath, frames, outputPath, {
    durationSeconds: clip.durationMs / 1000,
  });
}

/** Создаёт набор кадров моргания и его contact sheet. */
async function renderBlinkSheet(
  ffmpegPath,
  snapshot,
  baseLayer,
  camera,
  character,
  outputDirectory,
  temporaryDirectory,
) {
  const clip = blinkClip(character);
  const selectedTimes = character.characterId === 'miron'
    ? [0, 320, 360, 405, 445, 500, 545, 585, 1120, 1160, 1205, 1265]
    : [0, 480, 530, 575, 625, 690, 735, 785, 1320, 1365, 1415, 1475];
  const prefix = join(temporaryDirectory, 'blink');
  for (let index = 0; index < selectedTimes.length; index += 1) {
    const frame = renderFrame(
      snapshot,
      baseLayer,
      camera,
      [{ document: clip, startMs: 0, endMs: clip.durationMs }],
      selectedTimes[index],
    );
    await writePng(
      ffmpegPath,
      frame,
      join(temporaryDirectory, `blink-${String(index + 1).padStart(2, '0')}.png`),
    );
  }
  buildTile(ffmpegPath, `${prefix}-%02d.png`, join(outputDirectory, '02-blink-cycle.jpg'), 4, 3);
}

/** Создаёт совместное сгибание рук и ног для проверки всех суставов. */
function jointFlexClip(character) {
  return clipDocument(1200, [
    boneTrack('arm_l', [
      [0, 0],
      [520, -54],
      [1200, 0],
    ]),
    boneTrack('arm_l_forearm', [
      [0, 0],
      [520, 20],
      [1200, 0],
    ]),
    boneTrack('leg_l', [
      [0, 0],
      [520, -14],
      [1200, 0],
    ]),
    boneTrack('leg_r', [
      [0, 0],
      [520, 12],
      [1200, 0],
    ]),
    boneTrack('leg_l_lower', [
      [0, 0],
      [520, 24],
      [1200, 0],
    ]),
    boneTrack('leg_r_lower', [
      [0, 0],
      [520, 16],
      [1200, 0],
    ]),
    ...hiddenOverlayTracks(character),
  ]);
}

/** Создаёт крупные планы суставов в нейтральной и согнутой позе. */
async function renderJointSheets(
  ffmpegPath,
  snapshot,
  baseLayer,
  character,
  outputDirectory,
  temporaryDirectory,
) {
  const flexClip = jointFlexClip(character);
  const neutralClip = clipDocument(100, hiddenOverlayTracks(character));
  const joints = JOINT_FOCUS[character.characterId];
  for (const [setName, clip] of [
    ['03-joints-neutral', neutralClip],
    ['04-joints-flex', flexClip],
  ]) {
    for (let index = 0; index < joints.length; index += 1) {
      const joint = joints[index];
      const camera = cameraForFocus(joint, 4.6);
      const frame = renderFrame(
        snapshot,
        baseLayer,
        camera,
        [{ document: clip, startMs: 0, endMs: clip.durationMs }],
        clip === neutralClip ? 0 : Math.min(clip.durationMs, 520),
      );
      await writePng(
        ffmpegPath,
        frame,
        join(temporaryDirectory, `${setName}-${String(index + 1).padStart(2, '0')}.png`),
      );
    }
    buildTile(
      ffmpegPath,
      join(temporaryDirectory, `${setName}-%02d.png`),
      join(outputDirectory, `${setName}.jpg`),
      4,
      3,
    );
  }
}

/** Создаёт общий лист ключевых кадров последовательности. */
async function renderSequenceSheet(
  ffmpegPath,
  snapshot,
  baseLayer,
  camera,
  character,
  outputDirectory,
  temporaryDirectory,
) {
  const clip = sequenceClip(character);
  const times = [0, 800, 1400, 2000, 3000, 4200, 5200, 5990];
  for (let index = 0; index < times.length; index += 1) {
    const frame = renderFrame(
      snapshot,
      baseLayer,
      camera,
      [{ document: clip, startMs: 0, endMs: clip.durationMs }],
      times[index],
    );
    await writePng(
      ffmpegPath,
      frame,
      join(temporaryDirectory, `sequence-${String(index + 1).padStart(2, '0')}.png`),
    );
  }
  buildTile(
    ffmpegPath,
    join(temporaryDirectory, 'sequence-%02d.png'),
    join(outputDirectory, '08-sequence-sheet.jpg'),
    4,
    2,
  );
}

/** Создаёт все материалы одного персонажа. */
async function renderCharacter(ffmpegPath, ffprobePath, character, label) {
  const profile = buildProfile(character);
  const snapshot = buildSnapshot(character, profile);
  const prepared = await prepareSceneLayers(snapshot, {
    ffmpegPath,
    ffprobePath,
  });
  const baseLayer = prepared[0];
  const outputDirectory = join(artRoot, 'quality', label, character.characterId);
  const temporaryRoot = join(process.env.LOCALAPPDATA ?? tmpdir(), 'Temp', 'opencode');
  mkdirSync(temporaryRoot, { recursive: true });
  const temporaryDirectory = mkdtempSync(join(temporaryRoot, 'mig-qc-'));
  const fullCamera = { positionX: 0.5, positionY: 0.5, scale: 1 };
  const faceCamera = cameraForFocus(FACE_FOCUS[character.characterId], 4);

  try {
    const neutralClip = clipDocument(100, hiddenOverlayTracks(character));
    const neutralFrame = renderFrame(
      snapshot,
      baseLayer,
      faceCamera,
      [{ document: neutralClip, startMs: 0, endMs: neutralClip.durationMs }],
      0,
    );
    await writePng(ffmpegPath, neutralFrame, join(outputDirectory, '01-face-open.png'));

    const happyTrack = opacityTrack('expression-happy', [[0, 1]]);
    const happyFrame = renderFrame(
      snapshot,
      baseLayer,
      faceCamera,
      [
        {
          document: clipDocument(
            100,
            [
              happyTrack,
              ...hiddenOverlayTracks(character, new Set(['expression-happy'])),
            ],
          ),
          startMs: 0,
          endMs: 100,
        },
      ],
      0,
    );
    await writePng(ffmpegPath, happyFrame, join(outputDirectory, '01b-face-happy.png'));

    await renderBlinkSheet(
      ffmpegPath,
      snapshot,
      baseLayer,
      faceCamera,
      character,
      outputDirectory,
      temporaryDirectory,
    );
    await renderVideo(
      ffmpegPath,
      snapshot,
      baseLayer,
      faceCamera,
      blinkClip(character),
      join(outputDirectory, '02-blink-cycle.mp4'),
    );
    await renderJointSheets(
      ffmpegPath,
      snapshot,
      baseLayer,
      character,
      outputDirectory,
      temporaryDirectory,
    );
    await renderVideo(
      ffmpegPath,
      snapshot,
      baseLayer,
      fullCamera,
      armRaiseClip(character),
      join(outputDirectory, '05-arm-raise.mp4'),
    );
    await renderVideo(
      ffmpegPath,
      snapshot,
      baseLayer,
      fullCamera,
      waveClip(character),
      join(outputDirectory, '06-wave.mp4'),
    );
    await renderVideo(
      ffmpegPath,
      snapshot,
      baseLayer,
      fullCamera,
      legClip(character),
      join(outputDirectory, '07-legs.mp4'),
    );
    await renderVideo(
      ffmpegPath,
      snapshot,
      baseLayer,
      fullCamera,
      sequenceClip(character),
      join(outputDirectory, '09-sequence.mp4'),
    );
    await renderSequenceSheet(
      ffmpegPath,
      snapshot,
      baseLayer,
      fullCamera,
      character,
      outputDirectory,
      temporaryDirectory,
    );

    const files = readdirSync(outputDirectory).filter((name) => name !== 'report.json');
    const report = {
      character: character.characterId,
      displayName: character.displayName,
      label,
      width: frameWidth,
      height: frameHeight,
      fps,
      files: files.map((name) => {
        const path = join(outputDirectory, name);
        const bytes = readFileSync(path);
        return {
          name,
          sizeBytes: bytes.length,
          sha256: createHash('sha256').update(bytes).digest('hex'),
        };
      }),
    };
    writeFileSync(
      join(outputDirectory, 'report.json'),
      `${JSON.stringify(report, null, 2)}\n`,
      'utf8',
    );
    return report;
  } finally {
    rmSync(temporaryDirectory, { recursive: true, force: true });
  }
}

async function main() {
  const { label, character: selectedCharacter } = parseArgs();
  const ffmpeg = findFfmpeg(repoRoot);
  const ffprobe = findFfprobe(repoRoot);
  if (ffmpeg === null || ffprobe === null) {
    throw new Error('Для контрольного рендера нужны FFmpeg и FFprobe.');
  }
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const characters = manifest.characters.filter(
    (character) => selectedCharacter === null || character.characterId === selectedCharacter,
  );
  const reports = [];
  for (const character of characters) {
    const outputDirectory = join(artRoot, 'quality', label, character.characterId);
    mkdirSync(outputDirectory, { recursive: true });
    reports.push(
      await renderCharacter(ffmpeg.path, ffprobe.path, character, label),
    );
  }
  const reportPath = join(artRoot, 'quality', label, 'report.json');
  mkdirSync(join(artRoot, 'quality', label), { recursive: true });
  writeFileSync(
    reportPath,
    `${JSON.stringify({ label, characters: reports }, null, 2)}\n`,
    'utf8',
  );
  console.log(`Контрольные материалы «${label}» готовы: ${reportPath}`);
}

await main();
