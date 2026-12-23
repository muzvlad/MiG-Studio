/**
 * LEGACY DEMO: эталонный Miron/Gera render для Animation Core Test.
 * Не универсальный production pipeline.
 * SPEC-058 — Animation Core Test: Miron (5–8 сек)
 *
 * Рендерит тестовую анимацию Мирона через канонический конвейер:
 * rig.ts + animation.ts (из @mig-studio/shared) для математики poses,
 * escena-compositor-логика для композиции кадров, ffmpeg для кодирования MP4.
 *
 * Сюжет: нейтральный → поворот головы → поднятие правой руки → приветствие
 * → опускание руки → смещение веса → моргание → нейтральный.
 */

import { readFileSync, mkdirSync, existsSync, writeFileSync, unlinkSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { join } from 'node:path';

import {
  evaluateAnimationClip,
  buildAnimationPose,
  computeRigState,
  degreesToRadians,
} from '@mig-studio/shared';

const FFMPEG = 'E:/Projects/MiG-Studio/tools/ffmpeg-dist/ffmpeg-9.1-essentials_build/bin/ffmpeg.exe';
const FFMPEG_AVAILABLE = existsSync(FFMPEG);

const ROOT = 'E:/Projects/MiG-Studio';
const PROFILE_PATH = join(ROOT, 'docs/art/characters/miron-gera/quality/r3-neutral-after/miron/profile-used.json');
const PARTS_DIR = join(ROOT, 'docs/art/characters/miron-gera');
const OUT_DIR = join(ROOT, 'docs/art/characters/miron-gera/deliverables');
const MP4_PATH = join(OUT_DIR, 'miron-core-test.mp4');
const CONTACT_SHEET_PATH = join(OUT_DIR, 'miron-core-test-contact-sheet.jpg');
const FRAMES_DIR = join(OUT_DIR, 'miron-core-test-frames');

const WIDTH = 1920;
const HEIGHT = 1080;
const FPS = 24;
const DURATION_MS = 7000;
const TOTAL_FRAMES = Math.round((DURATION_MS / 1000) * FPS);

const PHASES = [
  { startMs: 0, endMs: 1000, name: 'neutral', clipId: 'neutral' },
  { startMs: 1000, endMs: 2000, name: 'headTurn', clipId: 'headTurn' },
  { startMs: 2000, endMs: 3500, name: 'raiseHand', clipId: 'raiseRightHand' },
  { startMs: 3500, endMs: 4500, name: 'greeting', clipId: 'greeting' },
  { startMs: 4500, endMs: 5500, name: 'lowerHand', clipId: 'lowerRightHand' },
  { startMs: 5500, endMs: 6500, name: 'weightShift', clipId: 'weightShift' },
  { startMs: 6500, endMs: 7000, name: 'blink', clipId: 'blink' },
  { startMs: 7000, endMs: 7500, name: 'neutral2', clipId: 'neutral' },
];

function makeClip(durationMs, tracks, loop = false, clipType) {
  return { version: 1, durationMs, loop, tracks, ...(clipType ? { clipType } : {}) };
}

function kf(timeMs, rotation = 0, offsetX = 0, offsetY = 0, scale = 1, opacity = 1) {
  return { timeMs, rotation, offsetX, offsetY, scale, opacity, interpolation: 'linear' };
}

function neutralClip(durationMs = 1000) {
  return makeClip(durationMs, [
    { target: 'bone', role: 'head', keyframes: [kf(0), kf(durationMs)] },
    { target: 'bone', role: 'arm_r', keyframes: [kf(0), kf(durationMs)] },
    { target: 'bone', role: 'arm_r_upper', keyframes: [kf(0), kf(durationMs)] },
    { target: 'bone', role: 'arm_r_forearm', keyframes: [kf(0), kf(durationMs)] },
    { target: 'bone', role: 'arm_r_hand', keyframes: [kf(0), kf(durationMs)] },
    { target: 'bone', role: 'leg_r', keyframes: [kf(0), kf(durationMs)] },
    { target: 'bone', role: 'leg_r_lower', keyframes: [kf(0), kf(durationMs)] },
    { target: 'part', partId: 'eyes-open', keyframes: [kf(0, 0, 0, 0, 1, 1), kf(durationMs, 0, 0, 0, 1, 1)] },
    { target: 'part', partId: 'blink', keyframes: [kf(0, 0, 0, 0, 1, 0), kf(durationMs, 0, 0, 0, 1, 0)] },
  ]);
}

function headTurnClip(durationMs = 1000) {
  return makeClip(durationMs, [
    { target: 'bone', role: 'head', keyframes: [kf(0, 0), kf(durationMs / 2, 20), kf(durationMs, 0)] },
  ]);
}

function raiseRightHandClip(durationMs = 1500) {
  return makeClip(durationMs, [
    { target: 'bone', role: 'arm_r', keyframes: [kf(0, 0), kf(durationMs, -50)] },
    { target: 'bone', role: 'arm_r_upper', keyframes: [kf(0, 0), kf(durationMs, -40)] },
    { target: 'bone', role: 'arm_r_forearm', keyframes: [kf(0, 0), kf(durationMs, 20)] },
    { target: 'bone', role: 'arm_r_hand', keyframes: [kf(0, 0), kf(durationMs, -10)] },
  ]);
}

function greetingClip(durationMs = 1000) {
  return makeClip(durationMs, [
    { target: 'bone', role: 'arm_r', keyframes: [kf(0, -50), kf(durationMs, -50)] },
    { target: 'bone', role: 'arm_r_upper', keyframes: [kf(0, -40), kf(durationMs, -40)] },
    { target: 'bone', role: 'arm_r_forearm', keyframes: [kf(0, 20), kf(durationMs, 20)] },
    { target: 'bone', role: 'arm_r_hand', keyframes: [kf(0, -10), kf(durationMs, -10)] },
  ]);
}

function lowerRightHandClip(durationMs = 1000) {
  return makeClip(durationMs, [
    { target: 'bone', role: 'arm_r', keyframes: [kf(0, -50), kf(durationMs, 0)] },
    { target: 'bone', role: 'arm_r_upper', keyframes: [kf(0, -40), kf(durationMs, 0)] },
    { target: 'bone', role: 'arm_r_forearm', keyframes: [kf(0, 20), kf(durationMs, 0)] },
    { target: 'bone', role: 'arm_r_hand', keyframes: [kf(0, -10), kf(durationMs, 0)] },
  ]);
}

function weightShiftClip(durationMs = 1000) {
  return makeClip(durationMs, [
    { target: 'bone', role: 'leg_r', keyframes: [kf(0, 0), kf(durationMs / 2, 8), kf(durationMs, 4)] },
    { target: 'bone', role: 'leg_r_lower', keyframes: [kf(0, 0), kf(durationMs / 2, 6), kf(durationMs, 3)] },
  ]);
}

function blinkClip(durationMs = 500) {
  return makeClip(durationMs, [
    {
      target: 'part',
      partId: 'eyes-open',
      keyframes: [kf(0, 0, 0, 0, 1, 1), kf(durationMs / 2, 0, 0, 0, 1, 0), kf(durationMs, 0, 0, 0, 1, 1)],
    },
    {
      target: 'part',
      partId: 'blink',
      keyframes: [kf(0, 0, 0, 0, 1, 0), kf(durationMs / 2, 0, 0, 0, 1, 1), kf(durationMs, 0, 0, 0, 1, 0)],
    },
  ]);
}

const CLIPS = {
  neutral: neutralClip(),
  headTurn: headTurnClip(),
  raiseRightHand: raiseRightHandClip(),
  greeting: greetingClip(),
  lowerRightHand: lowerRightHandClip(),
  weightShift: weightShiftClip(),
  blink: blinkClip(),
};

function activeClip(timeMs) {
  for (const phase of PHASES) {
    if (timeMs >= phase.startMs && timeMs < phase.endMs) {
      const clip = CLIPS[phase.clipId];
      const clipTime = timeMs - phase.startMs;
      return { clip, clipTime };
    }
  }
  return null;
}

async function main() {
  console.log('[stage-5] FFmpeg available:', FFMPEG_AVAILABLE);
  console.log(`[stage-5] Rendering ${TOTAL_FRAMES} frames @ ${FPS}fps, ${DURATION_MS}ms`);

  mkdirSync(OUT_DIR, { recursive: true });
  mkdirSync(FRAMES_DIR, { recursive: true });

  const profile = JSON.parse(readFileSync(PROFILE_PATH, 'utf8'));

  const partImages = new Map();
  for (const part of profile.parts) {
    const assetPath = join(PARTS_DIR, part.assetId);
    if (!existsSync(assetPath)) {
      console.warn('[stage-5] Missing part asset:', part.assetId);
      continue;
    }
    const decoded = decodePngToRgba(assetPath);
    partImages.set(part.id, decoded);
  }

  const ffmpegArgs = [
    '-y',
    '-f', 'rawvideo',
    '-pix_fmt', 'rgba',
    '-s', `${WIDTH}x${HEIGHT}`,
    '-r', String(FPS),
    '-i', '-',
    '-c:v', 'libx264',
    '-pix_fmt', 'yuv420p',
    '-movflags', '+faststart',
    MP4_PATH,
  ];
  const ffmpeg = spawn(FFMPEG, ffmpegArgs, { stdio: ['pipe', 'ignore', 'pipe'] });
  const stdin = ffmpeg.stdin!;
  let frameIndex = 0;
  const keyFramePaths = [];

  for (let f = 0; f < TOTAL_FRAMES; f += 1) {
    const timeMs = (f / TOTAL_FRAMES) * DURATION_MS;
    const active = activeClip(timeMs);
    const state = active ? evaluateAnimationClip(active.clip, active.clipTime) : null;

    let pose = null;
    if (state) {
      pose = buildAnimationPose(profile, state);
    }
    const rigState = computeRigState(profile, pose);

    const frame = composeFrame(profile, rigState, partImages, WIDTH, HEIGHT);
    stdin.write(frame);
    frameIndex += 1;

    const isKey = f % FPS === 0 || f === 0 || f === TOTAL_FRAMES - 1;
    if (isKey) {
      const framePath = join(FRAMES_DIR, `frame_${String(f).padStart(4, '0')}_t${Math.round(timeMs / 100)}.jpg`);
      writeJpeg(frame, framePath);
      keyFramePaths.push(framePath);
    }
  }

  stdin.end();
  await new Promise<void>((resolve, reject) => {
    ffmpeg.on('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(`ffmpeg exited with code ${code}`));
    });
    ffmpeg.stderr?.on('data', () => {});
  });

  console.log(`[stage-5] Wrote ${frameIndex} frames to ${MP4_PATH}`);

  await makeContactSheet(keyFramePaths, CONTACT_SHEET_PATH);
  console.log('[stage-5] Contact sheet:', CONTACT_SHEET_PATH);
  console.log('[stage-5] Done.');
}

