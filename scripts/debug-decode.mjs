/**
 * Debug: check what dimensions decodePngToRgba returns for each part.
 */

import { join } from 'node:path';
import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';

const ROOT = 'E:/Projects/MiG-Studio';
const PROFILE_PATH = join(ROOT, 'docs/art/characters/miron-gera/quality/r3-neutral-after/miron/profile-used.json');
const PARTS_DIR = join(ROOT, 'docs/art/characters/miron-gera');
const FFMPEG = 'E:/Projects/MiG-Studio/tools/ffmpeg-dist/ffmpeg-9.1-essentials_build/bin/ffmpeg.exe';
const FFPROBE = 'E:/Projects/MiG-Studio/tools/ffmpeg-dist/ffmpeg-9.1-essentials_build/bin/ffprobe.exe';

function decodePngToRgba(filePath) {
  const result = spawnSync(FFMPEG, ['-v', 'error', '-i', filePath, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], {
    encoding: 'buffer',
    maxBuffer: 100 * 1024 * 1024,
  });
  if (result.status !== 0 || !result.stdout) {
    return { error: 'ffmpeg failed', filePath };
  }

  const probe = spawnSync(FFPROBE, [
    '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', filePath,
  ], { encoding: 'utf-8' });
  const dims = probe.stdout ? probe.stdout.trim().split(',').map(Number) : [0, 0];
  const width = dims[0] || 0;
  const height = dims[1] || 0;
  return { width, height, dataLength: result.stdout.length, filePath };
}

import { readFileSync } from 'node:fs';

const profile = JSON.parse(readFileSync(PROFILE_PATH, 'utf8'));

for (const part of profile.parts) {
  const assetPath = join(PARTS_DIR, part.assetId);
  const exists = existsSync(assetPath);
  if (!exists) {
    console.log(`MISSING: ${part.assetId}`);
    continue;
  }
  const decoded = decodePngToRgba(assetPath);
  const drawWidth = Math.max(1, Math.round(475 * 0.42 * part.scale));
  const drawHeight = Math.max(1, Math.round((drawWidth * decoded.height) / Math.max(1, decoded.width)));
  console.log(`${part.id.padEnd(10)} | ${decoded.width}x${decoded.height} | draw: ${drawWidth}x${drawHeight} | ${assetPath}`);
}
