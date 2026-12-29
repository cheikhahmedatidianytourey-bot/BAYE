import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { verifyMotionMediaDecode } from '../src/motion-media-decode.js';

const statImpl = async () => ({ size: 1024, isFile: () => true });
function fakeSpawn(code = 0, stderrText = '', frameBytes = [1, 2, 3, 4]) {
  return () => {
    const child = new EventEmitter();
    child.stdout = new PassThrough();
    child.stderr = new PassThrough();
    child.kill = () => {};
    process.nextTick(() => {
      if (frameBytes) child.stdout.write(Buffer.from(frameBytes));
      child.stdout.end();
      if (stderrText) child.stderr.write(stderrText);
      child.stderr.end();
      child.emit('close', code);
    });
    return child;
  };
}

test('consumes decoded RGBA frames and decodes audio without creating an output file', async () => {
  let command; let args; let options; const seen = [];
  const result = await verifyMotionMediaDecode('/tmp/input.mp4', {
    statImpl, width: 1, height: 1,
    onFrame: (frame, meta) => seen.push({ bytes: [...frame], index: meta.index }),
    spawnImpl: (...received) => {
      [command, args, options] = received;
      return fakeSpawn()();
    }
  });
  assert.equal(command, 'ffmpeg');
  assert.equal(options.shell, false);
  assert.ok(args.includes('-xerror'));
  assert.ok(args.includes('0:v:0'));
  assert.ok(args.includes('0:a?'));
  assert.ok(args.includes('rawvideo'));
  assert.deepEqual(seen, [{ bytes: [1, 2, 3, 4], index: 0 }]);
  assert.equal(result.framesDecoded, 1);
  assert.equal(result.status, 'full_decode_succeeded');
  assert.equal(result.outputCreated, false);
  assert.equal(result.cleanupReady, false);
});

test('fails closed when FFmpeg reports a decode error', async () => {
  await assert.rejects(verifyMotionMediaDecode('/tmp/input.mp4', {
    statImpl, width: 1, height: 1, spawnImpl: fakeSpawn(1, 'Invalid data found')
  }), /Décodage intégral échoué/);
});

test('rejects URLs, relative paths, non-files and oversized inputs', async () => {
  await assert.rejects(verifyMotionMediaDecode('https://example.com/a.mp4'), /chemin de fichier local absolu/);
  await assert.rejects(verifyMotionMediaDecode('relative.mp4'), /chemin de fichier local absolu/);
  await assert.rejects(verifyMotionMediaDecode('/tmp/folder', {
    statImpl: async () => ({ size: 1, isFile: () => false })
  }), /fichier local non vide/);
  await assert.rejects(verifyMotionMediaDecode('/tmp/large.mp4', {
    statImpl: async () => ({ size: 9999, isFile: () => true }),
    maximumInputBytes: 100, width: 1, height: 1
  }), /limite de taille/);
});

test('rejects missing FFmpeg executable', async () => {
  await assert.rejects(verifyMotionMediaDecode('/tmp/input.mp4', {
    statImpl, width: 1, height: 1,
    spawnImpl: () => { throw new Error('ENOENT'); }
  }), /Impossible de démarrer ffmpeg/);
});

test('rejects resolutions beyond the explicit memory and dimension caps', async () => {
  await assert.rejects(verifyMotionMediaDecode('/tmp/input.mp4', {
    statImpl, width: 3840, height: 2160,
  }), /Configuration de décodage vidéo invalide/);
});
