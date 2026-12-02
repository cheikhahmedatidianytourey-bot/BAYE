import os from 'node:os';

const MAX_BAYE_WORKER_SLOTS = 4;

export function inspectLocalComputeResources(host = os) {
  if (!host || typeof host.availableParallelism !== 'function'
    || typeof host.totalmem !== 'function' || typeof host.freemem !== 'function') {
    throw new TypeError('A compatible host resource provider is required.');
  }

  const logicalCpuCount = host.availableParallelism();
  const totalMemoryBytes = host.totalmem();
  const freeMemoryBytes = host.freemem();
  if (!Number.isSafeInteger(logicalCpuCount) || logicalCpuCount < 1
    || !Number.isFinite(totalMemoryBytes) || totalMemoryBytes <= 0
    || !Number.isFinite(freeMemoryBytes) || freeMemoryBytes < 0
    || freeMemoryBytes > totalMemoryBytes) {
    throw new Error('Host returned invalid resource measurements.');
  }

  return {
    status: 'measured',
    source: 'local Node.js operating-system resource APIs',
    logicalCpuCount,
    totalMemoryBytes,
    freeMemoryBytes,
    memoryUsedBytes: totalMemoryBytes - freeMemoryBytes,
    recommendedWorkerSlots: Math.max(1, Math.min(logicalCpuCount, MAX_BAYE_WORKER_SLOTS)),
    workerSlotCap: MAX_BAYE_WORKER_SLOTS,
    measurementsAreSnapshot: true,
    energyConsumptionMeasured: false,
    electricityCostMeasured: false,
    freeComputeGuaranteed: false,
    distributedExecutionEnabled: false,
    gpuExecutionEnabled: false,
    scope: 'local host inventory only; not a benchmark, capacity reservation, energy meter, or cost estimate'
  };
}
