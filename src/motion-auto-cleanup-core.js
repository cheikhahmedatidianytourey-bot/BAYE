export const MOTION_AUTO_CLEANUP_DEFAULTS = Object.freeze({
  minimumDetectionConfidence: 0.98,
  minimumObservedFrames: 2,
  maximumGapFrames: 1,
  minimumIntersectionOverUnion: 0.12,
  maximumCenterDistance: 0.12,
  minimumAspectRatioSimilarity: 0.55,
  maskPadding: 0.02,
});

const TARGET_KINDS = new Set(['watermark', 'logo', 'watermark_text']);

function clamp(value, minimum, maximum) {
  return Math.min(maximum, Math.max(minimum, value));
}

function validateOptions(options) {
  const merged = { ...MOTION_AUTO_CLEANUP_DEFAULTS, ...options };
  const ranges = [
    ['minimumDetectionConfidence', merged.minimumDetectionConfidence, 0, 1],
    ['minimumObservedFrames', merged.minimumObservedFrames, 1, 10000],
    ['maximumGapFrames', merged.maximumGapFrames, 0, 10000],
    ['minimumIntersectionOverUnion', merged.minimumIntersectionOverUnion, 0, 1],
    ['maximumCenterDistance', merged.maximumCenterDistance, 0, Math.SQRT2],
    ['minimumAspectRatioSimilarity', merged.minimumAspectRatioSimilarity, 0, 1],
    ['maskPadding', merged.maskPadding, 0, 0.25],
  ];
  for (const [name, value, minimum, maximum] of ranges) {
    if (!Number.isFinite(value) || value < minimum || value > maximum) {
      throw new RangeError(`Option de nettoyage vidéo invalide : ${name}.`);
    }
  }
  if (!Number.isSafeInteger(merged.minimumObservedFrames)
    || !Number.isSafeInteger(merged.maximumGapFrames)) {
    throw new RangeError('Les limites de suivi doivent être des nombres entiers sûrs.');
  }
  return merged;
}

function normalizeBox(box) {
  const values = [box?.x, box?.y, box?.width, box?.height];
  if (!values.every(Number.isFinite)
    || box.x < 0 || box.y < 0 || box.width <= 0 || box.height <= 0
    || box.x + box.width > 1 || box.y + box.height > 1) {
    throw new TypeError('Une boîte de détection normalisée est invalide.');
  }
  return Object.freeze({ x: box.x, y: box.y, width: box.width, height: box.height });
}

function normalizeProvenance(provenance) {
  if (!provenance || typeof provenance !== 'object' || Array.isArray(provenance)) {
    return null;
  }
  const valid = provenance.source === 'semantic_detector'
    && typeof provenance.modelId === 'string' && provenance.modelId.trim().length > 0
    && typeof provenance.evidenceId === 'string' && provenance.evidenceId.trim().length > 0
    && provenance.semanticClassification === true
    && provenance.fullFrameCoverage === true
    && provenance.licenseApproved === true
    && provenance.falsePositiveRisk === 'controlled'
    && provenance.requiresUserReview === false;
  if (!valid) return null;
  return Object.freeze({
    source: provenance.source,
    modelId: provenance.modelId,
    evidenceId: provenance.evidenceId,
    licenseApproved: provenance.licenseApproved,
  });
}

function normalizeFrame(frame, previousIndex) {
  if (!frame || !Number.isSafeInteger(frame.frameIndex) || frame.frameIndex < 0
    || frame.frameIndex <= previousIndex || !Array.isArray(frame.detections)) {
    throw new TypeError('La séquence des images ou des détections est invalide.');
  }
  if (frame.sceneCutBefore !== undefined && typeof frame.sceneCutBefore !== 'boolean') {
    throw new TypeError('Le marqueur de changement de scène est invalide.');
  }

  const detections = frame.detections.map((detection, index) => {
    if (!detection || typeof detection.kind !== 'string'
      || !Number.isFinite(detection.confidence)
      || detection.confidence < 0 || detection.confidence > 1) {
      throw new TypeError(`Détection ${index + 1} invalide.`);
    }
    return Object.freeze({
      kind: detection.kind,
      confidence: detection.confidence,
      box: normalizeBox(detection.box),
      provenance: normalizeProvenance(detection.provenance),
    });
  });

  return Object.freeze({ frameIndex: frame.frameIndex, sceneCutBefore: frame.sceneCutBefore === true, detections });
}

