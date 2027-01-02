import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createMicroModel, generateMicroText, trainMicroModel } from '../server/ai/owned-micro-rnn.js';
import { loadMicroCheckpoint, saveMicroCheckpoint } from '../server/ai/owned-micro-checkpoint.js';

const CORPUS = 'abababababababababababababababababababababababababababababababab';

test('micro-model starts from deterministic random weights and trains next-byte prediction', () => {
  const first = createMicroModel({ hiddenSize: 8, seed: 1234 });
  const second = createMicroModel({ hiddenSize: 8, seed: 1234 });
  assert.deepEqual(Array.from(first.inputWeights), Array.from(second.inputWeights));
  const metrics = trainMicroModel(first, CORPUS, { epochs: 35, learningRate: 0.12, sequenceLength: 16 });
  assert.ok(metrics.tokensProcessed > 0);
  assert.ok(metrics.finalLoss < metrics.initialLoss, 'expected loss to fall: ' + metrics.initialLoss + ' -> ' + metrics.finalLoss);
});

test('generation is deterministic for a fixed seed and respects its byte bound', () => {
  const model = createMicroModel({ hiddenSize: 8, seed: 88 });
  trainMicroModel(model, CORPUS, { epochs: 12, learningRate: 0.1, sequenceLength: 16 });
  const options = { prompt: 'ab', maxNewBytes: 12, seed: 9 };
  const first = generateMicroText(model, options);
  const second = generateMicroText(model, options);
  assert.equal(first, second);
  assert.ok(Buffer.byteLength(first, 'utf8') >= 2);
  assert.ok(Buffer.byteLength(first, 'utf8') <= 14);
  assert.match(first.slice(2), /^[\x20-\x7E]+$/);
});

test('checkpoint reload preserves parameters and rejects tampering', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'baye-g79-'));
  const filePath = join(directory, 'micro.json');
  try {
    const model = createMicroModel({ hiddenSize: 8, seed: 77 });
    const saved = await saveMicroCheckpoint(filePath, model, { training: { epochs: 1 } });
    const loaded = await loadMicroCheckpoint(filePath);
    assert.equal(loaded.sha256, saved.sha256);
    assert.deepEqual(Array.from(loaded.model.outputWeights), Array.from(model.outputWeights));
    const original = await readFile(filePath, 'utf8');
    await writeFile(filePath, original.replace('"hiddenSize":8', '"hiddenSize":9'));
    await assert.rejects(loadMicroCheckpoint(filePath), /checksum mismatch/);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('training and generation reject oversized or invalid inputs', () => {
  const model = createMicroModel({ hiddenSize: 8, seed: 5 });
  assert.throws(() => trainMicroModel(model, 'x', { epochs: 1 }), /2 to/);
  assert.throws(() => trainMicroModel(model, CORPUS, { epochs: 101 }), /epochs/);
  assert.throws(() => generateMicroText(model, { maxNewBytes: 257 }), /maxNewBytes/);
});

test('training CLI rejects an oversized corpus before attempting model training', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'baye-g79-corpus-limit-'));
  const corpusPath = join(directory, 'oversized.txt');
  const checkpointPath = join(directory, 'must-not-exist.json');
  try {
    await writeFile(corpusPath, 'x'.repeat(10_001), 'utf8');
    const scriptPath = join(process.cwd(), 'server', 'scripts', 'train-owned-micro-model.js');
    const result = spawnSync(process.execPath, [scriptPath, corpusPath, checkpointPath, '1', '1'], {
      encoding: 'utf8',
      timeout: 10_000,
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /regular file between 2 and 10000 bytes/);
    await assert.rejects(readFile(checkpointPath), { code: 'ENOENT' });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
