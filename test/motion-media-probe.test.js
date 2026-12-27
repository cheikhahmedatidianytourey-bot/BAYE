import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { probeMotionMediaFile } from '../src/motion-media-probe.js';

const metadata = {
  format: { format_name: 'mov,mp4,m4a,3gp,3g2,mj2', duration: '12.5' },
  streams: [
    { codec_type: 'video', codec_name: 'h264', width: 1920, height: 1080, avg_frame_rate: '30000/1001', r_frame_rate: '30/1' },
    { codec_type: 'audio', codec_name: 'aac', duration: '12.48' }
  ]
};

function fakeSpawn(payload, code = 0) {
  return () => {
    const child = new EventEmitter();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.kill = () => {};
    process.nextTick(() => {
      if (payload !== null) child.stdout.write(typeof payload === 'string' ? payload : JSON.stringify(payload));
      child.stdout.end();
      child.stderr.end();
      child.emit('close', code);
    });
    return child;
  };
}
const statImpl = async () => ({ size: 1024, isFile: () => true });

test('runs ffprobe without a shell and returns normalized video/audio metadata', async () => {
  let command; let args; let spawnOptions;
  const result = await probeMotionMediaFile('/tmp/input.mp4', {
    statImpl,
    spawnImpl: (...received) => {
      [command, args, spawnOptions] = received;
      return fakeSpawn(metadata)();
    }
  });
  assert.equal(command, 'ffprobe');
  assert.equal(spawnOptions.shell, false);
  assert.ok(args.includes('/tmp/input.mp4'));
  assert.equal(result.status, 'probe_succeeded');
  assert.equal(result.videoCodecs[0], 'h264');
  assert.equal(result.audioCodecs[0], 'aac');
  assert.ok(Math.abs(result.frameRate - (30000 / 1001)) < 0.0001);
  assert.equal(result.fullDecodeVerified, false);
  assert.equal(result.cleanupReady, false);
});

test('rejects a metadata response with no video stream', async () => {
  await assert.rejects(
    probeMotionMediaFile('/tmp/input.mp4', {
      statImpl,
      spawnImpl: fakeSpawn({ format: { duration: '1' }, streams: [{ codec_type: 'audio' }] })
    }),
    /Aucune piste vidéo/
  );
});

test('rejects invalid metadata and non-zero ffprobe exit codes', async () => {
  await assert.rejects(probeMotionMediaFile('/tmp/input.mp4', {
    statImpl, spawnImpl: fakeSpawn({ format: {}, streams: [] })
  }), /Métadonnées ffprobe invalides/);
  await assert.rejects(probeMotionMediaFile('/tmp/input.mp4', {
    statImpl, spawnImpl: fakeSpawn('decode error', 1)
  }), /ffprobe a échoué/);
});

test('rejects remote URLs, relative paths, non-files and oversized files', async () => {
  await assert.rejects(probeMotionMediaFile('https://example.com/a.mp4'), /chemin de fichier local absolu/);
  await assert.rejects(probeMotionMediaFile('relative.mp4'), /chemin de fichier local absolu/);
  await assert.rejects(probeMotionMediaFile('/tmp/folder', {
    statImpl: async () => ({ size: 1, isFile: () => false })
  }), /fichier local non vide/);
  await assert.rejects(probeMotionMediaFile('/tmp/large.mp4', {
    statImpl: async () => ({ size: 9999, isFile: () => true }),
    maximumInputBytes: 100
  }), /limite de taille/);
});

test('rejects a missing ffprobe executable', async () => {
  await assert.rejects(probeMotionMediaFile('/tmp/input.mp4', {
    statImpl,
    spawnImpl: () => { throw new Error('ENOENT'); }
  }), /Impossible de démarrer ffprobe/);
});
