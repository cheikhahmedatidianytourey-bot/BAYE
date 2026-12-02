# G72-C — Controlled parallel compute API

## Goal
Expose the existing bounded local SHA-256 benchmark scheduler through a small Gateway API without enabling arbitrary code, shell commands, external providers, GPU jobs, or distributed execution.

## Routes
- `GET /api/parallel-compute/status`: public capability and capacity status only.
- `POST /api/parallel-compute/tasks`: authenticated submission of the allowlisted `sha256-benchmark` task.
- `GET /api/parallel-compute/tasks/:id`: authenticated lookup of one task.

Submission and lookup use the existing `BAYE_TASK_QUEUE_TOKEN` bearer-token setting. If it is absent or shorter than 32 characters, task operations return HTTP 503. This change does not create, reveal, or configure a secret. A missing token therefore leaves task execution through the API disabled until an administrator configures it securely.

## Bounds and safeguards
- At most four worker slots and 20 pending tasks.
- At most 20,000 benchmark iterations per task.
- Only the `sha256-benchmark` task kind is accepted.
- Completed task records are retained in a bounded 100-record in-memory history; oldest terminal records are pruned as new tasks arrive.
- Event history remains bounded.
- Constant-time bearer-token comparison.
- No task-list endpoint, cancellation endpoint, shell execution, arbitrary code, persistence, distributed execution, GPU execution, provisioning, or model training.

## Evidence limits
Automated tests exercise the router with an isolated local HTTP server and an injected executor. They do not establish production throughput or long-running reliability. The scheduler is process-local and volatile: a restart loses queued tasks and task history. Worker slots are local worker-thread slots, not dedicated physical cores or a guarantee of speedup.
