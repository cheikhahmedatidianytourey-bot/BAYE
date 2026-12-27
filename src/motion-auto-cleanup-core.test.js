import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MOTION_AUTO_CLEANUP_DEFAULTS,
  buildWatermarkMaskPlan,
  trackWatermarkDetections,
} from './motion-auto-cleanup-core.js';

const fixedBox = { x: 0.8, y: 0.05, width: 0.12, height: 0.08 };
const fixed = (confidence = 0.98, kind = 'watermark') => ({ kind, confidence, box: fixedBox });
const makeFrame = (frameIndex, detections, extra = {}) => ({ frameIndex, detections, ...extra });

test('links a persistent watermark across sampled frames', () => {
  const tracks = trackWatermarkDetections([
    makeFrame(0, [fixed()]), makeFrame(1, [fixed()]), makeFrame(2, [fixed()]),
  ]);
  assert.equal(tracks.length, 1);
  assert.equal(tracks[0].kind, 'watermark');
  assert.equal(tracks[0].observedFrames, 3);
  assert.equal(tracks[0].eligible, true);
});

test('tracks a moving watermark even when consecutive boxes do not overlap', () => {
  const tracks = trackWatermarkDetections([
    makeFrame(0, [fixed()]),
    makeFrame(1, [{ kind: 'watermark', confidence: 0.96, box: { x: 0.92, y: 0.05, width: 0.08, height: 0.08 } }]),
  ], { maximumCenterDistance: 0.15, minimumIntersectionOverUnion: 0.25 });
  assert.equal(tracks.length, 1);
  assert.equal(tracks[0].observedFrames, 2);
});

test('does not classify ordinary subtitles, captions, or scene text as watermark targets', () => {
  const tracks = trackWatermarkDetections([
    makeFrame(0, [fixed(0.99, 'subtitle'), fixed(0.99, 'scene_text'), fixed(0.99, 'caption')]),
    makeFrame(1, [fixed(0.99, 'subtitle')]),
  ]);
  assert.deepEqual(tracks, []);
});

test('rejects low-confidence candidates and does not promote single-frame detections', () => {
  const tracks = trackWatermarkDetections([
    makeFrame(0, [fixed(0.89)]), makeFrame(1, [fixed(0.95)]),
  ]);
  assert.equal(tracks.length, 1);
  assert.equal(tracks[0].observedFrames, 1);
  assert.equal(tracks[0].eligible, false);
});

test('a scene cut prevents detections from being joined across scenes', () => {
  const tracks = trackWatermarkDetections([
    makeFrame(0, [fixed()]), makeFrame(1, [fixed()], { sceneCutBefore: true }),
  ]);
  assert.equal(tracks.length, 2);
  assert.equal(tracks.every(track => !track.eligible), true);
});

test('a short missed sample can be bridged but its missing frame is not masked', () => {
  const tracks = trackWatermarkDetections([
    makeFrame(0, [fixed()]), makeFrame(1, []), makeFrame(2, [fixed()]),
  ]);
  assert.equal(tracks.length, 1);
  assert.deepEqual(tracks[0].observations.map(item => item.frameIndex), [0, 2]);
  const plan = buildWatermarkMaskPlan(tracks);
  assert.deepEqual(plan.masks.map(mask => mask.frameIndex), [0, 2]);
});

test('mask plan stays inside normalized image coordinates and declares missing reconstruction', () => {
  const tracks = trackWatermarkDetections([makeFrame(0, [fixed()]), makeFrame(1, [fixed()])]);
  const plan = buildWatermarkMaskPlan(tracks, { maskPadding: 0.1 });
  assert.equal(plan.status, 'mask_candidates_ready');
  assert.equal(plan.pixelReconstructionAvailable, false);
  for (const mask of plan.masks) {
    assert.ok(mask.box.x >= 0 && mask.box.y >= 0);
    assert.ok(mask.box.x + mask.box.width <= 1);
    assert.ok(mask.box.y + mask.box.height <= 1);
  }
});

test('does not create a removal plan from ineligible tracks', () => {
  const tracks = trackWatermarkDetections([makeFrame(0, [fixed()])]);
  const plan = buildWatermarkMaskPlan(tracks);
  assert.equal(plan.status, 'no_safe_removal_candidates');
  assert.deepEqual(plan.masks, []);
});

test('rejects malformed boxes and non-monotonic frame indices', () => {
  assert.throws(() => trackWatermarkDetections([
    makeFrame(0, [{ kind: 'watermark', confidence: 0.99, box: { x: 0.9, y: 0, width: 0.2, height: 0.2 } }]),
  ]), /boîte de détection/);
  assert.throws(() => trackWatermarkDetections([
    makeFrame(2, []), makeFrame(1, []),
  ]), /séquence/);
});

test('validates conservative detector options', () => {
  assert.equal(MOTION_AUTO_CLEANUP_DEFAULTS.minimumDetectionConfidence, 0.9);
  assert.throws(() => trackWatermarkDetections([makeFrame(0, [])], { minimumDetectionConfidence: 2 }), /Option/);
  assert.throws(() => trackWatermarkDetections([makeFrame(0, [])], { maximumGapFrames: 1.5 }), /entiers sûrs/);
});
