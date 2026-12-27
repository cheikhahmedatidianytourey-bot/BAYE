export const DEFLICKER_DEFAULTS = Object.freeze({
  strength: 0.75,
  // Keep the temporal reference stable enough to reject rapid exposure pulses.
  baselineSmoothing: 0.02,
  // Apply most of the requested correction promptly instead of fading it out.
  gainSmoothing: 0.9,
  minimumGain: 0.78,
  maximumGain: 1.28,
  sceneCutLogThreshold: 0.30
});

function clamp(value, minimum, maximum) {
  return Math.min(maximum, Math.max(minimum, value));
}

// Recorder can emit its final dataavailable chunk after stop() was requested.
// This collector deliberately remains open until the recorder's "stop" event.
export function appendRecorderChunk(state, chunk, maximumBytes) {
  const chunks = Array.isArray(state?.chunks) ? state.chunks : [];
  const totalBytes = Number.isSafeInteger(state?.totalBytes) && state.totalBytes >= 0
    ? state.totalBytes
    : 0;
  if (state?.exceeded === true) return { chunks, totalBytes, exceeded: true };
  if (!chunk || !Number.isFinite(chunk.size) || chunk.size <= 0) {
    return { chunks, totalBytes, exceeded: false };
  }

  const nextTotal = totalBytes + chunk.size;
  if (!Number.isSafeInteger(nextTotal) || !Number.isSafeInteger(maximumBytes)
    || maximumBytes < 1 || nextTotal > maximumBytes) {
    return { chunks, totalBytes: nextTotal, exceeded: true };
  }

  return { chunks: [...chunks, chunk], totalBytes: nextTotal, exceeded: false };
}

export function calculateMeanLuma(rgba) {
  if (!rgba || typeof rgba.length !== 'number' || rgba.length === 0 || rgba.length % 4 !== 0) {
    throw new TypeError('Pixels vidéo invalides.');
  }

  let sum = 0;
  let count = 0;
  for (let index = 0; index < rgba.length; index += 4) {
    const red = rgba[index] / 255;
    const green = rgba[index + 1] / 255;
    const blue = rgba[index + 2] / 255;
    sum += (0.2126 * red) + (0.7152 * green) + (0.0722 * blue);
    count += 1;
  }
  return sum / count;
}

export function computeDeflickerAdjustment(currentLuma, state = {}, options = {}) {
  if (!Number.isFinite(currentLuma) || currentLuma < 0 || currentLuma > 1) {
    throw new RangeError('La luminosité mesurée est invalide.');
  }

  const strength = clamp(Number(options.strength ?? DEFLICKER_DEFAULTS.strength), 0, 1);
  const baselineSmoothing = clamp(
    Number(options.baselineSmoothing ?? DEFLICKER_DEFAULTS.baselineSmoothing),
    0.01,
    0.3
  );
  const gainSmoothing = clamp(
    Number(options.gainSmoothing ?? DEFLICKER_DEFAULTS.gainSmoothing),
    0.05,
    1
  );

  const previousBaseline = Number.isFinite(state.baselineLuma) ? state.baselineLuma : null;
  const previousGain = Number.isFinite(state.gain) ? state.gain : 1;

  // Do not amplify black frames: doing so would reveal noise and can divide
  // by zero. Treat black/fade-to-black frames as a fresh exposure reference.
  const minimumCorrectableLuma = 0.015;
  if (currentLuma <= minimumCorrectableLuma) {
    return {
      gain: 1,
      baselineLuma: 0,
      sceneCut: previousBaseline !== null && previousBaseline > minimumCorrectableLuma
    };
  }

  // A user-selected 0% means a true bypass, not a slow return to neutral gain.
  if (strength === 0) {
    return { gain: 1, baselineLuma: currentLuma, sceneCut: false };
  }

  if (previousBaseline === null || previousBaseline <= minimumCorrectableLuma) {
    return {
      gain: 1,
      baselineLuma: currentLuma,
      sceneCut: previousBaseline !== null
    };
  }

  const logDelta = Math.abs(Math.log(currentLuma / previousBaseline));
  if (logDelta > DEFLICKER_DEFAULTS.sceneCutLogThreshold) {
    return {
      gain: 1,
      baselineLuma: currentLuma,
      sceneCut: true
    };
  }

  const baselineLuma = previousBaseline
    + ((currentLuma - previousBaseline) * baselineSmoothing);
  const ratio = clamp(
    baselineLuma / currentLuma,
    DEFLICKER_DEFAULTS.minimumGain,
    DEFLICKER_DEFAULTS.maximumGain
  );
  const desiredGain = Math.pow(ratio, strength);
  const gain = previousGain + ((desiredGain - previousGain) * gainSmoothing);

  return {
    gain: clamp(gain, DEFLICKER_DEFAULTS.minimumGain, DEFLICKER_DEFAULTS.maximumGain),
    baselineLuma,
    sceneCut: false
  };
}
