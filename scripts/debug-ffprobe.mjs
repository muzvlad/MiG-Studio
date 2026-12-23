/**
 * Debug: check ffprobe output for PNG files.
 */

import { spawnSync } from 'node:child_process';

const FFPROBE = 'E:/Projects/MiG-Studio/tools/ffmpeg-dist/ffmpeg-9.1-essentials_build/bin/ffprobe.exe';
const filePath = 'E:/Projects/MiG-Studio/docs/art/characters/miron-gera/parts/miron-head.png';

const result = spawnSync(FFPROBE, [
  '-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', filePath
], { encoding: 'utf-8' });

console.log('stdout:', JSON.stringify(result.stdout));
console.log('stderr:', JSON.stringify(result.stderr));
console.log('status:', result.status);

const dims = result.stdout?.trim().split(',').map(Number);
console.log('dims:', dims);
