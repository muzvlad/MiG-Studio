/**
 * Analyze a PNG frame for non-transparent pixels.
 */

import { spawnSync } from 'node:child_process';

const FFMPEG = 'E:/Projects/MiG-Studio/tools/ffmpeg-dist/ffmpeg-9.1-essentials_build/bin/ffmpeg.exe';
const filePath = 'E:/temp/prod-frame.png';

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
let opaqueCount = 0;

for (let y = 0; y < height; y += 1) {
  for (let x = 0; x < width; x += 1) {
    const i = (y * width + x) * 4;
    const r = data[i], g = data[i + 1], b = data[i + 2], a = data[i + 3];
    if (a > 0) {
      count += 1;
      if (a > 200) opaqueCount += 1;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
}

console.log('Non-transparent pixels: ' + count);
console.log('Opaque pixels: ' + opaqueCount);
if (count > 0) {
  console.log('Bounding box: (' + minX + ',' + minY + ')-(' + maxX + ',' + maxY + ')');
  console.log('Box size: ' + (maxX - minX + 1) + 'x' + (maxY - minY + 1));
}

// Sample specific areas
function checkArea(label, x0, y0, x1, y1) {
  let areaCount = 0;
  for (let y = y0; y <= y1 && y < height; y += 1) {
    for (let x = x0; x <= x1 && x < width; x += 1) {
      const i = (y * width + x) * 4;
      const a = data[i + 3];
      if (a > 0) areaCount += 1;
    }
  }
  console.log('  ' + label + ' (' + x0 + ',' + y0 + ')-(' + x1 + ',' + y1 + '): ' + areaCount + ' non-transparent pixels');
}

checkArea('head', 880, 0, 1120, 260);
checkArea('neck', 880, 200, 1020, 300);
checkArea('torso', 800, 220, 1100, 810);
checkArea('left-arm', 800, 290, 900, 370);
checkArea('right-arm', 1000, 290, 1090, 410);
checkArea('left-leg', 780, 740, 960, 990);
checkArea('right-leg', 930, 740, 1080, 990);
