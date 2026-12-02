import test from 'node:test';
import assert from 'node:assert/strict';
import { runParallelComputeBenchmark, getParallelComputeBenchmarkLimits } from '../server/ai/parallel-compute-benchmark.js';

test('parallel benchmark produces the same deterministic result as serial execution', async () => {
  const result = await runParallelComputeBenchmark({ iterations: 120, workers: 2 });
  assert.equal(result.status, 'completed');
  assert.equal(result.result.outputsMatch, true);
  assert.equal(result.result.serialDigest, result.result.parallelDigest);
  assert.equal(result.workload.iterations, 120);
  assert.equal(result.workload.workers, 2);
  assert.ok(result.measurements.serialDurationMs >= 0);
  assert.ok(result.measurements.parallelDurationMs >= 0);
});

test('benchmark rejects unbounded or malformed work requests', async () => {
  assert.equal((await runParallelComputeBenchmark({ iterations: 20001, workers: 2 })).status, 'rejected');
  assert.equal((await runParallelComputeBenchmark({ iterations: 10, workers: 5 })).status, 'rejected');
  assert.equal((await runParallelComputeBenchmark(null)).status, 'rejected');
  assert.equal((await runParallelComputeBenchmark({ iterations: 1.5, workers: 1 })).status, 'rejected');
});

test('limits state local CPU scope and explicitly excludes GPU and distributed execution', () => {
  const limits = getParallelComputeBenchmarkLimits();
  assert.equal(limits.maxWorkers, 4);
  assert.equal(limits.maxTotalIterations, 20000);
  assert.equal(limits.gpuExecutionEnabled, false);
  assert.equal(limits.distributedExecutionEnabled, false);
  assert.equal(limits.provisioningEnabled, false);
});