function composeFrame(profile, rigState, partImages, frameWidth, frameHeight) {
  const canvasHeight = Math.max(2, Math.round(1.0 * frameHeight));
  const canvasWidth = Math.max(2, Math.round((canvasHeight * profile.canvas.width) / Math.max(1, profile.canvas.height)));
  const centerX = frameWidth / 2;
  const centerY = frameHeight / 2;

  const frame = Buffer.alloc(frameWidth * frameHeight * 4, 0); // transparent

  const parts = Array.from(rigState.parts.values()).sort((a, b) => a.zIndex - b.zIndex);

  for (const part of parts) {
    const decoded = partImages.get(part.id);
    if (!decoded) continue;

    const drawWidth = Math.max(1, Math.round(canvasWidth * 0.42 * part.scale));
    const drawHeight = Math.max(1, Math.round((drawWidth * decoded.height) / Math.max(1, decoded.width)));
    const anchorX = centerX + (part.x - 0.5) * canvasWidth;
    const anchorY = centerY + (part.y - 0.5) * canvasHeight;
    const pivotX = part.pivotX * drawWidth;
    const pivotY = part.pivotY * drawHeight;

    drawImageTransformed(
      frame, decoded, frameWidth, frameHeight,
      anchorX, anchorY, pivotX, pivotY, part.angle, 1, part.opacity,
      drawWidth, drawHeight,
    );
  }

  return frame;
}

