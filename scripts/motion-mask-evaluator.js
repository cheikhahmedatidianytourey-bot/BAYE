import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const DEFAULT_OBJECT_IOU_THRESHOLD = 0.5;

function assertMask(mask, label, expectedLength) {
  if (!Array.isArray(mask) && !(mask instanceof Uint8Array)) {
    throw new TypeError(`${label} doit être un tableau de valeurs binaires.`);
  }
  if (mask.length !== expectedLength) throw new RangeError(`${label} : dimensions incompatibles.`);
  for (let i = 0; i < mask.length; i += 1) {
    if (mask[i] !== 0 && mask[i] !== 1 && mask[i] !== 255) {
      throw new TypeError(`${label} : valeur non binaire à l'index ${i}.`);
    }
  }
}

function positive(value) {
  return value === 1 || value === 255;
}

function wilson(successes, total, z = 1.959963984540054) {
  if (total === 0) return null;
  const p = successes / total;
  const z2 = z * z;
  const denominator = 1 + z2 / total;
  const center = (p + z2 / (2 * total)) / denominator;
  const margin = z * Math.sqrt((p * (1 - p) / total) + z2 / (4 * total * total)) / denominator;
  return { lower: Math.max(0, center - margin), upper: Math.min(1, center + margin), confidenceLevel: 0.95 };
}

function ratio(numerator, denominator) {
  return denominator === 0 ? null : numerator / denominator;
}

function pixelMetrics(counts) {
  const { tp, fp, fn, tn } = counts;
  const precision = ratio(tp, tp + fp);
  const recall = ratio(tp, tp + fn);
  return {
    ...counts,
    precision,
    precision95CI: wilson(tp, tp + fp),
    recall,
    recall95CI: wilson(tp, tp + fn),
    iou: ratio(tp, tp + fp + fn),
    dice: ratio(2 * tp, 2 * tp + fp + fn),
    falsePositiveRate: ratio(fp, fp + tn),
  };
}

function connectedComponents(mask, width, height) {
  const visited = new Uint8Array(mask.length);
  const components = [];
  const neighbors = [-1, 0, 1];
  for (let start = 0; start < mask.length; start += 1) {
    if (visited[start] || !positive(mask[start])) continue;
    const stack = [start];
    visited[start] = 1;
    const pixels = [];
    while (stack.length) {
      const index = stack.pop();
      pixels.push(index);
      const x = index % width;
      const y = Math.floor(index / width);
      for (const dy of neighbors) for (const dx of neighbors) {
        if (dx === 0 && dy === 0) continue;
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
        const next = ny * width + nx;
        if (!visited[next] && positive(mask[next])) {
          visited[next] = 1;
          stack.push(next);
        }
      }
    }
    components.push(pixels);
  }
  return components;
}

function componentIou(left, right) {
  const rightSet = new Set(right);
  let intersection = 0;
  for (const pixel of left) if (rightSet.has(pixel)) intersection += 1;
  return intersection / (left.length + right.length - intersection);
}

function objectMetrics(truthMask, predictedMask, width, height, threshold) {
  const truth = connectedComponents(truthMask, width, height);
  const predicted = connectedComponents(predictedMask, width, height);
  const candidates = [];
  for (let p = 0; p < predicted.length; p += 1) {
    for (let t = 0; t < truth.length; t += 1) {
      const iou = componentIou(predicted[p], truth[t]);
      if (iou >= threshold) candidates.push({ p, t, iou });
    }
  }
  candidates.sort((a, b) => b.iou - a.iou);
  const usedPredicted = new Set();
  const usedTruth = new Set();
  for (const match of candidates) {
    if (usedPredicted.has(match.p) || usedTruth.has(match.t)) continue;
    usedPredicted.add(match.p);
    usedTruth.add(match.t);
  }
  const tp = usedPredicted.size;
  const fp = predicted.length - tp;
  const fn = truth.length - tp;
  return {
    truePositives: tp,
    falsePositives: fp,
    falseNegatives: fn,
    precision: ratio(tp, tp + fp),
    recall: ratio(tp, tp + fn),
    f1: ratio(2 * tp, 2 * tp + fp + fn),
    predictedObjects: predicted.length,
    referenceObjects: truth.length,
  };
}

