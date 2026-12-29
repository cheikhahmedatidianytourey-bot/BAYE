import test from 'node:test';
import assert from 'node:assert/strict';
import { reconstructTemporalBackgroundPrototype } from './motion-temporal-background-prototype.js';

function frame(width, height, pixel) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let index = 0; index < width * height; index += 1) {
    data.set([...pixel, 255], index * 4);
  }
  return { width, height, data };
}

const onePixel = [{ x: 0, y: 0, width: 0.5, height: 1 }];

test('reconstructs an occluded pixel from another frame and preserves unmasked pixels', () => {
  const clean = frame(2, 1, [20, 40, 60]);
  const occluded = frame(2, 1, [240, 10, 10]);
  const originalCopies = [new Uint8ClampedArray(clean.data), new Uint8ClampedArray(occluded.data)];
  const result = reconstructTemporalBackgroundPrototype(
    [clean, occluded],
    [[], onePixel],
  );

  assert.equal(result.status, 'temporal_reconstruction_complete');
  assert.equal(result.complete, true);
  assert.equal(result.maskedPixels, 1);
  assert.equal(result.reconstructedPixels, 1);
  assert.equal(result.unresolvedPixels, 0);
  assert.deepEqual([...result.frames[1].slice(0, 4)], [20, 40, 60, 255]);
  assert.deepEqual([...result.frames[1].slice(4, 8)], [...occluded.data.slice(4, 8)]);
  assert.deepEqual(clean.data, originalCopies[0]);
  assert.deepEqual(occluded.data, originalCopies[1]);
});

test('refuses completeness when the background is never observed at a masked pixel', () => {
  const first = frame(1, 1, [200, 0, 0]);
  const second = frame(1, 1, [0, 200, 0]);
  const result = reconstructTemporalBackgroundPrototype(
    [first, second],
    [onePixel, onePixel],
  );

  assert.equal(result.status, 'temporal_reconstruction_incomplete');
  assert.equal(result.complete, false);
  assert.equal(result.unresolvedPixels, 2);
  assert.deepEqual([...result.frames[0]], [...first.data]);
  assert.deepEqual([...result.frames[1]], [...second.data]);
});

test('uses the temporal median when multiple clean observations are available', () => {
  const first = frame(1, 1, [10, 20, 30]);
  const middle = frame(1, 1, [250, 250, 250]);
  const last = frame(1, 1, [30, 40, 50]);
  const result = reconstructTemporalBackgroundPrototype(
    [first, middle, last],
    [[], onePixel, []],
  );

  assert.equal(result.complete, true);
  assert.deepEqual([...result.frames[1]], [20, 30, 40, 255]);
});

test('rejects mismatched dimensions and malformed masks', () => {
  const first = frame(1, 1, [1, 2, 3]);
  const second = frame(2, 1, [1, 2, 3]);
  assert.throws(
    () => reconstructTemporalBackgroundPrototype([first, second], [[], []]),
    /mêmes dimensions/,
  );
  assert.throws(
    () => reconstructTemporalBackgroundPrototype([first, first], [[], [{ x: -1, y: 0, width: 1, height: 1 }]]),
    /boîte normalisée valide/,
  );
});

test('enforces the bounded CPU prototype frame count', () => {
  const sample = frame(1, 1, [1, 2, 3]);
  assert.throws(
    () => reconstructTemporalBackgroundPrototype([sample, sample, sample], [[], [], []], { maximumFrames: 2 }),
    /entre 2 et 24/,
  );
});
