/**
 * Motion Validation - animation clip motion analysis.
 */

import type {
  AnimationClipDocument,
  AnimationTrack,
  AnimationKeyframe,
} from './animation.js';

export const CLIP_TYPE_VALUES = [
  'static-pose',
  'idle',
  'loop',
  'transition',
  'action',
] as const;
export type ClipType = (typeof CLIP_TYPE_VALUES)[number];

export interface BoneMotionAnalysis {
  role: string;
  keyframeCount: number;
  hasMotion: boolean;
  maxRotationDelta: number;
  maxOffsetXDelta: number;
  maxOffsetYDelta: number;
  maxScaleDelta: number;
  motionTimeRange: { start: number; end: number } | null;
  sampledValues: Array<{ timeMs: number; rotation: number; offsetX: number; offsetY: number; scale: number }>;
}

export interface PartMotionAnalysis {
  partId: string;
  keyframeCount: number;
  hasMotion: boolean;
  maxOpacityDelta: number;
  motionTimeRange: { start: number; end: number } | null;
}

export interface ClipMotionReport {
  clipId: string;
  clipType: ClipType;
  durationMs: number;
  totalKeyframes: number;
  boneAnalyses: BoneMotionAnalysis[];
  partAnalyses: PartMotionAnalysis[];
  hasAnyMotion: boolean;
  maxRotationDelta: number;
  maxOffsetDelta: number;
  maxScaleDelta: number;
  maxOpacityDelta: number;
  motionTimeRange: { start: number; end: number } | null;
  status: 'PASS' | 'FAIL' | 'WARN';
  reasons: string[];
  warnings: string[];
}

export interface MotionThresholds {
  rotation: Record<string, number>;
  offset: number;
  scale: number;
  opacity: number;
  minMotionDuration: number;
}

export const DEFAULT_MOTION_THRESHOLDS: MotionThresholds = {
  rotation: {
    body: 0.5, head: 0.5, arm_l: 2.0, arm_r: 2.0, arm_l_upper: 2.0, arm_r_upper: 2.0,
    arm_l_forearm: 2.0, arm_r_forearm: 2.0, arm_l_hand: 2.0, arm_r_hand: 2.0,
    thigh_l: 1.0, thigh_r: 1.0, knee_l: 2.0, knee_r: 2.0, shin_l: 2.0, shin_r: 2.0,
    foot_l: 1.0, foot_r: 1.0, default: 1.0,
  },
  offset: 0.002, scale: 0.02, opacity: 0.05, minMotionDuration: 100,
};

function sampleTrackValue(keyframes: readonly AnimationKeyframe[], timeMs: number, durationMs: number, field: 'rotation' | 'offsetX' | 'offsetY' | 'scale' | 'opacity'): number {
  const clamped = Math.max(0, Math.min(timeMs, durationMs));
  const keyframesArr = Array.from(keyframes);
  if (keyframesArr.length === 0) return 0;
  if (keyframesArr.length === 1) return keyframesArr[0]![field] ?? 0;
  for (let i = 0; i < keyframesArr.length - 1; i++) {
    const left = keyframesArr[i]!; const right = keyframesArr[i + 1]!;
    if (clamped >= left.timeMs && clamped <= right.timeMs) {
      const ratio = right.timeMs === left.timeMs ? 0 : (clamped - left.timeMs) / (right.timeMs - left.timeMs);
      const leftVal = left[field] ?? 0; const rightVal = right[field] ?? 0;
      if (left.interpolation === 'step') return leftVal;
      return leftVal + (rightVal - leftVal) * ratio;
    }
  }
  const last = keyframesArr[keyframesArr.length - 1]!;
  return last[field] ?? 0;
}

function sampleTrack(keyframes: readonly AnimationKeyframe[], durationMs: number, sampleCount: number, field: 'rotation' | 'offsetX' | 'offsetY' | 'scale' | 'opacity'): Array<{ timeMs: number; value: number }> {
  const samples: Array<{ timeMs: number; value: number }> = [];
  for (let i = 0; i <= sampleCount; i++) {
    const timeMs = (i / sampleCount) * durationMs;
    samples.push({ timeMs, value: sampleTrackValue(keyframes, timeMs, durationMs, field) });
  }
  return samples;
}

