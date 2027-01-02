export const WATERMARK_LIMITS = Object.freeze({
  maximumInputBytes: 20 * 1024 * 1024,
  maximumOutputBytes: 100 * 1024 * 1024,
  maximumVideoDurationSeconds: 90,
  maximumVideoEdge: 1920,
  maximumImagePixels: 12_000_000,
  outputFramesPerSecond: 30
});

const ACCEPTED_IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const ACCEPTED_VIDEO_TYPES = new Set(['video/mp4', 'video/webm', 'video/quicktime']);
const OUTPUT_MIME_TYPES = [
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
  'video/mp4'
];

function makeError(message, code = 'WATERMARK_REMOVAL_FAILED') {
  const error = new Error(message);
  error.code = code;
  return error;
}

function clamp(value, minimum, maximum) {
  return Math.min(maximum, Math.max(minimum, value));
}

function validImageData(imageData) {
  return imageData
    && Number.isSafeInteger(imageData.width)
    && Number.isSafeInteger(imageData.height)
    && imageData.width > 1
    && imageData.height > 1
    && imageData.data
    && imageData.data.length === imageData.width * imageData.height * 4;
}

export function normalizeWatermarkSelections(selections) {
  if (!Array.isArray(selections) || selections.length === 0 || selections.length > 4) {
    throw makeError('Sélectionne entre une et quatre zones fixes à reconstruire.', 'WATERMARK_SELECTION_INVALID');
  }
  return selections.map((selection, index) => {
    const values = [selection?.x, selection?.y, selection?.width, selection?.height];
    if (!values.every(Number.isFinite) || selection.width <= 0 || selection.height <= 0
      || selection.x < 0 || selection.y < 0
      || selection.x + selection.width > 1 || selection.y + selection.height > 1) {
      throw makeError('La zone ' + (index + 1) + ' est invalide.', 'WATERMARK_SELECTION_INVALID');
    }
    return Object.freeze({
      x: selection.x,
      y: selection.y,
      width: selection.width,
      height: selection.height
    });
  });
}

/**
 * Rebuilds a selected rectangular overlay by interpolating the surrounding
 * pixels. This is deterministic inpainting for fixed regions, not AI recovery:
 * image details hidden by a watermark cannot be recovered exactly.
 */
export function inpaintWatermarkRect(imageData, rect) {
  if (!validImageData(imageData)) {
    throw new TypeError('Données de pixels invalides.');
  }
  const width = imageData.width;
  const height = imageData.height;
  const rectValues = [rect?.x, rect?.y, rect?.width, rect?.height];
  if (!rectValues.every(Number.isFinite) || rect.x < 0 || rect.y < 0
    || rect.width <= 0 || rect.height <= 0
    || rect.x + rect.width > width || rect.y + rect.height > height) {
    throw makeError('Les coordonnées de la zone à reconstruire sont invalides.', 'WATERMARK_SELECTION_INVALID');
  }
  const x0 = clamp(Math.floor(rect.x), 0, width);
  const y0 = clamp(Math.floor(rect.y), 0, height);
  const x1 = clamp(Math.ceil(rect.x + rect.width), 0, width);
  const y1 = clamp(Math.ceil(rect.y + rect.height), 0, height);
  if (x1 - x0 < 2 || y1 - y0 < 2 || (x0 === 0 && y0 === 0 && x1 === width && y1 === height)) {
    throw makeError('La zone sélectionnée est trop petite ou couvre toute l’image.', 'WATERMARK_SELECTION_INVALID');
  }

  // Keep one immutable source copy for reads, then write directly into the
  // destination ImageData. This avoids a second full-size pixel buffer.
  const source = new Uint8ClampedArray(imageData.data);
  const destination = imageData.data;
  const offset = (x, y) => ((y * width) + x) * 4;
  const read = (x, y, channel) => source[offset(x, y) + channel];

  for (let y = y0; y < y1; y += 1) {
    for (let x = x0; x < x1; x += 1) {
      const horizontal = [];
      const vertical = [];
      const tx = (x - x0 + 1) / (x1 - x0 + 1);
      const ty = (y - y0 + 1) / (y1 - y0 + 1);

      for (let channel = 0; channel < 3; channel += 1) {
        let hValue = null;
        let vValue = null;
        if (x0 > 0 && x1 < width) {
          const left = read(x0 - 1, y, channel);
          const right = read(x1, y, channel);
          hValue = left + ((right - left) * tx);
        } else if (x0 > 0) {
          hValue = read(x0 - 1, y, channel);
        } else if (x1 < width) {
          hValue = read(x1, y, channel);
        }

        if (y0 > 0 && y1 < height) {
          const top = read(x, y0 - 1, channel);
          const bottom = read(x, y1, channel);
          vValue = top + ((bottom - top) * ty);
        } else if (y0 > 0) {
          vValue = read(x, y0 - 1, channel);
        } else if (y1 < height) {
          vValue = read(x, y1, channel);
        }

        let value;
        if (hValue !== null && vValue !== null) value = (hValue + vValue) / 2;
        else if (hValue !== null) value = hValue;
        else if (vValue !== null) value = vValue;
        else throw makeError('La zone doit conserver au moins un bord de référence.', 'WATERMARK_REFERENCE_MISSING');
        destination[offset(x, y) + channel] = Math.round(value);
      }
      destination[offset(x, y) + 3] = source[offset(x, y) + 3];
    }
  }

  return imageData;
}

