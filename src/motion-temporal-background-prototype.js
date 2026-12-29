const DEFAULTS = Object.freeze({
  maximumFrames: 24,
  maximumWidth: 640,
  maximumHeight: 360,
  maximumPixels: 230400,
});

function validateFrames(frames, options) {
  if (!Array.isArray(frames) || frames.length < 2 || frames.length > options.maximumFrames) {
    throw new RangeError('Le prototype exige entre 2 et 24 images.');
  }
  const first = frames[0];
  if (!first || !Number.isSafeInteger(first.width) || !Number.isSafeInteger(first.height)
    || first.width < 1 || first.height < 1
    || first.width > options.maximumWidth || first.height > options.maximumHeight) {
    throw new RangeError('Dimensions d’image hors limites pour le prototype CPU.');
  }
  const pixelCount = first.width * first.height;
  if (!Number.isSafeInteger(pixelCount) || pixelCount > options.maximumPixels) {
    throw new RangeError('Image trop grande pour le budget mémoire du prototype.');
  }
  for (const frame of frames) {
    if (!frame || frame.width !== first.width || frame.height !== first.height
      || !(frame.data instanceof Uint8Array || frame.data instanceof Uint8ClampedArray)
      || frame.data.length !== pixelCount * 4) {
      throw new TypeError('Les images doivent avoir les mêmes dimensions et des pixels RGBA valides.');
    }
  }
  return { width: first.width, height: first.height, pixelCount };
}

function normalizeMasks(masks, frameCount, width, height) {
  if (!Array.isArray(masks) || masks.length !== frameCount) {
    throw new TypeError('Une liste de masques par image est obligatoire.');
  }
  return masks.map((boxes, frameIndex) => {
    if (!Array.isArray(boxes)) throw new TypeError(`Masques invalides pour l’image ${frameIndex}.`);
    const mask = new Uint8Array(width * height);
    for (const box of boxes) {
      if (!box || ![box.x, box.y, box.width, box.height].every(Number.isFinite)
        || box.x < 0 || box.y < 0 || box.width <= 0 || box.height <= 0
        || box.x + box.width > 1 || box.y + box.height > 1) {
        throw new TypeError('Chaque masque doit être une boîte normalisée valide.');
      }
      const left = Math.max(0, Math.floor(box.x * width));
      const top = Math.max(0, Math.floor(box.y * height));
      const right = Math.min(width, Math.ceil((box.x + box.width) * width));
      const bottom = Math.min(height, Math.ceil((box.y + box.height) * height));
      for (let y = top; y < bottom; y += 1) {
        mask.fill(1, y * width + left, y * width + right);
      }
    }
    return mask;
  });
}

function median(values) {
  values.sort((a, b) => a - b);
  const middle = Math.floor(values.length / 2);
  return values.length % 2 ? values[middle] : Math.round((values[middle - 1] + values[middle]) / 2);
}

/**
 * Experimental same-coordinate temporal reconstruction for a fixed camera.
 * It uses only pixels observed outside the supplied masks in other frames.
 * It does not estimate motion, identify watermarks, or use a neural inpainting
 * model. Unobserved pixels remain unchanged and make the result incomplete.
 */
export function reconstructTemporalBackgroundPrototype(frames, masks, options = {}) {
  const settings = { ...DEFAULTS, ...options };
  for (const [key, minimum] of Object.entries({
    maximumFrames: 2, maximumWidth: 1, maximumHeight: 1, maximumPixels: 1,
  })) {
    if (!Number.isSafeInteger(settings[key]) || settings[key] < minimum) {
      throw new RangeError(`Limite prototype invalide : ${key}.`);
    }
  }
  const { width, height, pixelCount } = validateFrames(frames, settings);
  const frameMasks = normalizeMasks(masks, frames.length, width, height);
  const outputs = frames.map(frame => new Uint8ClampedArray(frame.data));
  let maskedPixels = 0;
  let reconstructedPixels = 0;
  let unresolvedPixels = 0;

  for (let targetFrame = 0; targetFrame < frames.length; targetFrame += 1) {
    const targetMask = frameMasks[targetFrame];
    const target = outputs[targetFrame];
    for (let pixel = 0; pixel < pixelCount; pixel += 1) {
      if (!targetMask[pixel]) continue;
      maskedPixels += 1;
      const observed = [[], [], []];
      for (let sourceFrame = 0; sourceFrame < frames.length; sourceFrame += 1) {
        if (sourceFrame === targetFrame || frameMasks[sourceFrame][pixel]) continue;
        const offset = pixel * 4;
        observed[0].push(frames[sourceFrame].data[offset]);
        observed[1].push(frames[sourceFrame].data[offset + 1]);
        observed[2].push(frames[sourceFrame].data[offset + 2]);
      }
      if (observed[0].length === 0) {
        unresolvedPixels += 1;
        continue;
      }
      const offset = pixel * 4;
      target[offset] = median(observed[0]);
      target[offset + 1] = median(observed[1]);
      target[offset + 2] = median(observed[2]);
      // Preserve the target frame alpha channel.
      reconstructedPixels += 1;
    }
  }

  return Object.freeze({
    status: unresolvedPixels === 0 ? 'temporal_reconstruction_complete' : 'temporal_reconstruction_incomplete',
    complete: unresolvedPixels === 0,
    width,
    height,
    frameCount: frames.length,
    maskedPixels,
    reconstructedPixels,
    unresolvedPixels,
    frames: Object.freeze(outputs),
    method: 'same_coordinate temporal median; fixed-camera prototype',
    limitations: Object.freeze([
      'Aucun suivi de mouvement ni compensation de caméra.',
      'Aucune détection automatique de filigrane.',
      'Aucune reconstruction si le fond n’est jamais visible au même pixel.',
      'Aucun encodage vidéo ni préservation audio démontrés.',
    ]),
  });
}

export const MOTION_TEMPORAL_BACKGROUND_PROTOTYPE_DEFAULTS = DEFAULTS;
