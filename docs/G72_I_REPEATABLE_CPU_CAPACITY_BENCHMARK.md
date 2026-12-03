# G72-I — Repeatable CPU capacity benchmark

## Goal
Replace single-run comparisons with bounded repeated measurements so BAYE can compare worker profiles using medians rather than one timing sample.

## Method
- Profiles are executed sequentially: 1, 2, then 4 workers.
- Each profile gets one discarded warm-up run.
- Each profile then gets 3, 5, or 7 measured repetitions (default 5).
- Every measured sample must complete and return matching deterministic outputs.
- The report includes each sample, median/minimum/maximum serial and parallel durations, median/minimum/maximum same-run speedup, and median throughput.
- A fastest profile is reported only when every requested profile has all measured samples verified.

## Run
```sh
node scripts/run-local-compute-capacity-benchmark.mjs --iterations=20000 --repeats=5
```

The GitHub Actions workflow can be manually launched from a phone. Select iterations and repetitions. Start with 20,000 iterations and 5 repeats when a comparable stable runner is available.

## Interpretation
- Compare profiles using median `parallelDurationMs`; lower is faster for this workload.
- `speedupVsSerial` is the median of each run's `serialDurationMs / parallelDurationMs`. Values above 1 mean the parallel worker run was faster than its same-run serial reference; below 1 mean it was slower.
- The serial reference is measured separately for each profile and run. It is a local diagnostic baseline, not a universal hardware benchmark.
- Repeated runs reduce dependence on a single timing sample but do not eliminate host noise, CPU contention, virtualization effects, thermal behavior, or worker startup overhead.
- Compare runs on the same runner class and similar conditions. A GitHub-hosted runner is temporary and is not a measurement of BAYE Render hosts, the user's phone, production inference capacity, GPU, or distributed compute.

## Safety and limits
- Iterations are capped at 20,000; measured repetitions are capped at 7, plus one warm-up per profile.
- Profiles run sequentially; no concurrent profile load is introduced.
- No network calls, provider calls, credentials, production queue tasks, infrastructure provisioning, model training, GPU, distributed execution, energy measurement, or electricity-cost measurement.
- This is diagnostic evidence, not a performance guarantee or release certification.
