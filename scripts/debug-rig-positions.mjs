/**
 * Debug script: compute exact frame positions for all Miron parts.
 * Matches the canonical rig math and composeFrame logic from animation-core-test.mjs.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const PROFILE_PATH = 'E:/Projects/MiG-Studio/docs/art/characters/miron-gera/quality/r3-neutral-after/miron/profile-used.json';
const PARTS_DIR = 'E:/Projects/MiG-Studio/docs/art/characters/miron-gera/parts';
const FFMPEG = 'E:/Projects/MiG-Studio/tools/ffmpeg-dist/ffmpeg-9.1-essentials_build/bin/ffmpeg.exe';
const FFPROBE = 'E:/Projects/MiG-Studio/tools/ffmpeg-dist/ffmpeg-9.1-essentials_build/bin/ffprobe.exe';

const FRAME_WIDTH = 1920;
const FRAME_HEIGHT = 1080;

function degreesToRadians(deg) { return deg * Math.PI / 180; }

function probeSize(filePath) {
  const result = spawnSync(FFPROBE, [
    '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', filePath
  ], { encoding: 'utf-8' });
  const dims = result.stdout?.trim().split(',').map(Number);
  return { width: dims?.[0] ?? 0, height: dims?.[1] ?? 0 };
}

// --- Canonical rig computation (from rig.ts) ---

function computeBoneState(bone, byId, poseTransforms, visited, canvasWidth, canvasHeight) {
  if (visited.has(bone.id)) return null;
  const transform = poseTransforms.get(bone.id);
  const rotation = transform?.rotation ?? bone.rotation;
  const offsetX = transform?.offsetX ?? bone.offsetX;
  const offsetY = transform?.offsetY ?? bone.offsetY;
  const scale = transform?.scale ?? 1;

  const parent = bone.parentId === null ? undefined : byId.get(bone.parentId);
  if (parent === undefined) {
    return { id: bone.id, x: offsetX, y: offsetY, angle: rotation, scale };
  }

  const nextVisited = new Set(visited);
  nextVisited.add(bone.id);
  const parentState = computeBoneState(parent, byId, poseTransforms, nextVisited, canvasWidth, canvasHeight);
  if (!parentState) return null;

  const radians = degreesToRadians(parentState.angle);
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const pixelOffsetX = offsetX * canvasWidth * parentState.scale;
  const pixelOffsetY = offsetY * canvasHeight * parentState.scale;

  return {
    id: bone.id,
    x: parentState.x + (pixelOffsetX * cos - pixelOffsetY * sin) / canvasWidth,
    y: parentState.y + (pixelOffsetX * sin + pixelOffsetY * cos) / canvasHeight,
    angle: parentState.angle + rotation,
    scale: parentState.scale * scale,
  };
}

function computePartState(part, boneState, canvasWidth, canvasHeight) {
  if (boneState === null) {
    return { id: part.id, x: part.offsetX, y: part.offsetY, angle: part.rotation, scale: part.scale, opacity: part.opacity ?? 1, zIndex: part.zIndex, pivotX: part.pivotX, pivotY: part.pivotY };
  }

  const radians = degreesToRadians(boneState.angle);
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const pixelOffsetX = part.offsetX * canvasWidth * boneState.scale;
  const pixelOffsetY = part.offsetY * canvasHeight * boneState.scale;

  return {
    id: part.id,
    x: boneState.x + (pixelOffsetX * cos - pixelOffsetY * sin) / canvasWidth,
    y: boneState.y + (pixelOffsetX * sin + pixelOffsetY * cos) / canvasHeight,
    angle: boneState.angle + part.rotation,
    scale: boneState.scale * part.scale,
    opacity: part.opacity ?? 1,
    zIndex: part.zIndex,
    pivotX: part.pivotX,
    pivotY: part.pivotY,
  };
}

// --- Main ---

const profile = JSON.parse(readFileSync(PROFILE_PATH, 'utf8'));
const canvasW = profile.canvas.width;
const canvasH = profile.canvas.height;

// Build pose transforms (empty for neutral)
const poseTransforms = new Map();

// Compute bone states
const byId = new Map();
for (const bone of profile.bones) byId.set(bone.id, bone);
const boneStates = new Map();
for (const bone of profile.bones) {
  const state = computeBoneState(bone, byId, poseTransforms, new Set(), canvasW, canvasH);
  if (state) boneStates.set(bone.id, state);
}

// Compute part states
const partStates = new Map();
for (const part of profile.parts) {
  const boneState = part.boneId ? boneStates.get(part.boneId) ?? null : null;
  const state = computePartState(part, boneState, canvasW, canvasH);
  partStates.set(part.id, state);
}

// Compute frame positions (matches composeFrame in animation-core-test.mjs)
const canvasHeight = FRAME_HEIGHT;
const canvasWidth = Math.round((canvasHeight * canvasW) / canvasH);
const centerX = FRAME_WIDTH / 2;
const centerY = FRAME_HEIGHT / 2;

console.log(`Canvas: ${canvasW}x${canvasH} -> Frame: ${canvasWidth}x${canvasHeight} @ (${centerX}, ${centerY})`);
console.log('');
console.log('Part ID     | Canvas (x,y)     | Anchor (px)       | DrawSize (px)     | Pivot (px)        | Image Extent (px)');
console.log('------------|------------------|-------------------|-------------------|-------------------|-------------------');

const partList = [...profile.parts].sort((a, b) => a.zIndex - b.zIndex);
for (const part of profile.parts) {
  const state = partStates.get(part.id);
  if (!state) continue;
  const filePath = join(PARTS_DIR, part.assetId);
  const size = probeSize(filePath);
  
  const drawWidth = Math.max(1, Math.round(canvasWidth * 0.42 * state.scale));
  const drawHeight = Math.max(1, Math.round((drawWidth * size.height) / Math.max(1, size.width)));
  const anchorX = centerX + (state.x - 0.5) * canvasWidth;
  const anchorY = centerY + (state.y - 0.5) * canvasHeight;
  const pivotX = state.pivotX * drawWidth;
  const pivotY = state.pivotY * drawHeight;
  const extentX1 = anchorX - pivotX;
  const extentY1 = anchorY - pivotY;
  const extentX2 = anchorX - pivotX + drawWidth;
  const extentY2 = anchorY - pivotY + drawHeight;

  console.log(
    `${part.id.padEnd(11)} | (${state.x.toFixed(3)},${state.y.toFixed(3)})   | ` +
    `(${anchorX.toFixed(1)},${anchorY.toFixed(1)})   | ` +
    `${drawWidth}x${drawHeight}      | ` +
    `(${pivotX.toFixed(1)},${pivotY.toFixed(1)})   | ` +
    `(${extentX1.toFixed(1)},${extentY1.toFixed(1)})-(${extentX2.toFixed(1)},${extentY2.toFixed(1)})`
  );
}
