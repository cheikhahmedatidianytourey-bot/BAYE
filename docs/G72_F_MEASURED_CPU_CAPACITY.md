# G72-F — measured local CPU capacity comparison

## Goal
Compare BAYE's bounded SHA-256 CPU workload with 1, 2, and 4 Node.js worker threads, while recording the host resource snapshot and verifying identical outputs.

## Implementation
- `server/ai/parallel-compute-capacity-benchmark.js` runs profiles sequentially, never concurrently.
- Each profile is capped at 20,000 iterations; at most three profiles are accepted (1, 2, and 4 workers).
- The result reports parallel duration, iterations per second, speedup against the serial baseline, output verification, and the fastest measured profile when every profile passes.
- A failed or mismatched profile prevents a fastest-profile recommendation.
- The resource snapshot is taken before the profiles.

## Safety boundary
This is a CPU-consuming diagnostic and is deliberately not mounted on a public HTTP route. Do not expose it as an unauthenticated GET endpoint. Production execution requires a separately reviewed authenticated operator workflow and explicit resource limits.

## Interpretation
A single run is diagnostic, not a stable capacity certification. Worker startup overhead, shared host load, container CPU quotas, and scheduler contention affect results. The reported host logical CPU count is not proof of dedicated physical cores or guaranteed CPU time.

## Explicit non-claims
No GPU, distributed compute, cluster discovery, provisioning, model training, energy metering, electricity-cost measurement, or zero-cost guarantee is implemented. Memory figures remain operating-system snapshots, not a reservation for BAYE.
