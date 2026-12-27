import { appendRecorderChunk, calculateMeanLuma, computeDeflickerAdjustment } from './video-deflicker-core.js';

export const VIDEO_DEFLICKER_LIMITS = Object.freeze({
  maximumInputBytes: 20 * 1024 * 1024,
  // Progressive rollout: 90 seconds -> 2 minutes before testing longer clips.
  maximumDurationSeconds: 120,
  maximumOutputBytes: 100 * 1024 * 1024,
  outputFramesPerSecond: 30,
  maximumOutputEdge: 1920
});

const ACCEPTED_VIDEO_TYPES = new Set(['video/mp4', 'video/webm', 'video/quicktime']);
const OUTPUT_MIME_TYPES = [
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm'
];

function makeError(message, code = 'VIDEO_DEFLICKER_FAILED') {
  const error = new Error(message);
  error.code = code;
  return error;
}

function formatDurationLimit(seconds) {
  if (seconds % 60 === 0) {
    const minutes = seconds / 60;
    return minutes === 1 ? '1 minute' : minutes + ' minutes';
  }
  return seconds + ' secondes';
}

export function getVideoDeflickerSupport() {
  if (typeof document === 'undefined') {
    return { supported: false, reason: 'Le traitement local nécessite un navigateur.' };
  }
  if (typeof globalThis.MediaRecorder !== 'function'
    || typeof globalThis.MediaRecorder.isTypeSupported !== 'function') {
    return { supported: false, reason: 'Ce navigateur ne permet pas encore l’export vidéo local.' };
  }
  const AudioContextClass = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (typeof AudioContextClass !== 'function') {
    return { supported: false, reason: 'La conservation audio locale n’est pas prise en charge par ce navigateur.' };
  }
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (typeof canvas.captureStream !== 'function' || !context || !('filter' in context)) {
    return { supported: false, reason: 'Le traitement d’images vidéo n’est pas pris en charge par ce navigateur.' };
  }
  const mimeType = OUTPUT_MIME_TYPES.find(type => MediaRecorder.isTypeSupported(type));
  if (!mimeType) {
    return { supported: false, reason: 'Aucun format WebM compatible n’est disponible pour l’export.' };
  }
  return { supported: true, mimeType, reason: null };
}

function waitForMetadata(video, timeoutMs = 20000, signal) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => finish(makeError('La vidéo n’a pas pu être lue à temps.', 'VIDEO_METADATA_TIMEOUT')), timeoutMs);
    const onLoaded = () => {
      if (!Number.isFinite(video.duration) || video.duration < 0.2) {
        finish(makeError('La durée de cette vidéo est invalide.', 'VIDEO_INVALID_DURATION'));
        return;
      }
      if (video.duration > VIDEO_DEFLICKER_LIMITS.maximumDurationSeconds) {
        const maximum = formatDurationLimit(VIDEO_DEFLICKER_LIMITS.maximumDurationSeconds);
        finish(makeError(
          'Pour cette étape, la vidéo doit durer au maximum ' + maximum + '. La cible de 20 minutes sera ouverte après validation des étapes intermédiaires.',
          'VIDEO_DURATION_LIMIT'
        ));
        return;
      }
      if (!Number.isFinite(video.videoWidth) || !Number.isFinite(video.videoHeight)
        || video.videoWidth < 2 || video.videoHeight < 2) {
        finish(makeError('Les dimensions de cette vidéo ne sont pas lisibles.', 'VIDEO_INVALID_DIMENSIONS'));
        return;
      }
      resolve();
      cleanup();
    };
    const onError = () => finish(makeError('Le navigateur ne peut pas décoder ce fichier vidéo.', 'VIDEO_DECODE_FAILED'));
    const onAbort = () => finish(makeError('Correction annulée.', 'VIDEO_PROCESS_ABORTED'));
    function cleanup() {
      clearTimeout(timeout);
      video.removeEventListener('loadedmetadata', onLoaded);
      video.removeEventListener('error', onError);
      signal?.removeEventListener('abort', onAbort);
    }
    function finish(error) {
      cleanup();
      reject(error);
    }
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