function newCounts() {
  return { tp: 0, fp: 0, fn: 0, tn: 0, frames: 0, clips: new Set() };
}

function addPixels(counts, truth, prediction) {
  for (let i = 0; i < truth.length; i += 1) {
    const expected = positive(truth[i]), actual = positive(prediction[i]);
    if (expected && actual) counts.tp += 1;
    else if (!expected && actual) counts.fp += 1;
    else if (expected && !actual) counts.fn += 1;
    else counts.tn += 1;
  }
}

function summarizeGroup(group) {
  return {
    clips: group.clips.size,
    frames: group.frames,
    ...pixelMetrics({ tp: group.tp, fp: group.fp, fn: group.fn, tn: group.tn }),
  };
}

/**
 * Evaluate per-frame binary masks. Input masks are row-major arrays (0/1/255).
 * Protected masks mark legitimate pixels that must not be selected for removal.
 */
export function evaluateWatermarkMasks(dataset, { objectIouThreshold = DEFAULT_OBJECT_IOU_THRESHOLD } = {}) {
  if (!dataset || !Array.isArray(dataset.frames) || dataset.frames.length === 0) {
    throw new TypeError('dataset.frames doit contenir au moins une image annotée.');
  }
  if (!Number.isFinite(objectIouThreshold) || objectIouThreshold <= 0 || objectIouThreshold > 1) {
    throw new RangeError('objectIouThreshold doit être dans ]0, 1].');
  }

  const overall = newCounts();
  const byCategory = new Map();
  const byClip = new Map();
  const temporal = new Map();
  const objectTotals = { truePositives: 0, falsePositives: 0, falseNegatives: 0, predictedObjects: 0, referenceObjects: 0 };
  let protectedPixels = 0;
  let protectedFalsePositivePixels = 0;
  let emptyReferenceFrames = 0;
  let falseAlarmFrames = 0;

  dataset.frames.forEach((frame, index) => {
    if (!frame || typeof frame.clipId !== 'string' || !frame.clipId.trim()) throw new TypeError(`frames[${index}].clipId obligatoire.`);
    if (typeof frame.category !== 'string' || !frame.category.trim()) throw new TypeError(`frames[${index}].category obligatoire.`);
    if (!Number.isSafeInteger(frame.width) || !Number.isSafeInteger(frame.height) || frame.width < 1 || frame.height < 1) {
      throw new RangeError(`frames[${index}] : dimensions invalides.`);
    }
    const length = frame.width * frame.height;
    assertMask(frame.truthMask, `frames[${index}].truthMask`, length);
    assertMask(frame.predictedMask, `frames[${index}].predictedMask`, length);
    if (frame.protectedMask !== undefined) assertMask(frame.protectedMask, `frames[${index}].protectedMask`, length);

    const category = byCategory.get(frame.category) ?? newCounts();
    const clip = byClip.get(frame.clipId) ?? newCounts();
    const counts = { tp: 0, fp: 0, fn: 0, tn: 0 };
    addPixels(counts, frame.truthMask, frame.predictedMask);
    for (const target of [overall, category, clip]) {
      target.tp += counts.tp; target.fp += counts.fp; target.fn += counts.fn; target.tn += counts.tn;
      target.frames += 1; target.clips.add(frame.clipId);
    }
    byCategory.set(frame.category, category);
    byClip.set(frame.clipId, clip);

    const objects = objectMetrics(frame.truthMask, frame.predictedMask, frame.width, frame.height, objectIouThreshold);
    for (const key of Object.keys(objectTotals)) objectTotals[key] += objects[key];
    const hasTruth = counts.tp + counts.fn > 0;
    const hasPrediction = counts.tp + counts.fp > 0;
    if (!hasTruth) {
      emptyReferenceFrames += 1;
      if (hasPrediction) falseAlarmFrames += 1;
    }
    const clipTemporal = temporal.get(frame.clipId) ?? { positiveReferenceFrames: 0, detectedPositiveFrames: 0, falseAlarmFrames: 0, frames: 0 };
    clipTemporal.frames += 1;
    if (hasTruth) {
      clipTemporal.positiveReferenceFrames += 1;
      if (counts.tp > 0) clipTemporal.detectedPositiveFrames += 1;
    }
    if (!hasTruth && hasPrediction) clipTemporal.falseAlarmFrames += 1;
    temporal.set(frame.clipId, clipTemporal);

    if (frame.protectedMask) {
      for (let i = 0; i < length; i += 1) {
        if (positive(frame.protectedMask[i])) {
          protectedPixels += 1;
          if (positive(frame.predictedMask[i])) protectedFalsePositivePixels += 1;
        }
      }
    }
  });

  const temporalClips = [...temporal.entries()].map(([clipId, value]) => ({
    clipId,
    ...value,
    positiveFrameDetectionRate: ratio(value.detectedPositiveFrames, value.positiveReferenceFrames),
    allPositiveFramesDetected: value.positiveReferenceFrames > 0 && value.detectedPositiveFrames === value.positiveReferenceFrames,
  }));
  const objectPrecision = ratio(objectTotals.truePositives, objectTotals.truePositives + objectTotals.falsePositives);
  const objectRecall = ratio(objectTotals.truePositives, objectTotals.truePositives + objectTotals.falseNegatives);

  return {
    schemaVersion: 1,
    evaluator: 'BAYE MOTION binary-mask evaluator v1',
    status: 'synthetic_or_supplied_masks_evaluated_not_detector_validation',
    configuration: { objectIouThreshold, objectConnectivity: 8, confidenceInterval: 'Wilson 95% for pixel precision and recall' },
    summary: {
      ...summarizeGroup(overall),
      objectDetection: {
        ...objectTotals,
        precision: objectPrecision,
        recall: objectRecall,
        f1: ratio(2 * objectTotals.truePositives, 2 * objectTotals.truePositives + objectTotals.falsePositives + objectTotals.falseNegatives),
      },
      emptyReferenceFrames,
      falseAlarmFrames,
      falseAlarmRateOnEmptyFrames: ratio(falseAlarmFrames, emptyReferenceFrames),
      protectedPixels,
      protectedFalsePositivePixels,
      protectedPixelViolationRate: ratio(protectedFalsePositivePixels, protectedPixels),
      clipsWithAllPositiveFramesDetected: temporalClips.filter(item => item.allPositiveFramesDetected).length,
      temporalClipCount: temporalClips.length,
    },
    byCategory: Object.fromEntries([...byCategory.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([key, value]) => [key, summarizeGroup(value)])),
    byClip: Object.fromEntries([...byClip.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([key, value]) => [key, summarizeGroup(value)])),
    temporalByClip: temporalClips.sort((a, b) => a.clipId.localeCompare(b.clipId)),
    limitations: [
      'Les masques fournis sont supposés être la vérité terrain ; leur qualité doit être vérifiée indépendamment.',
      'Les métriques calculées ne prouvent pas la qualité d’un détecteur sur des vidéos réelles.',
      'Les intervalles de confiance Wilson pixel ne corrigent pas la dépendance entre pixels ou images d’un même clip.',
      'Le suivi temporel est résumé par clip ; aucune cohérence visuelle ou reconstruction vidéo n’est évaluée.',
      'Les masques binaires doivent être fournis par un processus d’annotation ou de prédiction séparé.',
    ],
  };
}

async function main() {
  const inputPath = process.argv[2];
  const outputPath = process.argv[3];
  if (!inputPath) throw new Error('Usage : node scripts/motion-mask-evaluator.js <dataset.json> [rapport.json]');
  const dataset = JSON.parse(await readFile(resolve(inputPath), 'utf8'));
  const report = evaluateWatermarkMasks(dataset, { objectIouThreshold: dataset.objectIouThreshold ?? DEFAULT_OBJECT_IOU_THRESHOLD });
  const serialized = `${JSON.stringify(report, null, 2)}\n`;
  if (outputPath) await writeFile(resolve(outputPath), serialized, 'utf8');
  else process.stdout.write(serialized);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().catch(error => {
    process.stderr.write(`Évaluation BAYE impossible : ${error.message}\n`);
    process.exitCode = 1;
  });
}