function analyzeBoneTrack(track: AnimationTrack, clipDurationMs: number, role: string, thresholds: MotionThresholds): BoneMotionAnalysis {
  const sampleCount = 20;
  const rotationSamples = sampleTrack(track.keyframes, clipDurationMs, sampleCount, 'rotation');
  const offsetXSamples = sampleTrack(track.keyframes, clipDurationMs, sampleCount, 'offsetX');
  const offsetYSamples = sampleTrack(track.keyframes, clipDurationMs, sampleCount, 'offsetY');
  const scaleSamples = sampleTrack(track.keyframes, clipDurationMs, sampleCount, 'scale');

  const rotationValues = rotationSamples.map(s => s.value);
  const maxRotation = Math.max(...rotationValues); const minRotation = Math.min(...rotationValues);
  const maxRotationDelta = maxRotation - minRotation;

  const offsetXValues = offsetXSamples.map(s => s.value);
  const maxOffsetX = Math.max(...offsetXValues); const minOffsetX = Math.min(...offsetXValues);
  const maxOffsetXDelta = maxOffsetX - minOffsetX;

  const offsetYValues = offsetYSamples.map(s => s.value);
  const maxOffsetY = Math.max(...offsetYValues); const minOffsetY = Math.min(...offsetYValues);
  const maxOffsetYDelta = maxOffsetY - minOffsetY;

  const scaleValues = scaleSamples.map(s => s.value);
  const maxScale = Math.max(...scaleValues); const minScale = Math.min(...scaleValues);
  const maxScaleDelta = maxScale - minScale;

  const rotationThreshold = thresholds.rotation[role] ?? thresholds.rotation.default ?? 1.0;
  const hasRotationMotion = maxRotationDelta >= rotationThreshold;
  const hasOffsetMotion = maxOffsetXDelta >= thresholds.offset || maxOffsetYDelta >= thresholds.offset;
  const hasScaleMotion = maxScaleDelta >= thresholds.scale;
  const hasMotion = hasRotationMotion || hasOffsetMotion || hasScaleMotion;

  let motionTimeRange: { start: number; end: number } | null = null;
  if (hasMotion) {
    let start: number | null = null; let end: number | null = null;
    for (let i = 0; i <= sampleCount; i++) {
      const timeMs = (i / sampleCount) * clipDurationMs;
      const rotVal = rotationSamples[i]?.value ?? 0; const prevRot = i > 0 ? rotationSamples[i - 1]?.value ?? rotVal : rotVal;
      const offX = offsetXSamples[i]?.value ?? 0; const prevOffX = i > 0 ? offsetXSamples[i - 1]?.value ?? offX : offX;
      const offY = offsetYSamples[i]?.value ?? 0; const prevOffY = i > 0 ? offsetYSamples[i - 1]?.value ?? offY : offY;
      const scVal = scaleSamples[i]?.value ?? 1; const prevSc = i > 0 ? scaleSamples[i - 1]?.value ?? scVal : scVal;
      const hasChange = Math.abs(rotVal - prevRot) >= rotationThreshold * 0.5 || Math.abs(offX - prevOffX) >= thresholds.offset * 0.5 || Math.abs(offY - prevOffY) >= thresholds.offset * 0.5 || Math.abs(scVal - prevSc) >= thresholds.scale * 0.5;
      if (hasChange) { if (start === null) start = timeMs; end = timeMs; }
    }
    if (start !== null && end !== null && end - start >= 100) { motionTimeRange = { start, end }; }
  }

  const sampledValues = rotationSamples.map(s => ({
    timeMs: s.timeMs, rotation: s.value,
    offsetX: offsetXSamples.find(o => o.timeMs === s.timeMs)?.value ?? 0,
    offsetY: offsetYSamples.find(o => o.timeMs === s.timeMs)?.value ?? 0,
    scale: scaleSamples.find(o => o.timeMs === s.timeMs)?.value ?? 1,
  }));

  return { role, keyframeCount: track.keyframes.length, hasMotion, maxRotationDelta, maxOffsetXDelta, maxOffsetYDelta, maxScaleDelta, motionTimeRange, sampledValues };
}