export async function correctVideoFlicker(file, {
  strength = 0.75,
  onProgress = () => {},
  signal
} = {}) {
  if (!file || typeof file !== 'object' || !Number.isFinite(file.size) || typeof file.type !== 'string') {
    throw makeError('Sélectionne un fichier vidéo valide.', 'VIDEO_INVALID_FILE');
  }
  if (!ACCEPTED_VIDEO_TYPES.has(file.type)) {
    throw makeError('BAYE accepte les vidéos MP4, WebM et MOV prises en charge par le navigateur.', 'VIDEO_UNSUPPORTED_TYPE');
  }
  if (file.size <= 0 || file.size > VIDEO_DEFLICKER_LIMITS.maximumInputBytes) {
    throw makeError('La vidéo doit peser au maximum 20 Mo.', 'VIDEO_FILE_SIZE_LIMIT');
  }
  if (signal?.aborted) throw makeError('Correction annulée.', 'VIDEO_PROCESS_ABORTED');

  const support = getVideoDeflickerSupport();
  if (!support.supported) throw makeError(support.reason, 'VIDEO_BROWSER_UNSUPPORTED');

  const AudioContextClass = globalThis.AudioContext || globalThis.webkitAudioContext;
  const video = document.createElement('video');
  const sourceUrl = URL.createObjectURL(file);
  let audioContext;
  let outputStream;
  let animationHandle = null;
  let animationMode = 'raf';
  let recorder = null;
  let fatalError = null;

  video.preload = 'auto';
  video.playsInline = true;
  video.controls = false;
  video.style.position = 'fixed';
  video.style.left = '-10000px';
  video.style.top = '0';
  video.style.width = '2px';
  video.style.height = '2px';
  document.body.appendChild(video);

  try {
    // Route the original audio only into a local MediaStream destination.
    // It is never connected to speakers or sent to a remote service.
    audioContext = new AudioContextClass({ latencyHint: 'playback' });
    const audioDestination = audioContext.createMediaStreamDestination();
    const audioSource = audioContext.createMediaElementSource(video);
    audioSource.connect(audioDestination);
    const audioResume = audioContext.resume();

    const metadataPromise = waitForMetadata(video, 20000, signal);
    video.src = sourceUrl;
    video.load();
    await metadataPromise;
    if (signal?.aborted) throw makeError('Correction annulée.', 'VIDEO_PROCESS_ABORTED');
    await audioResume;
    if (signal?.aborted) throw makeError('Correction annulée.', 'VIDEO_PROCESS_ABORTED');

    const scale = Math.min(
      1,
      VIDEO_DEFLICKER_LIMITS.maximumOutputEdge / Math.max(video.videoWidth, video.videoHeight)
    );
    const width = Math.max(2, Math.round(video.videoWidth * scale));
    const height = Math.max(2, Math.round(video.videoHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const outputContext = canvas.getContext('2d', { alpha: false });
    if (!outputContext) throw makeError('Impossible de préparer les images de sortie.', 'VIDEO_CANVAS_UNAVAILABLE');

    const sampleCanvas = document.createElement('canvas');
    sampleCanvas.width = 48;
    sampleCanvas.height = 27;
    const sampleContext = sampleCanvas.getContext('2d', { willReadFrequently: true });
    if (!sampleContext) throw makeError('Impossible de mesurer la luminosité vidéo.', 'VIDEO_ANALYSIS_UNAVAILABLE');

    outputStream = canvas.captureStream(VIDEO_DEFLICKER_LIMITS.outputFramesPerSecond);
    for (const track of audioDestination.stream.getAudioTracks()) outputStream.addTrack(track);

    const videoBitsPerSecond = Math.min(6000000, Math.max(1800000, width * height * 30 * 0.055));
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
      let chunkState = { chunks: [], totalBytes: 0, exceeded: false };
      let settled = false;
      let finished = false;
      let lastProgressTime = 0;
      let baselineState = {};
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
        } else {
          finish();
        }
      };

      const finish = () => {
        if (finished) return;
        finished = true;
        if (fatalError) {
          reject(fatalError);
          return;
        }
        const result = new Blob(chunkState.chunks, { type: recorder.mimeType || support.mimeType });
        if (!result.size) {
          reject(makeError('Le navigateur n’a produit aucun fichier vidéo.', 'VIDEO_EMPTY_EXPORT'));
        } else if (result.size > VIDEO_DEFLICKER_LIMITS.maximumOutputBytes) {
          reject(makeError('Le fichier corrigé dépasse la limite de sortie de 100 Mo.', 'VIDEO_OUTPUT_SIZE_LIMIT'));
        } else {
          resolve(result);
        }
      };

      const onAbort = () => settle(makeError('Correction annulée.', 'VIDEO_PROCESS_ABORTED'));
      const onEnded = () => settle(null);
      const onVideoError = () => settle(makeError('Une erreur est survenue pendant la lecture de la vidéo.', 'VIDEO_PLAYBACK_FAILED'));

      recorder.addEventListener('dataavailable', event => {
        if (!event.data || !event.data.size) return;
        // Keep collecting until the recorder's "stop" event. MediaRecorder
        // emits its final dataavailable chunk after stop() has been requested.
        chunkState = appendRecorderChunk(
          chunkState,
          event.data,
          VIDEO_DEFLICKER_LIMITS.maximumOutputBytes
        );
        if (chunkState.exceeded) {
          const error = makeError('Le fichier corrigé dépasse la limite de sortie de 100 Mo.', 'VIDEO_OUTPUT_SIZE_LIMIT');
          if (!fatalError) fatalError = error;
          if (!settled) settle(error);
        }
      });
      recorder.addEventListener('error', () => settle(makeError('L’enregistrement vidéo local a échoué.', 'VIDEO_RECORDER_FAILED')));
      recorder.addEventListener('stop', finish, { once: true });
      video.addEventListener('ended', onEnded, { once: true });
      video.addEventListener('error', onVideoError, { once: true });
      signal?.addEventListener('abort', onAbort, { once: true });

      const renderFrame = now => {
        if (settled) return;
        try {
          if (video.readyState >= 2 && video.videoWidth > 0) {
            sampleContext.drawImage(video, 0, 0, sampleCanvas.width, sampleCanvas.height);
            const pixels = sampleContext.getImageData(0, 0, sampleCanvas.width, sampleCanvas.height).data;
            const currentLuma = calculateMeanLuma(pixels);
            const adjustment = computeDeflickerAdjustment(currentLuma, baselineState, { strength });
            baselineState = { baselineLuma: adjustment.baselineLuma, gain: adjustment.gain };

            outputContext.filter = 'brightness(' + adjustment.gain.toFixed(3) + ')';
            outputContext.drawImage(video, 0, 0, width, height);
            outputContext.filter = 'none';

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
          settle(makeError('Le traitement d’une image vidéo a échoué.', 'VIDEO_FRAME_PROCESSING_FAILED'));
        }
      };

      if (signal?.aborted) {
        onAbort();
        return;
      }

      recorder.start(1000);
      watchdog = setTimeout(
        () => settle(makeError('Le traitement vidéo a dépassé le délai prévu.', 'VIDEO_PROCESS_TIMEOUT')),
        Math.ceil(video.duration * 2000) + 30000
      );

      video.play().then(() => {
        renderFrame(performance.now());
      }).catch(() => {
        settle(makeError('Le navigateur a bloqué la lecture nécessaire au traitement local.', 'VIDEO_PLAYBACK_BLOCKED'));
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
