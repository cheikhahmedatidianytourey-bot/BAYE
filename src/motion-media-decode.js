import { spawn as nodeSpawn } from 'node:child_process';
import { stat as nodeStat } from 'node:fs/promises';
import path from 'node:path';

const DEFAULTS = Object.freeze({
  ffmpegPath: 'ffmpeg',
  timeoutMs: 10 * 60 * 1000,
  maximumInputBytes: 2 * 1024 * 1024 * 1024,
  maximumLogBytes: 256 * 1024,
});

/**
 * Performs a full decode pass of the first video stream and all audio streams.
 * Output is discarded; no media file is created or modified.
 * A successful pass is still not evidence of watermark detection or cleanup.
 */
export async function verifyMotionMediaDecode(filePath, options = {}) {
  const settings = { ...DEFAULTS, ...options };
  if (typeof filePath !== 'string' || !path.isAbsolute(filePath)
    || filePath.includes('\0') || /^[a-z][a-z0-9+.-]*:\/\//i.test(filePath)) {
    throw new TypeError('Le chemin média doit être un chemin de fichier local absolu.');
  }
  if (typeof settings.ffmpegPath !== 'string' || !settings.ffmpegPath
    || !Number.isSafeInteger(settings.timeoutMs) || settings.timeoutMs < 100
    || !Number.isSafeInteger(settings.maximumInputBytes) || settings.maximumInputBytes < 1
    || !Number.isSafeInteger(settings.maximumLogBytes) || settings.maximumLogBytes < 1024) {
    throw new RangeError('Configuration de décodage vidéo invalide.');
  }
  const fileStat = await (options.statImpl ?? nodeStat)(filePath);
  if (!fileStat.isFile() || fileStat.size <= 0 || fileStat.size > settings.maximumInputBytes) {
    throw new TypeError('Le média doit être un fichier local non vide et respecter la limite de taille.');
  }

  const spawnImpl = options.spawnImpl ?? nodeSpawn;
  const args = [
    '-nostdin', '-hide_banner', '-v', 'error', '-xerror',
    '-i', filePath,
    '-map', '0:v:0', '-map', '0:a?',
    '-f', 'null', '-'
  ];

  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawnImpl(settings.ffmpegPath, args, {
        shell: false,
        windowsHide: true,
        stdio: ['ignore', 'ignore', 'pipe'],
      });
    } catch (error) {
      reject(new Error(`Impossible de démarrer ffmpeg : ${error.message}`));
      return;
    }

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
      finish(new Error('Décodage intégral trop long ; média bloqué sans validation.'));
    }, settings.timeoutMs);

    child.stderr?.on('data', chunk => {
      stderr += chunk.toString();
      if (Buffer.byteLength(stderr) > settings.maximumLogBytes) {
        child.kill('SIGKILL');
        finish(new Error('Journal ffmpeg trop volumineux ; décodage interrompu.'));
      }
    });
    child.once('error', error => finish(new Error(`ffmpeg indisponible : ${error.message}`)));
    child.once('close', code => {
      if (settled) return;
      if (code !== 0) {
        finish(new Error(`Décodage intégral échoué (code ${code}) : ${stderr.slice(0, 1000)}`));
        return;
      }
      finish(null, Object.freeze({
        status: 'full_decode_succeeded',
        videoDecoded: true,
        audioDecoded: true,
        outputCreated: false,
        cleanupReady: false,
        note: 'La passe FFmpeg complète a réussi pour la première piste vidéo et les pistes audio. La reconstruction, la synchronisation perceptuelle et le nettoyage ne sont pas validés.'
      }));
    });
  });
}

export const MOTION_MEDIA_DECODE_DEFAULTS = DEFAULTS;