function intersectionOverUnion(a, b) {
  const left = Math.max(a.x, b.x);
  const top = Math.max(a.y, b.y);
  const right = Math.min(a.x + a.width, b.x + b.width);
  const bottom = Math.min(a.y + a.height, b.y + b.height);
  const intersection = Math.max(0, right - left) * Math.max(0, bottom - top);
  const union = (a.width * a.height) + (b.width * b.height) - intersection;
  return union > 0 ? intersection / union : 0;
}

function centerDistance(a, b) {
  const ax = a.x + (a.width / 2);
  const ay = a.y + (a.height / 2);
  const bx = b.x + (b.width / 2);
  const by = b.y + (b.height / 2);
  return Math.hypot(ax - bx, ay - by);
}

function aspectRatioSimilarity(a, b) {
  const ratioA = a.width / a.height;
  const ratioB = b.width / b.height;
  return Math.min(ratioA, ratioB) / Math.max(ratioA, ratioB);
}

function associationScore(track, detection, frameIndex, options) {
  if (track.kind !== detection.kind) return null;
  if (track.provenance.modelId !== detection.provenance.modelId) return null;
  const gap = frameIndex - track.lastFrameIndex;
  if (gap < 1 || gap > options.maximumGapFrames + 1) return null;

  const iou = intersectionOverUnion(track.lastBox, detection.box);
  const distance = centerDistance(track.lastBox, detection.box);
  const aspectSimilarity = aspectRatioSimilarity(track.lastBox, detection.box);
  if (aspectSimilarity < options.minimumAspectRatioSimilarity) return null;
  if (iou < options.minimumIntersectionOverUnion && distance > options.maximumCenterDistance) return null;

  return (iou * 2) + ((1 - distance / Math.SQRT2) * 0.25) + (aspectSimilarity * 0.1);
}

/**
 * Associates only detections carrying the required semantic-detector contract.
 * Provenance fields are declarations, not cryptographic proof of model identity,
 * license rights, or detector quality. This module does not detect or alter pixels.
 */
