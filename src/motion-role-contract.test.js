import test from 'node:test';
import assert from 'node:assert/strict';

import {
  BAYE_MOTION_ROLE,
  BAYE_MOTION_ROLE_LIMITS,
  evaluateMotionRoleReadiness,
} from './motion-role-contract.js';

function completeEvidence() {
  return {
    operation: 'remove_watermark',
    mediaAuthorization: true,
    originalPreserved: true,
    newOutputRequired: true,
    detection: {
      status: 'validated',
      detectorSource: 'semantic_detector',
      modelId: 'test-semantic-detector-v1',
      licenseApproved: true,
      semanticClassification: true,
      fullFrameCoverage: true,
      protectedElementsChecked: true,
      falsePositiveRisk: 'controlled',
      requiresUserReview: false,
      confidence: BAYE_MOTION_ROLE_LIMITS.minimumDetectionConfidence,
      evidenceId: 'independent-detector-run-001',
    },
    reconstruction: {
      temporalMethodValidated: true,
      unresolvedPixels: 0,
      protectedPixelsPreserved: true,
    },
    output: {
      encoderAvailable: true,
      audioPreservationVerified: true,
      independentQualityCheckPassed: true,
      outputIsNewCopy: true,
    },
  };
}

test('BAYE MOTION role states its mission and non-negotiable principles', () => {
  assert.equal(BAYE_MOTION_ROLE.id, 'baye-motion');
  assert.ok(BAYE_MOTION_ROLE.mission.includes('preserve_legitimate_scene_content'));
  assert.ok(BAYE_MOTION_ROLE.principles.includes('fail_closed_on_uncertainty'));
  assert.ok(BAYE_MOTION_ROLE.principles.includes('preserve_original_and_export_new_copy'));
});

test('allows pipeline readiness only when every independent gate is satisfied', () => {
  const result = evaluateMotionRoleReadiness(completeEvidence());
  assert.equal(result.status, 'ready_for_pipeline');
  assert.equal(result.mayStartPipeline, true);
  assert.deepEqual(result.reasons, []);
  assert.match(result.note, /pas la déclaration d’un nettoyage réussi/);
});

test('blocks absent or malformed evidence', () => {
  for (const evidence of [undefined, null, [], 'evidence']) {
    const result = evaluateMotionRoleReadiness(evidence);
    assert.equal(result.status, 'blocked');
    assert.equal(result.mayStartPipeline, false);
    assert.ok(result.reasons.includes('evidence_missing_or_invalid'));
  }
});

test('blocks media without explicit authorization', () => {
  const evidence = completeEvidence();
  evidence.mediaAuthorization = false;
  assert.ok(evaluateMotionRoleReadiness(evidence).reasons.includes('media_authorization_not_confirmed'));
});

test('blocks missing semantic detector identity or explicit license approval', () => {
  const evidence = completeEvidence();
  evidence.detection.detectorSource = 'motion_heuristic';
  evidence.detection.modelId = '';
  evidence.detection.licenseApproved = false;
  const reasons = evaluateMotionRoleReadiness(evidence).reasons;
  assert.ok(reasons.includes('semantic_detector_provenance_missing'));
  assert.ok(reasons.includes('semantic_detector_model_identity_missing'));
  assert.ok(reasons.includes('semantic_detector_license_not_approved'));
});

test('blocks heuristic-only detection and mandatory manual review', () => {
  const evidence = completeEvidence();
  evidence.detection.semanticClassification = false;
  evidence.detection.requiresUserReview = true;
  evidence.detection.falsePositiveRisk = 'unknown';
  const reasons = evaluateMotionRoleReadiness(evidence).reasons;
  assert.ok(reasons.includes('semantic_classification_missing'));
  assert.ok(reasons.includes('automatic_detection_not_independently_safe'));
  assert.ok(reasons.includes('false_positive_risk_not_controlled'));
});

test('blocks incomplete frame coverage and unprotected scene elements', () => {
  const evidence = completeEvidence();
  evidence.detection.fullFrameCoverage = false;
  evidence.detection.protectedElementsChecked = false;
  const reasons = evaluateMotionRoleReadiness(evidence).reasons;
  assert.ok(reasons.includes('full_frame_coverage_not_proven'));
  assert.ok(reasons.includes('protected_elements_not_checked'));
});

test('blocks confidence below threshold and missing independent evidence identity', () => {
  const evidence = completeEvidence();
  evidence.detection.confidence = BAYE_MOTION_ROLE_LIMITS.minimumDetectionConfidence - 0.01;
  evidence.detection.evidenceId = ' ';
  const reasons = evaluateMotionRoleReadiness(evidence).reasons;
  assert.ok(reasons.includes('detection_confidence_below_required_threshold'));
  assert.ok(reasons.includes('independent_detection_evidence_id_missing'));
});

test('blocks unresolved pixels or unvalidated temporal reconstruction', () => {
  const evidence = completeEvidence();
  evidence.reconstruction.temporalMethodValidated = false;
  evidence.reconstruction.unresolvedPixels = 1;
  evidence.reconstruction.protectedPixelsPreserved = false;
  const reasons = evaluateMotionRoleReadiness(evidence).reasons;
  assert.ok(reasons.includes('temporal_reconstruction_not_validated'));
  assert.ok(reasons.includes('unresolved_pixels_remain'));
  assert.ok(reasons.includes('protected_pixels_not_proven_preserved'));
});

test('blocks missing encoder, audio proof, independent quality check, or new output', () => {
  const evidence = completeEvidence();
  evidence.output.encoderAvailable = false;
  evidence.output.audioPreservationVerified = false;
  evidence.output.independentQualityCheckPassed = false;
  evidence.output.outputIsNewCopy = false;
  const reasons = evaluateMotionRoleReadiness(evidence).reasons;
  assert.ok(reasons.includes('video_encoder_not_available'));
  assert.ok(reasons.includes('audio_preservation_not_verified'));
  assert.ok(reasons.includes('independent_quality_check_not_passed'));
  assert.ok(reasons.includes('output_is_not_a_new_copy'));
});

test('blocks unsupported operations in the watermark cleanup gate', () => {
  const evidence = completeEvidence();
  evidence.operation = 'invent_unverified_capability';
  assert.ok(evaluateMotionRoleReadiness(evidence).reasons.includes('operation_not_supported_by_this_cleanup_gate'));
});

test('blocks attempts to overwrite the original or omit a separate output', () => {
  const evidence = completeEvidence();
  evidence.originalPreserved = false;
  evidence.newOutputRequired = false;
  const reasons = evaluateMotionRoleReadiness(evidence).reasons;
  assert.ok(reasons.includes('original_media_not_protected'));
  assert.ok(reasons.includes('new_output_copy_not_required'));
});
