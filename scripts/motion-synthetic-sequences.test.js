import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { inflateSync } from 'node:zlib';
import {
  generateSyntheticWatermarkSequence,
  generateSyntheticWatermarkSequences,
  rasterizeSyntheticWatermarkSequence,
  writeSyntheticWatermarkSequences,
} from './motion-synthetic-sequences.js';

function decodeRgbaPng(png) {
  assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  let offset = 8;
  let width;
  let height;
  const idat = [];
  while (offset < png.length) {
    const length = png.readUInt32BE(offset);
    const type = png.toString('ascii', offset + 4, offset + 8);
    const data = png.subarray(offset + 8, offset + 8 + length);
    if (type === 'IHDR') {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      assert.equal(data[8], 8);
      assert.equal(data[9], 6);
    } else if (type === 'IDAT') {
      idat.push(data);
    }
    offset += 12 + length;
    if (type === 'IEND') break;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * 4;
  const pixels = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y += 1) {
    const source = y * (stride + 1);
    assert.equal(raw[source], 0, 'PNG doit utiliser le filtre sans transformation attendu');
    raw.copy(pixels, y * stride, source + 1, source + 1 + stride);
  }
  return { width, height, pixels };
}

test('generates deterministic paired temporal frames and masks', () => {
  const first = generateSyntheticWatermarkSequence({ index: 1, seed: 77, frameCount: 8, pattern: 'moving' });
  const second = generateSyntheticWatermarkSequence({ index: 1, seed: 77, frameCount: 8, pattern: 'moving' });
  assert.equal(first.frames[0].imageSvg, second.frames[0].imageSvg);
  assert.equal(first.frames[0].maskSvg, second.frames[0].maskSvg);
  assert.equal(first.frames.length, 8);
  assert.equal(first.frames[0].metadata.overlayPresent, true);
  assert.match(first.frames[0].maskSvg, /fill="white"/);
  assert.match(first.frames[0].maskSvg, /fill="black"/);
});

test('moving overlays change position while fixed overlays stay fixed', () => {
  const moving = generateSyntheticWatermarkSequence({ index: 1, pattern: 'moving', frameCount: 8 });
  const fixed = generateSyntheticWatermarkSequence({ index: 0, pattern: 'fixed', frameCount: 8 });
  assert.notEqual(moving.frames[0].metadata.overlayX, moving.frames[7].metadata.overlayX);
  assert.equal(fixed.frames[0].metadata.overlayX, fixed.frames[7].metadata.overlayX);
  assert.equal(fixed.frames[0].metadata.overlayY, fixed.frames[7].metadata.overlayY);
});

test('negative and intermittent sequences produce correct empty masks', () => {
  const negative = generateSyntheticWatermarkSequence({ index: 3, pattern: 'negative', frameCount: 8 });
  assert.ok(negative.frames.every(frame => frame.metadata.overlayPresent === false));
  assert.ok(negative.frames.every(frame => !frame.maskSvg.includes('fill="white"')));
  const intermittent = generateSyntheticWatermarkSequence({ index: 2, pattern: 'intermittent', frameCount: 8 });
  assert.deepEqual(intermittent.frames.map(frame => frame.metadata.overlayPresent),
    [true, true, false, false, true, true, false, false]);
});

test('scene-cut sequences mark a scene transition without changing sequence identity', () => {
  const sequence = generateSyntheticWatermarkSequence({ index: 4, pattern: 'scene_cut', frameCount: 8 });
  assert.equal(sequence.frames[0].metadata.sceneIndex, 0);
  assert.equal(sequence.frames[3].metadata.sceneIndex, 0);
  assert.equal(sequence.frames[4].metadata.sceneIndex, 1);
  assert.equal(sequence.frames[7].metadata.sceneIndex, 1);
});

test('dataset splits whole sequences deterministically and validates limits', () => {
  const first = generateSyntheticWatermarkSequences({ count: 20, seed: 12, frameCount: 6 });
  const second = generateSyntheticWatermarkSequences({ count: 20, seed: 12, frameCount: 6 });
  assert.deepEqual(first.map(item => [item.id, item.split]), second.map(item => [item.id, item.split]));
  assert.deepEqual(
    Object.fromEntries(['train', 'validation', 'test'].map(split =>
      [split, first.filter(item => item.split === split).length])),
    { train: 12, validation: 4, test: 4 },
  );
  assert.throws(() => generateSyntheticWatermarkSequence({ index: 0, frameCount: 3 }), /frameCount/);
  assert.throws(() => generateSyntheticWatermarkSequence({ index: 0, pattern: 'unknown' }), /pattern/);
  assert.throws(() => generateSyntheticWatermarkSequences({ count: 4 }), /count/);
});