export function applyWatermarkSelections(context, width, height, selections) {
  if (!context || typeof context.getImageData !== 'function'
    || !Number.isSafeInteger(width) || !Number.isSafeInteger(height)) {
    throw new TypeError('Surface de traitement invalide.');
  }
  const normalized = normalizeWatermarkSelections(selections);
  for (const selection of normalized) {
    const x0 = clamp(Math.floor(selection.x * width), 0, width - 1);
    const y0 = clamp(Math.floor(selection.y * height), 0, height - 1);
    const rawX1 = Math.ceil((selection.x + selection.width) * width);
    const rawY1 = Math.ceil((selection.y + selection.height) * height);
    if (rawX1 - x0 < 2 || rawY1 - y0 < 2) {
      throw makeError('La zone sélectionnée est trop petite pour cette résolution.', 'WATERMARK_SELECTION_TOO_SMALL');
    }
    const x1 = clamp(rawX1, x0 + 2, width);
    const y1 = clamp(rawY1, y0 + 2, height);
    const margin = 4;
    const left = Math.max(0, x0 - margin);
    const top = Math.max(0, y0 - margin);
    const right = Math.min(width, x1 + margin);
    const bottom = Math.min(height, y1 + margin);
    const patch = context.getImageData(left, top, right - left, bottom - top);
    inpaintWatermarkRect(patch, {
      x: x0 - left,
      y: y0 - top,
      width: x1 - x0,
      height: y1 - y0
    });
    context.putImageData(patch, left, top);
  }
}

export function getWatermarkVideoSupport() {
  if (typeof document === 'undefined') {
    return { supported: false, reason: 'Le traitement vidéo nécessite un navigateur.' };
  }
  if (typeof globalThis.MediaRecorder !== 'function'
    || typeof globalThis.MediaRecorder.isTypeSupported !== 'function') {
    return { supported: false, reason: 'Ce navigateur ne permet pas encore l’export vidéo local.' };
  }
  const AudioContextClass = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (typeof AudioContextClass !== 'function') {
    return { supported: false, reason: 'La conservation audio locale n’est pas prise en charge.' };
  }
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (typeof canvas.captureStream !== 'function' || !context) {
    return { supported: false, reason: 'Le traitement vidéo par Canvas n’est pas pris en charge.' };
  }
  const mimeType = OUTPUT_MIME_TYPES.find(type => MediaRecorder.isTypeSupported(type));
  if (!mimeType) return { supported: false, reason: 'Aucun format vidéo compatible pour l’export local.' };
  return { supported: true, mimeType, reason: null };
}

function waitForMetadata(video, signal) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => finish(makeError('La vidéo n’a pas pu être lue à temps.', 'WATERMARK_METADATA_TIMEOUT')), 20000);
    const cleanup = () => {
      clearTimeout(timeout);
      video.removeEventListener('loadedmetadata', onLoaded);
      video.removeEventListener('error', onError);
      signal?.removeEventListener('abort', onAbort);
    };
    const finish = error => {
      cleanup();
      if (error) reject(error);
    };
    const onLoaded = () => {
      if (!Number.isFinite(video.duration) || video.duration < 0.2) {
        finish(makeError('La durée de la vidéo est invalide.', 'WATERMARK_VIDEO_INVALID'));
        return;
      }
      if (video.duration > WATERMARK_LIMITS.maximumVideoDurationSeconds) {
        finish(makeError('La vidéo doit durer 90 secondes maximum pour cette première étape.', 'WATERMARK_VIDEO_DURATION_LIMIT'));
        return;
      }
      if (!Number.isFinite(video.videoWidth) || !Number.isFinite(video.videoHeight)
        || video.videoWidth < 2 || video.videoHeight < 2) {
        finish(makeError('Les dimensions de la vidéo sont illisibles.', 'WATERMARK_VIDEO_INVALID'));
        return;
      }
      cleanup();
      resolve();
    };
    const onError = () => finish(makeError('Le navigateur ne peut pas décoder cette vidéo.', 'WATERMARK_VIDEO_DECODE_FAILED'));
    const onAbort = () => finish(makeError('Traitement annulé.', 'WATERMARK_PROCESS_ABORTED'));
    video.addEventListener('loadedmetadata', onLoaded, { once: true });
    video.addEventListener('error', onError, { once: true });
    signal?.addEventListener('abort', onAbort, { once: true });
    if (signal?.aborted) onAbort();
  });
}

