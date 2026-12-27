import test from 'node:test';
import assert from 'node:assert/strict';
import { detectPersistentOverlayCandidates } from './motion-overlay-candidate-detector.js';
import { trackWatermarkDetections } from './motion-auto-cleanup-core.js';

function syntheticFrames({ width = 80, height = 48, count = 6, overlay = true, staticScene = false, variableOverlay = false } = {}) {
  return Array.from({ length: count }, (_, frameIndex) => {
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y += 1) {
      for (let x = 0; x < width; x += 1) {
        const offset = ((y * width) + x) * 4;
        const moving = staticScene ? 0 : (frameIndex * 37);
        let value = (x * 13 + y * 7 + moving) % 256;
        const inOverlay = overlay && x >= 54 && x <= 69 && y >= 8 && y <= 20;
        if (inOverlay && (!variableOverlay || frameIndex % 2 === 0)) value = 245;
        data[offset] = value;
        data[offset + 1] = value;
        data[offset + 2] = value;
        data[offset + 3] = 255;
      }
    }
    return { frameIndex, width, height, data };
  });
}

test('detects a persistent fixed overlay candidate over a moving synthetic background', () => {
  const result = detectPersistentOverlayCandidates(syntheticFrames());
  assert.equal(result.status, 'overlay_candidates_found');
  assert.ok(result.candidates.length >= 1);
  const candidate = result.candidates[0];
  assert.equal(candidate.kind, 'overlay_candidate');
  assert.equal(candidate.requiresUserReview, true);
  assert.ok(candidate.confidence >= 0.9);
  assert.ok(candidate.box.x >= 0.6 && candidate.box.x <= 0.8);
});

test('fails closed when the scene is static and overlay cannot be distinguished from a real object', () => {
  const result = detectPersistentOverlayCandidates(syntheticFrames({ staticScene: true }));
  assert.equal(result.status, 'insufficient_scene_motion');
  assert.deepEqual(result.candidates, []);
});

test('does not promote an intermittent subtitle-like overlay to a persistent candidate', () => {
  const result = detectPersistentOverlayCandidates(syntheticFrames({ variableOverlay: true }));
  assert.equal(result.candidates.length, 0);
});

test('unreviewed overlay candidates cannot enter the watermark-removal tracking path', () => {
  const result = detectPersistentOverlayCandidates(syntheticFrames());
  const candidate = result.candidates[0];
  const tracks = trackWatermarkDetections([
    { frameIndex: 0, detections: [candidate] },
    { frameIndex: 1, detections: [candidate] },
  ]);
  assert.deepEqual(tracks, []);
});

test('rejects too few samples, inconsistent dimensions and malformed RGBA buffers', () => {
  assert.throws(() => detectPersistentOverlayCandidates(syntheticFrames({ count: 3 })), /exige entre/);
  const mismatched = syntheticFrames();
  mismatched[2] = { ...mismatched[2], width: 81 };
  assert.throws(() => detectPersistentOverlayCandidates(mismatched), /invalide/);
  const malformed = syntheticFrames();
  malformed[1] = { ...malformed[1], data: new Uint8Array(10) };
  assert.throws(() => detectPersistentOverlayCandidates(malformed), /invalide/);
});

test('enforces local pixel and frame limits before analysis', () => {
  assert.throws(() => detectPersistentOverlayCandidates(syntheticFrames(), { maximumWidth: 32 }), /dimensions/);
  assert.throws(() => detectPersistentOverlayCandidates(syntheticFrames(), { maximumVarianceRatio: 2 }), /Option/);
});