function drawImageTransformed(
  target, source, tw, th,
  anchorX, anchorY, pivotX, pivotY,
  angleDeg, _scale, opacity,
  drawWidth, drawHeight,
) {
  const radians = degreesToRadians(angleDeg);
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);

  const sx = drawWidth / source.width;
  const sy = drawHeight / source.height;

  for (let row = 0; row < drawHeight; row += 1) {
    for (let col = 0; col < drawWidth; col += 1) {
      const dx = col - pivotX;
      const dy = row - pivotY;
      const srcX = (dx * cos + dy * sin) / sx + pivotX;
      const srcY = (-dx * sin + dy * cos) / sy + pivotY;

      const sx0 = Math.floor(srcX);
      const sy0 = Math.floor(srcY);
      if (sx0 < 0 || sy0 < 0 || sx0 >= source.width - 1 || sy0 >= source.height - 1) continue;

      const tx = anchorX - pivotX + col;
      const ty = anchorY - pivotY + row;
      if (tx < 0 || ty < 0 || tx >= tw || ty >= th) continue;

      const srcIdx = (sy0 * source.width + sx0) * 4;
      const srcA = source.data[srcIdx + 3] * opacity;
      if (srcA <= 0) continue;

      const dstIdx = (Math.round(ty) * tw + Math.round(tx)) * 4;
      const invA = 255 - srcA;
      target[dstIdx] = (source.data[srcIdx] * srcA + target[dstIdx] * invA) / 255;
      target[dstIdx + 1] = (source.data[srcIdx + 1] * srcA + target[dstIdx + 1] * invA) / 255;
      target[dstIdx + 2] = (source.data[srcIdx + 2] * srcA + target[dstIdx + 2] * invA) / 255;
      target[dstIdx + 3] = 255;
    }
  }
}

