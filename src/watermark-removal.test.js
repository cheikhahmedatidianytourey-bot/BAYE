import test from 'node:test';
import assert from 'node:assert/strict';
import {
  WATERMARK_LIMITS,
  inpaintWatermarkRect,
  normalizeWatermarkSelections,
  validateWatermarkImage
} from './watermark-removal.js';

function makeImage(width, height, pixelAt) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const pixel = pixelAt(x, y);
      const offset = ((y * width) + x) * 4;
      data[offset] = pixel[0];
      data[offset + 1] = pixel[1];
      data[offset + 2] = pixel[2];
      data[offset + 3] = pixel[3] ?? 255;
    }
  }
  return { width, height, data };
}

test('fixed-zone interpolation reconstructs a flat background under an opaque mark', () => {
  const image = makeImage(12, 10, () => [80, 120, 160, 255]);
  for (let y = 3; y < 7; y += 1) {
    for (let x = 4; x < 9; x += 1) {
      const offset = ((y * image.width) + x) * 4;
      image.data[offset] = 250;
      image.data[offset + 1] = 20;
      image.data[offset + 2] = 10;
    }
  }

  inpaintWatermarkRect(image, { x: 4, y: 3, width: 5, height: 4 });

  for (let y = 3; y < 7; y += 1) {
    for (let x = 4; x < 9; x += 1) {
      const offset = ((y * image.width) + x) * 4;
      assert.deepEqual(
        Array.from(image.data.slice(offset, offset + 4)),
        [80, 120, 160, 255]
      );
    }
  }
});

test('interpolation follows a smooth two-dimensional color gradient', () => {
  const expected = (x, y) => [20 + (x * 4), 30 + (y * 5), 50 + (x * 2) + y, 255];
  const image = makeImage(14, 12, expected);
  for (let y = 4; y < 8; y += 1) {
    for (let x = 5; x < 10; x += 1) {
      const offset = ((y * image.width) + x) * 4;
      image.data.set([230, 230, 230, 255], offset);
    }
  }

  inpaintWatermarkRect(image, { x: 5, y: 4, width: 5, height: 4 });

  for (let y = 4; y < 8; y += 1) {
    for (let x = 5; x < 10; x += 1) {
      const offset = ((y * image.width) + x) * 4;
      const actual = Array.from(image.data.slice(offset, offset + 3));
      const target = expected(x, y).slice(0, 3);
      actual.forEach((channel, index) => assert.ok(Math.abs(channel - target[index]) <= 1));
    }
  }
});

test('pixels outside the selected rectangle are preserved exactly', () => {
  const image = makeImage(10, 10, (x, y) => [x * 10, y * 10, 90, 255]);
  const before = new Uint8ClampedArray(image.data);
  inpaintWatermarkRect(image, { x: 3, y: 3, width: 3, height: 3 });

  for (let y = 0; y < image.height; y += 1) {
    for (let x = 0; x < image.width; x += 1) {
      if (x >= 3 && x < 6 && y >= 3 && y < 6) continue;
      const offset = ((y * image.width) + x) * 4;
      assert.deepEqual(
        Array.from(image.data.slice(offset, offset + 4)),
        Array.from(before.slice(offset, offset + 4))
      );
    }
  }
});

test('transparent alpha values are kept unchanged inside the reconstructed zone', () => {
  const image = makeImage(8, 8, (x, y) => [40 + x, 60 + y, 80, (x + y) % 200]);
  const expectedAlpha = image.data[((3 * image.width) + 3) * 4 + 3];
  inpaintWatermarkRect(image, { x: 2, y: 2, width: 3, height: 3 });
  assert.equal(image.data[((3 * image.width) + 3) * 4 + 3], expectedAlpha);
});

test('selection validation accepts one to four normalized fixed regions', () => {
  const selections = [
    { x: 0.1, y: 0.1, width: 0.2, height: 0.2 },
    { x: 0.6, y: 0.7, width: 0.15, height: 0.1 }
  ];
  assert.equal(normalizeWatermarkSelections(selections).length, 2);
  assert.throws(() => normalizeWatermarkSelections([]), /une et quatre zones/);
  assert.throws(() => normalizeWatermarkSelections([
    { x: 0.9, y: 0.1, width: 0.2, height: 0.2 }
  ]), /invalide/);
  assert.throws(() => normalizeWatermarkSelections(Array(5).fill(selections[0])), /une et quatre zones/);
});

test('invalid or full-frame selections are rejected', () => {
  const image = makeImage(6, 6, () => [10, 20, 30, 255]);
  assert.throws(() => inpaintWatermarkRect(image, { x: 0, y: 0, width: 6, height: 6 }));
  assert.throws(() => inpaintWatermarkRect(image, { x: 1, y: 1, width: 0, height: 3 }));
  assert.throws(() => inpaintWatermarkRect({ width: 2, height: 2, data: [] }, { x: 0, y: 0, width: 1, height: 1 }));
});

test('non-finite and out-of-bounds pixel rectangles are rejected', () => {
  const image = makeImage(8, 8, () => [30, 60, 90, 255]);
  assert.throws(() => inpaintWatermarkRect(image, { x: Number.NaN, y: 1, width: 2, height: 2 }), /coordonnées/);
  assert.throws(() => inpaintWatermarkRect(image, { x: 1, y: 1, width: Infinity, height: 2 }), /coordonnées/);
  assert.throws(() => inpaintWatermarkRect(image, { x: -1, y: 1, width: 2, height: 2 }), /coordonnées/);
  assert.throws(() => inpaintWatermarkRect(image, { x: 7, y: 1, width: 2, height: 2 }), /coordonnées/);
});

test('local media limits remain explicit and bounded', () => {
  assert.equal(WATERMARK_LIMITS.maximumInputBytes, 20 * 1024 * 1024);
  assert.equal(WATERMARK_LIMITS.maximumOutputBytes, 100 * 1024 * 1024);
  assert.equal(WATERMARK_LIMITS.maximumVideoDurationSeconds, 90);
  assert.equal(WATERMARK_LIMITS.maximumImagePixels, 12_000_000);
});

test('only supported local image MIME types are accepted', () => {
  validateWatermarkImage({ size: 1024, type: 'image/png' });
  assert.throws(() => validateWatermarkImage({ size: 1024, type: 'image/gif' }), /JPG, PNG ou WebP/);
  assert.throws(() => validateWatermarkImage({ size: 0, type: 'image/png' }), /20 Mo/);
  assert.throws(() => validateWatermarkImage({ size: 21 * 1024 * 1024, type: 'image/png' }), /20 Mo/);
});
