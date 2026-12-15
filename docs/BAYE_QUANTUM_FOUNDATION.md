# BAYE QUANTUM — Foundation 0.1.0

## Scope

This first increment introduces a provider-neutral quantum circuit contract into BAYE. It is a quantum software foundation, not a quantum processor, simulator, trained AI model, or hardware integration.

## Delivered

- Versioned circuit schema: `baye.quantum.v1`.
- Strict allowlist of gates: H, X, Y, Z, S, T, RX, RY, RZ, CX, CZ, SWAP and measurement.
- Bounds: 1–32 qubits, 1–512 operations, 0–32 classical measurement bits.
- Validation of gate arity, qubit indices, duplicate targets, rotation parameters, measurement registers and unknown fields.
- Read-only runtime capability declaration that explicitly reports hardware execution and simulation as unavailable.
- BAYE API endpoints:
  - `GET /api/quantum/status`
  - `POST /api/quantum/circuits/validate`

## Security and execution boundary

Circuit validation never executes user-supplied code and never submits a job to an external provider. The API returns only a normalized validated circuit or a structured validation error. General API rate limiting and bounded JSON request parsing apply.

No quantum provider credentials are accepted or stored in this increment. No paid service is required.

## Acceptance criteria

- Unit tests cover valid Bell-state circuit structure, unsupported gates/schema, limits, invalid arity, index bounds, duplicate targets, invalid rotations, measurement collisions, unknown fields and input immutability.
- Runtime status never claims hardware connectivity, simulation, or execution.
- A later provider adapter must be a separate increment with explicit credential handling, timeouts, job lifecycle, cost/queue limits, result verification and evidence from a real backend.

## Status

**Integrated in source branch / awaiting CI and review.** This document does not certify a production deployment or real quantum execution.
