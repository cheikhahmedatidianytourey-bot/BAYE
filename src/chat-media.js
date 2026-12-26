export const CHAT_MEDIA_LIMITS = Object.freeze({
  imageBytes: 10 * 1024 * 1024,
  videoBytes: 20 * 1024 * 1024,
  videoDurationSeconds: 90,
  videoFrames: 4,
  maxFramesPerMessage: 5,
  frameEdgePixels: 1024,
  maxFrameDataUrlChars: 1_200_000
});

function createCanvasFrame(source, width, height) {
  const scale = Math.min(1, CHAT_MEDIA_LIMITS.frameEdgePixels / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  const context = canvas.getContext('2d', { alpha: false });
  if (!context) throw new Error('Le navigateur ne permet pas de préparer cette image.');
  context.drawImage(source, 0, 0, canvas.width, canvas.height);
  for (const quality of [0.76, 0.62, 0.48]) {
    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    if (dataUrl.length <= CHAT_MEDIA_LIMITS.maxFrameDataUrlChars) return dataUrl;
  }
  throw new Error('Cette image reste trop volumineuse après compression.');
}

function waitForMediaEvent(element, eventName, errorMessage, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => finish(new Error(errorMessage)), timeoutMs);
    const onSuccess = () => finish(null);
    const onError = () => finish(new Error(errorMessage));
    function finish(error) {
      clearTimeout(timeout);
      element.removeEventListener(eventName, onSuccess);
      element.removeEventListener('error', onError);
      if (error) reject(error);
      else resolve();
    }
    element.addEventListener(eventName, onSuccess, { once: true });
    element.addEventListener('error', onError, { once: true });
  });
}

async function prepareImage(file) {
  if (file.size > CHAT_MEDIA_LIMITS.imageBytes) throw new Error('Image trop volumineuse : maximum 10 Mo avant compression.');
  if (typeof createImageBitmap !== 'function') throw new Error('Ce navigateur ne prend pas en charge la préparation locale des images.');
  const bitmap = await createImageBitmap(file);
  try {
    const frame = createCanvasFrame(bitmap, bitmap.width, bitmap.height);
    return { name: file.name || 'image', kind: 'image', preview: frame, frames: [frame] };
  } finally {
    bitmap.close?.();
  }
}

async function seekVideo(video, time) {
  if (Math.abs(video.currentTime - time) < 0.02 && video.readyState >= 2) return;
  const pending = waitForMediaEvent(video, 'seeked', 'Impossible de lire une image de cette vidéo.');
  video.currentTime = time;
  await pending;
}

async function prepareVideo(file) {
  if (file.size > CHAT_MEDIA_LIMITS.videoBytes) throw new Error('Vidéo trop volumineuse : maximum 20 Mo.');
  if (typeof document === 'undefined' || typeof URL.createObjectURL !== 'function') {
    throw new Error('La lecture locale des vidéos n’est pas disponible dans ce navigateur.');
  }
  const objectUrl = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.preload = 'metadata';
  video.muted = true;
  video.playsInline = true;
  video.src = objectUrl;
  try {
    if (video.readyState < 1) await waitForMediaEvent(video, 'loadedmetadata', 'Format vidéo illisible ou non pris en charge.');
    if (!Number.isFinite(video.duration) || video.duration < 0.15) throw new Error('Durée vidéo invalide.');
    if (video.duration > CHAT_MEDIA_LIMITS.videoDurationSeconds) {
      throw new Error('Pour cette première version, la vidéo doit durer au maximum 90 secondes.');
    }
    const frameRatios = [0.08, 0.36, 0.64, 0.92].slice(0, CHAT_MEDIA_LIMITS.videoFrames);
    const times = frameRatios.map(ratio => Math.min(video.duration - 0.03, Math.max(0, video.duration * ratio)));
    const frames = [];
    for (const time of [...new Set(times)]) {
      await seekVideo(video, time);
      frames.push(createCanvasFrame(video, video.videoWidth, video.videoHeight));
    }
    if (!frames.length) throw new Error('Aucune image exploitable n’a pu être extraite de la vidéo.');
    return { name: file.name || 'video', kind: 'video', preview: frames[0], frames };
  } finally {
    video.pause?.();
    video.removeAttribute('src');
    video.load?.();
    URL.revokeObjectURL(objectUrl);
  }
}

