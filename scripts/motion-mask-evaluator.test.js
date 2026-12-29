import test from 'node:test';
import assert from 'node:assert/strict';
import { evaluateWatermarkMasks } from './motion-mask-evaluator.js';

const frame = (overrides = {}) => ({
  clipId: 'clip-a', category: 'fixed', width: 3, height: 2,
  truthMask: [0, 1, 1, 0, 0, 0],
  predictedMask: [0, 1, 0, 0, 1, 0],
  ...overrides,
});

test('computes pixel metrics and Wilson intervals from binary masks', () => {
  const report = evaluateWatermarkMasks({ frames: [frame()] });
  assert.deepEqual(
    (({ tp, fp, fn, tn }) => ({ tp, fp, fn, tn }))(report.summary),
    { tp: 1, fp: 1, fn: 1, tn: 3 },
  );
  assert.equal(report.summary.precision, 0.5);
  assert.equal(report.summary.recall, 0.5);
  assert.equal(report.summary.iou, 1 / 3);
  assert.equal(report.summary.dice, 0.5);
  assert.ok(report.summary.precision95CI.lower < 0.5);
  assert.ok(report.summary.precision95CI.upper > 0.5);
});

test('counts protected-pixel violations and false alarms on empty frames', () => {
  const report = evaluateWatermarkMasks({ frames: [
    frame({ truthMask: [0, 0, 0, 0, 0, 0], predictedMask: [1, 0, 0, 0, 0, 0], protectedMask: [1, 0, 0, 0, 0, 0] }),
  ] });
  assert.equal(report.summary.emptyReferenceFrames, 1);
  assert.equal(report.summary.falseAlarmFrames, 1);
  assert.equal(report.summary.protectedPixels, 1);
  assert.equal(report.summary.protectedFalsePositivePixels, 1);
  assert.equal(report.summary.protectedPixelViolationRate, 1);
});

test('reports per-category and per-clip metrics without mixing identities', () => {
  const report = evaluateWatermarkMasks({ frames: [
    frame(),
    frame({ clipId: 'clip-b', category: 'negative', truthMask: [0, 0, 0, 0, 0, 0], predictedMask: [0, 0, 0, 0, 0, 0] }),
  ] });
  assert.deepEqual(Object.keys(report.byCategory), ['fixed', 'negative']);
  assert.deepEqual(Object.keys(report.byClip), ['clip-a', 'clip-b']);
  assert.equal(report.summary.clips, 2);
  assert.equal(report.summary.frames, 2);
});

test('matches connected components using the configured IoU threshold', () => {
  const report = evaluateWatermarkMasks({
    objectIouThreshold: 0.75,
    frames: [frame()],
  });
  assert.equal(report.summary.objectDetection.truePositives, 0);
  assert.equal(report.summary.objectDetection.falsePositives, 1);
  assert.equal(report.summary.objectDetection.falseNegatives, 1);
});

test('measures complete positive-frame detection per clip', () => {
  const report = evaluateWatermarkMasks({ frames: [
    frame({ truthMask: [0, 1, 0, 0, 0, 0], predictedMask: [0, 1, 0, 0, 0, 0] }),
    frame({ truthMask: [0, 1, 0, 0, 0, 0], predictedMask: [0, 0, 0, 0, 0, 0] }),
    frame({ truthMask: [0, 0, 0, 0, 0, 0], predictedMask: [0, 0, 0, 0, 0, 0] }),
  ] });
  assert.equal(report.temporalByClip[0].positiveFrameDetectionRate, 0.5);
  assert.equal(report.temporalByClip[0].allPositiveFramesDetected, false);
  assert.equal(report.summary.clipsWithAllPositiveFramesDetected, 0);
});

test('rejects invalid dimensions, non-binary masks and empty datasets', () => {
  assert.throws(() => evaluateWatermarkMasks({ frames: [] }), /au moins une/);
  assert.throws(() => evaluateWatermarkMasks({ frames: [frame({ width: 0 })] }), /dimensions/);
  assert.throws(() => evaluateWatermarkMasks({ frames: [frame({ truthMask: [0, 2, 0, 0, 0, 0] })] }), /non binaire/);
  assert.throws(() => evaluateWatermarkMasks({ frames: [frame({ predictedMask: [0] })] }), /dimensions incompatibles/);
  assert.throws(() => evaluateWatermarkMasks({ frames: [frame()] }, { objectIouThreshold: 0 }), /objectIouThreshold/);
});

test('handles undefined ratios explicitly rather than inventing zero or one', () => {
  const report = evaluateWatermarkMasks({ frames: [
    frame({ truthMask: [0, 0, 0, 0, 0, 0], predictedMask: [0, 0, 0, 0, 0, 0] }),
  ] });
  assert.equal(report.summary.precision, null);
  assert.equal(report.summary.recall, null);
  assert.equal(report.summary.iou, null);
  assert.equal(report.summary.falseAlarmRateOnEmptyFrames, 0);
});