function stopTracks(stream) {
  for (const track of stream?.getTracks?.() ?? []) {
    try { track.stop(); } catch {}
  }
}

export async function removeWatermarkFromVideo(file, selections, {
  onProgress = () => {},
  signal
} = {}) {
  normalizeWatermarkSelections(selections);
  if (!file || !Number.isFinite(file.size) || !ACCEPTED_VIDEO_TYPES.has(file.type)) {
    throw makeError('Sélectionne une vidéo MP4, WebM ou MOV prise en charge.', 'WATERMARK_VIDEO_INVALID');
  }
  if (file.size <= 0 || file.size > WATERMARK_LIMITS.maximumInputBytes) {
    throw makeError('La vidéo doit peser au maximum 20 Mo.', 'WATERMARK_FILE_SIZE_LIMIT');
  }
  if (signal?.aborted) throw makeError('Traitement annulé.', 'WATERMARK_PROCESS_ABORTED');
  const support = getWatermarkVideoSupport();
  if (!support.supported) throw makeError(support.reason, 'WATERMARK_BROWSER_UNSUPPORTED');

  const AudioContextClass = globalThis.AudioContext || globalThis.webkitAudioContext;
  const video = document.createElement('video');
  const sourceUrl = URL.createObjectURL(file);
  let audioContext;
  let outputStream;
  let recorder;
  let animationHandle = null;
  let animationMode = 'raf';
  let fatalError = null;

  video.preload = 'auto';
  video.playsInline = true;
  video.controls = false;
  video.style.position = 'fixed';
  video.style.left = '-10000px';
  video.style.width = '2px';
  video.style.height = '2px';
  document.body.appendChild(video);

  try {
    audioContext = new AudioContextClass({ latencyHint: 'playback' });
    const audioDestination = audioContext.createMediaStreamDestination();
    const audioSource = audioContext.createMediaElementSource(video);
    audioSource.connect(audioDestination);
    const audioResume = audioContext.resume().catch(() => {});
    const metadataPromise = waitForMetadata(video, signal);
    video.src = sourceUrl;
    video.load();
    await metadataPromise;
    await audioResume;
    if (signal?.aborted) throw makeError('Traitement annulé.', 'WATERMARK_PROCESS_ABORTED');

    const scale = Math.min(1, WATERMARK_LIMITS.maximumVideoEdge / Math.max(video.videoWidth, video.videoHeight));
    const width = Math.max(2, Math.round(video.videoWidth * scale));
    const height = Math.max(2, Math.round(video.videoHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) throw makeError('Impossible de préparer les images de sortie.', 'WATERMARK_CANVAS_UNAVAILABLE');

    outputStream = canvas.captureStream(WATERMARK_LIMITS.outputFramesPerSecond);
    for (const track of audioDestination.stream.getAudioTracks()) outputStream.addTrack(track);
    const videoBitsPerSecond = Math.min(5000000, Math.max(1200000, width * height * 24 * 0.045));
    try {
      recorder = new MediaRecorder(outputStream, {
        mimeType: support.mimeType,
        videoBitsPerSecond,
        audioBitsPerSecond: 128000
      });
    } catch {
      recorder = new MediaRecorder(outputStream, { mimeType: support.mimeType });
    }

    const blob = await new Promise((resolve, reject) => {
      let chunks = [];
      let totalBytes = 0;
      let settled = false;
      let finished = false;
      let lastProgressTime = 0;
      let watchdog;

      const cancelAnimation = () => {
        if (animationHandle === null) return;
        if (animationMode === 'video' && typeof video.cancelVideoFrameCallback === 'function') {
          video.cancelVideoFrameCallback(animationHandle);
        } else {
          cancelAnimationFrame(animationHandle);
        }
        animationHandle = null;
      };
      const finish = () => {
        if (finished) return;
        finished = true;
        if (fatalError) {
          reject(fatalError);
          return;
        }
        const result = new Blob(chunks, { type: recorder.mimeType || support.mimeType });
        if (!result.size) reject(makeError('Aucun fichier vidéo n’a été créé.', 'WATERMARK_EMPTY_EXPORT'));
        else if (result.size > WATERMARK_LIMITS.maximumOutputBytes) {
          reject(makeError('La vidéo produite dépasse la limite de 100 Mo.', 'WATERMARK_OUTPUT_SIZE_LIMIT'));
        } else resolve(result);
      };
      const settle = error => {
        if (settled) return;
        settled = true;
        cancelAnimation();
        clearTimeout(watchdog);
        signal?.removeEventListener('abort', onAbort);
        video.removeEventListener('ended', onEnded);
        video.removeEventListener('error', onVideoError);
        if (error) fatalError = error;
        if (recorder.state !== 'inactive') {
          try { recorder.stop(); } catch { finish(); }
        } else finish();
      };
      const onAbort = () => settle(makeError('Traitement annulé.', 'WATERMARK_PROCESS_ABORTED'));
      const onEnded = () => settle(null);
      const onVideoError = () => settle(makeError('Une erreur est survenue pendant la lecture vidéo.', 'WATERMARK_VIDEO_PLAYBACK_FAILED'));

      recorder.addEventListener('dataavailable', event => {
        if (!event.data || !event.data.size) return;
        totalBytes += event.data.size;
        if (!Number.isSafeInteger(totalBytes) || totalBytes > WATERMARK_LIMITS.maximumOutputBytes) {
          settle(makeError('La vidéo produite dépasse la limite de 100 Mo.', 'WATERMARK_OUTPUT_SIZE_LIMIT'));
          return;
        }
        chunks.push(event.data);
      });
      recorder.addEventListener('error', () => settle(makeError('L’enregistrement vidéo local a échoué.', 'WATERMARK_RECORDER_FAILED')));
      recorder.addEventListener('stop', finish, { once: true });
      video.addEventListener('ended', onEnded, { once: true });
      video.addEventListener('error', onVideoError, { once: true });
      signal?.addEventListener('abort', onAbort, { once: true });

      const renderFrame = now => {
        if (settled) return;
        try {
          if (video.readyState >= 2 && video.videoWidth > 0) {
            context.drawImage(video, 0, 0, width, height);
            applyWatermarkSelections(context, width, height, selections);
            const currentTime = Number(video.currentTime) || 0;
            if (now - lastProgressTime >= 250 || currentTime >= video.duration) {
              lastProgressTime = now;
              onProgress({
                progress: Math.min(1, currentTime / video.duration),
                currentTime,
                duration: video.duration
              });
            }
          }
          if (video.ended) {
            settle(null);
            return;
          }
          if (typeof video.requestVideoFrameCallback === 'function') {
            animationMode = 'video';
            animationHandle = video.requestVideoFrameCallback(renderFrame);
          } else {
            animationMode = 'raf';
            animationHandle = requestAnimationFrame(renderFrame);
          }
        } catch {
          settle(makeError('La reconstruction d’une image vidéo a échoué.', 'WATERMARK_FRAME_PROCESSING_FAILED'));
        }
      };

      if (signal?.aborted) {
        onAbort();
        return;
      }
      recorder.start(1000);
      watchdog = setTimeout(
        () => settle(makeError('Le traitement vidéo a dépassé le délai prévu.', 'WATERMARK_PROCESS_TIMEOUT')),
        Math.ceil(video.duration * 2000) + 30000
      );
      video.play().then(() => renderFrame(performance.now())).catch(() => {
        settle(makeError('Le navigateur a bloqué la lecture nécessaire au traitement local.', 'WATERMARK_PLAYBACK_BLOCKED'));
      });
    });

    onProgress({ progress: 1, currentTime: video.duration, duration: video.duration });
    return blob;
  } finally {
    try { if (recorder && recorder.state !== 'inactive') recorder.stop(); } catch {}
    try { video.pause(); } catch {}
    video.removeAttribute('src');
    try { video.load(); } catch {}
    video.remove();
    stopTracks(outputStream);
    if (audioContext && audioContext.state !== 'closed') {
      try { await audioContext.close(); } catch {}
    }
    URL.revokeObjectURL(sourceUrl);
  }
}

export function validateWatermarkImage(file) {
  if (!file || !Number.isFinite(file.size) || !ACCEPTED_IMAGE_TYPES.has(file.type)) {
    throw makeError('Sélectionne une image JPG, PNG ou WebP.', 'WATERMARK_IMAGE_INVALID');
  }
  if (file.size <= 0 || file.size > WATERMARK_LIMITS.maximumInputBytes) {
    throw makeError('L’image doit peser au maximum 20 Mo.', 'WATERMARK_FILE_SIZE_LIMIT');
  }
}