export async function prepareChatMediaFile(file) {
  if (!file || typeof file !== 'object' || typeof file.type !== 'string' || !Number.isFinite(file.size)) {
    throw new Error('Fichier invalide.');
  }
  if (file.type.startsWith('image/')) {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      throw new Error('Format image non pris en charge. Utilise JPEG, PNG ou WebP.');
    }
    return prepareImage(file);
  }
  if (['video/mp4', 'video/webm', 'video/quicktime'].includes(file.type)) return prepareVideo(file);
  throw new Error('Format non pris en charge. BAYE accepte les images JPEG/PNG/WebP et les vidéos MP4/WebM/MOV.');
}


/**
 * Combines locally prepared frames into one numbered contact sheet.
 * This keeps Cloudflare's documented REST image input to one image per
 * inference and avoids one provider request per video frame.
 */
export async function combineChatMediaFrames(frames) {
  if (!Array.isArray(frames) || frames.length < 1 || frames.length > CHAT_MEDIA_LIMITS.maxFramesPerMessage) {
    throw new Error('Nombre de visuels invalide pour la planche BAYE.');
  }
  if (frames.length === 1) return frames[0];
  if (typeof document === 'undefined' || typeof fetch !== 'function' || typeof createImageBitmap !== 'function') {
    throw new Error('La composition locale de plusieurs visuels n’est pas disponible dans ce navigateur.');
  }

  const bitmaps = [];
  try {
    for (const dataUrl of frames) {
      if (typeof dataUrl !== 'string' || !/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(dataUrl)) {
        throw new Error('Un visuel préparé par BAYE est invalide.');
      }
      const response = await fetch(dataUrl);
      if (!response.ok) throw new Error('Impossible de relire un visuel préparé localement.');
      const blob = await response.blob();
      if (!blob.type.startsWith('image/')) throw new Error('Type de visuel local invalide.');
      bitmaps.push(await createImageBitmap(blob));
    }

    const columns = 2;
    const rows = Math.ceil(bitmaps.length / columns);
    const maxChars = CHAT_MEDIA_LIMITS.maxFrameDataUrlChars;

    for (const tileSize of [640, 512, 448]) {
      const canvas = document.createElement('canvas');
      canvas.width = columns * tileSize;
      canvas.height = rows * tileSize;
      const context = canvas.getContext('2d', { alpha: false });
      if (!context) throw new Error('Le navigateur ne permet pas de composer les visuels.');

      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, canvas.width, canvas.height);

      bitmaps.forEach((bitmap, index) => {
        const x = (index % columns) * tileSize;
        const y = Math.floor(index / columns) * tileSize;
        const labelHeight = 46;
        const availableWidth = tileSize - 40;
        const availableHeight = tileSize - labelHeight - 28;
        const scale = Math.min(availableWidth / bitmap.width, availableHeight / bitmap.height);
        const width = Math.max(1, Math.round(bitmap.width * scale));
        const height = Math.max(1, Math.round(bitmap.height * scale));

        context.fillStyle = '#f1f4f8';
        context.fillRect(x + 8, y + 8, tileSize - 16, tileSize - 16);
        context.fillStyle = '#17243a';
        context.font = 'bold 20px sans-serif';
        context.fillText('VISUEL ' + (index + 1), x + 22, y + 34);
        context.drawImage(
          bitmap,
          x + Math.round((tileSize - width) / 2),
          y + labelHeight + Math.round((availableHeight - height) / 2),
          width,
          height,
        );
      });

      for (const quality of [0.76, 0.64, 0.52, 0.42]) {
        const dataUrl = canvas.toDataURL('image/jpeg', quality);
        if (dataUrl.length <= maxChars) return dataUrl;
      }
    }

    throw new Error('La planche de visuels dépasse la limite de taille autorisée.');
  } finally {
    for (const bitmap of bitmaps) bitmap.close?.();
  }
}