function decodePngToRgba(filePath) {
  const result = spawnSync(FFMPEG, ['-v', 'error', '-i', filePath, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], {
    encoding: 'buffer',
    maxBuffer: 50 * 1024 * 1024,
  });
  if (result.status !== 0 || !result.stdout) {
    throw new Error(`ffmpeg decode failed for ${filePath}: ${result.stderr ? result.stderr.toString() : 'unknown'}`);
  }

  const ffprobe = FFMPEG.replace('ffmpeg.exe', 'ffprobe.exe');
  const probe = spawnSync(ffprobe, [
    '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', filePath,
  ], { encoding: 'utf-8' });
  const dims = probe.stdout ? probe.stdout.trim().split(',').map(Number) : [0, 0];
  const width = dims[0] || 0;
  const height = dims[1] || 0;
  const expected = width * height * 4;
  return { width, height, data: result.stdout.subarray(0, expected) };
}

function writeJpeg(frame, filePath): void {
  const tmp = filePath + '.raw';
  writeFileSync(tmp, frame);
  spawnSync(FFMPEG, [
    '-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${WIDTH}x${HEIGHT}`, '-i', tmp,
    '-q:v', '2', filePath,
  ], { stdio: 'ignore' });
  try { unlinkSync(tmp); } catch {}
}

async function makeContactSheet(framePaths, outPath): Promise<void> {
  if (framePaths.length === 0) return;
  const inputs = framePaths.flatMap((p) => ['-i', p]);
  const filter = framePaths.map((_, i) => `[${i}:v]`).join('') + `concat=n=${framePaths.length}:v=1:a=0[v]`;
  spawnSync(FFMPEG, [
    '-y', '-v', 'error', ...inputs,
    '-filter_complex', filter,
    '-map', '[v]',
    '-frames:v', '1',
    outPath,
  ], { stdio: 'ignore' });
}

main().catch((err) => {
  console.error('[stage-5] FATAL:', err);
  process.exit(1);
});
