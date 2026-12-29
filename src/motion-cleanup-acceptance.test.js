import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluateMotionCleanupEvidence,
  MOTION_CLEANUP_ACCEPTANCE_LIMITS,
} from './motion-cleanup-acceptance.js';

const passingEvidence = () => ({
  source: {
    durationSeconds: 17,
    width: 768,
    height: 576,
    frameRate: 30,
    audioStreamCount: 1,
    audioDurationSeconds: 17,
  },
  output: {
    durationSeconds: 17,
    width: 768,
    height: 576,
    frameRate: 30,
    audioStreamCount: 1,
    audioDurationSeconds: 17,
  },
  visual: {
    evaluatedFrameCount: 120,
    residualOverlayRate: 0,
    protectedContentSimilarity: 0.995,
    temporalConsistency: 0.995,
    reconstructionArtifactRate: 0.005,
    protectedElementsReviewed: true,
  },
});

test('blocks missing evidence instead of claiming a successful cleanup', () => {
  const result = evaluateMotionCleanupEvidence(null);
  assert.equal(result.accepted, false);
  assert.deepEqual(result.reasons, ['evidence_missing']);
});

test('accepts complete media and independent visual evidence within configured limits', () => {
  const result = evaluateMotionCleanupEvidence(passingEvidence());
  assert.equal(result.status, 'accepted');
  assert.deepEqual(result.reasons, []);
});

test('blocks output when the source audio track is lost', () => {
  const evidence = passingEvidence();
  evidence.output.audioStreamCount = 0;
  const result = evaluateMotionCleanupEvidence(evidence);
  assert.ok(result.reasons.includes('source_audio_missing'));
});

test('blocks output when duration, resolution, or frame rate changes beyond tolerance', () => {
  const evidence = passingEvidence();
  evidence.output.durationSeconds = 16.5;
  evidence.output.width = 640;
  evidence.output.frameRate = 25;
  const result = evaluateMotionCleanupEvidence(evidence);
  assert.ok(result.reasons.includes('duration_not_preserved'));
  assert.ok(result.reasons.includes('resolution_not_preserved'));
  assert.ok(result.reasons.includes('frame_rate_not_preserved'));
});

test('blocks if the target overlay remains visible', () => {
  const evidence = passingEvidence();
  evidence.visual.residualOverlayRate = 0.01;
  const result = evaluateMotionCleanupEvidence(evidence);
  assert.ok(result.reasons.includes('target_overlay_still_visible'));
});

test('blocks if protected scene content is degraded', () => {
  const evidence = passingEvidence();
  evidence.visual.protectedContentSimilarity = 0.8;
  const result = evaluateMotionCleanupEvidence(evidence);
  assert.ok(result.reasons.includes('protected_scene_content_degraded'));
});

test('blocks if temporal consistency or reconstruction artifacts fail', () => {
  const evidence = passingEvidence();
  evidence.visual.temporalConsistency = 0.7;
  evidence.visual.reconstructionArtifactRate = 0.2;
  const result = evaluateMotionCleanupEvidence(evidence);
  assert.ok(result.reasons.includes('temporal_flicker_or_inconsistency'));
  assert.ok(result.reasons.includes('reconstruction_artifacts_above_limit'));
});

test('blocks when protected elements have not been reviewed', () => {
  const evidence = passingEvidence();
  evidence.visual.protectedElementsReviewed = false;
  const result = evaluateMotionCleanupEvidence(evidence);
  assert.ok(result.reasons.includes('protected_elements_not_reviewed'));
});

test('exposes explicit initial acceptance thresholds', () => {
  assert.equal(MOTION_CLEANUP_ACCEPTANCE_LIMITS.maximumResidualOverlayRate, 0);
  assert.equal(MOTION_CLEANUP_ACCEPTANCE_LIMITS.minimumProtectedContentSimilarity, 0.98);
});
