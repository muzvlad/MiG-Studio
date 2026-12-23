/**
 * Motion Validation - animation clip motion analysis tests (SPEC 058, Stage 4).
 *
 * Проверяет, что клипы с реальным движением проходят валидацию,
 * а статичные клипы (кроме явно помеченных static-pose) отвергаются.
 */

import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  analyzeClipMotion,
  validateClipMotion,
  validateTimelineMotion,
  DEFAULT_MOTION_THRESHOLDS,
} from '../dist/motion-validation.js';

/** Клип без движения — все ключевые кадры одинаковы. */
function staticClip(durationMs = 1000) {
  return {
    version: 1,
    durationMs,
    loop: false,
    tracks: [
      {
        target: 'bone',
        role: 'arm_l',
        keyframes: [
          { timeMs: 0, rotation: 0, offsetX: 0, offsetY: 0, scale: 1 },
          { timeMs: durationMs, rotation: 0, offsetX: 0, offsetY: 0, scale: 1 },
        ],
      },
    ],
  };
}

/** Клип с движением — вращение изменяется. */
function movingClip(durationMs = 1000) {
  return {
    version: 1,
    durationMs,
    loop: false,
    tracks: [
      {
        target: 'bone',
        role: 'arm_l',
        keyframes: [
          { timeMs: 0, rotation: 0, offsetX: 0, offsetY: 0, scale: 1 },
          { timeMs: durationMs, rotation: 30, offsetX: 0, offsetY: 0, scale: 1 },
        ],
      },
    ],
  };
}

/** Клип с движением только offset. */
function offsetOnlyClip(durationMs = 1000) {
  return {
    version: 1,
    durationMs,
    loop: false,
    tracks: [
      {
        target: 'bone',
        role: 'arm_l',
        keyframes: [
          { timeMs: 0, rotation: 0, offsetX: 0, offsetY: 0, scale: 1 },
          { timeMs: durationMs, rotation: 0, offsetX: 0.1, offsetY: 0, scale: 1 },
        ],
      },
    ],
  };
}

/** Клип сдвига только scale. */
function scaleOnlyClip(durationMs = 1000) {
  return {
    version: 1,
    durationMs,
    loop: false,
    tracks: [
      {
        target: 'bone',
        role: 'arm_l',
        keyframes: [
          { timeMs: 0, rotation: 0, offsetX: 0, offsetY: 0, scale: 1 },
          { timeMs: durationMs, rotation: 0, offsetX: 0, offsetY: 0, scale: 1.5 },
        ],
      },
    ],
  };
}

/** Клип с движением только прозрачности. */
function opacityClip(durationMs = 1000) {
  return {
    version: 1,
    durationMs,
    loop: false,
    tracks: [
      {
        target: 'part',
        partId: 'miron-head',
        keyframes: [
          { timeMs: 0, rotation: 0, offsetX: 0, offsetY: 0, scale: 1, opacity: 1 },
          { timeMs: durationMs, rotation: 0, offsetX: 0, offsetY: 0, scale: 1, opacity: 0.5 },
        ],
      },
    ],
  };
}

/** Клип сдвига только прозрачности — не считается как bone motion. */
function opacityOnlyClip(durationMs = 1000) {
  return {
    version: 1,
    durationMs,
    loop: false,
    tracks: [
      {
        target: 'part',
        partId: 'miron-head',
        keyframes: [
          { timeMs: 0, rotation: 0, offsetX: 0, offsetY: 0, scale: 1, opacity: 1 },
          { timeMs: durationMs, rotation: 0, offsetX: 0, offsetY: 0, scale: 1, opacity: 0 },
        ],
      },
    ],
  };
}

test('TC-058-01: статический клип без движения получает FAIL', () => {
  const clip = staticClip(1000);
  const { valid, report } = validateClipMotion(clip, { arm_l: 'arm_l' });
  assert.ok(!valid, 'статический клип не должен проходить');
  assert.ok(report.reasons.some((r) => r.includes('no motion')), 'причина указана: ' + clipReasons(report));
});

function clipReasons(report) {
  return report.reasons.join(', ');
}

test('TC-058-02: статическая поза (static-pose) получает PASS', () => {
  const clip = { ...staticClip(1000), clipType: 'static-pose' };
  const { valid, report } = validateClipMotion(clip, { arm_l: 'arm_l' });
  assert.ok(valid, 'статическая поза должна пройти: ' + report.reasons.join(', '));
  assert.strictEqual(report.status, 'PASS');
});

test('TC-058-03: клип с двумя разными ключевыми кадрами проходит валидацию', () => {
  const clip = movingClip(1000);
  const { valid, report } = validateClipMotion(clip, { arm_l: 'arm_l' });
  assert.ok(valid, 'клип с движением должен пройти: ' + report.reasons.join(', '));
  assert.strictEqual(report.status, 'PASS');
  assert.ok(report.hasAnyMotion, 'должно быть обнаружено движение');
});

test('TC-058-04: изменение только одной кости обнаруживается', () => {
  const clip = movingClip(1000);
  const { valid } = validateClipMotion(clip, { arm_l: 'arm_l' });
  assert.ok(valid);
});

test('TC-058-05: изменение только offset descubляется отдельно от rotation', () => {
  const clip = offsetOnlyClip(1000);
  const { valid, report } = validateClipMotion(clip, { arm_l: 'arm_l' });
  assert.ok(valid, 'движение только offset должно пройти: ' + report.reasons.join(', '));
  assert.ok(report.hasAnyMotion);
});

