import { spawn as nodeSpawn } from 'node:child_process';
import { stat as nodeStat } from 'node:fs/promises';
import path from 'node:path';

const DEFAULTS = Object.freeze({
  ffprobePath: 'ffprobe',
  timeoutMs: 15000,
  maximumOutputBytes: 1024 * 1024,
  maximumInputBytes: 2 * 1024 * 1024 * 1024,
});

function parseRate(value) {
  if (typeof value !== 'string') return null;
  const parts = value.split('/');
  if (parts.length === 1) {
    const number = Number(parts[0]);
    return Number.isFinite(number) && number > 0 ? number : null;
  }
  if (parts.length !== 2) return null;
  const numerator = Number(parts[0]);
  const denominator = Number(parts[1]);
  return Number.isFinite(numerator) && numerator > 0
    && Number.isFinite(denominator) && denominator > 0
    ? numerator / denominator : null;
}

function normalizeProbePayload(payload) {
  if (!payload || typeof payload !== 'object' || !Array.isArray(payload.streams)
    || !payload.format || typeof payload.format !== 'object') {
    throw new TypeError('Réponse ffprobe incomplète : format ou pistes absents.');
  }
  const videoStreams = payload.streams.filter(stream => stream?.codec_type === 'video');
  const audioStreams = payload.streams.filter(stream => stream?.codec_type === 'audio');
  if (videoStreams.length === 0) throw new TypeError('Aucune piste vidéo décodable déclarée par ffprobe.');
  const primaryVideo = videoStreams[0];
  const durationSeconds = Number(payload.format.duration);
  const width = Number(primaryVideo.width);
  const height = Number(primaryVideo.height);
  const frameRate = parseRate(primaryVideo.avg_frame_rate) ?? parseRate(primaryVideo.r_frame_rate);
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0
    || !Number.isSafeInteger(width) || width <= 0
    || !Number.isSafeInteger(height) || height <= 0
    || !Number.isFinite(frameRate) || frameRate <= 0) {
    throw new TypeError('Métadonnées vidéo essentielles invalides ou absentes.');
  }
  const audioDurations = audioStreams.map(stream => Number(stream.duration)).filter(Number.isFinite);
  return Object.freeze({
    status: 'probe_succeeded',
    formatNames: typeof payload.format.format_name === 'string' ? payload.format.format_name.split(',') : [],
    durationSeconds,
    width,
    height,
    frameRate,
    videoStreamCount: videoStreams.length,
    audioStreamCount: audioStreams.length,
    videoCodecs: Object.freeze(videoStreams.map(stream => String(stream.codec_name || 'unknown'))),
    audioCodecs: Object.freeze(audioStreams.map(stream => String(stream.codec_name || 'unknown'))),
    audioDurations: Object.freeze(audioDurations),
    fullDecodeVerified: false,
    cleanupReady: false,
    note: 'ffprobe a lu les métadonnées. Cela ne prouve pas le décodage intégral ni la possibilité de reconstruire les filigranes.'
  });
}

/**
 * Reads metadata from a local regular file with ffprobe.
 * Uses spawn without a shell, bounds execution/output, and fails closed.
 * This does not decode every frame or perform any cleanup.
 */
export async function probeMotionMediaFile(filePath, options = {}) {
  const settings = { ...DEFAULTS, ...options };
  if (typeof filePath !== 'string' || !path.isAbsolute(filePath)
    || filePath.includes('\0') || /^[a-z][a-z0-9+.-]*:\/\//i.test(filePath)) {
    throw new TypeError('Le chemin média doit être un chemin de fichier local absolu.');
  }
  if (typeof settings.ffprobePath !== 'string' || !settings.ffprobePath
    || !Number.isSafeInteger(settings.timeoutMs) || settings.timeoutMs < 100
    || !Number.isSafeInteger(settings.maximumOutputBytes) || settings.maximumOutputBytes < 1024
    || !Number.isSafeInteger(settings.maximumInputBytes) || settings.maximumInputBytes < 1) {
    throw new RangeError('Configuration du précontrôle ffprobe invalide.');
  }
  const fileStat = await (options.statImpl ?? nodeStat)(filePath);
  if (!fileStat.isFile() || fileStat.size <= 0 || fileStat.size > settings.maximumInputBytes) {
    throw new TypeError('Le média doit être un fichier local non vide et respecter la limite de taille.');
  }

  const spawnImpl = options.spawnImpl ?? nodeSpawn;
  const args = [
    '-v', 'error',
    '-show_entries', 'format=format_name,duration:stream=codec_type,codec_name,width,height,r_frame_rate,avg_frame_rate,duration',
    '-of', 'json',
    filePath
  ];
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawnImpl(settings.ffprobePath, args, {
        shell: false,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (error) {
      reject(new Error(`Impossible de démarrer ffprobe : ${error.message}`));
      return;
    }
    let stdout = '';
    let stderr = '';
    let settled = false;
    const finish = (error, result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (error) reject(error);
      else resolve(result);
    };
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      finish(new Error('Délai ffprobe dépassé ; le média est bloqué sans résultat.'));
    }, settings.timeoutMs);

    child.stdout?.on('data', chunk => {
      stdout += chunk.toString();
      if (Buffer.byteLength(stdout) > settings.maximumOutputBytes) {
        child.kill('SIGKILL');
        finish(new Error('Sortie ffprobe trop volumineuse ; analyse bloquée.'));
      }
    });
    child.stderr?.on('data', chunk => {
      stderr += chunk.toString();
      if (Buffer.byteLength(stderr) > settings.maximumOutputBytes) {
        child.kill('SIGKILL');
        finish(new Error('Journal ffprobe trop volumineux ; analyse bloquée.'));
      }
    });
    child.once('error', error => finish(new Error(`ffprobe indisponible : ${error.message}`)));
    child.once('close', code => {
      if (settled) return;
      if (code !== 0) {
        finish(new Error(`ffprobe a échoué (code ${code}) : ${stderr.slice(0, 500)}`));
        return;
      }
      try {
        finish(null, normalizeProbePayload(JSON.parse(stdout)));
      } catch (error) {
        finish(new Error(`Métadonnées ffprobe invalides : ${error.message}`));
      }
    });
  });
}

export const MOTION_MEDIA_PROBE_DEFAULTS = DEFAULTS;
