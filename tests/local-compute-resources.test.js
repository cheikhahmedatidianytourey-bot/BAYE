import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectLocalComputeResources } from '../server/ai/local-compute-resources.js';

function host({ cpus = 8, total = 16_000, free = 6_000 } = {}) {
  return {
    availableParallelism: () => cpus,
    totalmem: () => total,
    freemem: () => free
  };
}

test('resource inventory reports a bounded local CPU and memory snapshot', () => {
  const result = inspectLocalComputeResources(host());
  assert.equal(result.status, 'measured');
  assert.equal(result.logicalCpuCount, 8);
  assert.equal(result.totalMemoryBytes, 16_000);
  assert.equal(result.freeMemoryBytes, 6_000);
  assert.equal(result.memoryUsedBytes, 10_000);
  assert.equal(result.recommendedWorkerSlots, 4);
  assert.equal(result.workerSlotCap, 4);
});

test('resource inventory never recommends more slots than available CPUs', () => {
  assert.equal(inspectLocalComputeResources(host({ cpus: 2 })).recommendedWorkerSlots, 2);
  assert.equal(inspectLocalComputeResources(host({ cpus: 1 })).recommendedWorkerSlots, 1);
});

test('resource inventory labels energy and free-compute claims as unmeasured', () => {
  const result = inspectLocalComputeResources(host());
  assert.equal(result.energyConsumptionMeasured, false);
  assert.equal(result.electricityCostMeasured, false);
  assert.equal(result.freeComputeGuaranteed, false);
  assert.equal(result.distributedExecutionEnabled, false);
  assert.equal(result.gpuExecutionEnabled, false);
});

test('resource inventory rejects invalid host measurements', () => {
  assert.throws(() => inspectLocalComputeResources(host({ cpus: 0 })), /invalid resource/);
  assert.throws(() => inspectLocalComputeResources(host({ total: 100, free: 101 })), /invalid resource/);
  assert.throws(() => inspectLocalComputeResources({}), /compatible host/);
});
