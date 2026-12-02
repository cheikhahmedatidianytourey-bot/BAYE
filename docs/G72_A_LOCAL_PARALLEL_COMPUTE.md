# G72-A — Local parallel compute benchmark

## Objective
Establish a measured, reproducible first step toward BAYE's compute architecture: compare a deterministic CPU workload executed serially and through Node.js `worker_threads`.

## Delivered
- A fixed SHA-256 chain workload; no arbitrary user code is executed.
- Bounded work: at most 20,000 iterations and four local worker threads.
- Serial and parallel runs use the same work partitions and must produce identical output digests.
- Timing and speedup are reported as measurements, not promised performance.
- Offline tests validate result equivalence, input bounds and explicit capability limits.

## What this proves
- The repository contains a bounded local CPU parallelism benchmark.
- The same deterministic workload can be run through local worker threads and compared with serial execution.
- Output equivalence and measured durations can be tested offline.

## What this does not prove
- A speedup on every machine or workload.
- Distributed compute, GPU acceleration, a cluster, remote workers, autoscaling or hardware provisioning.
- Model training, foundation-model ownership or decades of human work compressed into a measured duration.
- Production deployment or public API availability.

## Safety and resource limits
No external provider calls, paid compute, secrets, production configuration changes, network access, arbitrary code execution or persistent task dispatch are introduced. The worker count and total work are capped. Worker startup overhead and host contention can make parallel execution slower than serial execution for small workloads.

## Next stage
Only after this benchmark is merged and its results are reproducible should BAYE add a bounded task scheduler and resource-aware worker pool. Distributed execution and GPU support require separate architecture, security, cost and operational validation.
