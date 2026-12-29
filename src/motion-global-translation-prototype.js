const DEFAULTS = Object.freeze({
  maximumFrames: 24,
  maximumWidth: 640,
  maximumHeight: 360,
  maximumPixels: 230400,
  maximumShift: 8,
  minimumSamples: 64,
  minimumTextureRange: 8,
  maximumMeanAbsoluteDifference: 18,
  minimumScoreGap: 0.75,
});

function validate(frames, masks, options) {
  if (!Array.isArray(frames) || frames.length < 2 || frames.length > options.maximumFrames) {
    throw new RangeError('Le prototype exige entre 2 et 24 images.');
  }
  const first = frames[0];
  if (!first || !Number.isSafeInteger(first.width) || !Number.isSafeInteger(first.height)
    || first.width < 1 || first.height < 1
    || first.width > options.maximumWidth || first.height > options.maximumHeight
    || first.width * first.height > options.maximumPixels) {
    throw new RangeError('Dimensions d’image hors limites pour le prototype CPU.');
  }
  const { width, height } = first;
  for (const frame of frames) {
    if (!frame || frame.width !== width || frame.height !== height
      || !(frame.data instanceof Uint8Array || frame.data instanceof Uint8ClampedArray)
      || frame.data.length !== width * height * 4) {
      throw new TypeError('Les images doivent avoir les mêmes dimensions et des pixels RGBA valides.');
    }
  }
  if (!Array.isArray(masks) || masks.length !== frames.length) {
    throw new TypeError('Une liste de masques par image est obligatoire.');
  }
  const normalized = masks.map((boxes, frameIndex) => {
    if (!Array.isArray(boxes)) throw new TypeError(`Masques invalides pour l’image ${frameIndex}.`);
    const mask = new Uint8Array(width * height);
    for (const box of boxes) {
      if (!box || ![box.x, box.y, box.width, box.height].every(Number.isFinite)
        || box.x < 0 || box.y < 0 || box.width <= 0 || box.height <= 0
        || box.x + box.width > 1 || box.y + box.height > 1) {
        throw new TypeError('Chaque masque doit être une boîte normalisée valide.');
      }
      const left = Math.floor(box.x * width);
      const top = Math.floor(box.y * height);
      const right = Math.ceil((box.x + box.width) * width);
      const bottom = Math.ceil((box.y + box.height) * height);
      for (let y = top; y < bottom; y += 1) mask.fill(1, y * width + left, y * width + right);
    }
    return mask;
  });
  return { width, height, masks: normalized };
}

function luminance(data, pixel) {
  const offset = pixel * 4;
  return 0.2126 * data[offset] + 0.7152 * data[offset + 1] + 0.0722 * data[offset + 2];
}

function estimateTranslation(target, source, targetMask, sourceMask, width, height, options) {
  const candidates = [];
  const stride = Math.max(1, Math.floor(Math.sqrt((width * height) / 5000)));
  for (let dy = -options.maximumShift; dy <= options.maximumShift; dy += 1) {
    for (let dx = -options.maximumShift; dx <= options.maximumShift; dx += 1) {
      let error = 0;
      let samples = 0;
      let minimum = 255;
      let maximum = 0;
      for (let y = options.maximumShift; y < height - options.maximumShift; y += stride) {
        const sy = y + dy;
        if (sy < 0 || sy >= height) continue;
        for (let x = options.maximumShift; x < width - options.maximumShift; x += stride) {
          const sx = x + dx;
          if (sx < 0 || sx >= width) continue;
          const targetPixel = y * width + x;
          const sourcePixel = sy * width + sx;
          if (targetMask[targetPixel] || sourceMask[sourcePixel]) continue;
          const a = luminance(target, targetPixel);
          const b = luminance(source, sourcePixel);
          error += Math.abs(a - b);
          samples += 1;
          minimum = Math.min(minimum, a);
          maximum = Math.max(maximum, a);
        }
      }
      if (samples >= options.minimumSamples) {
        candidates.push({ dx, dy, score: error / samples, samples, textureRange: maximum - minimum });
      }
    }
  }
  candidates.sort((a, b) => a.score - b.score);
  const best = candidates[0];
  const second = candidates[1];
  if (!best || best.textureRange < options.minimumTextureRange
    || best.score > options.maximumMeanAbsoluteDifference
    || !second || second.score - best.score < options.minimumScoreGap) return null;
  return best;
}

