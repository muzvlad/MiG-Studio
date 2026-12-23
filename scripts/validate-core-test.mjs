/**
 * Validate motion of SPEC 058 Stage 5 core test clips.
 */

import { validateClipMotion } from '../packages/shared/dist/motion-validation.js';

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
  ]);
}

function lowerRightHandClip(durationMs = 1000) {
  return makeClip(durationMs, [
    { target: 'bone', role: 'arm_r', keyframes: [kf(0, -50), kf(durationMs, 0)] },
  ]);
}

function weightShiftClip(durationMs = 1000) {
  return makeClip(durationMs, [
    { target: 'bone', role: 'leg_r', keyframes: [kf(0, 0), kf(durationMs / 2, 8), kf(durationMs, 4)] },
  ]);
}

function blinkClip(durationMs = 500) {
  return makeClip(durationMs, [
    {
      target: 'part',
      partId: 'eyes-open',
      keyframes: [kf(0, 0, 0, 0, 1, 1), kf(durationMs / 2, 0, 0, 0, 1, 0), kf(durationMs, 0, 0, 0, 1, 1)],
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

let allPass = true;
for (const [name, clip] of Object.entries(CLIPS)) {
  const { valid, report } = validateClipMotion(clip, { arm_r: 'arm_r', head: 'head', leg_r: 'leg_r' });
  const status = valid ? 'PASS' : 'FAIL';
  if (!valid) allPass = false;
  console.log(`${status}: ${name} (${report.clipType}, hasMotion=${report.hasAnyMotion}, maxRot=${report.maxRotationDelta.toFixed(2)}, reasons=${report.reasons.join('; ')})`);
}

console.log(allPass ? '\nAll core test clips pass motion validation.' : '\nSome clips FAIL motion validation.');
process.exit(allPass ? 0 : 1);
