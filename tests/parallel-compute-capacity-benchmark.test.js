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

function verifiedResult(options, durationFactor = 1) {
  const serialDurationMs = 20;
  const parallelDurationMs = serialDurationMs / options.workers * durationFactor;
  return {
    status: 'completed',
    result: { outputsMatch: true },
    measurements: { serialDurationMs, parallelDurationMs, speedup: serialDurationMs / parallelDurationMs }
  };
}

test('capacity harness warms up and repeats profiles sequentially, then summarizes medians', async () => {
  const calls = [];
  const result = await runParallelComputeCapacityBenchmark({ iterations: 100, repeats: 3, workerCounts: [1, 2, 4] }, {
    inspectResources: () => resources,
    executeBenchmark: async options => {
      calls.push(options.workers);
      return verifiedResult(options);
    }
  });

  assert.equal(result.status, 'completed');
  assert.deepEqual(calls, [1, 1, 1, 1, 2, 2, 2, 2, 4, 4, 4, 4]);
  assert.deepEqual(result.profiles.map(profile => profile.workers), [1, 2, 4]);
  assert.equal(result.workload.measuredRepeatsPerProfile, 3);
  assert.equal(result.workload.warmupRunsPerProfile, 1);
  assert.equal(result.profiles[1].sampleCount, 3);
  assert.equal(result.profiles[1].parallelDurationMs, 10);
  assert.equal(result.profiles[1].speedupVsSerial, 2);
  assert.equal(result.fastestMeasuredWorkerCount, 4);
  assert.equal(result.energyConsumptionMeasured, false);
  assert.equal(result.distributedExecutionEnabled, false);
});

test('capacity harness rejects malformed, duplicate, unsupported, oversized, or invalid repeat counts', async () => {
  const run = options => runParallelComputeCapacityBenchmark(options, {
    inspectResources: () => resources,
    executeBenchmark: async options => verifiedResult(options)
  });
  assert.equal((await run(null)).status, 'rejected');
  assert.equal((await run({ iterations: 20001 })).status, 'rejected');
  assert.equal((await run({ repeats: 2 })).status, 'rejected');
  assert.equal((await run({ repeats: 8 })).status, 'rejected');
  assert.equal((await run({ workerCounts: [1, 1] })).status, 'rejected');
  assert.equal((await run({ workerCounts: [3] })).status, 'rejected');
  assert.equal((await run({ workerCounts: [1, 2, 4, 1] })).status, 'rejected');
});

test('capacity harness marks failed samples partial and refuses to rank incomplete profiles', async () => {
  const calls = [];
  const result = await runParallelComputeCapacityBenchmark({ iterations: 50, repeats: 3, workerCounts: [1, 2] }, {
    inspectResources: () => resources,
    executeBenchmark: async options => {
      calls.push(options.workers);
      if (options.workers === 2 && calls.filter(value => value === 2).length === 3) {
        return { status: 'mismatch', result: { outputsMatch: false }, measurements: { serialDurationMs: 5, parallelDurationMs: 5 } };
      }
      return verifiedResult(options);
    }
  });
  assert.equal(result.status, 'partial');
  assert.equal(result.fastestMeasuredWorkerCount, null);
  assert.equal(result.profiles[1].status, 'failed');
  assert.equal(result.profiles[1].sampleCount, 1);
});

test('capacity harness rejects zero, missing, and invalid timing measurements', async () => {
  const result = await runParallelComputeCapacityBenchmark({ iterations: 50, repeats: 3, workerCounts: [1] }, {
    inspectResources: () => resources,
    executeBenchmark: async () => ({
      status: 'completed', result: { outputsMatch: true },
      measurements: { serialDurationMs: 0, parallelDurationMs: 2 }
    })
  });
  assert.equal(result.status, 'partial');
  assert.equal(result.profiles[0].sampleCount, 0);
  assert.equal(result.fastestMeasuredWorkerCount, null);
});
