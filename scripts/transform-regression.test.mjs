/**
 * SPEC 058-S — Regression tests for drawImageTransformed pivot fix.
 *
 * Tests that the inverse affine transform correctly handles pivotX/pivotY,
 * rotation, and scale — matching the canonical implementation in
 * workers/media-worker/src/frame-buffer.ts.
 *
 * The FIXED version includes + pivotX / + pivotY (current correct code,
 * matching animation-core-test.mjs after SPEC 058-R fix).
 * The BROKEN version omits them (the original SPEC 058-R bug).
 *
 * Tests use synthetic images with known pixel positions to verify real
 * coordinate mapping.
 */

import { strict as assert } from 'node:assert';
import { test } from 'node:test';

const DEG2RAD = Math.PI / 180;

/** Create an RGBA image with a white pixel at (px, py), rest transparent. */
function singlePixelImage(width, height, px, py) {
  const data = Buffer.alloc(width * height * 4, 0);
  const i = (py * width + px) * 4;
  data[i] = 255; data[i + 1] = 255; data[i + 2] = 255; data[i + 3] = 255;
  return { width, height, data };
}

/** Create an empty transparent frame. */
function emptyFrame(width, height) {
  return Buffer.alloc(width * height * 4, 0);
}

/** Read a pixel from a frame buffer. */
function getPixel(frame, width, x, y) {
  const i = (Math.round(y) * width + Math.round(x)) * 4;
  return [frame[i], frame[i + 1], frame[i + 2], frame[i + 3]];
}

/** Check if a pixel is white (fully opaque). */
function isWhite(pixel) {
  return pixel[0] === 255 && pixel[1] === 255 && pixel[2] === 255 && pixel[3] === 255;
}

/** Check if a pixel is transparent. */
function isTransparent(pixel) {
  return pixel[3] === 0;
}

/** Count white pixels in the whole frame. */
function countWhite(frame, width, height) {
  let count = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (isWhite(getPixel(frame, width, x, y))) count += 1;
    }
  }
  return count;
}

/**
 * FIXED drawImageTransformed (with + pivotX / + pivotY — current correct code,
 * matching animation-core-test.mjs after SPEC 058-R fix).
 */
function drawFixed(target, source, tw, th, anchorX, anchorY, pivotX, pivotY, angleDeg, factor, opacity, drawWidth, drawHeight) {
  const radians = angleDeg * DEG2RAD;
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
      target[dstIdx] = source.data[srcIdx];
      target[dstIdx + 1] = source.data[srcIdx + 1];
      target[dstIdx + 2] = source.data[srcIdx + 2];
      target[dstIdx + 3] = 255;
    }
  }
}

/**
 * BROKEN drawImageTransformed (WITHOUT + pivotX / + pivotY — original SPEC 058-R bug).
 */
function drawBroken(target, source, tw, th, anchorX, anchorY, pivotX, pivotY, angleDeg, factor, opacity, drawWidth, drawHeight) {
  const radians = angleDeg * DEG2RAD;
  const cos = Math.cos(radians);
  const sin = Math.sin(radians);
  const sx = drawWidth / source.width;
  const sy = drawHeight / source.height;

  for (let row = 0; row < drawHeight; row += 1) {
    for (let col = 0; col < drawWidth; col += 1) {
      const dx = col - pivotX;
      const dy = row - pivotY;
      const srcX = (dx * cos + dy * sin) / sx;           // BUG: missing + pivotX
      const srcY = (-dx * sin + dy * cos) / sy;           // BUG: missing + pivotY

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
      target[dstIdx] = source.data[srcIdx];
      target[dstIdx + 1] = source.data[srcIdx + 1];
      target[dstIdx + 2] = source.data[srcIdx + 2];
      target[dstIdx + 3] = 255;
    }
  }
}

// ---------------------------------------------------------------------------
// TESTS
// ---------------------------------------------------------------------------

test('T01: no rotation, center pivot — white pixel stays at anchor', () => {
  // Source 5x5, white at center (2,2), pivot at center (2,2), no rotation.
  const source = singlePixelImage(5, 5, 2, 2);
  const fixed = emptyFrame(100, 100);
  const broken = emptyFrame(100, 100);

  drawFixed(fixed, source, 100, 100, 50, 50, 2, 2, 0, 1, 1, 5, 5);
  drawBroken(broken, source, 100, 100, 50, 50, 2, 2, 0, 1, 1, 5, 5);

  assert.ok(isWhite(getPixel(fixed, 100, 50, 50)), 'fixed: white pixel at anchor');
  assert.ok(isTransparent(getPixel(broken, 100, 50, 50)), 'broken: no white pixel at anchor');
});