function median(values) {
  values.sort((a, b) => a - b);
  const middle = Math.floor(values.length / 2);
  return values.length % 2 ? values[middle] : Math.round((values[middle - 1] + values[middle]) / 2);
}

/**
 * Experimental global integer-translation compensation. It is not dense optical
 * flow: ambiguous, low-texture, or poorly matched frame pairs are rejected.
 */
export function reconstructWithGlobalTranslationPrototype(frames, masks, options = {}) {
  const settings = { ...DEFAULTS, ...options };
  for (const [key, minimum] of Object.entries({
    maximumFrames: 2, maximumWidth: 1, maximumHeight: 1, maximumPixels: 1,
    maximumShift: 0, minimumSamples: 1, minimumTextureRange: 0,
    maximumMeanAbsoluteDifference: 0, minimumScoreGap: 0,
  })) {
    if (!Number.isFinite(settings[key]) || settings[key] < minimum
      || (key !== 'maximumMeanAbsoluteDifference' && key !== 'minimumScoreGap' && !Number.isSafeInteger(settings[key]))) {
      throw new RangeError(`Limite prototype invalide : ${key}.`);
    }
  }
  const { width, height, masks: frameMasks } = validate(frames, masks, settings);
  const outputs = frames.map(frame => new Uint8ClampedArray(frame.data));
  let maskedPixels = 0;
  let reconstructedPixels = 0;
  let unresolvedPixels = 0;
  let rejectedAlignments = 0;

  for (let targetIndex = 0; targetIndex < frames.length; targetIndex += 1) {
    const alignments = [];
    for (let sourceIndex = 0; sourceIndex < frames.length; sourceIndex += 1) {
      if (sourceIndex === targetIndex) continue;
      const alignment = estimateTranslation(
        frames[targetIndex].data, frames[sourceIndex].data,
        frameMasks[targetIndex], frameMasks[sourceIndex], width, height, settings,
      );
      if (!alignment) rejectedAlignments += 1;
      alignments.push({ sourceIndex, alignment });
    }
    for (let pixel = 0; pixel < width * height; pixel += 1) {
      if (!frameMasks[targetIndex][pixel]) continue;
      maskedPixels += 1;
      const x = pixel % width;
      const y = Math.floor(pixel / width);
      const observed = [[], [], []];
      for (const { sourceIndex, alignment } of alignments) {
        if (!alignment) continue;
        const sx = x + alignment.dx;
        const sy = y + alignment.dy;
        if (sx < 0 || sy < 0 || sx >= width || sy >= height) continue;
        const sourcePixel = sy * width + sx;
        if (frameMasks[sourceIndex][sourcePixel]) continue;
        const offset = sourcePixel * 4;
        observed[0].push(frames[sourceIndex].data[offset]);
        observed[1].push(frames[sourceIndex].data[offset + 1]);
        observed[2].push(frames[sourceIndex].data[offset + 2]);
      }
      if (observed[0].length === 0) {
        unresolvedPixels += 1;
        continue;
      }
      const offset = pixel * 4;
      outputs[targetIndex][offset] = median(observed[0]);
      outputs[targetIndex][offset + 1] = median(observed[1]);
      outputs[targetIndex][offset + 2] = median(observed[2]);
      reconstructedPixels += 1;
    }
  }

  return Object.freeze({
    status: unresolvedPixels === 0 ? 'translation_reconstruction_complete' : 'translation_reconstruction_incomplete',
    complete: unresolvedPixels === 0,
    width, height, frameCount: frames.length,
    maskedPixels, reconstructedPixels, unresolvedPixels, rejectedAlignments,
    frames: Object.freeze(outputs),
    method: 'global integer translation with masked luminance matching; CPU prototype',
    limitations: Object.freeze([
      'Compensation limitée à une translation globale entière ; aucun flux optique dense.',
      'Aucune détection automatique de filigrane ni segmentation sémantique.',
      'Les rotations, zooms, déformations, objets mobiles et changements de scène ne sont pas compensés.',
      'Aucun encodage vidéo ni préservation audio démontrés.',
    ]),
  });
}

export const MOTION_GLOBAL_TRANSLATION_PROTOTYPE_DEFAULTS = DEFAULTS;
