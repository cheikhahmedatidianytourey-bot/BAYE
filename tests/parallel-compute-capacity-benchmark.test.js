import test from 'node:test';
import assert from 'node:assert/strict';
import { runParallelComputeCapacityBenchmark } from '../server/ai/parallel-compute-capacity-benchmark.js';

const resources = {
  status: 'measured',
  logicalCpuCount: 1,
  totalMemoryBytes: 1024,
  freeMemoryBytes: 512,
  recommendedWorkerSlots: 1
};

test('capacity harness runs worker profiles sequentially and records verified measurements', async () => {
  const calls = [];
  const result = await runParallelComputeCapacityBenchmark({ iterations: 100, workerCounts: [1, 2, 4] }, {
    inspectResources: () => resources,
    executeBenchmark: async options => {
      calls.push(options.workers);
      return {
        status: 'completed',
        result: { outputsMatch: true },
        measurements: { parallelDurationMs: 10 / options.workers, speedup: options.workers / 2 }
      };
    }
  });

  assert.equal(result.status, 'completed');
  assert.deepEqual(calls, [1, 2, 4]);
  assert.deepEqual(result.profiles.map(profile => profile.workers), [1, 2, 4]);
  assert.equal(result.fastestMeasuredWorkerCount, 4);
  assert.equal(result.profiles[0].iterationsPerSecond, 10000);
  assert.equal(result.energyConsumptionMeasured, false);
  assert.equal(result.distributedExecutionEnabled, false);
});

test('capacity harness rejects malformed, duplicate, unsupported, and oversized profiles', async () => {
  const run = options => runParallelComputeCapacityBenchmark(options, {
    inspectResources: () => resources,
    executeBenchmark: async () => ({ status: 'completed', result: { outputsMatch: true }, measurements: { parallelDurationMs: 1 } })
  });
  assert.equal((await run(null)).status, 'rejected');
  assert.equal((await run({ iterations: 20001 })).status, 'rejected');
  assert.equal((await run({ workerCounts: [1, 1] })).status, 'rejected');
  assert.equal((await run({ workerCounts: [3] })).status, 'rejected');
  assert.equal((await run({ workerCounts: [1, 2, 4, 1] })).status, 'rejected');
});

test('capacity harness marks mismatched results partial and does not rank them', async () => {
  const result = await runParallelComputeCapacityBenchmark({ iterations: 50, workerCounts: [1, 2] }, {
    inspectResources: () => resources,
    executeBenchmark: async ({ workers }) => ({
      status: workers === 1 ? 'completed' : 'mismatch',
      result: { outputsMatch: workers === 1 },
      measurements: { parallelDurationMs: 5, speedup: 1 }
    })
  });
  assert.equal(result.status, 'partial');
  assert.equal(result.fastestMeasuredWorkerCount, null);
  assert.equal(result.profiles[1].status, 'failed');
});
