const REQUIRED_METRICS = Object.freeze([
  'residualOverlayRate',
  'protectedContentSimilarity',
  'temporalConsistency',
  'reconstructionArtifactRate',
]);

const DEFAULT_LIMITS = Object.freeze({
  maximumDurationDriftSeconds: 0.15,
  maximumFrameRateDrift: 0.01,
  minimumProtectedContentSimilarity: 0.98,
  minimumTemporalConsistency: 0.98,
  maximumResidualOverlayRate: 0,
  maximumReconstructionArtifactRate: 0.02,
});

/**
 * Fail-closed acceptance gate for a rendered Motion cleanup.
 *
 * This module does not detect, remove, or reconstruct pixels. It prevents the
 * application from reporting a successful cleanup unless independent visual
 * evaluation and media-integrity measurements are supplied.
 *
 * Metric values must come from a real evaluator; they must never be fabricated
 * from the detector's confidence score or from the user's selection.
 */
export function evaluateMotionCleanupEvidence(evidence, limits = {}) {
  const thresholds = { ...DEFAULT_LIMITS, ...limits };
  const reasons = [];

  if (!evidence || typeof evidence !== 'object') {
    return Object.freeze({ status: 'blocked', accepted: false, reasons: Object.freeze(['evidence_missing']) });
  }

  const { source, output, visual } = evidence;
  const validMedia = (media) => media && Number.isFinite(media.durationSeconds)
    && media.durationSeconds > 0
    && Number.isSafeInteger(media.width) && media.width > 0
    && Number.isSafeInteger(media.height) && media.height > 0
    && Number.isFinite(media.frameRate) && media.frameRate > 0
    && Number.isSafeInteger(media.audioStreamCount) && media.audioStreamCount >= 0;

  if (!validMedia(source)) reasons.push('source_metadata_invalid');
  if (!validMedia(output)) reasons.push('output_metadata_invalid');

  if (validMedia(source) && validMedia(output)) {
    if (Math.abs(source.durationSeconds - output.durationSeconds) > thresholds.maximumDurationDriftSeconds) {
      reasons.push('duration_not_preserved');
    }
    if (source.width !== output.width || source.height !== output.height) {
      reasons.push('resolution_not_preserved');
    }
    if (Math.abs(source.frameRate - output.frameRate) > thresholds.maximumFrameRateDrift) {
      reasons.push('frame_rate_not_preserved');
    }
    if (source.audioStreamCount > 0 && output.audioStreamCount < 1) {
      reasons.push('source_audio_missing');
    }
    if (source.audioStreamCount > 0 && (!Number.isFinite(source.audioDurationSeconds)
      || !Number.isFinite(output.audioDurationSeconds)
      || Math.abs(source.audioDurationSeconds - output.audioDurationSeconds) > thresholds.maximumDurationDriftSeconds)) {
      reasons.push('audio_sync_evidence_missing_or_out_of_tolerance');
    }
  }

  if (!visual || typeof visual !== 'object') {
    reasons.push('independent_visual_evidence_missing');
  } else {
    if (!Number.isSafeInteger(visual.evaluatedFrameCount) || visual.evaluatedFrameCount < 1) {
      reasons.push('visual_frame_sample_missing');
    }
    for (const metric of REQUIRED_METRICS) {
      if (!Number.isFinite(visual[metric]) || visual[metric] < 0 || visual[metric] > 1) {
        reasons.push(`visual_metric_invalid:${metric}`);
      }
    }
    if (Number.isFinite(visual.residualOverlayRate)
      && visual.residualOverlayRate > thresholds.maximumResidualOverlayRate) {
      reasons.push('target_overlay_still_visible');
    }
    if (Number.isFinite(visual.protectedContentSimilarity)
      && visual.protectedContentSimilarity < thresholds.minimumProtectedContentSimilarity) {
      reasons.push('protected_scene_content_degraded');
    }
    if (Number.isFinite(visual.temporalConsistency)
      && visual.temporalConsistency < thresholds.minimumTemporalConsistency) {
      reasons.push('temporal_flicker_or_inconsistency');
    }
    if (Number.isFinite(visual.reconstructionArtifactRate)
      && visual.reconstructionArtifactRate > thresholds.maximumReconstructionArtifactRate) {
      reasons.push('reconstruction_artifacts_above_limit');
    }
    if (visual.protectedElementsReviewed !== true) {
      reasons.push('protected_elements_not_reviewed');
    }
  }

  return Object.freeze({
    status: reasons.length === 0 ? 'accepted' : 'blocked',
    accepted: reasons.length === 0,
    reasons: Object.freeze(reasons),
    note: reasons.length === 0
      ? 'Les preuves fournies satisfont les seuils d’acceptation configurés.'
      : 'Aucun succès ne doit être annoncé : les preuves sont absentes ou un seuil de qualité n’est pas respecté.',
  });
}

export const MOTION_CLEANUP_ACCEPTANCE_LIMITS = DEFAULT_LIMITS;
