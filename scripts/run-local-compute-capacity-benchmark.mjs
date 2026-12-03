#!/usr/bin/env node
import { runParallelComputeCapacityBenchmark } from '../server/ai/parallel-compute-capacity-benchmark.js';

function readInteger(argv, name, fallback, min, max) {
  const raw = argv.find(value => value.startsWith(`--${name}=`));
  if (!raw) return fallback;
  const value = Number(raw.slice(name.length + 3));
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(`--${name} must be an integer between ${min} and ${max}.`);
  }
  return value;
}

try {
  const argv = process.argv.slice(2);
  const iterations = readInteger(argv, 'iterations', 4000, 1, 20000);
  const repeats = readInteger(argv, 'repeats', 5, 3, 7);
  console.log('BAYE controlled repeatable local CPU capacity benchmark');
  console.log('Profiles run sequentially: 1, 2, and 4 workers; one warm-up and repeated measured runs per profile.');
  console.log('No network or provider calls.');
  const result = await runParallelComputeCapacityBenchmark({
    iterations,
    repeats,
    workerCounts: [1, 2, 4]
  });
  console.log(JSON.stringify(result, null, 2));
  if (result.status !== 'completed') process.exitCode = 1;
} catch (error) {
  console.error(error?.message || 'Benchmark could not be started.');
  process.exitCode = 1;
}
