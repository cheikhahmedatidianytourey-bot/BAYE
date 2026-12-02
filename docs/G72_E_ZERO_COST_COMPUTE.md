# G72-E — Zero-cost strategy: local resource inventory

## Goal
Expose a factual, read-only snapshot of the CPU and memory available to the BAYE gateway process. This is the first measurement layer for an efficiency-first compute strategy.

## API
- `GET /api/parallel-compute/resources` returns logical CPU count, total/free/used memory, and a worker-slot recommendation capped at four.
- The endpoint performs no task submission, scheduling, provisioning, network discovery, or external-provider calls.

## Zero-cost boundary
“Zero cost” is a design constraint, not a claim that electricity, hardware, network, hosting, or maintenance are free. The endpoint explicitly reports energy consumption and electricity cost as unmeasured, and does not guarantee free compute.

## What this proves
Only the resource snapshot of the host running this process at request time. It is not a benchmark, a reserved capacity guarantee, a cluster inventory, or evidence of GPU/distributed execution.

## Validation
Unit tests inject deterministic host measurements and check CPU bounds, memory arithmetic, invalid measurements, and explicit non-claims.
