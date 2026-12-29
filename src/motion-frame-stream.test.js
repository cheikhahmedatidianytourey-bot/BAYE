import test from 'node:test';
import assert from 'node:assert/strict';
import { consumeMotionRgbaFrameStream } from './motion-frame-stream.js';

async function* chunks(...parts) {
  for (const part of parts) yield Buffer.from(part);
}

test('reassembles split chunks and delivers complete frames in order', async () => {
  const seen = [];
  const result = await consumeMotionRgbaFrameStream(
    chunks([1, 2, 3], [4, 5, 6, 7, 8, 9]),
    (frame, meta) => seen.push({ bytes: [...frame], index: meta.index }),
    { width: 1, height: 1, maximumBytesPerChunk: 16 },
  );
  assert.deepEqual(seen, [
    { bytes: [1, 2, 3, 4], index: 0 },
    { bytes: [5, 6, 7, 8], index: 1 },
  ]);
  assert.equal(result.framesDelivered, 2);
  assert.equal(result.cleanupReady, false);
});

test('rejects a truncated final frame', async () => {
  await assert.rejects(
    consumeMotionRgbaFrameStream(chunks([1, 2, 3]), () => {}, { width: 1, height: 1 }),
    /tronqué/,
  );
});

test('rejects an empty stream', async () => {
  await assert.rejects(
    consumeMotionRgbaFrameStream(chunks(), () => {}, { width: 1, height: 1 }),
    /vide/,
  );
});

test('enforces per-chunk and total frame limits', async () => {
  await assert.rejects(
    consumeMotionRgbaFrameStream(chunks([1, 2, 3, 4, 5]), () => {}, {
      width: 1, height: 1, maximumBytesPerChunk: 4,
    }),
    /volumineux/,
  );
  await assert.rejects(
    consumeMotionRgbaFrameStream(chunks([1, 2, 3, 4, 5, 6, 7, 8]), () => {}, {
      width: 1, height: 1, maximumFrames: 1,
    }),
    /maximal d’images/,
  );
});

test('awaits the consumer and propagates consumer failures', async () => {
  await assert.rejects(
    consumeMotionRgbaFrameStream(chunks([1, 2, 3, 4]), async () => {
      throw new Error('consumer failure');
    }, { width: 1, height: 1 }),
    /consumer failure/,
  );
});
