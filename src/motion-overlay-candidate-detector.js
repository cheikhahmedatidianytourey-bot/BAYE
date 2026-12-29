export const MOTION_OVERLAY_DETECTOR_DEFAULTS = Object.freeze({
  minimumFrames: 4,
  maximumFrames: 24,
  maximumWidth: 640,
  maximumHeight: 360,
  minimumSceneMotionVariance: 18,
  minimumLocalMotionVariance: 18,
  maximumVarianceRatio: 0.35,
  minimumCandidateConfidence: 0.65,
  minimumComponentPixels: 8,
  maximumComponentFraction: 0.12,
  neighborhoodRadius: 3,
  dilationRadius: 1,
});

function validateOptions(options) {
  const settings = { ...MOTION_OVERLAY_DETECTOR_DEFAULTS, ...options };
  const ranges = [
    ['minimumFrames', settings.minimumFrames, 2, 100],
    ['maximumFrames', settings.maximumFrames, 2, 100],
    ['maximumWidth', settings.maximumWidth, 16, 4096],
    ['maximumHeight', settings.maximumHeight, 16, 4096],
    ['minimumSceneMotionVariance', settings.minimumSceneMotionVariance, 0, 65025],
    ['minimumLocalMotionVariance', settings.minimumLocalMotionVariance, 0, 65025],
    ['maximumVarianceRatio', settings.maximumVarianceRatio, 0.01, 1],
    ['minimumCandidateConfidence', settings.minimumCandidateConfidence, 0, 1],
    ['minimumComponentPixels', settings.minimumComponentPixels, 1, 1000000],
    ['maximumComponentFraction', settings.maximumComponentFraction, 0.001, 1],
    ['neighborhoodRadius', settings.neighborhoodRadius, 1, 12],
    ['dilationRadius', settings.dilationRadius, 0, 4],
  ];
  for (const [name, value, minimum, maximum] of ranges) {
    if (!Number.isFinite(value) || value < minimum || value > maximum) {
      throw new RangeError(`Option du détecteur de filigrane invalide : ${name}.`);
    }
  }
  for (const name of ['minimumFrames', 'maximumFrames', 'maximumWidth', 'maximumHeight', 'minimumComponentPixels', 'neighborhoodRadius', 'dilationRadius']) {
    if (!Number.isSafeInteger(settings[name])) {
      throw new RangeError(`L’option ${name} doit être un entier sûr.`);
    }
  }
  if (settings.minimumFrames > settings.maximumFrames) {
    throw new RangeError('Le nombre minimal d’images dépasse le maximum autorisé.');
  }
  return settings;
}

function validateFrames(frames, settings) {
  if (!Array.isArray(frames) || frames.length < settings.minimumFrames || frames.length > settings.maximumFrames) {
    throw new TypeError(`Le détecteur exige entre ${settings.minimumFrames} et ${settings.maximumFrames} images échantillonnées.`);
  }
  const first = frames[0];
  if (!first || !Number.isSafeInteger(first.width) || !Number.isSafeInteger(first.height)
    || first.width < 16 || first.height < 16
    || first.width > settings.maximumWidth || first.height > settings.maximumHeight) {
    throw new TypeError('Les dimensions des images du détecteur sont invalides ou dépassent la limite locale.');
  }
  const { width, height } = first;
  let previousFrameIndex = -1;
  for (const [index, frame] of frames.entries()) {
    if (!frame || frame.width !== width || frame.height !== height
      || !Number.isSafeInteger(frame.frameIndex) || frame.frameIndex < 0 || frame.frameIndex <= previousFrameIndex
      || !(frame.data instanceof Uint8Array || frame.data instanceof Uint8ClampedArray)
      || frame.data.length !== width * height * 4) {
      throw new TypeError(`Image échantillonnée ${index + 1} invalide : dimensions, ordre ou pixels RGBA incohérents.`);
    }
    previousFrameIndex = frame.frameIndex;
  }
  return { width, height };
}

function luminance(r, g, b) {
  return (0.2126 * r) + (0.7152 * g) + (0.0722 * b);
}

function buildIntegralImage(values, width, height) {
  const stride = width + 1;
  const integral = new Float64Array((width + 1) * (height + 1));
  for (let y = 1; y <= height; y += 1) {
    let rowSum = 0;
    for (let x = 1; x <= width; x += 1) {
      rowSum += values[((y - 1) * width) + (x - 1)];
      integral[(y * stride) + x] = integral[((y - 1) * stride) + x] + rowSum;
    }
  }
  return integral;
}

function rectangleSum(integral, stride, left, top, right, bottom) {
  return integral[(bottom * stride) + right]
    - integral[(top * stride) + right]
    - integral[(bottom * stride) + left]
    + integral[(top * stride) + left];
}

function dilate(mask, width, height, radius) {
  if (radius === 0) return mask;
  const output = new Uint8Array(mask.length);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (!mask[(y * width) + x]) continue;
      for (let dy = -radius; dy <= radius; dy += 1) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        for (let dx = -radius; dx <= radius; dx += 1) {
          const nx = x + dx;
          if (nx >= 0 && nx < width) output[(ny * width) + nx] = 1;
        }
      }
    }
  }
  return output;
}