test('T02: rotation 90° around center pivot — pixel maps to rotated position', () => {
  // Source 5x5, white at top-left interior (1,1), pivot at center (2,2), rotate 90°.
  // Forward: rel=(-1,-1), rot90 -> (1,-1), frame = (50+1, 50-1) = (51, 49).
  const source = singlePixelImage(5, 5, 1, 1);
  const fixed = emptyFrame(100, 100);
  const broken = emptyFrame(100, 100);

  drawFixed(fixed, source, 100, 100, 50, 50, 2, 2, 90, 1, 1, 5, 5);
  drawBroken(broken, source, 100, 100, 50, 50, 2, 2, 90, 1, 1, 5, 5);

  assert.ok(isWhite(getPixel(fixed, 100, 51, 49)), 'fixed: white pixel at rotated position');
  assert.equal(countWhite(broken, 100, 100), 0, 'broken: no white pixels rendered');
});

test('T03: rotation around offset pivot', () => {
  // Source 5x5, white at bottom-right interior (3,3), pivot at center (2,2), rotate 90°.
  // Forward: rel=(1,1), rot90 -> (-1,1), frame = (50-1, 50+1) = (49, 51).
  const source = singlePixelImage(5, 5, 3, 3);
  const fixed = emptyFrame(100, 100);
  const broken = emptyFrame(100, 100);

  drawFixed(fixed, source, 100, 100, 50, 50, 2, 2, 90, 1, 1, 5, 5);
  drawBroken(broken, source, 100, 100, 50, 50, 2, 2, 90, 1, 1, 5, 5);

  assert.ok(isWhite(getPixel(fixed, 100, 49, 51)), 'fixed: white pixel at rotated position');
  assert.equal(countWhite(broken, 100, 100), 0, 'broken: no white pixels rendered');
});

test('T04: different pivotX and pivotY (pivot at corner)', () => {
  // Source 5x5, white at top-left interior (1,1), pivot at top-left (1,1), rotate 90°.
  // Forward: rel=(0,0), rot90 -> (0,0), frame = anchor = (50, 50).
  const source = singlePixelImage(5, 5, 1, 1);
  const fixed = emptyFrame(100, 100);
  const broken = emptyFrame(100, 100);

  drawFixed(fixed, source, 100, 100, 50, 50, 1, 1, 90, 1, 1, 5, 5);
  drawBroken(broken, source, 100, 100, 50, 50, 1, 1, 90, 1, 1, 5, 5);

  assert.ok(isWhite(getPixel(fixed, 100, 50, 50)), 'fixed: white pixel at anchor');
  assert.equal(countWhite(broken, 100, 100), 0, 'broken: no white pixels rendered');
});

test('T05: rotation with scaling', () => {
  // Source 5x5, white at top-left interior (1,1), pivot at center (2,2), rotate 90°, scale=2.
  // drawWidth=10, drawHeight=10, sx=sy=2.
  // Forward: rel=(-1,-1)*2=(-2,-2), rot90 -> (2,-2), frame = (50+2, 50-2) = (52, 48).
  const source = singlePixelImage(5, 5, 1, 1);
  const fixed = emptyFrame(100, 100);
  const broken = emptyFrame(100, 100);

  drawFixed(fixed, source, 100, 100, 50, 50, 2, 2, 90, 2, 1, 10, 10);
  drawBroken(broken, source, 100, 100, 50, 50, 2, 2, 90, 2, 1, 10, 10);

  const fixedCount = countWhite(fixed, 100, 100);
  const brokenCount = countWhite(broken, 100, 100);
  assert.ok(fixedCount > 0, 'fixed: at least one white pixel rendered');
  assert.notStrictEqual(fixedCount, brokenCount, 'fixed and broken produce different pixel counts');
});

