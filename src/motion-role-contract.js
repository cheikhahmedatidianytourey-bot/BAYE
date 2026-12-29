/**
 * BAYE MOTION role contract.
 *
 * This module defines the responsibilities and non-negotiable execution gates
 * for automatic watermark cleanup. It does not detect, reconstruct, encode, or
 * modify media. It decides whether the currently supplied evidence is strong
 * enough to allow a downstream pipeline to start.
 *
 * Missing, heuristic, partial, or unverified evidence always fails closed.
 */

export const BAYE_MOTION_ROLE = Object.freeze({
  id: 'baye-motion',
  mission: Object.freeze([
    'analyze_authorized_media',
    'create_and_transform_video',
    'track_and_reconstruct_validated_overlays',
    'preserve_legitimate_scene_content',
    'preserve_original_media',
    'verify_every_export',
  ]),
  principles: Object.freeze([
    'truth_over_claims',
    'authorized_media_only',
    'automatic_normal_path',
    'fail_closed_on_uncertainty',
    'preserve_original_and_export_new_copy',
    'never_claim_exact_recovery_of_hidden_pixels',
    'zero_unapproved_external_costs',
  ]),
  forbiddenClaims: Object.freeze([
    'perfect_hidden_pixel_recovery',
    'successful_cleanup_without_independent_evidence',
    'semantic_detection_from_motion_heuristics_alone',
  ]),
});

const MINIMUM_DETECTION_CONFIDENCE = 0.98;

/**
 * Evaluates whether a downstream automatic cleanup pipeline may start.
 *
 * Evidence must come from real, independently validated components. A user
 * selecting a region, a static-overlay heuristic, or a detector confidence
 * score alone cannot satisfy semantic detection or protected-content checks.
 */
export function evaluateMotionRoleReadiness(evidence) {
  const reasons = [];

  if (!evidence || typeof evidence !== 'object' || Array.isArray(evidence)) {
    return Object.freeze({
      status: 'blocked',
      mayStartPipeline: false,
      reasons: Object.freeze(['evidence_missing_or_invalid']),
      role: BAYE_MOTION_ROLE.id,
    });
  }

  if (evidence.operation !== 'remove_watermark') {
    reasons.push('operation_not_supported_by_this_cleanup_gate');
  }

  if (evidence.mediaAuthorization !== true) {
    reasons.push('media_authorization_not_confirmed');
  }

  if (evidence.originalPreserved !== true) {
    reasons.push('original_media_not_protected');
  }

  if (evidence.newOutputRequired !== true) {
    reasons.push('new_output_copy_not_required');
  }

  const detection = evidence.detection;
  if (!detection || typeof detection !== 'object') {
    reasons.push('detection_evidence_missing');
  } else {
    if (detection.status !== 'validated') reasons.push('detection_not_validated');
    if (detection.detectorSource !== 'semantic_detector') reasons.push('semantic_detector_provenance_missing');
    if (typeof detection.modelId !== 'string' || detection.modelId.trim().length === 0) {
      reasons.push('semantic_detector_model_identity_missing');
    }
    if (detection.licenseApproved !== true) reasons.push('semantic_detector_license_not_approved');
    if (detection.semanticClassification !== true) reasons.push('semantic_classification_missing');
    if (detection.fullFrameCoverage !== true) reasons.push('full_frame_coverage_not_proven');
    if (detection.protectedElementsChecked !== true) reasons.push('protected_elements_not_checked');
    if (detection.falsePositiveRisk !== 'controlled') reasons.push('false_positive_risk_not_controlled');
    if (detection.requiresUserReview !== false) reasons.push('automatic_detection_not_independently_safe');
    if (!Number.isFinite(detection.confidence)
      || detection.confidence < MINIMUM_DETECTION_CONFIDENCE
      || detection.confidence > 1) {
      reasons.push('detection_confidence_below_required_threshold');
    }
    if (typeof detection.evidenceId !== 'string' || detection.evidenceId.trim().length === 0) {
      reasons.push('independent_detection_evidence_id_missing');
    }
  }

  const reconstruction = evidence.reconstruction;
  if (!reconstruction || typeof reconstruction !== 'object') {
    reasons.push('reconstruction_evidence_missing');
  } else {
    if (reconstruction.temporalMethodValidated !== true) reasons.push('temporal_reconstruction_not_validated');
    if (reconstruction.unresolvedPixels !== 0) reasons.push('unresolved_pixels_remain');
    if (reconstruction.protectedPixelsPreserved !== true) reasons.push('protected_pixels_not_proven_preserved');
  }

  const output = evidence.output;
  if (!output || typeof output !== 'object') {
    reasons.push('output_verification_missing');
  } else {
    if (output.encoderAvailable !== true) reasons.push('video_encoder_not_available');
    if (output.audioPreservationVerified !== true) reasons.push('audio_preservation_not_verified');
    if (output.independentQualityCheckPassed !== true) reasons.push('independent_quality_check_not_passed');
    if (output.outputIsNewCopy !== true) reasons.push('output_is_not_a_new_copy');
  }

  return Object.freeze({
    status: reasons.length === 0 ? 'ready_for_pipeline' : 'blocked',
    mayStartPipeline: reasons.length === 0,
    reasons: Object.freeze(reasons),
    role: BAYE_MOTION_ROLE.id,
    note: reasons.length === 0
      ? 'Les preuves minimales sont présentes ; cela autorise le démarrage du pipeline, pas la déclaration d’un nettoyage réussi.'
      : 'BAYE MOTION doit s’arrêter : les preuves sont insuffisantes. Aucun média ne doit être modifié ni déclaré corrigé.',
  });
}

export const BAYE_MOTION_ROLE_LIMITS = Object.freeze({
  minimumDetectionConfidence: MINIMUM_DETECTION_CONFIDENCE,
});
