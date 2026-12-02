import os from 'node:os';
import crypto from 'node:crypto';
import { Worker } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
import { performance } from 'node:perf_hooks';

const workerUrl = new URL('./parallel-compute-worker.js', import.meta.url);
const MAX_WORKERS = 4;
const MAX_TOTAL_ITERATIONS = 20000;
const DEFAULT_ITERATIONS = 4000;

function validateOptions(options = {}) {
  if (!options || typeof options !== 'object' || Array.isArray(options)) {
    return { valid: false, error: 'Benchmark options must be an object.' };
  }
  const iterations = options.iterations ?? DEFAULT_ITERATIONS;
  const workers = options.workers ?? Math.min(2, MAX_WORKERS);
  if (!Number.isSafeInteger(iterations) || iterations < 1 || iterations > MAX_TOTAL_ITERATIONS) {
    return { valid: false, error: `iterations must be an integer between 1 and ${MAX_TOTAL_ITERATIONS}.` };
  }
  if (!Number.isSafeInteger(workers) || workers < 1 || workers > MAX_WORKERS) {
    return { valid: false, error: `workers must be an integer between 1 and ${MAX_WORKERS}.` };
  }
  return { valid: true, iterations, workers };
}

function splitWork(total, count) {
  const base = Math.floor(total / count);
  const remainder = total % count;
  return Array.from({ length: count }, (_, index) => base + (index < remainder ? 1 : 0));
}

function runChunk(iterations, index) {
  let digest = `baye-compute-benchmark-${index}`;
  for (let i = 0; i < iterations; i += 1) {
    digest = crypto.createHash('sha256').update(digest).update(String(i)).digest('hex');
  }
  return digest;
}

function digestOutputs(outputs) {
  return crypto.createHash('sha256').update(outputs.join(':')).digest('hex');
}

function runWorker(iterations, index) {
  return new Promise((resolve, reject) => {
    const worker = new Worker(workerUrl, { workerData: { iterations, seed: `baye-compute-benchmark-${index}` } });
    let settled = false;
    worker.once('message', message => {
      settled = true;
      resolve(message);
    });
    worker.once('error', error => {
      settled = true;
      reject(error);
    });
    worker.once('exit', code => {
      if (!settled && code !== 0) reject(new Error(`Compute worker exited with code ${code}.`));
      else if (!settled) reject(new Error('Compute worker exited without a result.'));
    });
  });
}

export function getParallelComputeBenchmarkLimits() {
  return {
    maxWorkers: MAX_WORKERS,
    maxTotalIterations: MAX_TOTAL_ITERATIONS,
    defaultIterations: DEFAULT_ITERATIONS,
    availableParallelism: typeof os.availableParallelism === 'function' ? os.availableParallelism() : os.cpus().length,
    executionEnabled: true,
    distributedExecutionEnabled: false,
    gpuExecutionEnabled: false,
    provisioningEnabled: false,
    scope: 'bounded local CPU worker_threads benchmark; no distributed compute, GPU, provisioning, model training, or external provider calls'
  };
}

export async function runParallelComputeBenchmark(options = {}) {
  const checked = validateOptions(options);
  if (!checked.valid) return { status: 'rejected', error: checked.error };
  const { iterations, workers } = checked;
  const chunks = splitWork(iterations, workers);

  const serialStart = performance.now();
  const serialOutputs = chunks.map((count, index) => runChunk(count, index));
  const serialDurationMs = performance.now() - serialStart;

  const parallelStart = performance.now();
  let workerResults;
  try {
    workerResults = await Promise.all(chunks.map((count, index) => runWorker(count, index)));
  } catch (error) {
    return { status: 'failed', error: error?.message || 'Parallel compute worker failed.', executionEnabled: true };
  }
  const parallelDurationMs = performance.now() - parallelStart;
  const parallelOutputs = workerResults.map(result => result.digest);
  const outputsMatch = serialOutputs.every((value, index) => value === parallelOutputs[index]);
  const serialDigest = digestOutputs(serialOutputs);
  const parallelDigest = digestOutputs(parallelOutputs);
  const safeSerial = Math.max(serialDurationMs, 0.001);
  const safeParallel = Math.max(parallelDurationMs, 0.001);

  return {
    status: outputsMatch ? 'completed' : 'mismatch',
    workload: { algorithm: 'sha256-chain', iterations, chunks: workers, workers },
    result: { outputsMatch, serialDigest, parallelDigest },
    measurements: {
      serialDurationMs: Number(serialDurationMs.toFixed(3)),
      parallelDurationMs: Number(parallelDurationMs.toFixed(3)),
      speedup: Number((safeSerial / safeParallel).toFixed(3))
    },
    executionEnabled: true,
    distributedExecutionEnabled: false,
    gpuExecutionEnabled: false,
    scope: 'local deterministic CPU benchmark only; timing depends on host load and worker startup overhead'
  };
}