function connectedComponents(mask, width, height) {
  const visited = new Uint8Array(mask.length);
  const queue = new Int32Array(mask.length);
  const components = [];
  for (let start = 0; start < mask.length; start += 1) {
    if (!mask[start] || visited[start]) continue;
    let head = 0;
    let tail = 0;
    queue[tail++] = start;
    visited[start] = 1;
    let minX = width;
    let minY = height;
    let maxX = -1;
    let maxY = -1;
    while (head < tail) {
      const index = queue[head++];
      const x = index % width;
      const y = Math.floor(index / width);
      minX = Math.min(minX, x);
      minY = Math.min(minY, y);
      maxX = Math.max(maxX, x);
      maxY = Math.max(maxY, y);
      for (let dy = -1; dy <= 1; dy += 1) {
        const ny = y + dy;
        if (ny < 0 || ny >= height) continue;
        for (let dx = -1; dx <= 1; dx += 1) {
          if (dx === 0 && dy === 0) continue;
          const nx = x + dx;
          if (nx < 0 || nx >= width) continue;
          const neighbor = (ny * width) + nx;
          if (mask[neighbor] && !visited[neighbor]) {
            visited[neighbor] = 1;
            queue[tail++] = neighbor;
          }
        }
      }
    }
    components.push({ minX, minY, maxX, maxY });
  }
  return components;
}

/**
 * Finds fixed-position regions whose luminance changes less over time than
 * their locally moving surroundings. This is a conservative heuristic, not a
 * trained watermark classifier. It returns review candidates only and never
 * modifies image pixels or video files.
 */
export function detectPersistentOverlayCandidates(sampledFrames, options = {}) {
  const settings = validateOptions(options);
  const { width, height } = validateFrames(sampledFrames, settings);
  const pixelCount = width * height;
  const means = new Float64Array(pixelCount);
  const variances = new Float64Array(pixelCount);

  for (let frameNumber = 0; frameNumber < sampledFrames.length; frameNumber += 1) {
    const data = sampledFrames[frameNumber].data;
    const sampleCount = frameNumber + 1;
    for (let pixel = 0, offset = 0; pixel < pixelCount; pixel += 1, offset += 4) {
      const value = luminance(data[offset], data[offset + 1], data[offset + 2]);
      const delta = value - means[pixel];
      means[pixel] += delta / sampleCount;
      variances[pixel] += delta * (value - means[pixel]);
    }
  }

  let sceneMotionVariance = 0;
  for (let index = 0; index < pixelCount; index += 1) {
    variances[index] /= sampledFrames.length;
    sceneMotionVariance += variances[index];
  }
  sceneMotionVariance /= pixelCount;
  if (sceneMotionVariance < settings.minimumSceneMotionVariance) {
    return Object.freeze({
      status: 'insufficient_scene_motion',
      candidates: Object.freeze([]),
      sceneMotionVariance,
      note: 'Le décor ne présente pas assez de mouvement pour distinguer un filigrane fixe des objets réels ; aucun candidat n’est proposé.',
    });
  }

  const integral = buildIntegralImage(variances, width, height);
  const stride = width + 1;
  const rawMask = new Uint8Array(pixelCount);
  const ratios = new Float32Array(pixelCount);
  const radius = settings.neighborhoodRadius;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const left = Math.max(0, x - radius);
      const top = Math.max(0, y - radius);
      const right = Math.min(width, x + radius + 1);
      const bottom = Math.min(height, y + radius + 1);
      const area = (right - left) * (bottom - top);
      const localVariance = rectangleSum(integral, stride, left, top, right, bottom) / area;
      const index = (y * width) + x;
      const ratio = localVariance > 0 ? variances[index] / localVariance : 1;
      ratios[index] = ratio;
      if (localVariance >= settings.minimumLocalMotionVariance && ratio <= settings.maximumVarianceRatio) {
        rawMask[index] = 1;
      }
    }
  }

  const groupedMask = dilate(rawMask, width, height, settings.dilationRadius);
  const components = connectedComponents(groupedMask, width, height);
  const candidates = [];
  for (const component of components) {
    const boxWidth = component.maxX - component.minX + 1;
    const boxHeight = component.maxY - component.minY + 1;
    const boxArea = boxWidth * boxHeight;
    if (boxArea > pixelCount * settings.maximumComponentFraction) continue;
    let supportPixels = 0;
    let ratioSum = 0;
    for (let y = component.minY; y <= component.maxY; y += 1) {
      for (let x = component.minX; x <= component.maxX; x += 1) {
        const index = (y * width) + x;
        if (rawMask[index]) {
          supportPixels += 1;
          ratioSum += ratios[index];
        }
      }
    }
    if (supportPixels < settings.minimumComponentPixels) continue;
    const meanVarianceRatio = ratioSum / supportPixels;
    const confidence = Math.max(0, Math.min(1, 1 - (meanVarianceRatio / settings.maximumVarianceRatio)));
    if (confidence < settings.minimumCandidateConfidence) continue;
    candidates.push(Object.freeze({
      kind: 'overlay_candidate',
      confidence: Math.round(confidence * 1000) / 1000,
      box: Object.freeze({
        x: component.minX / width,
        y: component.minY / height,
        width: boxWidth / width,
        height: boxHeight / height,
      }),
      evidence: Object.freeze({
        supportPixels,
        meanVarianceRatio: Math.round(meanVarianceRatio * 1000) / 1000,
        sampleCount: sampledFrames.length,
        sceneMotionVariance: Math.round(sceneMotionVariance * 100) / 100,
      }),
      requiresUserReview: true,
    }));
  }

  candidates.sort((a, b) => b.confidence - a.confidence || a.box.y - b.box.y || a.box.x - b.box.x);
  return Object.freeze({
    status: candidates.length ? 'overlay_candidates_found' : 'no_safe_overlay_candidates',
    candidates: Object.freeze(candidates),
    sceneMotionVariance: Math.round(sceneMotionVariance * 100) / 100,
    note: 'Heuristique locale de stabilité temporelle : un objet réel fixe peut aussi être signalé. Examiner chaque zone avant toute suppression.',
  });
}