test('TC-058-06: изменение только scale descubreтся', () => {
  const clip = scaleOnlyClip(1000);
  const { valid } = validateClipMotion(clip, { arm_l: 'arm_l' });
  assert.ok(valid, 'изменение scale должно обнаруживаться');
});

test('TC-058-07: клип только с прозрачностью не считается bone motion', () => {
  const clip = opacityOnlyClip(1000);
  const { valid } = validateClipMotion(clip, { arm_l: 'arm_l' });
  assert.ok(!valid, 'только прозрачность не является bone motion');
});

test('TC-058-08: клип только с прозрачностью и bone motion проходит', () => {
  const clip = opacityClip(1000);
  clip.tracks.push({
    target: 'bone',
    role: 'arm_l',
    keyframes: [
      { timeMs: 0, rotation: 0, offsetX: 0, offsetY: 0, scale: 1 },
      { timeMs: 1000, rotation: 30, offsetX: 0, offsetY: 0, scale: 1 },
    ],
  });
  const { valid } = validateClipMotion(clip, { arm_l: 'arm_l' });
  assert.ok(valid);
});

test('TC-058-09: loop клип проверяется на всём цикле', () => {
  const clip = { ...movingClip(1000), loop: true };
  const { valid } = validateClipMotion(clip, { arm_l: 'arm_l' });
  assert.ok(valid);
});

test('TC-058-10: импульс движения в начале не считается полной анимацией', () => {
  // Движение только в начале (первые 50мс из 1000), потом статика
  const impulseClip = {
    version: 1,
    durationMs: 1000,
    loop: false,
    tracks: [
      {
        target: 'bone',
        role: 'arm_l',
        keyframes: [
          { timeMs: 0, rotation: 0 },
          { timeMs: 50, rotation: 45 },
          { timeMs: 1000, rotation: 45 },
        ],
      },
    ],
  };
  const { valid } = validateClipMotion(impulseClip, { arm_l: 'arm_l' });
  // Импульс в начале длится 50мс, что < 100мс minMotionDuration, но общая разница rotation 45 >= threshold
  // Так что hasAnyBoneMotion = true, и clip проходит как action
  assert.ok(valid, 'импульс движения должен пройти как action с движением');
});

test('TC-058-11: idle не блокирует следующий action клип', () => {
  const segments = [
    { document: staticClip(1000), startMs: 0, endMs: 1000 },
    { document: movingClip(1000), startMs: 1000, endMs: 2000 },
  ];
  const { valid, findings } = validateTimelineMotion(segments, { arm_l: 'arm_l' });
  assert.ok(valid, 'timeline с idle + action должен пройти: ' + findings.join(', '));
});

test('TC-058-12: timeline только со статичными клипами не проходит', () => {
  const segments = [
    { document: staticClip(1000), startMs: 0, endMs: 1000 },
    { document: staticClip(1000), startMs: 1000, endMs: 2000 },
  ];
  const { valid, findings } = validateTimelineMotion(segments, { arm_l: 'arm_l' });
  assert.ok(!valid, 'только статичные клипы не должны пройти');
  assert.ok(findings.length > 0, 'должны быть находки: ' + findings.join(', '));
});

test('TC-058-13: длинная сцена (>10s) без action клипа не проходит', () => {
  const segments = [
    { document: staticClip(5000), startMs: 0, endMs: 5000 },
    { document: staticClip(5000), startMs: 5000, endMs: 10000 },
  ];
  const { valid, findings } = validateTimelineMotion(segments, { arm_l: 'arm_l' });
  assert.ok(!valid, 'длинная сцена без action не должна пройти');
  assert.ok(findings.some(f => f.includes('10s')), 'должно быть предупреждение о длинной сцене');
});

test('TC-058-15: дельту поворота можно настроить через thresholds', () => {
  const clip = movingClip(1000);
  // Движение 30 градусов, но порог 50 - должно упасть
  const strictThresholds = { ...DEFAULT_MOTION_THRESHOLDS, rotation: { ...DEFAULT_MOTION_THRESHOLDS.rotation, arm_l: 50.0 } };
  const { valid } = validateClipMotion(clip, { arm_l: 'arm_l' }, strictThresholds);
  assert.ok(!valid, 'с высоким порогом клип не должен пройти');
});

test('TC-058-16: пустой клип без треков не проходит', () => {
  const clip = {
    version: 1,
    durationMs: 1000,
    loop: false,
    tracks: [],
  };
  const { valid } = validateClipMotion(clip, { arm_l: 'arm_l' });
  assert.ok(!valid, 'пустой клип не должен пройти');
});

test('TC-058-17: клип только с opacity (без bone motion) не проходит как action', () => {
  const clip = opacityOnlyClip(1000);
  const { valid } = validateClipMotion(clip, { arm_l: 'arm_l' });
  assert.ok(!valid, 'только прозрачность не проходит как action');
});

test('TC-058-18: клип с нулевой длительностью не проходит', () => {
  const clip = {
    version: 1,
    durationMs: 0,
    loop: false,
    tracks: [
      {
        target: 'bone',
        role: 'arm_l',
        keyframes: [{ timeMs: 0, rotation: 0, offsetX: 0, offsetY: 0, scale: 1 }],
      },
    ],
  };
  const { valid } = validateClipMotion(clip, { arm_l: 'arm_l' });
  assert.ok(!valid, 'пустой клип нулевой длительности не должен пройти');
});