test('writes all frame pairs, sequence metadata and manifest', async () => {
  const outputDir = await mkdtemp(join(tmpdir(), 'baye-motion-sequences-'));
  try {
    const manifest = await writeSyntheticWatermarkSequences({ outputDir, count: 5, frameCount: 4, seed: 8 });
    assert.equal(manifest.totalFrames, 20);
    assert.equal(manifest.sequenceCount, 5);
    const sequence = generateSyntheticWatermarkSequences({ count: 5, frameCount: 4, seed: 8 })[0];
    const directory = join(outputDir, sequence.split, sequence.id);
    const image = await readFile(join(directory, 'frame-000.image.svg'), 'utf8');
    const mask = await readFile(join(directory, 'frame-000.mask.svg'), 'utf8');
    const metadata = JSON.parse(await readFile(join(directory, 'sequence.json'), 'utf8'));
    assert.equal(image, sequence.frames[0].imageSvg);
    assert.equal(mask, sequence.frames[0].maskSvg);
    assert.equal(metadata.split, sequence.split);
    assert.equal(JSON.parse(await readFile(join(outputDir, 'manifest.json'), 'utf8')).totalFrames, 20);
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test('rasterizes deterministic RGBA PNG image and opaque mask without dependencies', async () => {
  const sequence = generateSyntheticWatermarkSequence({ index: 0, seed: 44, frameCount: 4, pattern: 'negative' });
  const first = rasterizeSyntheticWatermarkSequence(sequence);
  const second = rasterizeSyntheticWatermarkSequence(sequence);
  assert.equal(first.length, 4);
  assert.deepEqual(first[0].imagePng, second[0].imagePng);
  assert.deepEqual(first[0].maskPng, second[0].maskPng);
  assert.deepEqual([...first[0].imagePng.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.deepEqual([...first[0].maskPng.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.equal(first[0].imagePng.readUInt32BE(16), 320);
  assert.equal(first[0].imagePng.readUInt32BE(20), 180);
  assert.equal(first[0].imagePng[24], 8);
  assert.equal(first[0].imagePng[25], 6);
});

test('writes PNG pairs alongside SVG source frames', async () => {
  const outputDir = await mkdtemp(join(tmpdir(), 'baye-motion-png-'));
  try {
    await writeSyntheticWatermarkSequences({ outputDir, count: 5, frameCount: 4, seed: 81 });
    const sequences = generateSyntheticWatermarkSequences({ count: 5, frameCount: 4, seed: 81 });
    const sequence = sequences[0];
    const directory = join(outputDir, sequence.split, sequence.id);
    const image = await readFile(join(directory, 'frame-000.image.png'));
    const mask = await readFile(join(directory, 'frame-000.mask.png'));
    assert.deepEqual([...image.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
    assert.deepEqual([...mask.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
    assert.equal(image.readUInt32BE(16), 320);
    assert.equal(mask.readUInt32BE(20), 180);
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});

test('validates decoded PNG pixels, opaque negative masks and positive mask geometry', () => {
  const negative = generateSyntheticWatermarkSequence({ index: 0, seed: 44, frameCount: 4, pattern: 'negative' });
  const negativeRaster = rasterizeSyntheticWatermarkSequence(negative)[0];
  const negativeMask = decodeRgbaPng(negativeRaster.maskPng);
  assert.equal(negativeMask.width, 320);
  assert.equal(negativeMask.height, 180);
  for (let offset = 0; offset < negativeMask.pixels.length; offset += 4) {
    assert.equal(negativeMask.pixels[offset], 0);
    assert.equal(negativeMask.pixels[offset + 1], 0);
    assert.equal(negativeMask.pixels[offset + 2], 0);
    assert.equal(negativeMask.pixels[offset + 3], 255);
  }

  const positive = generateSyntheticWatermarkSequence({ index: 0, seed: 44, frameCount: 4, pattern: 'fixed' });
  const positiveRaster = rasterizeSyntheticWatermarkSequence(positive)[0];
  const decodedMask = decodeRgbaPng(positiveRaster.maskPng);
  const decodedImage = decodeRgbaPng(positiveRaster.imagePng);
  const pixel = (decoded, x, y) => [...decoded.pixels.subarray((y * decoded.width + x) * 4, (y * decoded.width + x) * 4 + 4)];
  assert.deepEqual(pixel(decodedMask, 218, 132), [255, 255, 255, 255], 'centre du filigrane doit être marqué');
  assert.deepEqual(pixel(decodedMask, 0, 0), [0, 0, 0, 255], 'fond hors filigrane doit rester noir et opaque');
  for (let offset = 0; offset < decodedMask.pixels.length; offset += 4) {
    assert.ok(decodedMask.pixels[offset] === 0 || decodedMask.pixels[offset] === 255, 'masque doit être binaire');
    assert.equal(decodedMask.pixels[offset + 1], decodedMask.pixels[offset]);
    assert.equal(decodedMask.pixels[offset + 2], decodedMask.pixels[offset]);
    assert.equal(decodedMask.pixels[offset + 3], 255, 'tous les pixels du masque doivent être opaques');
    assert.equal(decodedImage.pixels[offset + 3], 255, 'tous les pixels image doivent être opaques');
  }
  assert.ok(decodedMask.pixels.some((value, index) => index % 4 === 0 && value === 255));
  assert.ok(decodedMask.pixels.some((value, index) => index % 4 === 0 && value === 0));
  assert.equal(pixel(decodedImage, 0, 0)[3], 255, 'image synthétique doit être opaque');
  assert.notDeepEqual(pixel(decodedImage, 218, 132), pixel(decodedImage, 0, 0), 'zone du motif doit modifier les pixels image');
});
