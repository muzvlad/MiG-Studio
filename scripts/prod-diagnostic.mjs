/**
 * SPEC-058-V: Production renderer diagnostic (plain JS).
 *
 * Replicates the EXACT production rendering path from:
 * - workers/media-worker/src/scene-compositor.ts
 * - workers/media-worker/src/frame-buffer.ts
 *
 * Verifies the production drawImageTransformed is correct (it has + pivotX / + pivotY).
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

import {
  evaluateAnimationClip,
  buildAnimationPose,
  computeRigState,
  applyPartAnimationOpacity,
  applyCharacterTransform,
  degreesToRadians,
} from '@mig-studio/shared';

const FFMPEG = 'E:/Projects/MiG-Studio/tools/ffmpeg-dist/ffmpeg-9.1-essentials_build/bin/ffmpeg.exe';
const FFPROBE = 'E:/Projects/MiG-Studio/tools/ffmpeg-dist/ffmpeg-9.1-essentials_build/bin/ffprobe.exe';
const ROOT = 'E:/Projects/MiG-Studio';
const PROFILE_PATH = join(ROOT, 'docs/art/characters/miron-gera/quality/r3-neutral-after/miron/profile-used.json');
const PARTS_DIR = join(ROOT, 'docs/art/characters/miron-gera');

const WIDTH = 1920;
const HEIGHT = 1080;
const PART_WIDTH_RATIO = 0.42;

function probeSize(filePath) {
  const result = spawnSync(FFPROBE, [
    '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', filePath,
  ], { encoding: 'utf-8' });
  const dims = result.stdout ? result.stdout.trim().split(',').map(Number) : [0, 0];
  return { width: dims[0] || 0, height: dims[1] || 0 };
}

function decodeRgba(filePath) {
  const result = spawnSync(FFMPEG, ['-v', 'error', '-i', filePath, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], {
    encoding: 'buffer', maxBuffer: 100 * 1024 * 1024,
  });
  if (result.status !== 0 || !result.stdout) return null;
  const size = probeSize(filePath);
  const expected = size.width * size.height * 4;
  return { width: size.width, height: size.height, data: result.stdout.subarray(0, expected) };
}

function scaleImage(source, width, height) {
  const targetWidth = Math.max(1, Math.round(width));
  const targetHeight = Math.max(1, Math.round(height));
  const result = spawnSync(FFMPEG, [
    '-v', 'error', '-i', 'pipe:0', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${source.width}x${source.height}`,
    '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${targetWidth}x${targetHeight}`, '-',
  ], { input: source.data, encoding: 'buffer', maxBuffer: 200 * 1024 * 1024 });
  if (result.status !== 0 || !result.stdout) {
    const data = Buffer.alloc(targetWidth * targetHeight * 4, 0);
    const sx = source.width / targetWidth;
    const sy = source.height / targetHeight;
    for (let ty = 0; ty < targetHeight; ty += 1) {
      for (let tx = 0; tx < targetWidth; tx += 1) {
        const sx0 = Math.floor(tx * sx);
        const sy0 = Math.floor(sy * ty);
        const si = (sy0 * source.width + sx0) * 4;
        const di = (ty * targetWidth + tx) * 4;
        data[di] = source.data[si];
        data[di + 1] = source.data[si + 1];
        data[di + 2] = source.data[si + 2];
        data[di + 3] = source.data[si + 3];
      }
    }
    return { width: targetWidth, height: targetHeight, data };
  }
  const expected = targetWidth * targetHeight * 4;
  return { width: targetWidth, height: targetHeight, data: result.stdout.subarray(0, expected) };
}

function sampleBilinear(source, x, y, target, tw, th, tx, ty, opacity) {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const x1 = x0 + 1;
  const y1 = y0 + 1;
  const dx = x - x0;
  const dy = y - y0;

  if (x0 < 0 || y0 < 0 || x1 >= source.width || y1 >= source.height) return;

  const wa = (1 - dx) * (1 - dy);
  const wb = dx * (1 - dy);
  const wc = (1 - dx) * dy;
  const wd = dx * dy;

  const i00 = (y0 * source.width + x0) * 4;
  const i10 = (y0 * source.width + x1) * 4;
  const i01 = (y1 * source.width + x0) * 4;
  const i11 = (y1 * source.width + x1) * 4;

  const di = (Math.round(ty) * tw + Math.round(tx)) * 4;
  const invA = 255 - opacity;

  for (let c = 0; c < 3; c += 1) {
    const v = source.data[i00 + c] * wa + source.data[i10 + c] * wb + source.data[i01 + c] * wc + source.data[i11 + c] * wd;
    target[di + c] = (v * opacity + target[di + c] * invA) / 255;
  }
  target[di + 3] = 255;
}

/** Exact copy of production drawImageTransformed from frame-buffer.ts */
function drawImageTransformed(target, source, tw, th, anchorX, anchorY, pivotX, pivotY, angleDegrees, factor, opacity) {
  const radians = (angleDegrees * Math.PI) / 180;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const safeFactor = factor > 0 ? factor : 1;

  const corners = [[0, 0], [source.width, 0], [source.width, source.height], [0, source.height]];
  let minX = Number.POSITIVE_INFINITY, minY = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY, maxY = Number.NEGATIVE_INFINITY;

  for (const [cornerX, cornerY] of corners) {
    const localX = (cornerX - pivotX) * safeFactor;
    const localY = (cornerY - pivotY) * safeFactor;
    const rotatedX = anchorX + localX * cos - localY * sin;
    const rotatedY = anchorY + localX * sin + localY * cos;
    minX = Math.min(minX, rotatedX);
    minY = Math.min(minY, rotatedY);
    maxX = Math.max(maxX, rotatedX);
    maxY = Math.max(maxY, rotatedY);
  }

  const startX = Math.max(0, Math.floor(minX));
  const startY = Math.max(0, Math.floor(minY));
  const endX = Math.min(tw - 1, Math.ceil(maxX));
  const endY = Math.min(th - 1, Math.ceil(maxY));

  if (startX > endX || startY > endY) return;

  const inverseCos = cos;
  const inverseSin = -sin;

  for (let targetY = startY; targetY <= endY; targetY += 1) {
    for (let targetX = startX; targetX <= endX; targetX += 1) {
      const deltaX = targetX + 0.5 - anchorX;
      const deltaY = targetY + 0.5 - anchorY;
      const localX = (deltaX * inverseCos - deltaY * inverseSin) / safeFactor + pivotX;
      const localY = (deltaX * inverseSin + deltaY * inverseCos) / safeFactor + pivotY;

      if (localX < 0 || localY < 0 || localX >= source.width || localY >= source.height) continue;
      sampleBilinear(source, localX - 0.5, localY - 0.5, target, tw, th, targetX, targetY, opacity);
    }
  }
}