export function trackWatermarkDetections(frameDetections, options = {}) {
  if (!Array.isArray(frameDetections) || frameDetections.length < 1) {
    throw new TypeError('Au moins une image analysée est nécessaire.');
  }
  const settings = validateOptions(options);
  const frames = [];
  let previousIndex = -1;
  for (const frame of frameDetections) {
    const normalized = normalizeFrame(frame, previousIndex);
    frames.push(normalized);
    previousIndex = normalized.frameIndex;
  }

  const tracks = [];
  let nextTrackId = 1;

  for (const frame of frames) {
    if (frame.sceneCutBefore) {
      for (const track of tracks) track.active = false;
    }

    const eligibleCandidates = frame.detections.filter(detection =>
      TARGET_KINDS.has(detection.kind)
      && detection.confidence >= settings.minimumDetectionConfidence
      && detection.provenance !== null
    );
    const availableTracks = tracks.filter(track => track.active
      && frame.frameIndex - track.lastFrameIndex <= settings.maximumGapFrames + 1);
    const pairs = [];

    for (let detectionIndex = 0; detectionIndex < eligibleCandidates.length; detectionIndex += 1) {
      const detection = eligibleCandidates[detectionIndex];
      for (const track of availableTracks) {
        const score = associationScore(track, detection, frame.frameIndex, settings);
        if (score !== null) pairs.push({ detectionIndex, track, score });
      }
    }

    pairs.sort((a, b) => b.score - a.score);
    const assignedDetections = new Set();
    const assignedTracks = new Set();

    for (const pair of pairs) {
      if (assignedDetections.has(pair.detectionIndex) || assignedTracks.has(pair.track.id)) continue;
      const detection = eligibleCandidates[pair.detectionIndex];
      pair.track.observations.push({ frameIndex: frame.frameIndex, box: detection.box, confidence: detection.confidence });
      pair.track.lastFrameIndex = frame.frameIndex;
      pair.track.lastBox = detection.box;
      assignedDetections.add(pair.detectionIndex);
      assignedTracks.add(pair.track.id);
    }

    eligibleCandidates.forEach((detection, detectionIndex) => {
      if (assignedDetections.has(detectionIndex)) return;
      tracks.push({
        id: `watermark-${nextTrackId++}`,
        kind: detection.kind,
        provenance: detection.provenance,
        firstFrameIndex: frame.frameIndex,
        lastFrameIndex: frame.frameIndex,
        lastBox: detection.box,
        active: true,
        observations: [{ frameIndex: frame.frameIndex, box: detection.box, confidence: detection.confidence }],
      });
    });

    for (const track of tracks) {
      if (frame.frameIndex - track.lastFrameIndex > settings.maximumGapFrames + 1) track.active = false;
    }
  }

  return tracks.map(track => {
    const confidence = track.observations.reduce((sum, item) => sum + item.confidence, 0)
      / track.observations.length;
    const span = track.lastFrameIndex - track.firstFrameIndex + 1;
    const detectionFraction = track.observations.length / span;
    const eligible = track.observations.length >= settings.minimumObservedFrames
      && confidence >= settings.minimumDetectionConfidence;
    return Object.freeze({
      id: track.id,
      kind: track.kind,
      provenance: track.provenance,
      firstFrameIndex: track.firstFrameIndex,
      lastFrameIndex: track.lastFrameIndex,
      observedFrames: track.observations.length,
      averageConfidence: confidence,
      detectionFraction,
      eligible,
      observations: Object.freeze(track.observations.map(item => Object.freeze({
        frameIndex: item.frameIndex, box: item.box, confidence: item.confidence,
      }))),
    });
  });
}

/**
 * Converts eligible tracks into per-frame mask candidates. No mask is created
 * across missing samples, because an unobserved frame may contain scene detail.
 */
export function buildWatermarkMaskPlan(tracks, options = {}) {
  if (!Array.isArray(tracks)) throw new TypeError('Les pistes détectées sont invalides.');
  const settings = validateOptions(options);
  const masks = [];

  for (const track of tracks) {
    if (!track?.eligible || !Array.isArray(track.observations)
      || !track.provenance || track.provenance.source !== 'semantic_detector') continue;
    for (const observation of track.observations) {
      const box = normalizeBox(observation.box);
      const paddingX = box.width * settings.maskPadding;
      const paddingY = box.height * settings.maskPadding;
      const x = clamp(box.x - paddingX, 0, 1);
      const y = clamp(box.y - paddingY, 0, 1);
      masks.push(Object.freeze({
        trackId: track.id,
        kind: track.kind,
        frameIndex: observation.frameIndex,
        confidence: observation.confidence,
        detectorModelId: track.provenance.modelId,
        detectionEvidenceId: track.provenance.evidenceId,
        box: Object.freeze({
          x, y,
          width: Math.min(1, box.x + box.width + paddingX) - x,
          height: Math.min(1, box.y + box.height + paddingY) - y,
        }),
      }));
    }
  }

  masks.sort((a, b) => a.frameIndex - b.frameIndex || a.trackId.localeCompare(b.trackId));
  return Object.freeze({
    status: masks.length > 0 ? 'mask_candidates_ready' : 'no_safe_removal_candidates',
    masks: Object.freeze(masks),
    pixelReconstructionAvailable: false,
    note: 'Ce plan contient des zones candidates uniquement ; aucune image ni vidéo n’a été modifiée.',
  });
}