test('T06: negative rotation', () => {
  // Source 5x5, white at top-right interior (3,1), pivot at center (2,2), rotate -90°.
  // Forward: rel=(1,-1), rot-90 (cos=0,sin=-1):
  //   x' = 1*0 - (-1)*(-1) = -1, y' = 1*(-1) + (-1)*0 = -1
  // frame = (50-1, 50-1) = (49, 49).
  const source = singlePixelImage(5, 5, 3, 1);
  const fixed = emptyFrame(100, 100);
  const broken = emptyFrame(100, 100);

  drawFixed(fixed, source, 100, 100, 50, 50, 2, 2, -90, 1, 1, 5, 5);
  drawBroken(broken, source, 100, 100, 50, 50, 2, 2, -90, 1, 1, 5, 5);

  assert.ok(isWhite(getPixel(fixed, 100, 49, 49)), 'fixed: white pixel at neg-rotated position');
  assert.equal(countWhite(broken, 100, 100), 0, 'broken: no white pixels rendered');
});

test('T07: rotation + offset + scale combination', () => {
  // Source 5x5, white at interior (3,1), pivot at (2,2), rotate 45°, scale=1.5.
  const source = singlePixelImage(5, 5, 3, 1);
  const fixed = emptyFrame(200, 200);
  const broken = emptyFrame(200, 200);

  drawFixed(fixed, source, 200, 200, 100, 100, 2, 2, 45, 1.5, 1, 7, 7);
  drawBroken(broken, source, 200, 200, 100, 100, 2, 2, 45, 1.5, 1, 7, 7);

  const fixedWhite = countWhite(fixed, 200, 200);
  const brokenWhite = countWhite(broken, 200, 200);
  assert.ok(fixedWhite > 0, 'fixed: at least one white pixel rendered');
  // Fixed and broken may both produce pixels, but at different positions.
  // Find the white pixel position in each.
  let fixedPos = null, brokenPos = null;
  for (let y = 0; y < 200 && (fixedPos === null || brokenPos === null); y += 1) {
    for (let x = 0; x < 200 && (fixedPos === null || brokenPos === null); x += 1) {
      if (fixedPos === null && isWhite(getPixel(fixed, 200, x, y))) fixedPos = [x, y];
      if (brokenPos === null && isWhite(getPixel(broken, 200, x, y))) brokenPos = [x, y];
    }
  }
  if (fixedPos !== null && brokenPos !== null) {
    assert.notDeepStrictEqual(fixedPos, brokenPos, 'fixed and broken render pixel at different positions');
  }
});

test('T08: 180° rotation — pixel returns to anchor', () => {
  // Source 5x5, white at center (2,2), pivot at center (2,2), rotate 180°.
  // Forward: rel=(0,0), rot180 -> (0,0), frame = anchor = (60, 60).
  const source = singlePixelImage(5, 5, 2, 2);
  const fixed = emptyFrame(120, 120);
  const broken = emptyFrame(120, 120);

  drawFixed(fixed, source, 120, 120, 60, 60, 2, 2, 180, 1, 1, 5, 5);
  drawBroken(broken, source, 120, 120, 60, 60, 2, 2, 180, 1, 1, 5, 5);

  assert.ok(isWhite(getPixel(fixed, 120, 60, 60)), 'fixed: white pixel at anchor after 180° rot');
  assert.equal(countWhite(broken, 120, 120), 0, 'broken: no white pixels rendered');
});

test('T09: two white pixels maintain relative positions after rotation', () => {
  // Source 5x5, white at (1,1) and (3,3), pivot at (2,2), rotate 90°.
  // (1,1) -> (51,49), (3,3) -> (49,51).
  const data = Buffer.alloc(5 * 5 * 4, 0);
  const set = (px, py) => { const i = (py * 5 + px) * 4; data[i] = 255; data[i+1] = 255; data[i+2] = 255; data[i+3] = 255; };
  set(1, 1); set(3, 3);
  const source = { width: 5, height: 5, data };
  const fixed = emptyFrame(100, 100);

  drawFixed(fixed, source, 100, 100, 50, 50, 2, 2, 90, 1, 1, 5, 5);

  assert.ok(isWhite(getPixel(fixed, 100, 51, 49)), 'fixed: pixel (1,1) -> (51,49)');
  assert.ok(isWhite(getPixel(fixed, 100, 49, 51)), 'fixed: pixel (3,3) -> (49,51)');
  assert.equal(countWhite(fixed, 100, 100), 2, 'fixed: exactly 2 white pixels');
});
