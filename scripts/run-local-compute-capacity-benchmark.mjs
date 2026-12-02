#!/usr/bin/env node
import { runParallelComputeCapacityBenchmark } from '../server/ai/parallel-compute-capacity-benchmark.js';

function readIterations(argv) {
  const raw = argv.find(value => value.startsWith('--iterations='));
  if (!raw) return 4000;
  const value = Number(raw.slice('--iterations='.length));
  if (!Number.isSafeInteger(value) || value < 1 || value > 20000) {
    throw new Error('--iterations must be an integer between 1 and 20000.');
  }
  return value;
}

try {
  const iterations = readIterations(process.argv.slice(2));
  console.log('BAYE controlled local CPU capacity benchmark');
  console.log('Profiles run sequentially: 1, 2, and 4 workers. No network or provider calls.');
  const result = await runParallelComputeCapacityBenchmark({
    iterations,
    workerCounts: [1, 2, 4]
  });
  console.log(JSON.stringify(result, null, 2));
  if (result.status !== 'completed') process.exitCode = 1;
} catch (error) {
  console.error(error?.message || 'Benchmark could not be started.');
  process.exitCode = 1;
}
