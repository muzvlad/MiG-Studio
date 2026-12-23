#!/usr/bin/env node
/**
 * Каноническая сборка персонажа и контрольные материалы рига.
 *
 * Скрипт не содержит своей математики трансформаций:
 *  - профиль персонажа строится из манифеста общим кодом `@mig-studio/shared`;
 *  - состояние костей и частей считает канонический риг (`rig.ts`, `animation.ts`);
 *  - кадр собирает production-композитор worker'а (`scene-compositor.ts`).
 *
 * Манифест читается только через общий адаптер, поэтому v1 и v2 собираются
 * одинаково. Скрипт ничего не меняет: он читает манифест, собирает контрольные
 * кадры и пишет отчёт о применённых трансформациях.
 *
 * Использование:
 *   node scripts/render-miron-gera-animation-qc.mjs --label after --character miron
 *   node scripts/render-miron-gera-animation-qc.mjs --label r1-canonical-v2 --character miron
 *   node scripts/render-miron-gera-animation-qc.mjs --manifest путь/к/manifest.json
 */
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
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  buildCharacterProfileDocument,
  characterManifestPartPath,
  collectCharacterManifestBoneRoles,
  collectCharacterManifestIssues,
  collectCharacterManifestNotices,
} from '@mig-studio/shared';
import { findFfmpeg, findFfprobe } from '@mig-studio/media-core';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const artRoot = join(repoRoot, 'docs', 'art', 'characters', 'miron-gera');
const defaultManifestPath = join(artRoot, 'manifest.json');
const frameWidth = 540;
const frameHeight = 810;
const fps = 24;
const backgroundColor = '#20242c';

const { prepareSceneLayers, composeFrame, computeCharacterPlacement, computeCharacterRigState } =
  await import(new URL('../workers/media-worker/dist/scene-compositor.js', import.meta.url));

/** Мимические накладки, видимые в нейтральной позе. */
const DEFAULT_FACE_IDS = ['eyes-open', 'mouth-closed'];

/** Суставы, которые показываются крупным планом: имя и роль кости. */
const JOINT_ROLES = [
  { id: 'shoulder-l', role: 'arm_l' },
  { id: 'elbow-l', role: 'arm_l_forearm' },
  { id: 'wrist-l', role: 'arm_l_hand' },
  { id: 'shoulder-r', role: 'arm_r' },
  { id: 'elbow-r', role: 'arm_r_forearm' },
  { id: 'wrist-r', role: 'arm_r_hand' },
  { id: 'hip-l', role: 'leg_l' },
  { id: 'knee-l', role: 'leg_l_lower' },
  { id: 'ankle-l', role: 'leg_l_foot' },
  { id: 'hip-r', role: 'leg_r' },
  { id: 'knee-r', role: 'leg_r_lower' },
  { id: 'ankle-r', role: 'leg_r_foot' },
];

/** Разбирает аргументы командной строки. */
function parseArgs() {
  const args = process.argv.slice(2);
  let label = 'after';
  let character = null;
  let manifestPath = defaultManifestPath;
  let neutralOnly = false;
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
    if (value === '--manifest') {
      manifestPath = args[index + 1] ?? manifestPath;
      index += 1;
      continue;
    }
    if (value === '--neutral-only') {
      neutralOnly = true;
      continue;
    }
    throw new Error(`Неизвестный аргумент: ${value}`);
  }
  if (!/^[a-z0-9][a-z0-9-]*$/.test(label)) {
    throw new Error(
      'Метка каталога должна состоять из строчных латинских букв, цифр и дефисов.',
    );
  }
  if (character !== null && !['miron', 'gera'].includes(character)) {
    throw new Error('Персонаж должен быть miron или gera.');
  }
  return { label, character, manifestPath: resolve(manifestPath), neutralOnly };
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

/**
 * Прозрачность мимических накладок.
 *
 * Накладки, которые не участвуют в клипе, скрываются; видимые получают
 * прозрачность 1. В манифесте v2 накладки скрыты по умолчанию (opacity 0),
 * поэтому видимость задаёт клип, а не профиль.
 */