function computeCharacterPlacement(document, rigState, options) {
  const canvasHeight = Math.max(2, Math.round(options.scale * options.frameHeight));
  const canvasWidth = Math.max(
    2,
    Math.round((canvasHeight * document.canvas.width) / Math.max(1, document.canvas.height)),
  );
  const centerX = options.positionX * options.frameWidth;
  const centerY = options.positionY * options.frameHeight;

  const parts = [];
  // orderPartsByLayer: sort by zIndex then original order
  const orderedParts = [...document.parts]
    .map((part) => ({ part, state: rigState.parts.get(part.id) }))
    .filter((e) => e.state !== undefined)
    .sort((left, right) => left.state.zIndex - right.state.zIndex || left.part.zIndex - right.part.zIndex);

  for (const { part, state: partState } of orderedParts) {
    const size = options.partSizes.get(part.id);
    if (size === undefined) continue;

    const drawWidth = Math.max(1, Math.round(canvasWidth * PART_WIDTH_RATIO * partState.scale));
    const drawHeight = Math.max(1, Math.round((drawWidth * size.height) / Math.max(1, size.width)));

    parts.push({
      partId: part.id,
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
  const decoded = decodeRgba(assetPath);
  if (decoded) partImages.set(part.id, decoded);
}

const clip = neutralClip(1000);
const state = evaluateAnimationClip(clip, 500);
const pose = buildAnimationPose(profile, state);
const rigState = computeRigState(profile, pose);

const canvasHeight = HEIGHT;
const canvasWidth = Math.max(2, Math.round((canvasHeight * profile.canvas.width) / Math.max(1, profile.canvas.height)));
const centerX = WIDTH / 2;
const centerY = HEIGHT / 2;

const frame = Buffer.alloc(WIDTH * HEIGHT * 4, 0);
for (let i = 0; i < frame.length; i += 4) { frame[i] = 40; frame[i + 1] = 40; frame[i + 2] = 40; frame[i + 3] = 255; }

const partSizes = new Map();
for (const [partId, decoded] of partImages) {
  partSizes.set(partId, { width: decoded.width, height: decoded.height });
}

const placement = computeCharacterPlacement(profile, rigState, {
  frameWidth: WIDTH, frameHeight: HEIGHT,
  positionX: 0.5, positionY: 0.5, scale: 1.0,
  partSizes,
});

let totalDrawn = 0;
const partDrawInfo = [];

for (const part of placement.parts) {
  const decoded = partImages.get(part.partId);
  if (!decoded) continue;

  const drawWidth = Math.max(1, Math.round(canvasWidth * PART_WIDTH_RATIO * (rigState.parts.get(part.partId) ? rigState.parts.get(part.partId).scale : 1)));
  const drawHeight = Math.max(1, Math.round((drawWidth * decoded.height) / Math.max(1, decoded.width)));
  const scaled = scaleImage(decoded, drawWidth, drawHeight);

  drawImageTransformed(
    frame, scaled, WIDTH, HEIGHT,
    part.anchorX, part.anchorY,
    part.pivotX, part.pivotY,
    part.angle, 1, part.opacity,
  );

  totalDrawn += drawWidth * drawHeight;
  partDrawInfo.push({
    id: part.partId,
    anchorX: part.anchorX,
    anchorY: part.anchorY,
    pivotX: part.pivotX,
    pivotY: part.pivotY,
    drawWidth,
    drawHeight,
  });
}

console.log('Canvas: ' + canvasWidth + 'x' + canvasHeight + ', Frame: ' + WIDTH + 'x' + HEIGHT);
console.log('Parts drawn: ' + placement.parts.length + ', Total draw pixels: ' + totalDrawn);

for (const info of partDrawInfo) {
  console.log(info.id.padEnd(12) + ' | anchor:(' + info.anchorX.toFixed(0) + ',' + info.anchorY.toFixed(0) + ') | pivot:(' + info.pivotX.toFixed(0) + ',' + info.pivotY.toFixed(0) + ') | draw:' + info.drawWidth + 'x' + info.drawHeight);
}

writeFileSync('E:/temp/prod-frame.raw', frame);
spawnSync(FFMPEG, ['-y', '-v', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', WIDTH + 'x' + HEIGHT, '-i', 'E:/temp/prod-frame.raw', '-frames:v', '1', 'E:/temp/prod-frame.png'], { stdio: 'ignore' });
console.log('Saved production-path frame to E:/temp/prod-frame.png');
