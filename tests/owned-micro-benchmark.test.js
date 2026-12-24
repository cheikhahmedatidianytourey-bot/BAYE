import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createMicroModel, evaluateMicroModel } from '../server/ai/owned-micro-rnn.js';

const TRAINING_CORPUS = 'abababababababababababababababababababababababababababababababab';
const HELD_OUT_CORPUS = 'cdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcdcd';

test('held-out evaluation reports finite byte cross-entropy without mutating model parameters', () => {
  const model = createMicroModel({ hiddenSize: 8, seed: 901 });
  const before = {
    inputWeights: Array.from(model.inputWeights),
    recurrentWeights: Array.from(model.recurrentWeights),
    hiddenBias: Array.from(model.hiddenBias),
    outputWeights: Array.from(model.outputWeights),
    outputBias: Array.from(model.outputBias),
  };

  const metrics = evaluateMicroModel(model, HELD_OUT_CORPUS, { sequenceLength: 8 });

  assert.ok(Number.isFinite(metrics.meanCrossEntropyNatsPerByte));
  assert.ok(metrics.perplexityPerByte >= 1);
  assert.equal(metrics.bytesEvaluated, Buffer.byteLength(HELD_OUT_CORPUS, 'utf8'));
  assert.equal(metrics.nextByteTargets, metrics.bytesEvaluated - 1);
  assert.equal(metrics.perplexityPerByte, Math.exp(metrics.meanCrossEntropyNatsPerByte));
  assert.deepEqual(Array.from(model.inputWeights), before.inputWeights);
  assert.deepEqual(Array.from(model.recurrentWeights), before.recurrentWeights);
  assert.deepEqual(Array.from(model.hiddenBias), before.hiddenBias);
  assert.deepEqual(Array.from(model.outputWeights), before.outputWeights);
  assert.deepEqual(Array.from(model.outputBias), before.outputBias);
});

test('held-out evaluation rejects empty, oversized, and invalid sequence inputs', () => {
  const model = createMicroModel({ hiddenSize: 8, seed: 902 });
  assert.throws(() => evaluateMicroModel(model, 'x'), /2 to 10000/);
  assert.throws(() => evaluateMicroModel(model, 'x'.repeat(10_001)), /2 to 10000/);
  assert.throws(() => evaluateMicroModel(model, HELD_OUT_CORPUS, { sequenceLength: 1 }), /sequenceLength/);
});

test('benchmark CLI trains only on training data and reports held-out, timing, and memory metrics', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'baye-g80-benchmark-'));
  const trainingPath = join(directory, 'training.txt');
  const heldOutPath = join(directory, 'held-out.txt');
  try {
    await writeFile(trainingPath, TRAINING_CORPUS, 'utf8');
    await writeFile(heldOutPath, HELD_OUT_CORPUS, 'utf8');
    const scriptPath = join(process.cwd(), 'server', 'scripts', 'benchmark-owned-micro-model.js');
    const result = spawnSync(process.execPath, [scriptPath, trainingPath, heldOutPath, '2', '903'], {
      encoding: 'utf8',
      timeout: 20_000,
    });
    assert.equal(result.status, 0, result.stderr);
    const report = JSON.parse(result.stdout);
    assert.equal(report.schema, 'baye.g80.micro-model-benchmark.v1');
    assert.equal(report.corpora.exactContentsDiffer, true);
    assert.equal(report.corpora.heldOutCorpusUsedForTraining, false);
    assert.ok(report.learning.trainingFinalLossNatsPerByte > 0);
    assert.ok(report.learning.heldOutBeforeTraining.meanCrossEntropyNatsPerByte > 0);
    assert.ok(report.learning.heldOutAfterTraining.meanCrossEntropyNatsPerByte > 0);
    assert.ok(report.performance.trainingWallMs >= 0);
    assert.ok(report.performance.generationMedianMs >= 0);
    assert.equal(report.performance.generationWarmupRuns, 3);
    assert.equal(report.performance.generationRuns, 25);
    assert.equal(report.environment.nodeVersion, process.version);
    assert.equal(report.performance.deterministicWithinRun, true);
    assert.ok(report.resources.rssBeforeBytes > 0);
    assert.ok(report.resources.rssAfterBytes > 0);
    assert.equal(report.qualification.multilingual, 'not qualified');
    assert.equal(result.stdout.includes(TRAINING_CORPUS), false);
    assert.equal(result.stdout.includes(HELD_OUT_CORPUS), false);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('benchmark CLI rejects identical training and held-out corpora', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'baye-g80-identical-'));
  const trainingPath = join(directory, 'training.txt');
  const heldOutPath = join(directory, 'held-out.txt');
  try {
    await writeFile(trainingPath, TRAINING_CORPUS, 'utf8');
    await writeFile(heldOutPath, TRAINING_CORPUS, 'utf8');
    const scriptPath = join(process.cwd(), 'server', 'scripts', 'benchmark-owned-micro-model.js');
    const result = spawnSync(process.execPath, [scriptPath, trainingPath, heldOutPath, '2', '904'], {
      encoding: 'utf8',
      timeout: 10_000,
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /must not be identical/);
    assert.equal(result.stdout, '');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('benchmark CLI rejects oversized corpora before reading them into memory', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'baye-g80-oversized-'));
  const trainingPath = join(directory, 'training.txt');
  const heldOutPath = join(directory, 'held-out.txt');
  try {
    await writeFile(trainingPath, 'x'.repeat(10_001), 'utf8');
    await writeFile(heldOutPath, HELD_OUT_CORPUS, 'utf8');
    const scriptPath = join(process.cwd(), 'server', 'scripts', 'benchmark-owned-micro-model.js');
    const result = spawnSync(process.execPath, [scriptPath, trainingPath, heldOutPath, '2', '905'], {
      encoding: 'utf8',
      timeout: 10_000,
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Training corpus file must be a regular file between 2 and 10000 bytes/);
    assert.equal(result.stdout, '');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('benchmark CLI rejects invalid UTF-8 corpus bytes', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'baye-g80-invalid-utf8-'));
  const trainingPath = join(directory, 'training.txt');
  const heldOutPath = join(directory, 'held-out.txt');
  try {
    await writeFile(trainingPath, Buffer.from([0xff, 0xfe]));
    await writeFile(heldOutPath, HELD_OUT_CORPUS, 'utf8');
    const scriptPath = join(process.cwd(), 'server', 'scripts', 'benchmark-owned-micro-model.js');
    const result = spawnSync(process.execPath, [scriptPath, trainingPath, heldOutPath, '2', '906'], {
      encoding: 'utf8',
      timeout: 10_000,
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Training corpus must be valid UTF-8/);
    assert.equal(result.stdout, '');
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
