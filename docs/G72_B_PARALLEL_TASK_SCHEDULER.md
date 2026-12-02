# G72-B — Bounded parallel task scheduler

## Objective
Introduce a small, testable scheduler for BAYE's first owned local compute workload, with explicit worker-slot accounting and bounded in-memory queueing.

## Delivered
- An allowlist containing only the deterministic `sha256-benchmark` task.
- Strict validation: 1–20,000 iterations and 1–4 worker slots per task.
- A maximum of four concurrently allocated local worker slots across running tasks.
- A maximum of 20 pending tasks, lifecycle states, bounded event history, and task lookup.
- Completion is reported only when the executor returns a completed result with matching serial/parallel outputs.
- An injectable executor for deterministic offline tests; production default uses the G72-A local benchmark.

## Boundaries
- Queue and task records are in memory only and are lost on process restart.
- This stage does not add an HTTP endpoint, durable storage, remote workers, GPU, autoscaling, provisioning, arbitrary code execution, model training, or external provider calls.
- The four-slot limit is a scheduler accounting bound, not a guarantee of four physical CPU cores or a speedup.
- The scheduler is a library foundation; it is not automatically started or exposed to public clients.

## Validation
Automated tests cover allowlisting, input bounds, worker-slot capacity, queue bounds, lifecycle records, and failure handling. Full repository CI, syntax checks, and frontend build must pass before merge.

## Next stage
A later stage may add durable queue storage and controlled API integration after restart recovery, ownership, authentication, idempotency, and operational limits are specified and tested.
