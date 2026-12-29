import { spawn as nodeSpawn } from 'node:child_process';
import { stat as nodeStat } from 'node:fs/promises';
import path from 'node:path';
import { consumeMotionRgbaFrameStream } from './motion-frame-stream.js';

const DEFAULTS = Object.freeze({
  ffmpegPath: 'ffmpeg',
  timeoutMs: 10 * 60 * 1000,
  maximumInputBytes: 2 * 1024 * 1024 * 1024,
  maximumLogBytes: 256 * 1024,
  maximumWidth: 1920,
  maximumHeight: 1080,
});

/**
 * Decodes the primary video stream to a bounded RGBA frame stream while
 * decoding optional audio streams to FFmpeg's null muxer. Frames are consumed
 * sequentially; no output media is created and no cleanup is performed.
 */
export async function verifyMotionMediaDecode(filePath, options = {}) {
  const settings = { ...DEFAULTS, ...options };
  if (typeof filePath !== 'string' || !path.isAbsolute(filePath)
    || filePath.includes('\0') || /^[a-z][a-z0-9+.-]*:\/\//i.test(filePath)) {
    throw new TypeError('Le chemin média doit être un chemin de fichier local absolu.');
  }
  if (!Number.isSafeInteger(settings.maximumInputBytes) || settings.maximumInputBytes < 1) {
    throw new RangeError('Limite de taille du média invalide.');
  }
  const fileStat = await (options.statImpl ?? nodeStat)(filePath);
  if (!fileStat.isFile() || fileStat.size <= 0 || fileStat.size > settings.maximumInputBytes) {
    throw new TypeError('Le média doit être un fichier local non vide et respecter la limite de taille.');
  }
  if (typeof settings.ffmpegPath !== 'string' || !settings.ffmpegPath
    || !Number.isSafeInteger(settings.timeoutMs) || settings.timeoutMs < 100
    || !Number.isSafeInteger(settings.maximumLogBytes) || settings.maximumLogBytes < 1024
    || !Number.isSafeInteger(settings.width) || settings.width < 1
    || !Number.isSafeInteger(settings.height) || settings.height < 1
    || settings.width > settings.maximumWidth || settings.height > settings.maximumHeight) {
    throw new RangeError('Configuration de décodage vidéo invalide ou résolution supérieure à 1080p.');
  }
  const frameBytes = settings.width * settings.height * 4;
  if (!Number.isSafeInteger(frameBytes) || frameBytes > 16 * 1024 * 1024) {
    throw new RangeError('Image RGBA trop volumineuse pour la limite mémoire du décodeur.');
  }

  const spawnImpl = options.spawnImpl ?? nodeSpawn;
  const args = [
    '-nostdin', '-hide_banner', '-v', 'error', '-xerror',
    '-i', filePath,
    '-map', '0:v:0', '-fps_mode', 'passthrough',
    '-pix_fmt', 'rgba', '-f', 'rawvideo', 'pipe:1',
    '-map', '0:a?', '-f', 'null', '-',
  ];

  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawnImpl(settings.ffmpegPath, args, {
        shell: false,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (error) {
      reject(new Error(`Impossible de démarrer ffmpeg : ${error.message}`));
      return;
    }

    let stderr = '';
    let settled = false;
    let processClosed = false;
    let closeCode = null;
    let framesDecoded = 0;
    let streamError = null;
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
    const closed = new Promise((resolveClose, rejectClose) => {
      child.once('close', code => {
        processClosed = true;
        closeCode = code;
        resolveClose(code);
      });
      child.once('error', rejectClose);
    });

    const consume = consumeMotionRgbaFrameStream(child.stdout, async (frame, metadata) => {
      if (typeof options.onFrame === 'function') {
        await options.onFrame(frame, metadata);
      }
      framesDecoded += 1;
    }, {
      width: settings.width,
      height: settings.height,
      maximumFrames: settings.maximumFrames ?? 108000,
      maximumBytesPerChunk: Math.max(16 * 1024 * 1024, frameBytes),
    }).catch(error => {
      streamError = error;
      if (!processClosed) child.kill('SIGKILL');
      throw error;
    });

    Promise.all([consume, closed]).then(([streamResult, code]) => {
      if (settled) return;
      if (streamError) {
        finish(streamError);
        return;
      }
      if (code !== 0) {
        finish(new Error(`Décodage intégral échoué (code ${code}) : ${stderr.slice(0, 1000)}`));
        return;
      }
      finish(null, Object.freeze({
        status: 'full_decode_succeeded',
        videoDecoded: true,
        audioDecoded: true,
        framesDecoded,
        frameWidth: settings.width,
        frameHeight: settings.height,
        frameFormat: 'rgba',
        outputCreated: false,
        cleanupReady: false,
        note: 'Les images vidéo ont été consommées en RGBA, une par une, et les pistes audio ont été décodées vers null. Aucune reconstruction ni suppression de filigrane n’a été effectuée.',
        stream: streamResult,
      }));
    }).catch(error => finish(error));
  });
}

export const MOTION_MEDIA_DECODE_DEFAULTS = DEFAULTS;
