import test from 'node:test';
import assert from 'node:assert/strict';
import { appendRecorderChunk, calculateMeanLuma, computeDeflickerAdjustment } from './video-deflicker-core.js';
import { VIDEO_DEFLICKER_LIMITS } from './video-deflicker.js';

test('mean luminance uses weighted RGB values and ignores alpha', () => {
  const pixels = new Uint8ClampedArray([255, 255, 255, 0, 0, 0, 0, 255]);
  assert.ok(Math.abs(calculateMeanLuma(pixels) - 0.5) < 0.0001);
});

test('mean luminance rejects empty or malformed pixel buffers', () => {
  assert.throws(() => calculateMeanLuma(new Uint8ClampedArray()), TypeError);
  assert.throws(() => calculateMeanLuma(new Uint8ClampedArray([1, 2, 3])), TypeError);
});

test('first video frame establishes the reference without changing exposure', () => {
  const result = computeDeflickerAdjustment(0.4);
  assert.equal(result.gain, 1);
  assert.equal(result.baselineLuma, 0.4);
  assert.equal(result.sceneCut, false);
});

test('a bright flicker is attenuated promptly at full strength', () => {
  const result = computeDeflickerAdjustment(
    0.58,
    { baselineLuma: 0.5, gain: 1 },
    { strength: 1 }
  );
  assert.ok(result.gain <= 0.90, 'full strength should apply most of the requested attenuation immediately');
  assert.ok(result.gain >= 0.78);
  assert.ok(result.baselineLuma > 0.5);
});

test('a dark flicker is lifted promptly toward the temporal baseline', () => {
  const result = computeDeflickerAdjustment(
    0.43,
    { baselineLuma: 0.5, gain: 1 },
    { strength: 1 }
  );
  assert.ok(result.gain >= 1.08);
  assert.ok(result.gain <= 1.28);
});

test('full-strength temporal correction materially reduces alternating global brightness flicker', () => {
  const input = Array.from({ length: 80 }, (_, index) => index % 2 === 0 ? 0.5 : 0.58);
  let state = {};
  const output = input.map(luma => {
    const adjustment = computeDeflickerAdjustment(luma, state, { strength: 1 });
    state = { baselineLuma: adjustment.baselineLuma, gain: adjustment.gain };
    return luma * adjustment.gain;
  });

  const standardDeviation = values => {
    const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
    return Math.sqrt(values.reduce((sum, value) => sum + ((value - mean) ** 2), 0) / values.length);
  };
  const inputVariation = standardDeviation(input.slice(2));
  const outputVariation = standardDeviation(output.slice(2));
  assert.ok(
    outputVariation < inputVariation * 0.5,
    'synthetic global flicker variation should be reduced by at least 50%'
  );
});

test('50 percent strength applies less correction than 100 percent', () => {
  const state = { baselineLuma: 0.5, gain: 1 };
  const half = computeDeflickerAdjustment(0.58, state, { strength: 0.5 });
  const full = computeDeflickerAdjustment(0.58, state, { strength: 1 });
  assert.ok(full.gain < half.gain);
});

test('scene changes reset the reference rather than flashing the next scene', () => {
  const result = computeDeflickerAdjustment(0.9, { baselineLuma: 0.35, gain: 1.15 });
  assert.equal(result.gain, 1);
  assert.equal(result.baselineLuma, 0.9);
  assert.equal(result.sceneCut, true);
});

test('zero percent strength disables correction immediately, even after a prior gain change', () => {
  const result = computeDeflickerAdjustment(
    0.6,
    { baselineLuma: 0.5, gain: 1.2 },
    { strength: 0 }
  );
  assert.equal(result.gain, 1);
  assert.equal(result.baselineLuma, 0.6);
  assert.equal(result.sceneCut, false);
});

test('correction gain is bounded for very dark or bright frames', () => {
  const bright = computeDeflickerAdjustment(0.75, { baselineLuma: 0.3, gain: 1 });
  const dark = computeDeflickerAdjustment(0.3, { baselineLuma: 0.75, gain: 1 });
  assert.ok(bright.gain >= 0.78 && bright.gain <= 1.28);
  assert.ok(dark.gain >= 0.78 && dark.gain <= 1.28);
});

test('fully black frames are passed through without division by zero or gain amplification', () => {
  const black = computeDeflickerAdjustment(0, { baselineLuma: 0.4, gain: 1.1 });
  assert.equal(black.gain, 1);
  assert.equal(black.baselineLuma, 0);
  assert.equal(black.sceneCut, true);
});

test('the first visible frame after black establishes a fresh reference', () => {
  const result = computeDeflickerAdjustment(0.22, { baselineLuma: 0, gain: 1 });
  assert.equal(result.gain, 1);
  assert.equal(result.baselineLuma, 0.22);
  assert.equal(result.sceneCut, true);
});

test('a recorder final chunk is retained after stop has been requested', () => {
  let state = appendRecorderChunk({ chunks: [], totalBytes: 0 }, new Blob(['first']), 64);
  state = appendRecorderChunk({ ...state, stopping: true }, new Blob(['final']), 64);
  assert.equal(state.chunks.length, 2);
  assert.equal(new Blob(state.chunks).size, 10);
  assert.equal(state.exceeded, false);
});

test('recorder chunk collection enforces the output size limit', () => {
  let state = appendRecorderChunk({ chunks: [], totalBytes: 0 }, new Blob(['123456']), 10);
  state = appendRecorderChunk(state, new Blob(['78901']), 10);
  assert.equal(state.exceeded, true);
  assert.equal(state.chunks.length, 1);
});

test('the current staged duration ceiling is two minutes, with existing file limits retained', () => {
  assert.equal(VIDEO_DEFLICKER_LIMITS.maximumDurationSeconds, 120);
  assert.equal(VIDEO_DEFLICKER_LIMITS.maximumInputBytes, 20 * 1024 * 1024);
  assert.equal(VIDEO_DEFLICKER_LIMITS.maximumOutputBytes, 100 * 1024 * 1024);
});
