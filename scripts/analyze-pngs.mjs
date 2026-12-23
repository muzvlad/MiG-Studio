/**
 * Analyze PNG geometry for Miron character parts.
 */

import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

const PARTS_DIR = 'E:/Projects/MiG-Studio/docs/art/characters/miron-gera/parts';
const FFMPEG = 'E:/Projects/MiG-Studio/tools/ffmpeg-dist/ffmpeg-9.1-essentials_build/bin/ffmpeg.exe';
const FFPROBE = 'E:/Projects/MiG-Studio/tools/ffmpeg-dist/ffmpeg-9.1-essentials_build/bin/ffprobe.exe';

function probeSize(filePath) {
  const result = spawnSync(FFPROBE, [
    '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', filePath
  ], { encoding: 'utf-8' });
  const dims = result.stdout?.trim().split(',').map(Number);
  return { width: dims?.[0] ?? 0, height: dims?.[1] ?? 0 };
}

function decodeRgba(filePath) {
  const result = spawnSync(FFMPEG, [
    '-v', 'error', '-i', filePath, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'
  ], { encoding: 'buffer', maxBuffer: 100 * 1024 * 1024 });
  if (result.status !== 0 || !result.stdout) return null;
  return result.stdout;
}

function analyzeAlphaBounds(data, width, height) {
  let minX = width, minY = height, maxX = 0, maxY = 0;
  let found = false;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4 + 3;
      if (data[i] > 10) {
        found = true;
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (!found) return null;
  return { minX, minY, maxX, maxY, contentW: maxX - minX + 1, contentH: maxY - minY + 1 };
}

const parts = [
  { id: 'head', file: 'miron-head.png' },
  { id: 'torso', file: 'miron-torso.png' },
  { id: 'neck', file: 'miron-neck.png' },
  { id: 'shoulder-l', file: 'miron-shoulder-l.png' },
  { id: 'upper-arm-l', file: 'miron-upper-arm-l.png' },
  { id: 'forearm-l', file: 'miron-forearm-l.png' },
  { id: 'hand-l', file: 'miron-hand-l.png' },
  { id: 'shoulder-r', file: 'miron-shoulder-r.png' },
  { id: 'upper-arm-r', file: 'miron-upper-arm-r.png' },
  { id: 'forearm-r', file: 'miron-forearm-r.png' },
  { id: 'hand-r', file: 'miron-hand-r.png' },
  { id: 'thigh-l', file: 'miron-thigh-l.png' },
  { id: 'knee-l', file: 'miron-knee-l.png' },
  { id: 'shin-l', file: 'miron-shin-l.png' },
  { id: 'foot-l', file: 'miron-leg-l-foot.png' },
  { id: 'thigh-r', file: 'miron-thigh-r.png' },
  { id: 'knee-r', file: 'miron-knee-r.png' },
  { id: 'shin-r', file: 'miron-shin-r.png' },
  { id: 'foot-r', file: 'miron-leg-r-foot.png' },
];

console.log('Part   | PNG Size  | Alpha Bounds       | Content WxH | Non-transparent %');
console.log('-------|-----------|--------------------|-------------|------------------');

for (const p of parts) {
  const filePath = join(PARTS_DIR, p.file);
  const size = probeSize(filePath);
  const data = decodeRgba(filePath);
  const bounds = data ? analyzeAlphaBounds(data, size.width, size.height) : null;
  const nonTransparent = bounds ? Math.round((bounds.contentW * bounds.contentH) / (size.width * size.height) * 100) : 0;
  const boundsStr = bounds ? `(${bounds.minX},${bounds.minY})-(${bounds.maxX},${bounds.maxY})` : 'empty';
  console.log(`${p.id.padEnd(6)} | ${size.width}x${size.height} | ${boundsStr.padEnd(18)} | ${bounds ? bounds.contentW + 'x' + bounds.contentH : '---'.padEnd(11)} | ${nonTransparent}%`);
}
