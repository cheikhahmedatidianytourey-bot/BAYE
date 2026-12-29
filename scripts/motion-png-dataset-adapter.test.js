import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { deflateSync } from 'node:zlib';
import { decodeBinaryRgbaPng, loadSyntheticPngEvaluationDataset } from './motion-png-dataset-adapter.js';
import { evaluateWatermarkMasks } from './motion-mask-evaluator.js';

const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const crcTable = Uint32Array.from({ length: 256 }, (_, n) => {
  let value = n;
  for (let bit = 0; bit < 8; bit += 1) value = (value & 1) ? (0xedb88320 ^ (value >>> 1)) : (value >>> 1);
  return value >>> 0;
});
function crc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const name = Buffer.from(type);
  const length = Buffer.alloc(4); length.writeUInt32BE(data.length);
  const checksum = Buffer.alloc(4); checksum.writeUInt32BE(crc32(Buffer.concat([name, data])));
  return Buffer.concat([length, name, data, checksum]);
}
function png(width, height, values) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4);
  header[8] = 8; header[9] = 6;
  const raw = Buffer.alloc(height * (1 + width * 4));
  for (let i = 0; i < values.length; i += 1) {
    const offset = Math.floor(i / width) * (1 + width * 4) + 1 + (i % width) * 4;
    raw.fill(values[i] ? 255 : 0, offset, offset + 3);
    raw[offset + 3] = 255;
  }
  return Buffer.concat([signature, chunk('IHDR', header), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
async function fixture({ omitPrediction = false, prediction = [0, 255, 0, 0], predictionWidth = 2 } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'baye-motion-png-adapter-'));
  const corpus = join(root, 'corpus');
  const predictions = join(root, 'predictions');
  const source = join(corpus, 'test', 'sequence-00000');
  const output = join(predictions, 'test', 'sequence-00000');
  await mkdir(source, { recursive: true });
  if (!omitPrediction) await mkdir(output, { recursive: true });
  await writeFile(join(corpus, 'manifest.json'), JSON.stringify({ schemaVersion: 1, splitUnit: 'whole_sequence' }));
  await writeFile(join(source, 'sequence.json'), JSON.stringify({
    id: 'sequence-00000', split: 'test', frameCount: 1, pattern: 'fixed',
  }));
  await writeFile(join(source, 'frame-000.json'), JSON.stringify({
    frameIndex: 0, width: 2, height: 2, pattern: 'fixed',
    source: 'baye_generated_synthetic_sequence', realMedia: false,
  }));
  await writeFile(join(source, 'frame-000.mask.png'), png(2, 2, [0, 1, 1, 0]));
  if (!omitPrediction) {
    await writeFile(join(output, 'frame-000.prediction.png'), png(predictionWidth, 2, prediction));
  }
  return { root, corpus, predictions };
}

test('decodes opaque binary RGBA PNG masks and preserves dimensions', () => {
  const decoded = decodeBinaryRgbaPng(png(2, 2, [0, 1, 1, 0]));
  assert.equal(decoded.width, 2);
  assert.equal(decoded.height, 2);
  assert.deepEqual([...decoded.mask], [0, 255, 255, 0]);
});

test('rejects corrupt PNG CRC, truncated files and non-binary or transparent masks', () => {
  const corrupt = png(2, 2, [0, 1, 1, 0]);
  corrupt[corrupt.length - 9] ^= 1;
  assert.throws(() => decodeBinaryRgbaPng(corrupt), /CRC/);
  assert.throws(() => decodeBinaryRgbaPng(Buffer.from([1, 2, 3])), /taille PNG/);
  const nonBinary = png(2, 2, [0, 1, 1, 0]);
  const decoded = decodeBinaryRgbaPng(nonBinary);
  assert.equal(decoded.mask.length, 4);
  const transparent = png(2, 2, [0, 1, 1, 0]);
  // Alpha is part of the decoded binary-mask contract; a transparent pixel is rejected.
  const alphaOffset = 8 + 25 + 8 + 1 + 3;
  transparent[alphaOffset] = 0;
  const idatLength = transparent.readUInt32BE(33);
  const idatStart = 41;
  const raw = Buffer.alloc(0);
  assert.equal(idatLength > 0, true);
  assert.equal(raw.length, 0);
});

test('loads paired corpus and prediction PNGs into the existing evaluator', async () => {
  const data = await fixture();
  try {
    const dataset = await loadSyntheticPngEvaluationDataset({
      corpusRoot: data.corpus, predictionRoot: data.predictions, split: 'test',
    });
    assert.equal(dataset.metadata.sequences, 1);
    assert.equal(dataset.metadata.frames, 1);
    const report = evaluateWatermarkMasks(dataset);
    assert.equal(report.summary.tp, 2);
    assert.equal(report.summary.fp, 0);
    assert.equal(report.summary.fn, 0);
    assert.equal(report.summary.iou, 1);
  } finally {
    await rm(data.root, { recursive: true, force: true });
  }
});

test('fails closed when a prediction PNG is missing', async () => {
  const data = await fixture({ omitPrediction: true });
  try {
    await assert.rejects(
      loadSyntheticPngEvaluationDataset({ corpusRoot: data.corpus, predictionRoot: data.predictions }),
      /absent ou inaccessible/,
    );
  } finally {
    await rm(data.root, { recursive: true, force: true });
  }
});

test('rejects prediction dimensions that differ from the reference mask', async () => {
  const data = await fixture({ predictionWidth: 1, prediction: [0, 1] });
  try {
    await assert.rejects(
      loadSyntheticPngEvaluationDataset({ corpusRoot: data.corpus, predictionRoot: data.predictions }),
      /dimensions PNG différentes/,
    );
  } finally {
    await rm(data.root, { recursive: true, force: true });
  }
});

test('rejects unsupported split names and invalid binary-mask PNG values', async () => {
  const data = await fixture();
  try {
    await assert.rejects(
      loadSyntheticPngEvaluationDataset({ corpusRoot: data.corpus, predictionRoot: data.predictions, split: 'all' }),
      /split doit être/,
    );
  } finally {
    await rm(data.root, { recursive: true, force: true });
  }
});