function analyzePartTrack(track: AnimationTrack, clipDurationMs: number, thresholds: MotionThresholds): PartMotionAnalysis {
  const samples = sampleTrack(track.keyframes, clipDurationMs, 20, 'opacity');
  const opacityValues = samples.map(s => s.value);
  const maxOpacity = Math.max(...opacityValues); const minOpacity = Math.min(...opacityValues);
  const maxOpacityDelta = maxOpacity - minOpacity;
  const hasMotion = maxOpacityDelta >= thresholds.opacity;
  let motionTimeRange: { start: number; end: number } | null = null;
  if (hasMotion) {
    let start: number | null = null; let end: number | null = null;
    for (let i = 0; i < samples.length; i++) {
      const val = samples[i]!.value; const prevVal = i > 0 ? samples[i - 1]!.value : val;
      if (Math.abs(val - prevVal) >= thresholds.opacity * 0.5) { if (start === null) start = samples[i]!.timeMs; end = samples[i]!.timeMs; }
    }
    if (start !== null && end !== null && end - start >= 100) { motionTimeRange = { start, end }; }
  }
  return { partId: '', keyframeCount: track.keyframes.length, hasMotion, maxOpacityDelta, motionTimeRange };
}

export function analyzeClipMotion(clip: AnimationClipDocument, _characterRoles: Record<string, string>, thresholds: MotionThresholds = DEFAULT_MOTION_THRESHOLDS): ClipMotionReport {
  const clipReasons: string[] = []; const clipWarnings: string[] = [];
  const boneTracks = clip.tracks.filter(track => track.target === 'bone'); const partTracks = clip.tracks.filter(track => track.target === 'part');
  const boneAnalyses: BoneMotionAnalysis[] = []; let hasAnyBoneMotion = false;
  let maxRotationDelta = 0; let maxOffsetDelta = 0; let maxScaleDelta = 0; let globalMotionStart: number | null = null; let globalMotionEnd: number | null = null;
  for (const track of boneTracks) {
    const role = track.role ?? 'unknown'; const analysis = analyzeBoneTrack(track, clip.durationMs, role, thresholds);
    boneAnalyses.push(analysis);
    if (analysis.hasMotion) { hasAnyBoneMotion = true; maxRotationDelta = Math.max(maxRotationDelta, analysis.maxRotationDelta); maxOffsetDelta = Math.max(maxOffsetDelta, analysis.maxOffsetXDelta, analysis.maxOffsetYDelta); maxScaleDelta = Math.max(maxScaleDelta, analysis.maxScaleDelta); if (analysis.motionTimeRange) { if (globalMotionStart === null || analysis.motionTimeRange.start < globalMotionStart) globalMotionStart = analysis.motionTimeRange.start; if (globalMotionEnd === null || analysis.motionTimeRange.end > globalMotionEnd) globalMotionEnd = analysis.motionTimeRange.end; } }
  }
  const partAnalyses: PartMotionAnalysis[] = []; let maxOpacityDelta = 0;
  for (const track of partTracks) {
    const analysis = analyzePartTrack(track, clip.durationMs, thresholds); analysis.partId = track.partId ?? ''; partAnalyses.push(analysis);
    if (analysis.hasMotion) { maxOpacityDelta = Math.max(maxOpacityDelta, analysis.maxOpacityDelta); }
  }
  const hasAnyMotion = hasAnyBoneMotion || partAnalyses.some(a => a.hasMotion);
  let motionTimeRange: { start: number; end: number } | null = null;
  if (globalMotionStart !== null && globalMotionEnd !== null && globalMotionEnd - globalMotionStart >= 100) { motionTimeRange = { start: globalMotionStart, end: globalMotionEnd }; }
  const clipType = inferClipType(clip, hasAnyBoneMotion);
  const { status, reasons: statusReasons, warnings: statusWarnings } = evaluateClipStatus(clip, clipType, hasAnyBoneMotion, hasAnyMotion, boneAnalyses, partAnalyses, clip.durationMs);
  clipReasons.push(...statusReasons); clipWarnings.push(...statusWarnings);
  if (clip.durationMs < 200) { clipWarnings.push('Clip very short (' + clip.durationMs + 'ms) - motion may not be noticed'); }
  return { clipId: '', clipType, durationMs: clip.durationMs, totalKeyframes: clip.tracks.reduce((sum, track) => sum + track.keyframes.length, 0), boneAnalyses, partAnalyses, hasAnyMotion, maxRotationDelta, maxOffsetDelta, maxScaleDelta, maxOpacityDelta, motionTimeRange, status, reasons: clipReasons, warnings: clipWarnings };
}

