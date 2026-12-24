#!/usr/bin/env node
import { open } from 'node:fs/promises';
import { createMicroModel, trainMicroModel, evaluateMicroModel, generateMicroText } from '../ai/owned-micro-rnn.js';

const MAX_CORPUS_BYTES = 10_000;
const WARMUP_RUNS = 3;
const GENERATION_RUNS = 25;
const GENERATED_BYTES = 64;
const [trainingPath, validationPath, epochsText = '2', seedText = '20261224'] = process.argv.slice(2);

function elapsedMs(start) {
  return Number(process.hrtime.bigint() - start) / 1_000_000;
}

function cpuMs(start) {
  const usage = process.cpuUsage(start);
  return (usage.user + usage.system) / 1000;
}

function percentile(values, fraction) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(0, Math.ceil(sorted.length * fraction) - 1)];
}

async function readBoundedCorpus(filePath, label) {
  const handle = await open(filePath, 'r');
  try {
    const info = await handle.stat();
    if (!info.isFile() || info.size < 2 || info.size > MAX_CORPUS_BYTES) {
      throw new RangeError(label + ' corpus file must be a regular file between 2 and ' + MAX_CORPUS_BYTES + ' bytes');
    }

    const buffer = Buffer.alloc(MAX_CORPUS_BYTES + 1);
    let bytesRead = 0;
    while (bytesRead < buffer.length) {
      const result = await handle.read(buffer, bytesRead, buffer.length - bytesRead, null);
      if (result.bytesRead === 0) break;
      bytesRead += result.bytesRead;
    }
    const afterRead = await handle.stat();
    if (bytesRead > MAX_CORPUS_BYTES || afterRead.size > MAX_CORPUS_BYTES) {
      throw new RangeError(label + ' corpus exceeds the ' + MAX_CORPUS_BYTES + ' byte limit');
    }
    if (bytesRead !== afterRead.size) {
      throw new Error(label + ' corpus changed while it was being read');
    }
    if (bytesRead < 2) {
      throw new RangeError(label + ' corpus must contain at least 2 UTF-8 bytes');
    }

    const bytes = buffer.subarray(0, bytesRead);
    const content = bytes.toString('utf8');
    if (!Buffer.from(content, 'utf8').equals(bytes)) {
      throw new TypeError(label + ' corpus must be valid UTF-8');
    }
    return { content, bytes: bytesRead };
  } finally {
    await handle.close();
  }
}

if (!trainingPath || !validationPath) {
  process.stderr.write('Usage: node server/scripts/benchmark-owned-micro-model.js <training-corpus.txt> <held-out-corpus.txt> [epochs=2] [seed=20261224]\n');
  process.exitCode = 2;
} else {
  try {
    const [trainingCorpus, validationCorpus] = await Promise.all([
      readBoundedCorpus(trainingPath, 'Training'),
      readBoundedCorpus(validationPath, 'Held-out'),
    ]);
    if (trainingCorpus.content === validationCorpus.content) {
      throw new Error('Training and held-out corpora must not be identical');
    }

    const epochs = Number(epochsText);
    const seed = Number(seedText);
    const model = createMicroModel({ hiddenSize: 12, seed });
    const memoryBefore = process.memoryUsage();

    const heldOutBeforeTraining = evaluateMicroModel(model, validationCorpus.content, { sequenceLength: 32 });

    const trainingCpuStart = process.cpuUsage();
    const trainingStart = process.hrtime.bigint();
    const training = trainMicroModel(model, trainingCorpus.content, {
      epochs,
      learningRate: 0.08,
      sequenceLength: 32,
    });
    const trainingWallMs = elapsedMs(trainingStart);
    const trainingCpuMs = cpuMs(trainingCpuStart);

    const evaluationCpuStart = process.cpuUsage();
    const evaluationStart = process.hrtime.bigint();
    const trainingEvaluation = evaluateMicroModel(model, trainingCorpus.content, { sequenceLength: 32 });
    const heldOutAfterTraining = evaluateMicroModel(model, validationCorpus.content, { sequenceLength: 32 });
    const evaluationWallMs = elapsedMs(evaluationStart);
    const evaluationCpuMs = cpuMs(evaluationCpuStart);

    const generationLatenciesMs = [];
    let referenceOutput = null;
    let deterministicWithinRun = true;
    for (let index = 0; index < WARMUP_RUNS + GENERATION_RUNS; index += 1) {
      const generationStart = process.hrtime.bigint();
      const generated = generateMicroText(model, {
        maxNewBytes: GENERATED_BYTES,
        seed,
        temperature: 0.8,
      });
      const generationTime = elapsedMs(generationStart);
      if (index >= WARMUP_RUNS) generationLatenciesMs.push(generationTime);
      if (referenceOutput === null) referenceOutput = generated;
      else if (generated !== referenceOutput) deterministicWithinRun = false;
    }

    const memoryAfter = process.memoryUsage();
    const report = {
      schema: 'baye.g80.micro-model-benchmark.v1',
      environment: {
        nodeVersion: process.version,
        platform: process.platform,
        architecture: process.arch,
      },
      model: {
        architecture: 'byte-level-vanilla-rnn',
        hiddenSize: model.hiddenSize,
        vocabularyBytes: model.vocabSize,
        seed: model.seed,
        epochs: training.epochs,
        learningRate: training.learningRate,
        sequenceLength: training.sequenceLength,
      },
      corpora: {
        trainingBytes: trainingCorpus.bytes,
        heldOutBytes: validationCorpus.bytes,
        exactContentsDiffer: true,
        heldOutCorpusUsedForTraining: false,
      },
      learning: {
        trainingInitialLossNatsPerByte: training.initialLoss,
        trainingFinalLossNatsPerByte: training.finalLoss,
        trainingTokensProcessed: training.tokensProcessed,
        trainingEvaluation,
        heldOutBeforeTraining,
        heldOutAfterTraining,
      },
      performance: {
        trainingWallMs,
        trainingCpuMs,
        evaluationWallMs,
        evaluationCpuMs,
        generationWarmupRuns: WARMUP_RUNS,
        generationRuns: GENERATION_RUNS,
        generatedBytesPerRun: GENERATED_BYTES,
        generationMedianMs: percentile(generationLatenciesMs, 0.5),
        generationP95Ms: percentile(generationLatenciesMs, 0.95),
        generationTimesMs: generationLatenciesMs,
        deterministicWithinRun,
      },
      resources: {
        rssBeforeBytes: memoryBefore.rss,
        rssAfterBytes: memoryAfter.rss,
        rssDeltaBytes: memoryAfter.rss - memoryBefore.rss,
        heapUsedBeforeBytes: memoryBefore.heapUsed,
        heapUsedAfterBytes: memoryAfter.heapUsed,
        heapUsedDeltaBytes: memoryAfter.heapUsed - memoryBefore.heapUsed,
      },
      qualification: {
        status: 'experimental_only',
        generatedOutput: 'printable ASCII only',
        multilingual: 'not qualified',
        hardwareMetrics: 'observational; compare only on the same device and runtime',
        corpusPolicy: 'caller-supplied local corpora only; no corpus content is printed or saved',
      },
    };
    process.stdout.write(JSON.stringify(report, null, 2) + '\n');
  } catch (error) {
    process.stderr.write('BAYE G80 benchmark failed: ' + error.message + '\n');
    process.exitCode = 1;
  }
}
