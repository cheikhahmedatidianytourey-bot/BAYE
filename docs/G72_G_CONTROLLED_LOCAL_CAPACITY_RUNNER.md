# G72-G — controlled local CPU capacity benchmark runner

## Goal
Provide an explicit operator command to execute the already-reviewed G72-F diagnostic on the machine where the BAYE repository is checked out.

## Run
Requirements: Node.js 24 and the repository dependencies installed.

```sh
npm ci
node scripts/run-local-compute-capacity-benchmark.mjs
```

The default run uses 4,000 SHA-256 iterations per profile. To request a larger bounded diagnostic:

```sh
node scripts/run-local-compute-capacity-benchmark.mjs --iterations=12000
```

The runner executes 1, 2, and 4 worker profiles sequentially. The hard maximum is 20,000 iterations per profile. It prints a JSON report with the host resource snapshot, output verification, elapsed time, throughput, speedup, and explicit limitations.

## Safety
- Run only on a machine you control, when it is idle and plugged into power if appropriate.
- This is a short CPU workload, not a stress test. Stop it with Ctrl+C if the machine becomes hot, unresponsive, or otherwise uncomfortable.
- It makes no HTTP requests, uses no credentials, calls no external provider, and does not submit work to production.
- It does not change Render, GitHub settings, secrets, paid services, or production data.
- The report describes only the machine on which the command runs. Running it on a GitHub-hosted runner or a developer computer does not measure Render's production host.
- Run twice under similar idle conditions before treating a result as indicative; a single run is diagnostic only.

## Interpretation
The fastest worker count is reported only if all three profiles produce verified matching outputs. More workers may be slower on a one-logical-CPU host because of scheduling and worker startup overhead. The result is a bounded SHA-256 throughput measurement, not a general AI-model inference benchmark.

## Explicit non-claims
No GPU, distributed compute, cluster discovery, provisioning, model training, energy metering, electricity-cost measurement, or zero-cost guarantee is implemented.
