# G72-D — Production parallel compute API smoke

## Goal
Verify the deployed parallel-compute API on the real Gateway without configuring or reading a secret, creating a task, or running benchmark work.

## Checks
- Gateway `/health` responds successfully.
- `GET /api/parallel-compute/status` reports the documented bounds and local-only execution scope.
- An unauthenticated benchmark submission is rejected: HTTP 503 when API authentication is not configured, or HTTP 401 when it is configured.
- An unauthenticated task lookup is rejected with the same authentication status.

## Safety
The smoke sends a syntactically valid benchmark-shaped POST without an Authorization header. The route's authentication middleware must reject it before task validation or scheduler submission. The workflow never sends a bearer token, never performs an authenticated submission, and never reads or changes Render secrets.

## Limits
This verifies production route availability and unauthenticated access control only. It does not prove authenticated task execution, sustained throughput, persistence, distributed compute, GPU use, or production readiness. The scheduler remains process-local and volatile.