function inferClipType(clip: AnimationClipDocument, _hasBoneMotion: boolean): ClipType { 
  const explicitType = (clip as unknown as Record<string, unknown>).clipType; 
  if (explicitType === 'static-pose') return 'static-pose'; 
  if (clip.loop) return 'loop'; 
  if (clip.durationMs > 3000) return 'action'; 
  if (clip.durationMs > 1000) return 'transition'; 
  return 'action'; 
}

function evaluateClipStatus(_clip: AnimationClipDocument, clipType: ClipType, _hasBoneMotion: boolean, _hasAnyMotion: boolean, _boneAnalyses: BoneMotionAnalysis[], _partAnalyses: PartMotionAnalysis[], _durationMs: number): { status: 'PASS' | 'FAIL' | 'WARN'; reasons: string[]; warnings: string[] } {
  if (clipType === 'static-pose') { if (!_hasAnyMotion) return { status: 'PASS', reasons: ['Intentionally static pose'], warnings: [] }; else return { status: 'WARN', reasons: ['Marked static-pose but has motion'], warnings: ['Check clip type'] }; }
  if (clipType === 'idle') { if (_hasAnyMotion) return { status: 'PASS', reasons: ['Idle with background motion'], warnings: [] }; else return { status: 'WARN', reasons: ['Idle without motion may be unnoticed'], warnings: ['Add subtle breathing'] }; }
  if (['loop', 'transition', 'action'].includes(clipType)) { if (!_hasAnyMotion) return { status: 'FAIL', reasons: ['Clip type ' + clipType + ' has no motion'], warnings: [] }; if (!_hasBoneMotion) return { status: 'FAIL', reasons: ['Clip type ' + clipType + ' has no bone motion (only opacity)'], warnings: [] }; const activeBones = _boneAnalyses.filter(a => a.hasMotion); if (activeBones.length === 0) return { status: 'FAIL', reasons: ['Clip type ' + clipType + ' engages no bones'], warnings: [] }; return { status: 'PASS', reasons: ['Clip type ' + clipType + ' has motion'], warnings: [] }; }
  return { status: 'WARN', reasons: ['Unknown clip type: ' + clipType], warnings: ['Specify explicit clip type'] };
}

export function validateClipMotion(clip: AnimationClipDocument, characterRoles: Record<string, string>, thresholds: MotionThresholds = DEFAULT_MOTION_THRESHOLDS): { valid: boolean; report: ClipMotionReport } { const report = analyzeClipMotion(clip, characterRoles, thresholds); return { valid: report.status !== 'FAIL', report }; }

export function validateTimelineMotion(segments: Array<{ document: AnimationClipDocument; startMs: number; endMs: number }>, characterRoles: Record<string, string>, thresholds: MotionThresholds = DEFAULT_MOTION_THRESHOLDS): { valid: boolean; findings: string[] } {
  const findings: string[] = []; let hasAnyActionMotion = false; let totalDuration = 0;
  for (const seg of segments) { const report = analyzeClipMotion(seg.document, characterRoles, thresholds); totalDuration += seg.endMs - seg.startMs; if ((report.clipType === 'action' || report.clipType === 'transition' || report.clipType === 'loop') && report.hasAnyMotion) { hasAnyActionMotion = true; } }
  if (!hasAnyActionMotion) { findings.push('Timeline has no action/transition/loop clips with motion'); }
  if (totalDuration >= 10000 && !hasAnyActionMotion) { findings.push('Long scene (>=10s) without action/transition clips with motion'); }
  return { valid: findings.length === 0, findings };
}


