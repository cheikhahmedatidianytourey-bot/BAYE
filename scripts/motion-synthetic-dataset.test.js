import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  generateSyntheticWatermarkDataset,
  generateSyntheticWatermarkSample,
  writeSyntheticWatermarkDataset,
} from './motion-synthetic-dataset.js';

test('generates deterministic samples with paired image and ground-truth mask', () => {
  const first = generateSyntheticWatermarkSample({ index: 3, seed: 1234 });
  const second = generateSyntheticWatermarkSample({ index: 3, seed: 1234 });
  assert.equal(first.imageSvg, second.imageSvg);
  assert.equal(first.maskSvg, second.maskSvg);
  assert.match(first.imageSvg, /<svg/);
  assert.match(first.maskSvg, /fill="black"/);
  assert.match(first.maskSvg, /fill="white"/);
  assert.equal(first.metadata.source, 'baye_generated_synthetic');
  assert.equal(first.metadata.externalAssets, false);
  assert.equal(first.metadata.realMedia, false);
  assert.equal(first.metadata.label, 'visible_overlay');
  assert.doesNotMatch(first.maskSvg, /#303030/);
});

test('negative samples contain no overlay and have an all-background mask', () => {
  const sample = generateSyntheticWatermarkSample({ index: 4, seed: 1234, negative: true });
  assert.equal(sample.metadata.label, 'no_overlay');
  assert.equal(sample.metadata.overlayType, null);
  assert.doesNotMatch(sample.imageSvg, /<g transform=/);
  assert.match(sample.maskSvg, /<rect width="100%" height="100%" fill="black"\/>/);
  assert.doesNotMatch(sample.maskSvg, /fill="white"/);
});

test('creates deterministic train, validation and test splits without mixing sample identity', () => {
  const samples = generateSyntheticWatermarkDataset({ count: 20, seed: 77 });
  const repeated = generateSyntheticWatermarkDataset({ count: 20, seed: 77 });
  assert.deepEqual(
    samples.map(sample => [sample.id, sample.metadata.split]),
    repeated.map(sample => [sample.id, sample.metadata.split]),
  );
  const counts = Object.fromEntries(['train', 'validation', 'test'].map(split => [
    split, samples.filter(sample => sample.metadata.split === split).length,
  ]));
  assert.deepEqual(counts, { train: 12, validation: 4, test: 4 });
  assert.equal(samples.filter(sample => sample.metadata.label === 'no_overlay').length, 4);
  assert.ok(samples.every(sample => sample.metadata.intendedUse === 'detector_training_and_pipeline_tests_only'));
});

test('rejects invalid sample indices, seeds and dataset sizes', () => {
  assert.throws(() => generateSyntheticWatermarkSample({ index: -1 }), /index/);
  assert.throws(() => generateSyntheticWatermarkSample({ index: 0, seed: -1 }), /seed/);
  assert.throws(() => generateSyntheticWatermarkSample({ index: 0, negative: 'yes' }), /negative/);
  assert.throws(() => generateSyntheticWatermarkDataset({ count: 4 }), /count/);
  assert.throws(() => generateSyntheticWatermarkDataset({ count: 10001 }), /count/);
});

test('writes SVG pairs and a manifest into split-specific folders', async () => {
  const outputDir = await mkdtemp(join(tmpdir(), 'baye-motion-dataset-'));
  try {
    const manifest = await writeSyntheticWatermarkDataset({ outputDir, count: 10, seed: 9 });
    assert.equal(manifest.count, 10);
    assert.equal(manifest.splits.train + manifest.splits.validation + manifest.splits.test, 10);
    assert.equal(manifest.labels.visible_overlay + manifest.labels.no_overlay, 10);
    const manifestText = await readFile(join(outputDir, 'manifest.json'), 'utf8');
    assert.equal(JSON.parse(manifestText).generator, 'BAYE synthetic watermark dataset v1');
    const sample = generateSyntheticWatermarkDataset({ count: 10, seed: 9 })[0];
    const image = await readFile(join(outputDir, sample.metadata.split, `${sample.id}.image.svg`), 'utf8');
    const mask = await readFile(join(outputDir, sample.metadata.split, `${sample.id}.mask.svg`), 'utf8');
    assert.equal(image, sample.imageSvg);
    assert.equal(mask, sample.maskSvg);
  } finally {
    await rm(outputDir, { recursive: true, force: true });
  }
});
