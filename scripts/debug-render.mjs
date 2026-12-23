/**
 * Quick render test: render just frame 0 and check pixel content.
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

import {
  evaluateAnimationClip,
  buildAnimationPose,
  computeRigState,
  degreesToRadians,
} from '@mig-studio/shared';

const FFMPEG = 'E:/Projects/MiG-Studio/tools/ffmpeg-dist/ffmpeg-9.1-essentials_build/bin/ffmpeg.exe';
const ROOT = 'E:/Projects/MiG-Studio';
const PROFILE_PATH = join(ROOT, 'docs/art/characters/miron-gera/quality/r3-neutral-after/miron/profile-used.json');
const PARTS_DIR = join(ROOT, 'docs/art/characters/miron-gera');

const WIDTH = 1920;
const HEIGHT = 1080;

function degreesToRadiansLocal(deg) { return deg * Math.PI / 180; }

function kf(timeMs, rotation = 0, offsetX = 0, offsetY = 0, scale = 1, opacity = 1) {
  return { timeMs, rotation, offsetX, offsetY, scale, opacity, interpolation: 'linear' };
}
function makeClip(durationMs, tracks) {
  return { version: 1, durationMs, loop: false, tracks };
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

const profile = JSON.parse(readFileSync(PROFILE_PATH, 'utf8'));

const partImages = new Map();
for (const part of profile.parts) {
  const assetPath = join(PARTS_DIR, part.assetId);
  const result = spawnSync(FFMPEG, ['-v', 'error', '-i', assetPath, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], {
    encoding: 'buffer', maxBuffer: 100 * 1024 * 1024,
  });
  const probe = spawnSync(FFMPEG.replace('ffmpeg.exe', 'ffprobe.exe'), [
    '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', assetPath,
  ], { encoding: 'utf-8' });
  const dims = probe.stdout?.trim().split(',').map(Number);
  partImages.set(part.id, { width: dims?.[0] ?? 0, height: dims?.[1] ?? 0, data: result.stdout });
}

const clip = neutralClip(1000);
const state = evaluateAnimationClip(clip, 500);
const pose = buildAnimationPose(profile, state);
const rigState = computeRigState(profile, pose);

const canvasHeight = Math.round(1.0 * HEIGHT);
const canvasWidth = Math.max(2, Math.round((canvasHeight * profile.canvas.width) / Math.max(1, profile.canvas.height)));
const centerX = WIDTH / 2;
const centerY = HEIGHT / 2;

const frame = Buffer.alloc(WIDTH * HEIGHT * 4, 0);
for (let i = 0; i < frame.length; i += 4) { frame[i] = 40; frame[i + 1] = 40; frame[i + 2] = 40; frame[i + 3] = 255; }

const parts = Array.from(rigState.parts.values()).sort((a, b) => a.zIndex - b.zIndex);
let drawnPixels = 0;

for (const part of parts) {
  const decoded = partImages.get(part.id);
  if (!decoded) continue;

  const drawWidth = Math.max(1, Math.round(canvasWidth * 0.42 * part.scale));
  const drawHeight = Math.max(1, Math.round((drawWidth * decoded.height) / Math.max(1, decoded.width)));
  const anchorX = centerX + (part.x - 0.5) * canvasWidth;
  const anchorY = centerY + (part.y - 0.5) * canvasHeight;
  const pivotX = part.pivotX * drawWidth;
  const pivotY = part.pivotY * drawHeight;

  const radians = degreesToRadiansLocal(part.angle);
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const sx = drawWidth / decoded.width;
  const sy = drawHeight / decoded.height;

  let partDrawn = 0;
  for (let row = 0; row < drawHeight; row += 1) {
    for (let col = 0; col < drawWidth; col += 1) {
      const dx = col - pivotX;
      const dy = row - pivotY;
      const srcX = (dx * cos + dy * sin) / sx + pivotX;
      const srcY = (-dx * sin + dy * cos) / sy + pivotY;

      const sx0 = Math.floor(srcX);
      const sy0 = Math.floor(srcY);
      if (sx0 < 0 || sy0 < 0 || sx0 >= decoded.width - 1 || sy0 >= decoded.height - 1) continue;

      const tx = anchorX - pivotX + col;
      const ty = anchorY - pivotY + row;
      if (tx < 0 || ty < 0 || tx >= WIDTH || ty >= HEIGHT) continue;

      const srcIdx = (sy0 * decoded.width + sx0) * 4;
      const srcA = decoded.data[srcIdx + 3] * part.opacity;
      if (srcA <= 0) continue;

      const dstIdx = (Math.round(ty) * WIDTH + Math.round(tx)) * 4;
      frame[dstIdx] = decoded.data[srcIdx];
      frame[dstIdx + 1] = decoded.data[srcIdx + 1];
      frame[dstIdx + 2] = decoded.data[srcIdx + 2];
      frame[dstIdx + 3] = 255;
      partDrawn += 1;
      drawnPixels += 1;
    }
  }
  console.log(`${part.id.padEnd(12)} | draw:${drawWidth}x${drawHeight} | anchor:(${anchorX.toFixed(0)},${anchorY.toFixed(0)}) | pivot:(${pivotX.toFixed(0)},${pivotY.toFixed(0)}) | drawn:${partDrawn}`);
}

console.log(`\nTotal drawn pixels: ${drawnPixels}`);
writeFileSync('/tmp/debug-frame.raw', frame);

// Convert to PNG for inspection
spawnSync(FFMPEG, ['-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${WIDTH}x${HEIGHT}`, '-i', '/tmp/debug-frame.raw', '-frames:v', '1', '/tmp/debug-frame.png'], { stdio: 'ignore' });
console.log('Saved debug frame to /tmp/debug-frame.png');
