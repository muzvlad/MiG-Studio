/**
 * Analyze a frame PNG to see where non-gray pixels are.
 */

import { spawnSync } from 'node:child_process';

const FFMPEG = 'E:/Projects/MiG-Studio/tools/ffmpeg-dist/ffmpeg-9.1-essentials_build/bin/ffmpeg.exe';
const filePath = 'E:\\temp\\frame-check.png';

const result = spawnSync(FFMPEG, ['-v', 'error', '-i', filePath, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'], {
  encoding: 'buffer', maxBuffer: 200 * 1024 * 1024,
});

if (!result.stdout) {
  console.log('No output from ffmpeg');
  process.exit(1);
}

const data = result.stdout;
const width = 1920;
const height = 1080;

let minX = width, minY = height, maxX = 0, maxY = 0;
let count = 0;
const gray = 40;

for (let y = 0; y < height; y += 1) {
  for (let x = 0; x < width; x += 1) {
    const i = (y * width + x) * 4;
    const r = data[i], g = data[i + 1], b = data[i + 2], a = data[i + 3];
    if (a > 0 && (Math.abs(r - gray) > 10 || Math.abs(g - gray) > 10 || Math.abs(b - gray) > 10)) {
      count += 1;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
}

console.log(`Non-gray pixels: ${count}`);
console.log(`Bounding box: (${minX},${minY})-(${maxX},${maxY})`);
console.log(`Box size: ${maxX - minX + 1}x${maxY - minY + 1}`);

// Check specific areas for character parts
console.log('\nChecking key areas:');
function checkArea(label, x0, y0, x1, y1) {
  let areaCount = 0;
  for (let y = y0; y <= y1 && y < height; y += 1) {
    for (let x = x0; x <= x1 && x < width; x += 1) {
      const i = (y * width + x) * 4;
      const r = data[i], g = data[i + 1], b = data[i + 2], a = data[i + 3];
      if (a > 0 && (Math.abs(r - gray) > 10 || Math.abs(g - gray) > 10 || Math.abs(b - gray) > 10)) {
        areaCount += 1;
      }
    }
  }
  console.log(`  ${label} (${x0},${y0})-(${x1},${y1}): ${areaCount} non-gray pixels`);
}

// Head area (around y=250, x=976)
checkArea('head', 880, 0, 1120, 260);
// Neck area (around y=256, x=950)
checkArea('neck', 880, 200, 1020, 300);
// Torso area (around y=550, x=960)
checkArea('torso', 800, 220, 1100, 810);
// Left arm (around y=300-360, x=810-890)
checkArea('left-arm', 800, 290, 900, 370);
// Right arm (around y=290-400, x=1000-1080)
checkArea('right-arm', 1000, 290, 1090, 410);
// Left leg (around y=750-980, x=800-950)
checkArea('left-leg', 780, 740, 960, 990);
// Right leg (around y=750-980, x=940-1070)
checkArea('right-leg', 930, 740, 1080, 990);
