import { inspectLocalComputeResources } from './local-compute-resources.js';
import { runParallelComputeBenchmark } from './parallel-compute-benchmark.js';

const ALLOWED_WORKER_COUNTS = [1, 2, 4];
const MAX_ITERATIONS = 20000;

function validateOptions(options) {
  if (!options || typeof options !== 'object' || Array.isArray(options)) {
    return { valid: false, error: 'Capacity benchmark options must be an object.' };
  }
  const iterations = options.iterations ?? MAX_ITERATIONS;
  const workerCounts = options.workerCounts ?? ALLOWED_WORKER_COUNTS;
  if (!Number.isSafeInteger(iterations) || iterations < 1 || iterations > MAX_ITERATIONS) {
    return { valid: false, error: `iterations must be an integer between 1 and ${MAX_ITERATIONS}.` };
  }
  if (!Array.isArray(workerCounts) || workerCounts.length < 1 || workerCounts.length > ALLOWED_WORKER_COUNTS.length
    || workerCounts.some(count => !ALLOWED_WORKER_COUNTS.includes(count))
    || new Set(workerCounts).size !== workerCounts.length) {
    return { valid: false, error: 'workerCounts must contain unique values selected from 1, 2, and 4.' };
  }
  return { valid: true, iterations, workerCounts: [...workerCounts] };
}

/**
 * Runs bounded, sequential local CPU comparisons. This function is intentionally
 * not mounted on a public HTTP route: it consumes CPU and must be invoked only
 * by a controlled local/test operator until an authenticated run workflow exists.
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
    let result;
    try {
      result = await executeBenchmark({ iterations: checked.iterations, workers });
    } catch (error) {
      result = { status: 'failed', error: error?.message || 'Benchmark execution failed.' };
    }
    const outputsMatch = result?.status === 'completed' && result?.result?.outputsMatch === true;
    const durationMs = result?.measurements?.parallelDurationMs;
    profiles.push({
      workers,
      status: outputsMatch ? 'completed' : 'failed',
      outputsMatch,
      parallelDurationMs: Number.isFinite(durationMs) && durationMs >= 0 ? durationMs : null,
      iterationsPerSecond: Number.isFinite(durationMs) && durationMs > 0 && outputsMatch
        ? Number((checked.iterations * 1000 / durationMs).toFixed(2))
        : null,
      speedupVsSerial: Number.isFinite(result?.measurements?.speedup) ? result.measurements.speedup : null,
      error: outputsMatch ? null : (result?.error || 'Benchmark did not return a verified matching result.')
    });
  }

  const allVerified = profiles.every(profile => profile.status === 'completed');
  const fastest = allVerified
    ? [...profiles].sort((a, b) => a.parallelDurationMs - b.parallelDurationMs)[0]
    : null;

  return {
    status: allVerified ? 'completed' : 'partial',
    source: 'local Node.js worker_threads CPU benchmark',
    workload: { algorithm: 'sha256-chain', iterationsPerProfile: checked.iterations, profileCount: profiles.length },
    resources,
    profiles,
    fastestMeasuredWorkerCount: fastest?.workers ?? null,
    interpretation: 'Single-run diagnostic only. Results depend on host load and worker startup overhead; repeat on a stable host before drawing performance conclusions.',
    energyConsumptionMeasured: false,
    electricityCostMeasured: false,
    freeComputeGuaranteed: false,
    distributedExecutionEnabled: false,
    gpuExecutionEnabled: false,
    provisioningEnabled: false,
    scope: 'bounded sequential local CPU comparison; no public route, no task scheduling, no model training, and no external provider calls'
  };
}
