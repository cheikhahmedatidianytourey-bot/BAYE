import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { verifyMotionMediaDecode } from '../src/motion-media-decode.js';

const statImpl = async () => ({ size: 1024, isFile: () => true });
function fakeSpawn(code = 0, stderrText = '') {
  return () => {
    const child = new EventEmitter();
    child.stderr = new PassThrough();
    child.kill = () => {};
    process.nextTick(() => {
      if (stderrText) child.stderr.write(stderrText);
      child.stderr.end();
      child.emit('close', code);
    });
    return child;
  };
}

test('runs a complete decode without shell and without creating an output file', async () => {
  let command; let args; let options;
  const result = await verifyMotionMediaDecode('/tmp/input.mp4', {
    statImpl,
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
  assert.equal(result.status, 'full_decode_succeeded');
  assert.equal(result.outputCreated, false);
  assert.equal(result.cleanupReady, false);
});

test('fails closed when FFmpeg reports a decode error', async () => {
  await assert.rejects(verifyMotionMediaDecode('/tmp/input.mp4', {
    statImpl, spawnImpl: fakeSpawn(1, 'Invalid data found')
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
    maximumInputBytes: 100
  }), /limite de taille/);
});

test('rejects missing FFmpeg executable', async () => {
  await assert.rejects(verifyMotionMediaDecode('/tmp/input.mp4', {
    statImpl,
    spawnImpl: () => { throw new Error('ENOENT'); }
  }), /Impossible de démarrer ffmpeg/);
});
