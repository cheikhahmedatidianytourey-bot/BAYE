import { inspectLocalComputeResources } from './local-compute-resources.js';
import { runParallelComputeBenchmark } from './parallel-compute-benchmark.js';

const ALLOWED_WORKER_COUNTS = [1, 2, 4];
const MAX_ITERATIONS = 20000;
const DEFAULT_REPEATS = 5;
const MIN_REPEATS = 3;
const MAX_REPEATS = 7;

function validateOptions(options) {
  if (!options || typeof options !== 'object' || Array.isArray(options)) {
    return { valid: false, error: 'Capacity benchmark options must be an object.' };
  }
  const iterations = options.iterations ?? MAX_ITERATIONS;
  const workerCounts = options.workerCounts ?? ALLOWED_WORKER_COUNTS;
  const repeats = options.repeats ?? DEFAULT_REPEATS;
  if (!Number.isSafeInteger(iterations) || iterations < 1 || iterations > MAX_ITERATIONS) {
    return { valid: false, error: `iterations must be an integer between 1 and ${MAX_ITERATIONS}.` };
  }
  if (!Array.isArray(workerCounts) || workerCounts.length < 1 || workerCounts.length > ALLOWED_WORKER_COUNTS.length
    || workerCounts.some(count => !ALLOWED_WORKER_COUNTS.includes(count))
    || new Set(workerCounts).size !== workerCounts.length) {
    return { valid: false, error: 'workerCounts must contain unique values selected from 1, 2, and 4.' };
  }
  if (!Number.isSafeInteger(repeats) || repeats < MIN_REPEATS || repeats > MAX_REPEATS) {
    return { valid: false, error: `repeats must be an integer between ${MIN_REPEATS} and ${MAX_REPEATS}.` };
  }
  return { valid: true, iterations, workerCounts: [...workerCounts], repeats };
}

function median(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return Number((sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2).toFixed(3));
}

function summarize(values) {
  if (!values.length) return { median: null, min: null, max: null };
  return {
    median: median(values),
    min: Number(Math.min(...values).toFixed(3)),
    max: Number(Math.max(...values).toFixed(3))
  };
}

/**
 * Runs bounded, sequential, repeatable local CPU comparisons. Each worker
 * profile gets one discarded warm-up and a bounded number of measured runs.
 * This diagnostic is intentionally not mounted on a public HTTP route.
 */
export async function runParallelComputeCapacityBenchmark(options = {}, dependencies = {}) {
  const checked = validateOptions(options);
  if (!checked.valid) return { status: 'rejected', error: checked.error };

  const inspectResources = dependencies.inspectResources ?? inspectLocalComputeResources;
  const executeBenchmark = dependencies.executeBenchmark ?? runParallelComputeBenchmark;
  if (typeof inspectResources !== 'function' || typeof executeBenchmark !== 'function') {
    return { status: 'rejected', error: 'Benchmark dependencies must be functions.' };
  }

  let resources;
  try {
    resources = inspectResources();
  } catch (error) {
    return { status: 'failed', error: error?.message || 'Unable to inspect local resources.' };
  }

  const profiles = [];
  for (const workers of checked.workerCounts) {
    let warmup;
    try {
      warmup = await executeBenchmark({ iterations: checked.iterations, workers });
    } catch (error) {
      warmup = { status: 'failed', error: error?.message || 'Warm-up failed.' };
    }
    if (warmup?.status !== 'completed' || warmup?.result?.outputsMatch !== true) {
      profiles.push({
        workers, status: 'failed', outputsMatch: false, warmupCompleted: false,
        sampleCount: 0, samples: [], parallelDurationMs: null,
        iterationsPerSecond: null, speedupVsSerial: null,
        error: warmup?.error || 'Warm-up did not produce verified matching output.'
      });
      continue;
    }

    const samples = [];
    let error = null;
    for (let run = 1; run <= checked.repeats; run += 1) {
      let result;
      try {
        result = await executeBenchmark({ iterations: checked.iterations, workers });
      } catch (caught) {
        result = { status: 'failed', error: caught?.message || 'Benchmark execution failed.' };
      }
      const serialMs = result?.measurements?.serialDurationMs;
      const parallelMs = result?.measurements?.parallelDurationMs;
      const outputsMatch = result?.status === 'completed' && result?.result?.outputsMatch === true;
      if (!outputsMatch || !Number.isFinite(serialMs) || serialMs <= 0
        || !Number.isFinite(parallelMs) || parallelMs <= 0) {
        error = result?.error || 'A sample failed verification or returned invalid timing measurements.';
        break;
      }
      samples.push({
        run,
        serialDurationMs: Number(serialMs.toFixed(3)),
        parallelDurationMs: Number(parallelMs.toFixed(3)),
        speedupVsSerial: Number((serialMs / parallelMs).toFixed(3)),
        iterationsPerSecond: Number((checked.iterations * 1000 / parallelMs).toFixed(2))
      });
    }

    const complete = samples.length === checked.repeats && error === null;
    const parallel = summarize(samples.map(sample => sample.parallelDurationMs));
    const serial = summarize(samples.map(sample => sample.serialDurationMs));
    const speedup = summarize(samples.map(sample => sample.speedupVsSerial));
    profiles.push({
      workers,
      status: complete ? 'completed' : 'failed',
      outputsMatch: complete,
      warmupCompleted: true,
      sampleCount: samples.length,
      requestedRepeats: checked.repeats,
      samples,
      serialDurationMs: serial.median,
      serialDurationRangeMs: { min: serial.min, max: serial.max },
      parallelDurationMs: parallel.median,
      parallelDurationRangeMs: { min: parallel.min, max: parallel.max },
      iterationsPerSecond: parallel.median > 0
        ? Number((checked.iterations * 1000 / parallel.median).toFixed(2)) : null,
      speedupVsSerial: speedup.median,
      speedupRange: { min: speedup.min, max: speedup.max },
      error: complete ? null : error
    });
  }

  const allVerified = profiles.every(profile => profile.status === 'completed');
  const fastest = allVerified
    ? [...profiles].sort((a, b) => a.parallelDurationMs - b.parallelDurationMs)[0]
    : null;

  return {
    status: allVerified ? 'completed' : 'partial',
    source: 'local Node.js worker_threads CPU benchmark',
    workload: {
      algorithm: 'sha256-chain',
      iterationsPerProfile: checked.iterations,
      profileCount: profiles.length,
      measuredRepeatsPerProfile: checked.repeats,
      warmupRunsPerProfile: 1,
      totalMeasuredRunsRequested: profiles.length * checked.repeats
    },
    resources,
    profiles,
    fastestMeasuredWorkerCount: fastest?.workers ?? null,
    interpretation: 'Repeated single-host diagnostic. Compare per-profile median parallel duration; speedupVsSerial is the median of same-run serialDurationMs / parallelDurationMs. Results remain sensitive to host load and worker startup overhead.',
    energyConsumptionMeasured: false,
    electricityCostMeasured: false,
    freeComputeGuaranteed: false,
    distributedExecutionEnabled: false,
    gpuExecutionEnabled: false,
    provisioningEnabled: false,
    scope: 'bounded sequential local CPU comparison; no public route, no task scheduling, no model training, and no external provider calls'
  };
}