function overlayTracks(character, visibleIds = DEFAULT_FACE_IDS) {
  return (character.overlays ?? [])
    .map((part) =>
      opacityTrack(part.id, [[0, visibleIds.includes(part.id) ? 1 : 0]]),
    );
}

/** Возвращает дорожки моргания для доступных накладок. */
function blinkTracks(character) {
  const overlays = character.overlays ?? [];
  const stages = overlays
    .filter((part) => part.id.startsWith('blink-stage-'))
    .map((part) => part.id)
    .sort((left, right) => left.localeCompare(right, 'en', { numeric: true }));
  const hasClosed = overlays.some((part) => part.id === 'blink');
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

/**
 * Строит производственный профиль только для чтения из манифеста.
 *
 * Профиль собирается общим кодом: поля pivot, offset, scale, zIndex и
 * прозрачность переносятся из манифеста без изменений, роли костей берутся из
 * манифеста же (для v1 — из карты старых имён костей).
 */
function buildProfile(character) {
  return buildCharacterProfileDocument(character, {
    assetIdOf: (part) => characterManifestPartPath(part),
    includeOverlays: true,
    includeNeutralPose: false,
    voice: { voiceModelId: null, speed: 1, pitch: 0, pauseMs: 0 },
  });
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
    durationMs: 6000,
    plannedDurationMs: 6000,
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
    startMs: clip.startMs ?? 0,
    endMs: clip.endMs ?? clip.document.durationMs,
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

/**
 * Контрольные позы персонажа.
 *
 * Позы адресуют кости по семантическим ролям манифеста, поэтому одна и та же
 * проверка работает и для манифеста v1, и для v2: роль, которой в манифесте
 * нет, просто не используется.
 */
function buildPoses(character, roles) {
  const has = (role) => Object.hasOwn(roles, role);
  const poses = [];

  poses.push({
    id: '01-neutral',
    name: 'Нейтральная поза',
    document: clipDocument(100, overlayTracks(character)),
  });

  const armsUp = [];
  if (has('arm_l')) {
    armsUp.push(boneTrack('arm_l', [[0, -72], [100, -72]]));
  }
  if (has('arm_l_upper')) {
    armsUp.push(boneTrack('arm_l_upper', [[0, -8], [100, -8]]));
  }
  if (has('arm_l_forearm')) {
    armsUp.push(boneTrack('arm_l_forearm', [[0, 14], [100, 14]]));
  }
  if (has('arm_r')) {
    armsUp.push(boneTrack('arm_r', [[0, 72], [100, 72]]));
  }
  if (has('arm_r_upper')) {
    armsUp.push(boneTrack('arm_r_upper', [[0, 8], [100, 8]]));
  }
  if (has('arm_r_forearm')) {
    armsUp.push(boneTrack('arm_r_forearm', [[0, -14], [100, -14]]));
  }
  poses.push({
    id: '02-arms-up',
    name: 'Обе руки подняты',
    document: clipDocument(100, [...armsUp, ...overlayTracks(character)]),
  });

  const elbow = [];
  if (has('arm_l')) {
    elbow.push(boneTrack('arm_l', [[0, -30], [100, -30]]));
  }
  if (has('arm_l_upper')) {
    elbow.push(boneTrack('arm_l_upper', [[0, 10], [100, 10]]));
  }
  if (has('arm_l_forearm')) {
    elbow.push(boneTrack('arm_l_forearm', [[0, 62], [100, 62]]));
  }
  poses.push({
    id: '03-elbow-bend',
    name: 'Сгибание локтя',
    document: clipDocument(100, [...elbow, ...overlayTracks(character)]),
  });

  poses.push({
    id: '04-head-turn',
    name: 'Поворот головы',
    document: clipDocument(
      100,
      [
        boneTrack('head', [[0, 11], [100, 11]]),
        boneTrack('neck', [[0, 4], [100, 4]]),
        ...overlayTracks(character),
      ],
    ),
  });

  const step = [];
  if (has('leg_l')) {
    step.push(boneTrack('leg_l', [[0, -16], [100, -16]]));
  }
  if (has('leg_l_lower')) {
    step.push(boneTrack('leg_l_lower', [[0, 26], [100, 26]]));
  }
  if (has('leg_l_shin')) {
    step.push(boneTrack('leg_l_shin', [[0, -18], [100, -18]]));
  }
  if (has('leg_l_foot')) {
    step.push(boneTrack('leg_l_foot', [[0, -8], [100, -8]]));
  }
  if (has('leg_r')) {
    step.push(boneTrack('leg_r', [[0, 8], [100, 8]]));
  }
  if (has('leg_r_lower')) {
    step.push(boneTrack('leg_r_lower', [[0, -10], [100, -10]]));
  }
  poses.push({
    id: '05-leg-step',
    name: 'Шаг с согнутым коленом',
    document: clipDocument(100, [...step, ...overlayTracks(character)]),
  });

  const wrist = [];
  if (has('arm_l')) {
    wrist.push(boneTrack('arm_l', [[0, -24], [100, -24]]));
  }
  if (has('arm_l_forearm')) {
    wrist.push(boneTrack('arm_l_forearm', [[0, 26], [100, 26]]));
  }
  if (has('arm_l_hand')) {
    wrist.push(boneTrack('arm_l_hand', [[0, 28], [100, 28]]));
  }
  poses.push({
    id: '06-wrist',
    name: 'Движение кисти',
    document: clipDocument(100, [...wrist, ...overlayTracks(character)]),
  });

  return poses;
}

/** Клип поднятия руки для видеопроверки. */
function armRaiseClip(character, roles) {
  const tracks = [];
  if (Object.hasOwn(roles, 'arm_l')) {
    tracks.push(
      boneTrack('arm_l', [
        [0, 0],
        [420, -72],
        [820, -66],
        [1220, -72],
        [1800, 0],
      ]),
    );
  }
  if (Object.hasOwn(roles, 'arm_l_forearm')) {
    tracks.push(
      boneTrack('arm_l_forearm', [
        [0, 0],
        [420, 18],
        [820, 28],
        [1220, 18],
        [1800, 0],
      ]),
    );
  }
  tracks.push(...overlayTracks(character));
  return clipDocument(1800, tracks);
}

/** Клип приветствия. */
function waveClip(character, roles) {
  const tracks = [];
  if (Object.hasOwn(roles, 'arm_l')) {
    tracks.push(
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
    );
  }
  if (Object.hasOwn(roles, 'arm_l_forearm')) {
    tracks.push(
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
    );
  }
  tracks.push(...overlayTracks(character));
  return clipDocument(2400, tracks);
}

/** Клип движения ног. */
function legClip(character, roles) {
  const tracks = [];
  const add = (role, values) => {
    if (Object.hasOwn(roles, role)) {
      tracks.push(boneTrack(role, values));
    }
  };
  add('leg_l', [[0, 0], [500, -18], [1000, 0], [1500, 12], [2000, 0]]);
  add('leg_r', [[0, 0], [500, 12], [1000, 0], [1500, -14], [2000, 0]]);
  add('leg_l_lower', [[0, 0], [500, 32], [1000, 4], [1500, 18], [2000, 0]]);
  add('leg_r_lower', [[0, 0], [500, 8], [1000, 26], [1500, 4], [2000, 0]]);
  add('leg_l_foot', [[0, 0], [500, -12], [1000, 4], [1500, -8], [2000, 0]]);
  add('leg_r_foot', [[0, 0], [500, 8], [1000, -6], [1500, 10], [2000, 0]]);
  tracks.push(...overlayTracks(character));
  return clipDocument(2000, tracks);
}

/** Короткая последовательность движений. */
function sequenceClip(character, roles) {
  const tracks = [];
  const add = (role, values) => {
    if (Object.hasOwn(roles, role)) {
      tracks.push(boneTrack(role, values));
    }
  };
  add('body', [[0, 0], [1200, 0], [2400, 2], [3600, -1], [4800, 1], [6000, 0]]);
  add('head', [[0, 0], [1200, -4], [2400, 3], [3600, -2], [4800, 4], [6000, 0]]);
  add('arm_l', [[0, 0], [800, -68], [1400, -50], [2000, -68], [2600, 0], [6000, 0]]);
  add('arm_l_forearm', [[0, 0], [800, 18], [1400, 28], [2000, 18], [2600, 0], [6000, 0]]);
  tracks.push(...blinkTracks(character));
  tracks.push(
    ...overlayTracks(
      character,
      ['eyes-open', 'mouth-closed', 'blink-stage-1', 'blink-stage-2', 'blink-stage-3', 'blink'],
    ),
  );
  return clipDocument(6000, tracks);
}

/** Клип полного цикла моргания для крупного плана. */
function blinkClip(character) {
  return clipDocument(
    1800,
    [
      ...blinkTracks(character),
      ...overlayTracks(
        character,
        ['eyes-open', 'blink-stage-1', 'blink-stage-2', 'blink-stage-3', 'blink'],
      ),
    ],
  );
}

/** Создаёт совместное сгибание рук и ног для проверки всех суставов. */
function jointFlexClip(character, roles) {
  const tracks = [];
  const add = (role, values) => {
    if (Object.hasOwn(roles, role)) {
      tracks.push(boneTrack(role, values));
    }
  };
  add('arm_l', [[0, 0], [520, -54], [1200, 0]]);
  add('arm_l_forearm', [[0, 0], [520, 20], [1200, 0]]);
  add('leg_l', [[0, 0], [520, -14], [1200, 0]]);
  add('leg_r', [[0, 0], [520, 12], [1200, 0]]);
  add('leg_l_lower', [[0, 0], [520, 24], [1200, 0]]);
  add('leg_r_lower', [[0, 0], [520, 16], [1200, 0]]);
  tracks.push(...overlayTracks(character));
  return clipDocument(1200, tracks);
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

/**
 * Габариты части в кадре для отчёта.
 *
 * Считаются только для отчёта: на сборку кадра не влияют, поэтому живут здесь,
 * а не в композиторе.
 */
function reportBounds(part) {
  const radians = (part.angle * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const corners = [
    [0, 0],
    [part.drawWidth, 0],
    [part.drawWidth, part.drawHeight],
    [0, part.drawHeight],
  ].map(([x, y]) => {
    const localX = x - part.pivotX;
    const localY = y - part.pivotY;
    return [
      part.anchorX + localX * cos - localY * sin,
      part.anchorY + localX * sin + localY * cos,
    ];
  });
  const xs = corners.map((corner) => corner[0]);
  const ys = corners.map((corner) => corner[1]);
  return {
    left: Math.min(...xs),
    top: Math.min(...ys),
    right: Math.max(...xs),
    bottom: Math.max(...ys),
  };
}

/**
 * Собирает отчёт о состоянии рига для позы.
 *
 * Состояние считает канонический риг, раскладку — композитор: отчёт и кадр
 * описывают одну и ту же геометрию.
 */
function buildRigReport(profile, baseLayer, camera, clips, timeMs, label) {
  const prepared = layerFor(baseLayer, camera, clips);
  const rigState = computeCharacterRigState(
    profile,
    prepared.layer.character.segments,
    timeMs,
  );
  const partSizes = new Map();
  for (const [partId, decoded] of baseLayer.partImages) {
    partSizes.set(partId, { width: decoded.image.width, height: decoded.image.height });
  }
  const placement = computeCharacterPlacement(profile, rigState, {
    frameWidth,
    frameHeight,
    positionX: camera.positionX,
    positionY: camera.positionY,
    scale: camera.scale,
    partSizes,
  });

  const bones = [...rigState.bones.values()].map((bone) => ({
    id: bone.id,
    x: Number(bone.x.toFixed(6)),
    y: Number(bone.y.toFixed(6)),
    angle: Number(bone.angle.toFixed(3)),
    scale: Number(bone.scale.toFixed(6)),
  }));
  const parts = placement.parts.map((part) => {
    const state = rigState.parts.get(part.partId);
    const bounds = reportBounds(part);
    return {
      partId: part.partId,
      canvasX: state === undefined ? null : Number(state.x.toFixed(6)),
      canvasY: state === undefined ? null : Number(state.y.toFixed(6)),
      angle: part.angle,
      scale: state === undefined ? null : Number(state.scale.toFixed(6)),
      opacity: part.opacity,
      zIndex: part.zIndex,
      pivotX: state === undefined ? null : state.pivotX,
      pivotY: state === undefined ? null : state.pivotY,
      drawWidth: part.drawWidth,
      drawHeight: part.drawHeight,
      anchorX: Number(part.anchorX.toFixed(2)),
      anchorY: Number(part.anchorY.toFixed(2)),
      bounds: {
        left: Number(bounds.left.toFixed(2)),
        top: Number(bounds.top.toFixed(2)),
        right: Number(bounds.right.toFixed(2)),
        bottom: Number(bounds.bottom.toFixed(2)),
      },
      outsideCanvas:
        state !== undefined && (state.x < 0 || state.x > 1 || state.y < 0 || state.y > 1),
      outsideFrame:
        bounds.right < 0 ||
        bounds.left > frameWidth ||
        bounds.bottom < 0 ||
        bounds.top > frameHeight,
    };
  });

  return { label, camera, timeMs, bones, parts };
}

/** Готовит материалы сцены. */
async function prepareLayers(snapshot, ffmpegPath, ffprobePath) {
  return prepareSceneLayers(snapshot, { ffmpegPath, ffprobePath });
}

/** Собирает все материалы одного персонажа. */
async function renderCharacter(
  ffmpegPath,
  ffprobePath,
  character,
  label,
  manifestPath,
  neutralOnly,
) {
  const profile = buildProfile(character);
  const roles = collectCharacterManifestBoneRoles(character);
  const snapshot = buildSnapshot(character, profile);
  const prepared = await prepareLayers(snapshot, ffmpegPath, ffprobePath);
  const baseLayer = prepared[0];
  const outputDirectory = join(artRoot, 'quality', label, character.characterId);
  const temporaryRoot = join(process.env.LOCALAPPDATA ?? tmpdir(), 'Temp', 'opencode');
  mkdirSync(temporaryRoot, { recursive: true });
  const temporaryDirectory = mkdtempSync(join(temporaryRoot, 'mig-rig-'));
  const fullCamera = { positionX: 0.5, positionY: 0.5, scale: 1 };
  const reports = [];

  try {
    // Нейтральная сборка целиком: канонический риг без клипов.
    const neutralClip = clipDocument(100, overlayTracks(character));
    const neutralFrame = renderFrame(
      snapshot,
      baseLayer,
      fullCamera,
      [{ document: neutralClip }],
      0,
    );
    await writePng(ffmpegPath, neutralFrame, join(outputDirectory, '00-neutral-full.png'));

    // Профиль и отчёт о риге: применённые трансформации фиксируются явно.
    const writeReports = (poses, states) => {
      writeFileSync(
        join(outputDirectory, 'profile-used.json'),
        `${JSON.stringify(profile, null, 2)}\n`,
        'utf8',
      );
      const rigReport = {
        character: character.characterId,
        displayName: character.displayName,
        manifestPath: manifestPath.replaceAll('\\', '/'),
        canvas: character.canvas,
        boneRoles: roles,
        poses: poses.map((pose) => ({
          id: pose.id,
          name: pose.name,
          tracks: pose.document.tracks,
        })),
        states,
      };
      writeFileSync(
        join(outputDirectory, 'rig-report.json'),
        `${JSON.stringify(rigReport, null, 2)}\n`,
        'utf8',
      );

      const files = readdirSync(outputDirectory).filter((name) => name !== 'report.json');
      const report = {
        character: character.characterId,
        displayName: character.displayName,
        label,
        manifestPath: manifestPath.replaceAll('\\', '/'),
        width: frameWidth,
        height: frameHeight,
        fps,
        manifestIssues: collectCharacterManifestIssues(character),
        manifestNotices: collectCharacterManifestNotices(character),
        partsOutsideCanvas: states
          .flatMap((state) => state.parts)
          .filter((part) => part.outsideCanvas)
          .map((part) => part.partId),
        files: files.map((name) => {
          const bytes = readFileSync(join(outputDirectory, name));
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
    };

    // Диагностический режим: только нейтральная сборка и отчёт о геометрии.
    if (neutralOnly) {
      const neutralPose = { id: '01-neutral', name: 'Нейтральная поза', document: neutralClip };
      const neutralState = buildRigReport(
        profile,
        baseLayer,
        fullCamera,
        [{ document: neutralClip }],
        0,
        neutralPose.id,
      );
      return writeReports([neutralPose], [neutralState]);
    }

    // Крупный план лица: глаза и закрытый рот.
    const headBone = profile.bones.find((bone) => bone.id === 'head');
    const faceCamera = headBone === undefined
      ? fullCamera
      : cameraForFocus({ x: 0.5, y: 0.2 }, 4);
    const faceFrame = renderFrame(
      snapshot,
      baseLayer,
      faceCamera,
      [{ document: neutralClip }],
      0,
    );
    await writePng(ffmpegPath, faceFrame, join(outputDirectory, '01-face-open.png'));

    const happyTrack = opacityTrack('expression-happy', [[0, 1]]);
    const happyFrame = renderFrame(
      snapshot,
      baseLayer,
      faceCamera,
      [
        {
          document: clipDocument(
            100,
            [happyTrack, ...overlayTracks(character, ['expression-happy'])],
          ),
        },
      ],
      0,
    );
    await writePng(ffmpegPath, happyFrame, join(outputDirectory, '01b-face-happy.png'));

    // Контрольные позы и контактный лист.
    const poses = buildPoses(character, roles);
    for (let index = 0; index < poses.length; index += 1) {
      const pose = poses[index];
      // Кадр берётся внутри сегмента клипа: на его границе сегмент уже не
      // активен и поза не применилась бы.
      const poseTimeMs = pose.document.durationMs - 1;
      const frame = renderFrame(
        snapshot,
        baseLayer,
        fullCamera,
        [{ document: pose.document }],
        poseTimeMs,
      );
      await writePng(
        ffmpegPath,
        frame,
        join(temporaryDirectory, `pose-${String(index + 1).padStart(2, '0')}.png`),
      );
      reports.push(
        buildRigReport(
          profile,
          baseLayer,
          fullCamera,
          [{ document: pose.document }],
          poseTimeMs,
          pose.id,
        ),
      );
    }
    buildTile(
      ffmpegPath,
      join(temporaryDirectory, 'pose-%02d.png'),
      join(outputDirectory, '03-pose-sheet.jpg'),
      3,
      2,
    );

    // Крупные планы суставов: точки берутся из канонического рига.
    const flexClip = jointFlexClip(character, roles);
    for (const [setName, clip, timeMs] of [
      ['04-joints-neutral', neutralClip, 0],
      ['05-joints-flex', flexClip, Math.min(flexClip.durationMs, 520)],
    ]) {
      const jointState = computeCharacterRigState(
        profile,
        layerFor(baseLayer, fullCamera, [{ document: clip }]).layer.character.segments,
        timeMs,
      );
      let index = 0;
      for (const joint of JOINT_ROLES) {
        const boneId = roles[joint.role];
        if (boneId === undefined) {
          continue;
        }
        const state = jointState.bones.get(boneId);
        if (state === undefined) {
          continue;
        }
        index += 1;
        const camera = cameraForFocus({ x: state.x, y: state.y }, 4.6);
        const frame = renderFrame(
          snapshot,
          baseLayer,
          camera,
          [{ document: clip }],
          timeMs,
        );
        await writePng(
          ffmpegPath,
          frame,
          join(temporaryDirectory, `${setName}-${String(index).padStart(2, '0')}.png`),
        );
      }
      if (index > 0) {
        buildTile(
          ffmpegPath,
          join(temporaryDirectory, `${setName}-%02d.png`),
          join(outputDirectory, `${setName}.jpg`),
          4,
          3,
        );
      }
    }

    // Видеопроверки движения.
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
    await renderVideo(
      ffmpegPath,
      snapshot,
      baseLayer,
      fullCamera,
      armRaiseClip(character, roles),
      join(outputDirectory, '06-arm-raise.mp4'),
    );
    await renderVideo(
      ffmpegPath,
      snapshot,
      baseLayer,
      fullCamera,
      waveClip(character, roles),
      join(outputDirectory, '07-wave.mp4'),
    );
    await renderVideo(
      ffmpegPath,
      snapshot,
      baseLayer,
      fullCamera,
      legClip(character, roles),
      join(outputDirectory, '08-legs.mp4'),
    );
    await renderVideo(
      ffmpegPath,
      snapshot,
      baseLayer,
      fullCamera,
      sequenceClip(character, roles),
      join(outputDirectory, '10-sequence.mp4'),
    );

    // Общий лист ключевых кадров последовательности.
    const sequence = sequenceClip(character, roles);
    const sequenceTimes = [0, 800, 1400, 2000, 3000, 4200, 5200, 5990];
    for (let index = 0; index < sequenceTimes.length; index += 1) {
      const frame = renderFrame(
        snapshot,
        baseLayer,
        fullCamera,
        [{ document: sequence, startMs: 0, endMs: sequence.durationMs }],
        sequenceTimes[index],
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
      join(outputDirectory, '09-sequence-sheet.jpg'),
      4,
      2,
    );

    // Профиль и отчёт о риге: применённые трансформации фиксируются явно.
    return writeReports(poses, reports);
  } finally {
    rmSync(temporaryDirectory, { recursive: true, force: true });
  }
}

async function main() {
  const { label, character: selectedCharacter, manifestPath, neutralOnly } = parseArgs();
  const ffmpeg = findFfmpeg(repoRoot);
  const ffprobe = findFfprobe(repoRoot);
  if (ffmpeg === null || ffprobe === null) {
    throw new Error('Для контрольного рендера нужны FFmpeg и FFprobe.');
  }
  if (!existsSync(manifestPath)) {
    throw new Error(`Манифест не найден: ${manifestPath}`);
  }
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const characters = manifest.characters.filter(
    (character) => selectedCharacter === null || character.characterId === selectedCharacter,
  );
  if (characters.length === 0) {
    throw new Error('В манифесте нет подходящих персонажей.');
  }

  const outputRoot = join(artRoot, 'quality', label);
  mkdirSync(outputRoot, { recursive: true });
  writeFileSync(
    join(outputRoot, 'manifest-used.json'),
    `${JSON.stringify(manifest, null, 2)}\n`,
    'utf8',
  );

  const reports = [];
  for (const character of characters) {
    const outputDirectory = join(outputRoot, character.characterId);
    mkdirSync(outputDirectory, { recursive: true });
    reports.push(
      await renderCharacter(
        ffmpeg.path,
        ffprobe.path,
        character,
        label,
        manifestPath,
        neutralOnly,
      ),
    );
  }
  const reportPath = join(outputRoot, 'report.json');
  writeFileSync(
    reportPath,
    `${JSON.stringify({ label, manifestPath, characters: reports }, null, 2)}\n`,
    'utf8',
  );
  console.log(`Контрольные материалы «${label}» готовы: ${reportPath}`);
}

await main();
