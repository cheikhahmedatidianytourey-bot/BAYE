import { open as nodeOpen } from 'node:fs/promises';
import path from 'node:path';
import { inspectMotionMediaFormat } from './motion-media-format.js';
import { probeMotionMediaFile } from './motion-media-probe.js';
import { verifyMotionMediaDecode } from './motion-media-decode.js';
import { evaluateMotionRoleReadiness } from './motion-role-contract.js';

const DEFAULTS = Object.freeze({
  maximumInputBytes: 2 * 1024 * 1024 * 1024,
  signatureBytes: 564,
});

/**
 * Runs the local media preflight in a strict sequence:
 * file/signature -> ffprobe metadata -> FFmpeg full decode.
 * It never edits media, creates output, or declares cleanup readiness.
 */
export async function inspectMotionMediaFile(filePath, options = {}) {
  const settings = { ...DEFAULTS, ...options };
  if (typeof filePath !== 'string' || !path.isAbsolute(filePath)
    || filePath.includes('\0') || /^[a-z][a-z0-9+.-]*:\/\//i.test(filePath)) {
    throw new TypeError('Le chemin média doit être un chemin de fichier local absolu.');
  }
  if (!Number.isSafeInteger(settings.maximumInputBytes) || settings.maximumInputBytes < 1
    || !Number.isSafeInteger(settings.signatureBytes) || settings.signatureBytes < 564) {
    throw new RangeError('Configuration de précontrôle média invalide.');
  }

  let handle;
  let format;
  try {
    handle = await (options.openImpl ?? nodeOpen)(filePath, 'r');
    const fileStat = await handle.stat();
    if (!fileStat.isFile() || fileStat.size <= 0 || fileStat.size > settings.maximumInputBytes) {
      return blocked('file', 'Le média doit être un fichier local non vide et respecter la limite de taille.');
    }
    const signature = new Uint8Array(Math.min(settings.signatureBytes, fileStat.size));
    const readResult = await handle.read(signature, 0, signature.length, 0);
    const bytesRead = typeof readResult === 'number' ? readResult : readResult.bytesRead;
    format = inspectMotionMediaFormat(signature.subarray(0, bytesRead), { filename: filePath });
  } catch (error) {
    return blocked('file', safeMessage(error));
  } finally {
    await handle?.close?.().catch?.(() => {});
  }

  if (format.status !== 'container_recognized' || !format.codecProbeRequired) {
    return Object.freeze({
      status: 'preflight_blocked',
      stage: 'format',
      format,
      metadata: null,
      decode: null,
      audioStatus: 'not_checked',
      unverifiedVideoStreams: null,
      roleReadiness: evaluateMotionRoleReadiness(null),
      cleanupReady: false,
      outputCreated: false,
      reasons: Object.freeze([...format.reasons, 'motion_role_gate_blocked']),
    });
  }

  let metadata;
  try {
    metadata = await (options.probeImpl ?? probeMotionMediaFile)(filePath, {
      ...options.probeOptions,
      maximumInputBytes: settings.maximumInputBytes,
    });
  } catch (error) {
    return blocked('metadata', safeMessage(error), format);
  }

  let decode;
  try {
    decode = await (options.decodeImpl ?? verifyMotionMediaDecode)(filePath, {
      ...options.decodeOptions,
      maximumInputBytes: settings.maximumInputBytes,
      width: metadata.width,
      height: metadata.height,
    });
  } catch (error) {
    return blocked('decode', safeMessage(error), format, metadata);
  }

  const unverifiedVideoStreams = Math.max(0, metadata.videoStreamCount - 1);
  const audioStatus = metadata.audioStreamCount === 0
    ? 'no_audio_track'
    : decode.audioDecoded ? 'decode_pass_succeeded' : 'not_verified';
  const reasons = [];
  if (unverifiedVideoStreams > 0) reasons.push('alternate_video_streams_not_decoded');
  if (metadata.audioStreamCount > 0 && !decode.audioDecoded) reasons.push('audio_decode_not_verified');

  const completeForDeclaredScope = decode.status === 'full_decode_succeeded'
    && decode.videoDecoded === true
    && unverifiedVideoStreams === 0
    && (metadata.audioStreamCount === 0 || decode.audioDecoded === true);

  return Object.freeze({
    status: completeForDeclaredScope ? 'media_preflight_succeeded' : 'partial_validation',
    stage: 'complete',
    format,
    metadata,
    decode,
    audioStatus,
    unverifiedVideoStreams,
    roleReadiness: evaluateMotionRoleReadiness(null),
    cleanupReady: false,
    outputCreated: false,
    reasons: Object.freeze([...reasons, 'motion_role_gate_blocked']),
    note: 'Le conteneur, les métadonnées et le décodage des pistes prises en charge ont été contrôlés. Cela ne prouve ni la détection, ni la reconstruction, ni la qualité du nettoyage vidéo.',
  });
}

function safeMessage(error) {
  return error instanceof Error ? error.message : 'Erreur inconnue pendant le précontrôle média.';
}

function blocked(stage, reason, format = null, metadata = null) {
  return Object.freeze({
    status: 'preflight_blocked',
    stage,
    format,
    metadata,
    decode: null,
    audioStatus: 'not_verified',
    unverifiedVideoStreams: null,
    roleReadiness: evaluateMotionRoleReadiness(null),
    cleanupReady: false,
    outputCreated: false,
    reasons: Object.freeze([reason, 'motion_role_gate_blocked']),
  });
}

export const MOTION_MEDIA_ORCHESTRATOR_DEFAULTS = DEFAULTS;
