import test from 'node:test';
import assert from 'node:assert/strict';
import { reconstructWithGlobalTranslationPrototype } from './motion-global-translation-prototype.js';

function basePixel(x, y) {
  let value = Math.imul(x + 71, 73856093) ^ Math.imul(y + 19, 19349663);
  value = Math.imul(value ^ (value >>> 13), 1274126177);
  return [value & 255, (value >>> 8) & 255, (value >>> 16) & 255, 255];
}

function translatedFrame(width, height, shiftX = 0, shiftY = 0) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      data.set(basePixel(x - shiftX, y - shiftY), (y * width + x) * 4);
    }
  }
  return { width, height, data };
}

const targetMask = [{ x: 16 / 48, y: 12 / 40, width: 1 / 48, height: 1 / 40 }];

test('compensates a small global translation and reconstructs an occluded pixel', () => {
  const target = translatedFrame(48, 40);
  const shiftedSource = translatedFrame(48, 40, 2, 1);
  const result = reconstructWithGlobalTranslationPrototype(
    [target, shiftedSource],
    [targetMask, []],
    { maximumShift: 4 },
  );

  assert.equal(result.complete, true);
  assert.equal(result.maskedPixels, 1);
  assert.equal(result.reconstructedPixels, 1);
  assert.equal(result.unresolvedPixels, 0);
  assert.deepEqual(
    [...result.frames[0].slice((12 * 48 + 16) * 4, (12 * 48 + 16) * 4 + 4)],
    basePixel(16, 12),
  );
  assert.deepEqual(
    [...result.frames[0].slice((12 * 48 + 17) * 4, (12 * 48 + 17) * 4 + 4)],
    [...target.data.slice((12 * 48 + 17) * 4, (12 * 48 + 17) * 4 + 4)],
  );
  assert.deepEqual([...target.data], [...translatedFrame(48, 40).data]);
});

test('rejects ambiguous static frames instead of guessing camera motion', () => {
  const first = translatedFrame(48, 40);
  const second = { width: 48, height: 40, data: new Uint8ClampedArray(first.data) };
  second.data.fill(80);
  const result = reconstructWithGlobalTranslationPrototype(
    [first, second],
    [targetMask, []],
    { maximumShift: 4 },
  );

  assert.equal(result.complete, false);
  assert.equal(result.unresolvedPixels, 1);
  assert.ok(result.rejectedAlignments > 0);
});

test('does not claim reconstruction when global motion exceeds the configured search bound', () => {
  const target = translatedFrame(48, 40);
  const shiftedSource = translatedFrame(48, 40, 6, 0);
  const result = reconstructWithGlobalTranslationPrototype(
    [target, shiftedSource],
    [targetMask, []],
    { maximumShift: 4 },
  );

  assert.equal(result.complete, false);
  assert.equal(result.unresolvedPixels, 1);
  assert.equal(result.reconstructedPixels, 0);
});

test('rejects malformed dimensions and masks', () => {
  const first = translatedFrame(48, 40);
  assert.throws(
    () => reconstructWithGlobalTranslationPrototype([first, translatedFrame(47, 40)], [[], []]),
    /mêmes dimensions/,
  );
  assert.throws(
    () => reconstructWithGlobalTranslationPrototype([first, first], [[{ x: -0.1, y: 0, width: 0.2, height: 0.2 }], []]),
    /boîte normalisée valide/,
  );
});

test('reconstructs a masked pixel from multiple independently translated frames', () => {
  const target = translatedFrame(48, 40);
  const sourceA = translatedFrame(48, 40, 2, 1);
  const sourceB = translatedFrame(48, 40, -1, 2);
  const result = reconstructWithGlobalTranslationPrototype(
    [target, sourceA, sourceB],
    [targetMask, [], []],
    { maximumShift: 4 },
  );

  assert.equal(result.complete, true);
  assert.equal(result.maskedPixels, 1);
  assert.equal(result.reconstructedPixels, 1);
  assert.equal(result.unresolvedPixels, 0);
  assert.deepEqual(
    [...result.frames[0].slice((12 * 48 + 16) * 4, (12 * 48 + 16) * 4 + 4)],
    basePixel(16, 12),
  );
});

test('never reconstructs when every pixel is masked in every source frame', () => {
  const target = translatedFrame(48, 40);
  const sourceA = translatedFrame(48, 40, 2, 1);
  const sourceB = translatedFrame(48, 40, -1, 2);
  const fullFrameMask = [{ x: 0, y: 0, width: 1, height: 1 }];
  const result = reconstructWithGlobalTranslationPrototype(
    [target, sourceA, sourceB],
    [fullFrameMask, fullFrameMask, fullFrameMask],
    { maximumShift: 4 },
  );

  assert.equal(result.complete, false);
  assert.equal(result.maskedPixels, 48 * 40 * 3);
  assert.equal(result.unresolvedPixels, result.maskedPixels);
  assert.equal(result.reconstructedPixels, 0);
});
