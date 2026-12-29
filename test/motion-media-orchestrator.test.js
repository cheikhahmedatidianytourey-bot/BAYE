import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectMotionMediaFile } from '../src/motion-media-orchestrator.js';

const signature = new Uint8Array([0,0,0,24,0x66,0x74,0x79,0x70,0x69,0x73,0x6f,0x6d,0,0,0,0]);
function openImpl(bytes = signature, size = bytes.length) {
  return async () => ({
    stat: async () => ({ size, isFile: () => true }),
    read: async (target, offset, length) => {
      const count = Math.min(length, bytes.length);
      target.set(bytes.subarray(0, count), offset);
      return { bytesRead: count };
    },
    close: async () => {},
  });
}
const metadata = {
  status: 'probe_succeeded',
  videoStreamCount: 1,
  audioStreamCount: 1,
  width: 1280,
  height: 720,
  fullDecodeVerified: false,
  cleanupReady: false,
};
const decoded = {
  status: 'full_decode_succeeded',
  videoDecoded: true,
  audioDecoded: true,
  outputCreated: false,
  cleanupReady: false,
};

test('enchaîne format, métadonnées et décodage dans cet ordre', async () => {
  const order = [];
  const result = await inspectMotionMediaFile('/tmp/clip.mp4', {
    openImpl: openImpl(),
    probeImpl: async () => { order.push('probe'); return metadata; },
    decodeImpl: async (_path, options) => { order.push('decode'); assert.equal(options.width, metadata.width); assert.equal(options.height, metadata.height); return decoded; },
  });
  assert.deepEqual(order, ['probe', 'decode']);
  assert.equal(result.status, 'media_preflight_succeeded');
  assert.equal(result.audioStatus, 'decode_pass_succeeded');
  assert.equal(result.roleReadiness.status, 'blocked');
  assert.equal(result.roleReadiness.mayStartPipeline, false);
  assert.ok(result.roleReadiness.reasons.includes('evidence_missing_or_invalid'));
  assert.ok(result.reasons.includes('motion_role_gate_blocked'));
  assert.equal(result.cleanupReady, false);
  assert.equal(result.outputCreated, false);
});

test('bloque un conteneur inconnu avant tout appel aux outils média', async () => {
  let called = false;
  const result = await inspectMotionMediaFile('/tmp/clip.mp4', {
    openImpl: openImpl(new Uint8Array([1,2,3,4])),
    probeImpl: async () => { called = true; return metadata; },
    decodeImpl: async () => { called = true; return decoded; },
  });
  assert.equal(result.status, 'preflight_blocked');
  assert.equal(result.stage, 'format');
  assert.equal(called, false);
});

test('bloque si ffprobe échoue et ne lance pas FFmpeg', async () => {
  let decodedCalled = false;
  const result = await inspectMotionMediaFile('/tmp/clip.mp4', {
    openImpl: openImpl(),
    probeImpl: async () => { throw new Error('ffprobe absent'); },
    decodeImpl: async () => { decodedCalled = true; return decoded; },
  });
  assert.equal(result.status, 'preflight_blocked');
  assert.equal(result.stage, 'metadata');
  assert.equal(decodedCalled, false);
});

test('bloque si le décodage complet échoue', async () => {
  const result = await inspectMotionMediaFile('/tmp/clip.mp4', {
    openImpl: openImpl(),
    probeImpl: async () => metadata,
    decodeImpl: async () => { throw new Error('corruption vidéo'); },
  });
  assert.equal(result.status, 'preflight_blocked');
  assert.equal(result.stage, 'decode');
  assert.equal(result.cleanupReady, false);
});

test('signale les pistes vidéo alternatives non décodées', async () => {
  const result = await inspectMotionMediaFile('/tmp/clip.mp4', {
    openImpl: openImpl(),
    probeImpl: async () => ({ ...metadata, videoStreamCount: 2 }),
    decodeImpl: async () => decoded,
  });
  assert.equal(result.status, 'partial_validation');
  assert.equal(result.unverifiedVideoStreams, 1);
  assert.ok(result.reasons.includes('alternate_video_streams_not_decoded'));
});

test('distingue une vidéo sans piste audio d’une piste audio vérifiée', async () => {
  const result = await inspectMotionMediaFile('/tmp/clip.mp4', {
    openImpl: openImpl(),
    probeImpl: async () => ({ ...metadata, audioStreamCount: 0 }),
    decodeImpl: async () => ({ ...decoded, audioDecoded: false }),
  });
  assert.equal(result.status, 'media_preflight_succeeded');
  assert.equal(result.audioStatus, 'no_audio_track');
});

test('bloque les chemins distants et les fichiers trop volumineux', async () => {
  await assert.rejects(inspectMotionMediaFile('https://example.com/clip.mp4'), /chemin de fichier local absolu/);
  const result = await inspectMotionMediaFile('/tmp/large.mp4', {
    maximumInputBytes: 100,
    openImpl: openImpl(signature, 101),
  });
  assert.equal(result.status, 'preflight_blocked');
  assert.equal(result.stage, 'file');
});

test('ne permet jamais de démarrer le nettoyage depuis le seul précontrôle média', async () => {
  const result = await inspectMotionMediaFile('/tmp/clip.mp4', {
    openImpl: openImpl(),
    probeImpl: async () => metadata,
    decodeImpl: async () => decoded,
  });
  assert.equal(result.status, 'media_preflight_succeeded');
  assert.equal(result.roleReadiness.mayStartPipeline, false);
  assert.equal(result.cleanupReady, false);
  assert.equal(result.outputCreated, false);
});
