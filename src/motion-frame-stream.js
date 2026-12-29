/**
 * Bounded RGBA frame assembler for a future FFmpeg rawvideo pipe.
 * Input chunks must come from a trusted local decoder process. Frames are
 * delivered one at a time; the module never buffers the complete video.
 */
const DEFAULTS = Object.freeze({
  width: 640,
  height: 360,
  maximumFrames: 108000,
  maximumBytesPerChunk: 16 * 1024 * 1024,
});

export async function consumeMotionRgbaFrameStream(chunks, onFrame, options = {}) {
  const settings = { ...DEFAULTS, ...options };
  if (!chunks || typeof chunks[Symbol.asyncIterator] !== 'function') {
    throw new TypeError('Le flux d’images doit être un itérable asynchrone.');
  }
  if (typeof onFrame !== 'function') {
    throw new TypeError('Un consommateur d’image est obligatoire.');
  }
  if (!Number.isSafeInteger(settings.width) || settings.width < 1
    || !Number.isSafeInteger(settings.height) || settings.height < 1
    || !Number.isSafeInteger(settings.maximumFrames) || settings.maximumFrames < 1
    || !Number.isSafeInteger(settings.maximumBytesPerChunk) || settings.maximumBytesPerChunk < 4) {
    throw new RangeError('Limites du flux d’images invalides.');
  }
  const frameBytes = settings.width * settings.height * 4;
  if (!Number.isSafeInteger(frameBytes) || frameBytes > settings.maximumBytesPerChunk) {
    throw new RangeError('Une image dépasse la limite mémoire autorisée.');
  }

  let pending = Buffer.alloc(0);
  let frameIndex = 0;
  for await (const value of chunks) {
    const chunk = Buffer.isBuffer(value) ? value : Buffer.from(value);
    if (chunk.length > settings.maximumBytesPerChunk) {
      throw new RangeError('Bloc de données vidéo trop volumineux.');
    }
    if (chunk.length === 0) continue;
    // At most one incomplete frame plus the current bounded chunk is retained.
    pending = pending.length ? Buffer.concat([pending, chunk]) : chunk;
    while (pending.length >= frameBytes) {
      if (frameIndex >= settings.maximumFrames) {
        throw new RangeError('Nombre maximal d’images dépassé ; flux interrompu.');
      }
      const frame = pending.subarray(0, frameBytes);
      await onFrame(frame, Object.freeze({
        index: frameIndex,
        width: settings.width,
        height: settings.height,
        format: 'rgba',
      }));
      frameIndex += 1;
      pending = pending.subarray(frameBytes);
    }
    if (pending.length >= frameBytes) {
      throw new Error('État interne invalide du tampon vidéo.');
    }
  }

  if (pending.length !== 0) {
    throw new Error('Flux vidéo tronqué : dernière image RGBA incomplète.');
  }
  if (frameIndex === 0) {
    throw new Error('Flux vidéo vide : aucune image décodée.');
  }
  return Object.freeze({
    status: 'rgba_frame_stream_consumed',
    framesDelivered: frameIndex,
    width: settings.width,
    height: settings.height,
    format: 'rgba',
    cleanupReady: false,
    outputCreated: false,
  });
}

export const MOTION_RGBA_STREAM_DEFAULTS = DEFAULTS;
